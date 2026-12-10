"use strict";

const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULT_STALL_TIMEOUT_MS = 15000;
const DEFAULT_MAX_RETRIES = 8;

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
    // Only consider full Squirrel packages (-full.nupkg or any non-delta .nupkg)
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

function requestFollowingRedirects(urlStr, headers = {}, maxRedirects = 8, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    let redirectsLeft = maxRedirects;

    const doReq = (targetUrl) => {
      let parsed;
      try {
        parsed = new URL(targetUrl);
      } catch (err) {
        return reject(err);
      }

      const lib = parsed.protocol === 'https:' ? https : http;
      const reqHeaders = {
        'User-Agent': 'PrintGet-Shop-Manager-Updater',
        ...headers,
      };
      // Do not send Range to a different CDN host? Wait: GitHub redirects preserve Range cleanly on S3/CDN too.
      const req = lib.get(targetUrl, { headers: reqHeaders }, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && res.headers.location && redirectsLeft > 0) {
          redirectsLeft--;
          res.resume();
          const nextUrl = new URL(res.headers.location, targetUrl).toString();
          return doReq(nextUrl);
        }
        resolve({ req, res, finalUrl: targetUrl });
      });

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error('Request timed out'));
      });
      req.on('error', reject);
    };

    doReq(urlStr);
  });
}

async function fetchTextUrl(urlStr, timeoutMs = 15000) {
  const { res } = await requestFollowingRedirects(urlStr, { 'Cache-Control': 'no-cache' }, 8, timeoutMs);
  if (res.statusCode < 200 || res.statusCode >= 300) {
    res.resume();
    throw new Error(`HTTP ${res.statusCode} fetching release metadata`);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    res.on('data', c => chunks.push(c));
    res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    res.on('error', reject);
  });
}

function createSmartSquirrelUpdater({
  app,
  autoUpdater,
  feedUrl,
  sendUpdateEvent,
  userDataPath,
  stallTimeoutMs = DEFAULT_STALL_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
}) {
  const stagingDir = path.join(userDataPath || app.getPath('userData'), 'pending-update');
  let activeRun = false;
  let updateDownloaded = false;
  let downloadedVersion = null;
  let localServer = null;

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

  const downloadFileWithResume = async (assetUrl, finalPath, expectedSize, version) => {
    const partPath = `${finalPath}.part`;
    let attempt = 0;

    while (attempt <= maxRetries) {
      let existingBytes = 0;
      try {
        if (fs.existsSync(partPath)) {
          existingBytes = fs.statSync(partPath).size;
          if (existingBytes > expectedSize) {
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

      try {
        await new Promise((resolve, reject) => {
          const reqHeaders = existingBytes > 0 ? { Range: `bytes=${existingBytes}-` } : {};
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

          requestFollowingRedirects(assetUrl, reqHeaders, 8, stallTimeoutMs).then(({ req, res }) => {
            activeReq = req;
            activeRes = res;
            const status = res.statusCode || 0;

            if (status === 416) {
              res.resume();
              try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
              return finish(new Error('Range restart required'));
            }

            if (status !== 200 && status !== 206) {
              res.resume();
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
                res.pause();
                writeStream.once('drain', () => {
                  if (!settled && !res.destroyed) res.resume();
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

        // Completed cleanly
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
        await new Promise(r => setTimeout(r, Math.min(4000, 1200 * attempt)));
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
        }, 90000);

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

  async function checkForUpdates() {
    if (updateDownloaded) {
      sendUpdateEvent('downloaded', { version: downloadedVersion || app.getVersion() });
      return { success: true, alreadyDownloaded: true };
    }
    if (activeRun) {
      return { success: true, inProgress: true };
    }

    activeRun = true;
    try {
      sendUpdateEvent('checking', {});
      const releasesUrl = `${feedUrl.replace(/\/+$/, '')}/RELEASES`;
      const releasesText = await fetchTextUrl(releasesUrl, 15000);
      const latest = parseSquirrelReleasesText(releasesText);

      if (!latest) {
        sendUpdateEvent('not-available', { version: app.getVersion() });
        return { success: true, upToDate: true };
      }

      const currentVersion = app.getVersion();
      if (compareSemver(latest.version, currentVersion) <= 0) {
        sendUpdateEvent('not-available', { version: currentVersion });
        return { success: true, upToDate: true };
      }

      if (!fs.existsSync(stagingDir)) {
        fs.mkdirSync(stagingDir, { recursive: true });
      }
      cleanupOldFiles(latest.filename);

      const finalPackagePath = path.join(stagingDir, latest.filename);
      sendUpdateEvent('available', { version: latest.version, totalBytes: latest.size });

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
      sendUpdateEvent('downloaded', { version: readyVersion });
      return { success: true, downloaded: true, version: readyVersion };
    } catch (err) {
      const msg = err?.message || 'Update download failed';
      console.error('❌ Smart auto-updater error:', msg);
      sendUpdateEvent('error', { message: msg });
      return { success: false, error: msg };
    } finally {
      activeRun = false;
      stopLocalServer();
    }
  }

  return {
    checkForUpdates,
    isDownloaded: () => updateDownloaded,
    dispose: stopLocalServer,
  };
}

module.exports = {
  compareSemver,
  parseSquirrelReleasesText,
  computeFileSha1,
  createSmartSquirrelUpdater,
};
