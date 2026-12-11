"use strict";

const dns = require('dns');
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');

const DEFAULT_STALL_TIMEOUT_MS = 20000;
const DEFAULT_CONNECT_TIMEOUT_MS = 4500;
const DEFAULT_MAX_RETRIES = 10;
const BAD_IP_COOLDOWN_MS = 10 * 60 * 1000; // 10 minutes cooldown for dead/slow edge IPs
const RECOVERY_BACKOFF_MS = [25000, 45000, 90000, 180000, 300000, 600000];

const badIpTimestamps = new Map(); // ip -> failedAtMs

function isIpLiteral(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host === '::1' || String(host).includes(':');
}

function isIpTemporarilyBad(ip) {
  const ts = badIpTimestamps.get(ip);
  if (!ts) return false;
  if (Date.now() - ts > BAD_IP_COOLDOWN_MS) {
    badIpTimestamps.delete(ip);
    return false;
  }
  return true;
}

function markIpBad(ip) {
  if (ip && isIpLiteral(ip) && ip !== '127.0.0.1' && ip !== '::1') {
    badIpTimestamps.set(ip, Date.now());
  }
}

function markIpHealthy(ip) {
  if (ip) badIpTimestamps.delete(ip);
}

function compareSemver(a, b) {
  const pa = String(a || '0.0.0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0.0.0').replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

function parseSquirrelReleasesText(text) {
  const lines = String(text || '').split(/\r?\n/);
  let latest = null;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^([0-9a-fA-F]{40})\s+(\S+\.nupkg)\s+(\d+)/);
    if (!m) continue;
    const sha1 = m[1].toUpperCase();
    const filename = m[2];
    const size = parseInt(m[3], 10) || 0;
    if (/-delta\.nupkg$/i.test(filename)) continue;
    const vm = filename.match(/(\d+\.\d+\.\d+)/);
    const version = vm ? vm[1] : null;
    if (!version || size <= 0) continue;
    if (!latest || compareSemver(version, latest.version) > 0) {
      latest = { sha1, filename, size, version };
    }
  }
  return latest;
}

function computeFileSha1(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    const stream = fs.createReadStream(filePath);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
    stream.on('error', reject);
  });
}

async function resolveIPv4Candidates(hostname) {
  if (!hostname) return [];
  if (hostname === '127.0.0.1' || hostname === 'localhost' || isIpLiteral(hostname)) {
    return [hostname === 'localhost' ? '127.0.0.1' : hostname];
  }

  const found = new Set();

  const tryResolve4 = () =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve([]), 2500);
      dns.resolve4(hostname, (err, addrs) => {
        clearTimeout(timer);
        resolve(!err && Array.isArray(addrs) ? addrs : []);
      });
    });

  const tryLookupAll = () =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve([]), 2500);
      dns.lookup(hostname, { family: 4, all: true }, (err, list) => {
        clearTimeout(timer);
        if (err || !Array.isArray(list)) return resolve([]);
        resolve(list.map(x => x && x.address).filter(Boolean));
      });
    });

  const [r4, lAll] = await Promise.all([tryResolve4(), tryLookupAll()]);
  for (const ip of r4) found.add(ip);
  for (const ip of lAll) found.add(ip);

  const ips = Array.from(found);
  const healthy = ips.filter(ip => !isIpTemporarilyBad(ip));
  const degraded = ips.filter(ip => isIpTemporarilyBad(ip));

  for (let i = healthy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [healthy[i], healthy[j]] = [healthy[j], healthy[i]];
  }

  return [...healthy, ...degraded];
}

function singleNodeHttpRequest(urlStr, headers, chosenIp, connectTimeoutMs, headerTimeoutMs) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch (err) {
      return reject(err);
    }

    const lib = parsed.protocol === 'https:' ? https : http;
    const reqOpts = { headers };

    if (chosenIp && !isIpLiteral(parsed.hostname) && parsed.hostname !== 'localhost') {
      reqOpts.lookup = (_host, opts, cb) => {
        let options = opts;
        let callback = cb;
        if (typeof options === 'function') {
          callback = options;
          options = {};
        }
        if (options && options.all) {
          callback(null, [{ address: chosenIp, family: 4 }]);
        } else {
          callback(null, chosenIp, 4);
        }
      };
    }

    let settled = false;
    let connectTimer = null;
    let headerTimer = null;

    const cleanupTimers = () => {
      if (connectTimer) {
        clearTimeout(connectTimer);
        connectTimer = null;
      }
      if (headerTimer) {
        clearTimeout(headerTimer);
        headerTimer = null;
      }
    };

    const fail = (req, err) => {
      if (settled) return;
      settled = true;
      cleanupTimers();
      try { req.destroy(); } catch {}
      reject(err);
    };

    const req = lib.get(urlStr, reqOpts, (res) => {
      if (settled) {
        try { res.resume(); } catch {}
        return;
      }
      settled = true;
      cleanupTimers();
      markIpHealthy(chosenIp);
      resolve({ req, res, finalUrl: urlStr, usedIp: chosenIp });
    });

    req.on('socket', (socket) => {
      if (!socket) return;
      if (socket.connecting && !String(chosenIp || '').startsWith('127.')) {
        connectTimer = setTimeout(() => {
          markIpBad(chosenIp);
          const err = new Error(`Connect timed out${chosenIp ? ` (${chosenIp})` : ''}`);
          err.code = 'ETIMEDOUT';
          fail(req, err);
        }, connectTimeoutMs);
      }
      socket.once('connect', () => {
        if (connectTimer) {
          clearTimeout(connectTimer);
          connectTimer = null;
        }
      });
    });

    headerTimer = setTimeout(() => {
      if (chosenIp) markIpBad(chosenIp);
      const err = new Error(`Request timed out${chosenIp ? ` (${chosenIp})` : ''}`);
      err.code = 'ETIMEDOUT';
      fail(req, err);
    }, headerTimeoutMs);

    req.on('error', (err) => {
      if (chosenIp && (err?.code === 'ETIMEDOUT' || err?.code === 'ECONNRESET' || err?.code === 'ENETUNREACH')) {
        markIpBad(chosenIp);
      }
      fail(req, err);
    });
  });
}

function singleElectronNetRequest(electronNet, urlStr, headers, headerTimeoutMs) {
  return new Promise((resolve, reject) => {
    if (!electronNet || typeof electronNet.request !== 'function') {
      return reject(new Error('Electron net unavailable'));
    }

    let settled = false;
    let headerTimer = null;
    let req;

    try {
      req = electronNet.request({
        method: 'GET',
        url: urlStr,
        redirect: 'manual',
      });
    } catch (err) {
      return reject(err);
    }

    for (const [k, v] of Object.entries(headers || {})) {
      if (v !== undefined && v !== null) {
        try { req.setHeader(k, String(v)); } catch {}
      }
    }

    const cleanupTimer = () => {
      if (headerTimer) {
        clearTimeout(headerTimer);
        headerTimer = null;
      }
    };

    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanupTimer();
      try { req.abort(); } catch {}
      reject(err);
    };

    headerTimer = setTimeout(() => {
      const err = new Error('Browser network request timed out');
      err.code = 'ETIMEDOUT';
      fail(err);
    }, headerTimeoutMs);

    req.on('redirect', (statusCode, _method, redirectUrl, responseHeaders) => {
      if (settled) return;
      settled = true;
      cleanupTimer();
      try { req.abort(); } catch {}
      const fakeRes = new EventEmitter();
      fakeRes.statusCode = statusCode || 302;
      fakeRes.headers = { ...responseHeaders, location: redirectUrl || responseHeaders?.location };
      fakeRes.resume = () => {};
      fakeRes.destroy = () => {};
      fakeRes.pause = () => {};
      resolve({
        req: { destroy: () => { try { req.abort(); } catch {} } },
        res: fakeRes,
        finalUrl: urlStr,
        usedIp: 'electron-net',
      });
    });

    req.on('response', (response) => {
      if (settled) return;
      settled = true;
      cleanupTimer();

      const adapter = new EventEmitter();
      adapter.statusCode = response.statusCode || 0;
      adapter.headers = response.headers || {};
      adapter.pause = () => {
        if (typeof response.pause === 'function') response.pause();
      };
      adapter.resume = () => {
        if (typeof response.resume === 'function') response.resume();
      };
      adapter.destroy = () => {
        try { req.abort(); } catch {}
      };

      response.on('data', (chunk) => adapter.emit('data', chunk));
      response.on('end', () => adapter.emit('end'));
      response.on('error', (err) => adapter.emit('error', err));
      response.on('aborted', () => adapter.emit('error', new Error('Electron net response aborted')));

      resolve({
        req: { destroy: () => { try { req.abort(); } catch {} } },
        res: adapter,
        finalUrl: urlStr,
        usedIp: 'electron-net',
      });
    });

    req.on('error', (err) => fail(err));
    req.end();
  });
}

async function openHopWithFailover(targetUrl, reqHeaders, options = {}) {
  const {
    timeoutMs = 20000,
    connectTimeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
    electronNet = null,
    preferElectronNet = false,
  } = options;

  const parsed = new URL(targetUrl);
  const isLocal = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
  const ipCandidates = isLocal ? ['127.0.0.1'] : await resolveIPv4Candidates(parsed.hostname);

  const attempts = [];
  if (preferElectronNet && electronNet && !isLocal) {
    attempts.push(() => singleElectronNetRequest(electronNet, targetUrl, reqHeaders, timeoutMs));
  }
  for (const ip of ipCandidates) {
    attempts.push(() =>
      singleNodeHttpRequest(
        targetUrl,
        reqHeaders,
        ip,
        isLocal ? timeoutMs : Math.min(connectTimeoutMs, timeoutMs),
        timeoutMs
      )
    );
  }
  if (attempts.length === 0) {
    attempts.push(() =>
      singleNodeHttpRequest(targetUrl, reqHeaders, null, Math.min(connectTimeoutMs, timeoutMs), timeoutMs)
    );
  }
  if (!preferElectronNet && electronNet && !isLocal) {
    attempts.push(() => singleElectronNetRequest(electronNet, targetUrl, reqHeaders, timeoutMs));
  }

  let lastErr = null;
  for (const runAttempt of attempts) {
    try {
      return await runAttempt();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Failed to connect to update server');
}

async function requestFollowingRedirects(urlStr, headers = {}, maxRedirects = 8, timeoutMs = 20000, options = {}) {
  let redirectsLeft = maxRedirects;
  let currentUrl = urlStr;
  let prevHost = null;

  while (true) {
    const parsed = new URL(currentUrl);
    const reqHeaders = {
      'User-Agent': 'PrintGet-Shop-Manager-Updater',
      ...headers,
    };

    if (prevHost && prevHost !== parsed.hostname && reqHeaders.Authorization) {
      delete reqHeaders.Authorization;
    }
    prevHost = parsed.hostname;

    const { req, res, finalUrl, usedIp } = await openHopWithFailover(currentUrl, reqHeaders, {
      ...options,
      timeoutMs,
    });

    const status = res.statusCode || 0;
    const rawLocation = res.headers?.location;
    const locationStr = Array.isArray(rawLocation) ? rawLocation[0] : rawLocation;

    if (status >= 300 && status < 400 && locationStr && redirectsLeft > 0) {
      redirectsLeft--;
      if (typeof res.resume === 'function') res.resume();
      if (typeof res.destroy === 'function') res.destroy();
      currentUrl = new URL(locationStr, currentUrl).toString();
      continue;
    }

    return { req, res, finalUrl, usedIp };
  }
}

async function fetchTextUrl(urlStr, timeoutMs = 15000, options = {}) {
  const maxAttempts = options.attempts || 4;
  let lastErr = null;

  for (let i = 0; i < maxAttempts; i++) {
    try {
      const preferElectronNet = i === 1 && Boolean(options.electronNet);
      const { res } = await requestFollowingRedirects(
        urlStr,
        { 'Cache-Control': 'no-cache' },
        8,
        timeoutMs,
        { ...options, preferElectronNet }
      );
      if (res.statusCode < 200 || res.statusCode >= 300) {
        if (typeof res.resume === 'function') res.resume();
        throw new Error(`HTTP ${res.statusCode} fetching release metadata`);
      }
      return await new Promise((resolve, reject) => {
        const chunks = [];
        res.on('data', c => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        res.on('error', reject);
      });
    } catch (err) {
      lastErr = err;
      if (i + 1 < maxAttempts) {
        await new Promise(r => setTimeout(r, Math.min(4000, 1000 * (i + 1))));
      }
    }
  }
  throw lastErr || new Error('Failed to fetch update metadata');
}

function formatFriendlyUpdaterError(err) {
  const msg = String(err?.message || err || '');
  const upper = msg.toUpperCase();
  if (
    upper.includes('ETIMEDOUT') ||
    upper.includes('TIMED OUT') ||
    upper.includes('TIMEOUT') ||
    upper.includes('STALLED')
  ) {
    return 'Connection timed out — retrying automatically';
  }
  if (
    upper.includes('ENOTFOUND') ||
    upper.includes('EAI_AGAIN') ||
    upper.includes('ERR_NAME_NOT_RESOLVED') ||
    upper.includes('ERR_INTERNET_DISCONNECTED') ||
    upper.includes('ENETUNREACH')
  ) {
    return 'Waiting for internet — retrying automatically';
  }
  if (upper.includes('ECONNRESET') || upper.includes('INCOMPLETE TRANSFER')) {
    return 'Connection interrupted — resuming automatically';
  }
  return msg || 'Update paused — retrying automatically';
}

function createSmartSquirrelUpdater({
  app,
  autoUpdater,
  feedUrl,
  sendUpdateEvent,
  userDataPath,
  electronNet = null,
  stallTimeoutMs = DEFAULT_STALL_TIMEOUT_MS,
  connectTimeoutMs = DEFAULT_CONNECT_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  recoveryDelaysMs = RECOVERY_BACKOFF_MS,
}) {
  const stagingDir = path.join(userDataPath || app.getPath('userData'), 'pending-update');
  let activeRun = false;
  let updateDownloaded = false;
  let downloadedVersion = null;
  let localServer = null;
  let recoveryTimer = null;
  let consecutiveFailures = 0;
  let disposed = false;

  const clearRecoveryTimer = () => {
    if (recoveryTimer) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
  };

  const stopLocalServer = () => {
    if (localServer) {
      try { localServer.close(); } catch {}
      localServer = null;
    }
  };

  const cleanupOldFiles = (keepFilename = '') => {
    try {
      if (!fs.existsSync(stagingDir)) return;
      for (const name of fs.readdirSync(stagingDir)) {
        if (name === 'RELEASES' || name === keepFilename || name === `${keepFilename}.part`) continue;
        try { fs.unlinkSync(path.join(stagingDir, name)); } catch {}
      }
    } catch {}
  };

  const scheduleAutoRecovery = () => {
    if (disposed || updateDownloaded) return;
    clearRecoveryTimer();
    const idx = Math.min(Math.max(0, consecutiveFailures - 1), recoveryDelaysMs.length - 1);
    const delayMs = recoveryDelaysMs[idx] || 60000;
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      if (!disposed && !updateDownloaded && !activeRun) {
        checkForUpdates({ isAutoRecovery: true });
      }
    }, delayMs);
    if (typeof recoveryTimer.unref === 'function') {
      recoveryTimer.unref();
    }
  };

  const downloadFileWithResume = async (assetUrl, finalPath, expectedSize, version) => {
    const partPath = `${finalPath}.part`;
    let attempt = 0;

    while (attempt <= maxRetries) {
      let existingBytes = 0;
      try {
        if (fs.existsSync(partPath)) {
          existingBytes = fs.statSync(partPath).size;
          if (existingBytes > expectedSize && expectedSize > 0) {
            fs.unlinkSync(partPath);
            existingBytes = 0;
          }
        }
      } catch {
        existingBytes = 0;
      }

      if (existingBytes === expectedSize && expectedSize > 0) {
        fs.renameSync(partPath, finalPath);
        return;
      }

      // Immediately reflect any existing partial progress instead of showing a blank/fake third-bar
      const initialPct = expectedSize > 0 ? Math.min(99, Math.round((existingBytes / expectedSize) * 100)) : 0;
      sendUpdateEvent('progress', {
        version,
        percent: initialPct,
        downloadedBytes: existingBytes,
        totalBytes: expectedSize,
        speedBps: 0,
        retrying: attempt > 0,
      });

      try {
        await new Promise((resolve, reject) => {
          const reqHeaders = existingBytes > 0 ? { Range: `bytes=${existingBytes}-` } : {};
          const preferElectronNet = attempt >= 3 && attempt % 3 === 0 && Boolean(electronNet);
          let settled = false;
          let activeReq = null;
          let activeRes = null;
          let writeStream = null;
          let stallTimer = null;

          const finish = (err) => {
            if (settled) return;
            settled = true;
            if (stallTimer) clearInterval(stallTimer);
            try { if (writeStream && !writeStream.destroyed) writeStream.end(); } catch {}
            if (err) {
              try { if (activeRes) activeRes.destroy(); } catch {}
              try { if (activeReq) activeReq.destroy(); } catch {}
              reject(err);
            } else {
              resolve();
            }
          };

          requestFollowingRedirects(assetUrl, reqHeaders, 8, stallTimeoutMs, {
            connectTimeoutMs,
            electronNet,
            preferElectronNet,
          }).then(({ req, res }) => {
            activeReq = req;
            activeRes = res;
            const status = res.statusCode || 0;

            if (status === 416) {
              if (typeof res.resume === 'function') res.resume();
              try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
              return finish(new Error('Range restart required'));
            }

            if (status !== 200 && status !== 206) {
              if (typeof res.resume === 'function') res.resume();
              return finish(new Error(`Download returned HTTP ${status}`));
            }

            const isResume = status === 206 && existingBytes > 0;
            let bytesWritten = isResume ? existingBytes : 0;
            const contentLength = parseInt(res.headers['content-length'] || '0', 10) || 0;
            const totalBytes = expectedSize > 0
              ? expectedSize
              : (isResume ? existingBytes + contentLength : contentLength);

            writeStream = fs.createWriteStream(partPath, { flags: isResume ? 'a' : 'w' });
            writeStream.on('error', (err) => finish(err));

            let lastChunkAt = Date.now();
            let lastEmitAt = 0;
            let speedWindowBytes = 0;
            let speedWindowStart = Date.now();
            let currentSpeedBps = 0;

            const emitProgress = (retrying = false) => {
              const pct = totalBytes > 0 ? Math.min(99, Math.round((bytesWritten / totalBytes) * 100)) : 0;
              sendUpdateEvent('progress', {
                version,
                percent: pct,
                downloadedBytes: bytesWritten,
                totalBytes,
                speedBps: currentSpeedBps,
                retrying,
              });
            };

            emitProgress(false);

            const pollMs = Math.min(3000, Math.max(150, Math.floor(stallTimeoutMs / 3)));
            stallTimer = setInterval(() => {
              if (Date.now() - lastChunkAt >= stallTimeoutMs) {
                emitProgress(true);
                finish(new Error('Download stalled (retrying from last byte)'));
              }
            }, pollMs);

            res.on('data', (chunk) => {
              lastChunkAt = Date.now();
              bytesWritten += chunk.length;
              speedWindowBytes += chunk.length;

              const now = Date.now();
              const windowElapsedMs = now - speedWindowStart;
              if (windowElapsedMs >= 1000) {
                currentSpeedBps = Math.round((speedWindowBytes * 1000) / windowElapsedMs);
                speedWindowBytes = 0;
                speedWindowStart = now;
              }

              if (!writeStream.write(chunk)) {
                if (typeof res.pause === 'function') res.pause();
                writeStream.once('drain', () => {
                  if (!settled && !res.destroyed && typeof res.resume === 'function') res.resume();
                });
              }

              if (now - lastEmitAt >= 250) {
                lastEmitAt = now;
                emitProgress(false);
              }
            });

            res.on('end', () => {
              if (expectedSize > 0 && bytesWritten < expectedSize) {
                return finish(new Error(`Incomplete transfer (${bytesWritten}/${expectedSize} bytes)`));
              }
              writeStream.end(() => {
                sendUpdateEvent('progress', {
                  version,
                  percent: 100,
                  downloadedBytes: bytesWritten,
                  totalBytes: totalBytes || bytesWritten,
                  speedBps: currentSpeedBps,
                  retrying: false,
                });
                finish(null);
              });
            });

            res.on('error', (err) => finish(err));
          }).catch(finish);
        });

        fs.renameSync(partPath, finalPath);
        return;
      } catch (err) {
        attempt++;
        if (attempt > maxRetries) {
          throw err;
        }
        sendUpdateEvent('progress', {
          version,
          percent: expectedSize > 0 && fs.existsSync(partPath)
            ? Math.min(99, Math.round((fs.statSync(partPath).size / expectedSize) * 100))
            : 0,
          downloadedBytes: fs.existsSync(partPath) ? fs.statSync(partPath).size : 0,
          totalBytes: expectedSize,
          speedBps: 0,
          retrying: true,
        });
        await new Promise(r => setTimeout(r, Math.min(6000, 1000 * attempt)));
      }
    }
  };

  const serveLocalAndStageWithSquirrel = (meta) => {
    return new Promise((resolve, reject) => {
      stopLocalServer();

      const releasesContent = `${meta.sha1} ${meta.filename} ${meta.size}\n`;
      const packagePath = path.join(stagingDir, meta.filename);
      fs.writeFileSync(path.join(stagingDir, 'RELEASES'), releasesContent, 'utf8');

      localServer = http.createServer((req, res) => {
        const reqPath = String(req.url || '/').split('?')[0];
        if (reqPath === '/RELEASES') {
          res.writeHead(200, {
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Length': Buffer.byteLength(releasesContent),
          });
          res.end(releasesContent);
          return;
        }

        if (reqPath === `/${meta.filename}` && fs.existsSync(packagePath)) {
          const stat = fs.statSync(packagePath);
          const range = req.headers.range;
          if (range) {
            const match = String(range).match(/bytes=(\d+)-(\d*)/);
            if (match) {
              const start = parseInt(match[1], 10);
              const end = match[2] ? parseInt(match[2], 10) : stat.size - 1;
              res.writeHead(206, {
                'Content-Range': `bytes ${start}-${end}/${stat.size}`,
                'Accept-Ranges': 'bytes',
                'Content-Length': end - start + 1,
                'Content-Type': 'application/octet-stream',
              });
              fs.createReadStream(packagePath, { start, end }).pipe(res);
              return;
            }
          }
          res.writeHead(200, {
            'Content-Length': stat.size,
            'Accept-Ranges': 'bytes',
            'Content-Type': 'application/octet-stream',
          });
          fs.createReadStream(packagePath).pipe(res);
          return;
        }

        res.writeHead(404);
        res.end('Not found');
      });

      localServer.listen(0, '127.0.0.1', () => {
        const addr = localServer.address();
        const localUrl = `http://127.0.0.1:${addr.port}`;
        let done = false;
        let safetyTimer = null;

        const cleanupListeners = () => {
          autoUpdater.removeListener('update-downloaded', onDownloaded);
          autoUpdater.removeListener('update-not-available', onNotAvailable);
          autoUpdater.removeListener('error', onError);
          if (safetyTimer) clearTimeout(safetyTimer);
          stopLocalServer();
        };

        const onDownloaded = (_event, _notes, releaseName) => {
          if (done) return;
          done = true;
          cleanupListeners();
          updateDownloaded = true;
          downloadedVersion = releaseName || meta.version;
          resolve(downloadedVersion);
        };

        const onNotAvailable = () => {
          if (done) return;
          done = true;
          cleanupListeners();
          reject(new Error('Local Squirrel staging reported no update'));
        };

        const onError = (err) => {
          if (done) return;
          done = true;
          cleanupListeners();
          reject(err);
        };

        autoUpdater.once('update-downloaded', onDownloaded);
        autoUpdater.once('update-not-available', onNotAvailable);
        autoUpdater.once('error', onError);

        safetyTimer = setTimeout(() => {
          if (done) return;
          done = true;
          cleanupListeners();
          reject(new Error('Installer preparation timed out'));
        }, 180000);

        try {
          autoUpdater.setFeedURL({ url: localUrl });
          autoUpdater.checkForUpdates();
        } catch (err) {
          onError(err);
        }
      });

      localServer.on('error', (err) => {
        stopLocalServer();
        reject(err);
      });
    });
  };

  async function checkForUpdates(opts = {}) {
    if (updateDownloaded) {
      clearRecoveryTimer();
      sendUpdateEvent('downloaded', { version: downloadedVersion || app.getVersion() });
      return { success: true, alreadyDownloaded: true };
    }
    if (activeRun) {
      return { success: true, inProgress: true };
    }

    clearRecoveryTimer();
    activeRun = true;
    let targetVersion = null;
    try {
      sendUpdateEvent('checking', {});
      const releasesUrl = `${feedUrl.replace(/\/+$/, '')}/RELEASES`;
      const releasesText = await fetchTextUrl(releasesUrl, 15000, {
        connectTimeoutMs,
        electronNet,
        attempts: 4,
      });
      const latest = parseSquirrelReleasesText(releasesText);

      if (!latest) {
        consecutiveFailures = 0;
        sendUpdateEvent('not-available', { version: app.getVersion() });
        return { success: true, upToDate: true };
      }

      const currentVersion = app.getVersion();
      if (compareSemver(latest.version, currentVersion) <= 0) {
        consecutiveFailures = 0;
        sendUpdateEvent('not-available', { version: currentVersion });
        return { success: true, upToDate: true };
      }

      targetVersion = latest.version;
      if (!fs.existsSync(stagingDir)) {
        fs.mkdirSync(stagingDir, { recursive: true });
      }
      cleanupOldFiles(latest.filename);

      const finalPackagePath = path.join(stagingDir, latest.filename);
      const partPath = `${finalPackagePath}.part`;
      let initialPct = 0;
      try {
        if (fs.existsSync(finalPackagePath) && fs.statSync(finalPackagePath).size === latest.size) {
          initialPct = 100;
        } else if (fs.existsSync(partPath) && latest.size > 0) {
          const partSize = fs.statSync(partPath).size;
          if (partSize <= latest.size) {
            initialPct = Math.min(99, Math.round((partSize / latest.size) * 100));
          }
        }
      } catch {}

      sendUpdateEvent('available', {
        version: latest.version,
        totalBytes: latest.size,
        percent: initialPct,
      });

      let hasValidCache = false;
      if (fs.existsSync(finalPackagePath)) {
        try {
          const stat = fs.statSync(finalPackagePath);
          if (stat.size === latest.size) {
            const actualSha1 = await computeFileSha1(finalPackagePath);
            if (actualSha1 === latest.sha1) {
              hasValidCache = true;
            } else {
              fs.unlinkSync(finalPackagePath);
            }
          } else {
            fs.unlinkSync(finalPackagePath);
          }
        } catch {
          hasValidCache = false;
        }
      }

      if (!hasValidCache) {
        const assetUrl = `${feedUrl.replace(/\/+$/, '')}/${latest.filename}`;
        await downloadFileWithResume(assetUrl, finalPackagePath, latest.size, latest.version);

        sendUpdateEvent('staging', { version: latest.version });
        const actualSha1 = await computeFileSha1(finalPackagePath);
        if (actualSha1 !== latest.sha1) {
          try { fs.unlinkSync(finalPackagePath); } catch {}
          throw new Error('Downloaded update checksum mismatch. Please retry.');
        }
      } else {
        sendUpdateEvent('staging', { version: latest.version });
      }

      const readyVersion = await serveLocalAndStageWithSquirrel(latest);
      consecutiveFailures = 0;
      clearRecoveryTimer();
      sendUpdateEvent('downloaded', { version: readyVersion });
      return { success: true, downloaded: true, version: readyVersion };
    } catch (err) {
      consecutiveFailures++;
      const rawMsg = err?.message || 'Update download failed';
      const friendlyMsg = formatFriendlyUpdaterError(rawMsg);
      console.error('❌ Smart auto-updater error:', rawMsg);
      scheduleAutoRecovery();
      sendUpdateEvent('error', {
        message: friendlyMsg,
        rawMessage: rawMsg,
        version: targetVersion || undefined,
        isAutoRecovery: Boolean(opts.isAutoRecovery),
        attempt: consecutiveFailures,
      });
      return { success: false, error: friendlyMsg };
    } finally {
      activeRun = false;
      stopLocalServer();
    }
  }

  function onNetworkOnline() {
    if (disposed || updateDownloaded) return;
    consecutiveFailures = 0;
    clearRecoveryTimer();
    if (!activeRun) {
      const t = setTimeout(() => {
        if (!disposed && !updateDownloaded && !activeRun) {
          checkForUpdates({ isAutoRecovery: true });
        }
      }, 2500);
      if (typeof t.unref === 'function') t.unref();
    }
  }

  return {
    checkForUpdates,
    onNetworkOnline,
    isDownloaded: () => updateDownloaded,
    dispose: () => {
      disposed = true;
      clearRecoveryTimer();
      stopLocalServer();
    },
  };
}

module.exports = {
  compareSemver,
  parseSquirrelReleasesText,
  computeFileSha1,
  resolveIPv4Candidates,
  createSmartSquirrelUpdater,
};
