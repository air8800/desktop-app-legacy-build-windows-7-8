"use strict";

if (require('electron-squirrel-startup')) return require('electron').app.quit();

const { app, BrowserWindow, ipcMain, dialog, Menu, shell, protocol, session, autoUpdater, net, powerMonitor, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const fetch = require('node-fetch');
const isDev = require('electron-is-dev');
const {
  APP_NAME,
  APP_ID,
  OAUTH_PROTOCOL,
  isProduction,
  getRendererIndexPath,
  getPreloadPath,
  getWindowIconPath,
} = require('./appConfig');
const {
  suppressConsoleInProduction,
  applyAppHardening,
  hardenBrowserWindow,
} = require('./security');

suppressConsoleInProduction();
applyAppHardening();

// ── Global error safety net ───────────────────────────────────────────────────
// Without this, any uncaught exception (e.g. pino writing to a closed stdout
// file descriptor in a packaged Electron app) would crash the entire process
// and show Electron's "A JavaScript error occurred in the main process" dialog.
process.on('uncaughtException', (err) => {
  // Log to a file we can inspect; never re-throw or call process.exit
  try {
    const fs = require('fs');
    const path = require('path');
    const logPath = path.join(require('electron').app.getPath('userData'), 'main-errors.log');
    const line = `[${new Date().toISOString()}] uncaughtException: ${err && err.stack ? err.stack : err}\n`;
    fs.appendFileSync(logPath, line, 'utf8');
  } catch (_) { /* if even file write fails, swallow silently */ }
});
process.on('unhandledRejection', (reason) => {
  try {
    const fs = require('fs');
    const path = require('path');
    const logPath = path.join(require('electron').app.getPath('userData'), 'main-errors.log');
    const line = `[${new Date().toISOString()}] unhandledRejection: ${reason && reason.stack ? reason.stack : reason}\n`;
    fs.appendFileSync(logPath, line, 'utf8');
  } catch (_) { /* swallow */ }
});
// ─────────────────────────────────────────────────────────────────────────────

if (!isDev) {
  console.log(`🚀 Starting ${APP_NAME}...`);
}
const Store = require('electron-store');
const { exec } = require('child_process');
const util = require('util');
const os = require('os');

// CRITICAL: Register custom protocol scheme BEFORE app is ready
// CRITICAL: Register custom protocol scheme BEFORE app is ready
// This is required for the local-pdf:// protocol to work

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'local-pdf',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      bypassCSP: true,
      corsEnabled: true,
      stream: true
    }
  },
  {
    scheme: 'printget',
    privileges: {
      standard: true,
      secure: true,
    }
  }
]);
console.log('✅ [PROTOCOL] local-pdf scheme registered as privileged');


console.log('📦 Loading print modules...');

let paperSizeConfig, directPrint, nativePrintEngine;
let isSupportedPaperSize, getAvailablePaperSizes;

try {
  paperSizeConfig = require('./paperSizeConfig');
  isSupportedPaperSize = paperSizeConfig.isSupportedPaperSize;
  getAvailablePaperSizes = paperSizeConfig.getAvailablePaperSizes;
  console.log('✅ paperSizeConfig loaded');
} catch (e) { console.error('❌ paperSizeConfig failed:', e.message); }

try { directPrint = require('./directPrint'); console.log('✅ directPrint loaded'); }
catch (e) { console.error('❌ directPrint failed:', e.message); }

try { nativePrintEngine = require('./nativePrintEngine'); console.log('✅ nativePrintEngine loaded'); }
catch (e) { console.error('❌ nativePrintEngine failed:', e.message); }

let recipeProcessor;
try { recipeProcessor = require('./recipeProcessor'); console.log('✅ recipeProcessor loaded'); }
catch (e) { console.error('❌ recipeProcessor failed:', e.message); }

let pdfWorkerClient;
try { pdfWorkerClient = require('./pdfWorkerClient'); console.log('✅ pdfWorkerClient loaded'); }
catch (e) { console.error('❌ pdfWorkerClient failed:', e.message); }

let downloadManager;
try { downloadManager = require('./downloadManager'); console.log('✅ downloadManager loaded'); }
catch (e) { console.error('❌ downloadManager failed:', e.message); }

const WhatsAppBot = require('./whatsappBot');
let whatsappBot = null;

console.log('📦 All modules loaded, initializing app...');

const execPromise = util.promisify(exec);

let pendingOAuthUrl = null;

app.setName(APP_NAME);
if (process.platform === 'win32') {
  app.setAppUserModelId(APP_ID);
}

function getProtocolUrlFromArgv(argv) {
  return argv.find((arg) => typeof arg === 'string' && arg.startsWith(`${OAUTH_PROTOCOL}://`));
}

let oauthFocusTimer = null;
let lastOAuthDeliveryKey = '';
let lastOAuthDeliveryAt = 0;

function oauthDeliveryKey(url) {
  if (!url || typeof url !== 'string') return '';
  const hash = url.includes('#') ? url.split('#')[1] : '';
  const token = hash.match(/access_token=([^&]+)/);
  return token ? token[1].slice(0, 48) : hash.slice(0, 48);
}

function bringMainWindowForwardSmoothly() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}

function scheduleSmoothOAuthFocus() {
  if (oauthFocusTimer) clearTimeout(oauthFocusTimer);
  oauthFocusTimer = setTimeout(() => {
    oauthFocusTimer = null;
    bringMainWindowForwardSmoothly();
  }, 600);
}

function deliverOAuthUrl(url) {
  const key = oauthDeliveryKey(url);
  const now = Date.now();
  if (key && key === lastOAuthDeliveryKey && now - lastOAuthDeliveryAt < 8000) {
    return;
  }
  if (key) {
    lastOAuthDeliveryKey = key;
    lastOAuthDeliveryAt = now;
  }

  console.log('🔐 OAuth callback received');
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('oauth-callback', url);
    scheduleSmoothOAuthFocus();
  } else {
    pendingOAuthUrl = url;
  }
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const url = getProtocolUrlFromArgv(commandLine);
    if (url) {
      deliverOAuthUrl(url);
      return;
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

if (process.defaultApp) {
  if (process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(OAUTH_PROTOCOL, process.execPath, [path.resolve(process.argv[1])]);
  }
} else {
  app.setAsDefaultProtocolClient(OAUTH_PROTOCOL);
}

app.on('open-url', (event, url) => {
  event.preventDefault();
  if (url.startsWith(`${OAUTH_PROTOCOL}://`)) deliverOAuthUrl(url);
});

const { startOAuthCallbackServer, stopOAuthCallbackServer } = require('./oauthCallbackServer');
const { openOAuthSignInWindow, closeOAuthWindow } = require('./oauthWindow');

// Initialize the store for persistent data
const store = new Store();

// WhatsApp IPC Handler
ipcMain.handle('send-whatsapp-message', async (_event, senderJid, message) => {
  try {
    if (!senderJid) {
      return { success: false, error: 'Missing recipient' };
    }
    let targetJid = String(senderJid).trim();
    if (!targetJid.includes('@')) {
      const digits = targetJid.replace(/[^0-9]/g, '');
      if (!digits) return { success: false, error: 'Invalid phone number' };
      targetJid = `${digits}@s.whatsapp.net`;
    }
    if (targetJid.endsWith('@g.us') || targetJid === 'status@broadcast') {
      return { success: false, error: 'Refusing to send to group or broadcast chat' };
    }
    if (whatsappBot && whatsappBot.sock) {
      await whatsappBot.sendMessageWithTyping(targetJid, { text: message }, 800);
      return { success: true };
    }
    return { success: false, error: 'WhatsApp bot not connected' };
  } catch (error) {
    console.error('Error sending WhatsApp message:', error);
    return { success: false, error: error.message };
  }
});

let pendingShopConfig = null;
ipcMain.handle('whatsapp-set-shop-config', async (_event, config) => {
  if (whatsappBot) {
    await whatsappBot.setShopConfig(config);
    return { success: true };
  } else {
    pendingShopConfig = config;
    return { success: true };
  }
});


// Called by Dashboard as soon as upsertPrintJob returns the shop_order_number
ipcMain.handle('wa-set-job-order-number', async (_event, jobId, orderNumber) => {
  if (whatsappBot) {
    if (!whatsappBot.jobOrderNumbers) whatsappBot.jobOrderNumbers = new Map();
    whatsappBot.jobOrderNumbers.set(jobId, String(orderNumber));
    console.log(`[WA-IPC] Stored order number for job ${jobId}: ${orderNumber}`);
    return { success: true };
  }
  return { success: false };
});

// Auth session IPC handlers
ipcMain.handle('auth-get-session', async () => {
  try {
    const session = store.get('auth-session');
    return { success: true, session: session || null };
  } catch (error) {
    return { success: false, error: error.message, session: null };
  }
});

ipcMain.handle('auth-set-session', async (_event, session) => {
  try {
    store.set('auth-session', session);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('auth-clear-session', async () => {
  try {
    store.delete('auth-session');
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('open-external-url', async (_event, url) => {
  try {
    await shell.openExternal(url);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

const PARTNER_API_BASE = process.env.PRINTGET_API_URL || 'https://printget.in';

ipcMain.handle('partner-api-fetch', async (_event, { path, method = 'POST', body, headers = {} }) => {
  try {
    const res = await fetch(`${PARTNER_API_BASE}${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body != null ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, data: null, error: error.message };
  }
});

ipcMain.handle('prepare-oauth-redirect', async () => {
  try {
    const redirectUrl = await startOAuthCallbackServer((url) => {
      deliverOAuthUrl(url);
    });
    return { success: true, redirectUrl };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('stop-oauth-redirect', async () => {
  stopOAuthCallbackServer();
  closeOAuthWindow();
  return { success: true };
});

// WhatsApp Bot IPC handlers
ipcMain.handle('whatsapp-connect', async () => {
  if (whatsappBot) {
      await whatsappBot.connect();
  }
  return { success: true };
});

ipcMain.handle('whatsapp-disconnect', async () => {
  if (whatsappBot) {
      await whatsappBot.disconnect();
  }
  return { success: true };
});

ipcMain.handle('whatsapp-pause', async (_event, paused) => {
  if (whatsappBot) {
      return whatsappBot.setPaused(Boolean(paused));
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-request-pairing-code', async (_event, phoneNumber, customCode) => {
  if (!whatsappBot) return { success: false, error: 'Bot not initialized' };
  try {
    return await whatsappBot.requestPhonePairingCode(phoneNumber, customCode);
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('whatsapp-reset-qr', async () => {
  if (whatsappBot) {
      return await whatsappBot.resetAndGenerateQR();
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-logout-account', async () => {
  if (whatsappBot && typeof whatsappBot.suspendForLogout === 'function') {
      return whatsappBot.suspendForLogout();
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-status', async () => {
  if (whatsappBot) {
      return { success: true, status: whatsappBot.getStatus() };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-ensure-connected', async () => {
  if (whatsappBot && typeof whatsappBot.ensureConnected === 'function') {
      return { success: true, ...whatsappBot.ensureConnected(), status: whatsappBot.getStatus() };
  }
  return { success: false, started: false };
});

ipcMain.handle('whatsapp-get-jobs', async () => {
  if (whatsappBot) {
      whatsappBot._syncPaidStatusesFromSupabase?.().catch(() => {});
      return { success: true, jobs: whatsappBot.getJobs() };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-clear-jobs', async () => {
  if (whatsappBot) {
      whatsappBot.clearJobs();
      return { success: true };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-remove-job', async (_event, jobId, options) => {
  if (jobId) {
    activeSessionPrintJobIds.delete(jobId);
  }
  if (whatsappBot && jobId) {
      const opts = options || {};
      return whatsappBot.removeJob(jobId, {
          ...opts,
          onlyIfPrinted: !opts.cancelOnly
      });
  }
  return { success: false, error: 'Bot not initialized or missing jobId' };
});

ipcMain.handle('whatsapp-sync-paid-jobs', async (_event, paidJobs) => {
  if (whatsappBot) {
      const updated = whatsappBot.applyPaidJobUpdates(paidJobs || []);
      return { success: true, updated };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-get-connect-history', async (_event, loginId) => {
  if (whatsappBot) {
      return { success: true, ...whatsappBot.getConnectHistoryState(loginId || null) };
  }
  return { success: false, entries: [], deletedPhones: {}, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-delete-connect-history', async (_event, entryId, loginId) => {
  if (whatsappBot && entryId) {
      return { success: true, ...whatsappBot.deleteConnectHistoryEntry(entryId, loginId || null) };
  }
  return { success: false, error: 'Bot not initialized or missing entryId' };
});

ipcMain.handle('whatsapp-clear-connect-history', async (_event, loginId) => {
  if (whatsappBot) {
      return { success: true, ...whatsappBot.clearConnectHistory(loginId || null) };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-merge-connect-history', async (_event, remoteState, loginId) => {
  if (whatsappBot) {
      return { success: true, ...whatsappBot.mergeRemoteConnectHistory(remoteState, loginId || null) };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-get-shared-files-history', async (_event, loginId) => {
  if (whatsappBot) {
      return { success: true, ...whatsappBot.getSharedFilesHistoryState(loginId || null) };
  }
  return { success: false, entries: [], deletedIds: {}, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-delete-shared-file-history', async (_event, entryId, loginId) => {
  if (whatsappBot && entryId) {
      return whatsappBot.deleteSharedFileHistoryEntry(entryId, loginId || null);
  }
  return { success: false, error: 'Bot not initialized or missing entryId' };
});

ipcMain.handle('whatsapp-clear-printed-shared-history', async (_event, loginId) => {
  if (whatsappBot) {
      return whatsappBot.clearPrintedSharedFilesHistory(loginId || null);
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('whatsapp-merge-shared-files-history', async (_event, remoteState, loginId) => {
  if (whatsappBot) {
      return { success: true, ...whatsappBot.mergeRemoteSharedFilesHistory(remoteState, loginId || null) };
  }
  return { success: false, error: 'Bot not initialized' };
});

ipcMain.handle('read-local-file', async (event, filePath) => {
  try {
    const fs = require('fs');
    if (!fs.existsSync(filePath)) {
      return { success: false, error: 'File not found' };
    }
    const buffer = fs.readFileSync(filePath);
    // Convert to base64 so it can be easily transported over IPC
    return { success: true, data: buffer.toString('base64') };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('open-oauth-sign-in', async (_event, startUrl) => {
  try {
    if (!startUrl || typeof startUrl !== 'string') {
      return { success: false, error: 'Missing sign-in URL' };
    }
    await startOAuthCallbackServer((url) => deliverOAuthUrl(url));
    openOAuthSignInWindow(mainWindow, startUrl, (url) => deliverOAuthUrl(url));
    return { success: true };
  } catch (error) {
    closeOAuthWindow();
    stopOAuthCallbackServer();
    return { success: false, error: error.message };
  }
});

let mainWindow;
let allowQuit = false;
let mapsPopupWindow = null;
let smartUpdater = null;

function isGoogleMapsUrl(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase();
    return (
      host.includes('google.') &&
      (u.pathname.includes('/maps') || host.startsWith('maps.'))
    );
  } catch {
    const lower = String(url).toLowerCase();
    return lower.includes('google.com/maps') || lower.includes('maps.google');
  }
}

function trackMapsPopupWindow(win) {
  mapsPopupWindow = win;
  win.on('closed', () => {
    if (mapsPopupWindow === win) mapsPopupWindow = null;
  });
}

function configurePopupWindowHandlers(parentWindow) {
  parentWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isGoogleMapsUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 1100,
          height: 800,
          autoHideMenuBar: false,
          webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            devTools: !isProduction,
          },
        },
      };
    }
    return { action: 'allow' };
  });

  parentWindow.webContents.on('did-create-window', (childWindow) => {
    trackMapsPopupWindow(childWindow);
    configurePopupWindowHandlers(childWindow);
  });
}

function createWindow() {
  const iconPath = getWindowIconPath();
  const windowOptions = {
    width: 1200,
    height: 800,
    minWidth: 800,
    minHeight: 600,
    title: APP_NAME,
    show: false,
    backgroundColor: '#0f172a',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      preload: getPreloadPath(),
      devTools: !isProduction,
      webSecurity: true,
      allowRunningInsecureContent: false,
      enableBlinkFeatures: '',
    },
    autoHideMenuBar: true,
  };

  if (fs.existsSync(iconPath)) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);

  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(isDev ? [{ role: 'viewMenu' }] : []),
      { role: 'editMenu' },
    ])
  );

  const startUrl = isDev
    ? 'http://localhost:5173'
    : `file://${getRendererIndexPath()}`;

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.loadURL(startUrl);
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
      console.log('[RENDERER]', message);
  });

  configurePopupWindowHandlers(mainWindow);
  hardenBrowserWindow(mainWindow, {
    appOrigin: isDev ? 'http://localhost:5173' : 'file://',
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (pendingOAuthUrl) {
      mainWindow.webContents.send('oauth-callback', pendingOAuthUrl);
      pendingOAuthUrl = null;
    }
  });

  if (isDev) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.on('close', (event) => {
    if (!allowQuit) {
      event.preventDefault();
      mainWindow.webContents.send('app-close-requested');
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Set main window for download manager
  if (downloadManager) {
    downloadManager.setMainWindow(mainWindow);
  }
}

let stayAwakeBlockerId = null;
function keepAppAwake() {
  if (stayAwakeBlockerId != null && powerSaveBlocker.isStarted(stayAwakeBlockerId)) return;
  stayAwakeBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  console.log(`[WA] App suspension blocked (${stayAwakeBlockerId})`);
}

app.whenReady().then(() => {
  keepAppAwake();
  const clipboardPermissions = new Set([
    'clipboard-read',
    'clipboard-write',
    'clipboard-sanitized-write',
  ]);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    if (clipboardPermissions.has(permission)) return true;
    return permission === 'geolocation' || permission === 'notifications';
  });

  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (clipboardPermissions.has(permission)) {
      callback(true);
      return;
    }
    if (permission === 'geolocation' || permission === 'notifications') {
      callback(true);
      return;
    }
    try {
      if (details.requestingUrl && new URL(details.requestingUrl).hostname.includes('google.')) {
        callback(true);
        return;
      }
    } catch {
      /* ignore */
    }
    callback(false);
  });

  // Register custom protocol to stream local PDF files directly (supports byte-range requests for large PDFs)
  protocol.registerStreamProtocol('local-pdf', (request, callback) => {
    try {
      const url = new URL(request.url);
      let filePath = url.searchParams.get('path');

      // Fallback to pathname if query param is missing (legacy support)
      if (!filePath) {
        filePath = decodeURIComponent(url.pathname);
        if (process.platform === 'win32' && filePath.startsWith('/')) {
          filePath = filePath.substring(1);
        }
      }

      // Check if file exists
      if (!filePath || !fs.existsSync(filePath)) {
        console.error('❌ [PROTOCOL] File not found:', filePath);
        return callback({ statusCode: 404, data: require('stream').Readable.from([]) });
      }

      const stat = fs.statSync(filePath);
      const totalSize = stat.size;
      const rangeHeader = request.headers?.Range || request.headers?.range;

      if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? Math.min(parseInt(parts[1], 10), totalSize - 1) : totalSize - 1;

        if (!Number.isNaN(start) && start >= 0 && start <= end && end < totalSize) {
          const chunkSize = (end - start) + 1;
          return callback({
            statusCode: 206,
            headers: {
              'Content-Type': 'application/pdf',
              'Content-Range': `bytes ${start}-${end}/${totalSize}`,
              'Content-Length': String(chunkSize),
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'no-store'
            },
            data: fs.createReadStream(filePath, { start, end })
          });
        }
      }

      return callback({
        statusCode: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Length': String(totalSize),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store'
        },
        data: fs.createReadStream(filePath)
      });
    } catch (error) {
      console.error('❌ [PROTOCOL] Error serving PDF:', error);
      return callback({ statusCode: 500, data: require('stream').Readable.from([]) });
    }
  });

  console.log('✅ [PROTOCOL] local-pdf:// protocol registered');

  whatsappBot = new WhatsAppBot(app.getPath('userData'), (eventName, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(eventName, data);
    }
  });
  if (pendingShopConfig) {
    whatsappBot.setShopConfig(pendingShopConfig).catch(console.error);
    pendingShopConfig = null;
  }

  createWindow();

  const restoreWhatsApp = (reason) => {
    console.log(`[WA] ${reason}, checking WhatsApp socket`);
    try { whatsappBot?._nudgeWhatsApp(reason); } catch (err) {
      console.warn('[WA] Wake reconnect failed:', err?.message || err);
    }
  };
  powerMonitor.on('resume', () => restoreWhatsApp('system-resume'));
  powerMonitor.on('unlock-screen', () => restoreWhatsApp('screen-unlock'));
  powerMonitor.on('suspend', () => console.log('[WA] System is suspending'));

  if (whatsappBot.hasRegisteredSession()) {
    setTimeout(() => {
      if (whatsappBot && whatsappBot.hasRegisteredSession()) {
        whatsappBot.connect().catch((err) => {
          console.error('[WA] Auto-reconnect on startup failed:', err);
        });
      }
    }, 1500);
  }

  ipcMain.handle('get-pdf-page-count', async (event, filePath) => {
      try {
          const { countPdfPagesFast } = require('./pdfPageCounter');
          return await countPdfPagesFast(filePath);
      } catch (e) {
          console.error('Error counting PDF pages', e);
          return 1;
      }
  });

  ipcMain.handle('send-wa-message', async (event, jid, text) => {
      try {
          if (!jid || String(jid).endsWith('@g.us') || jid === 'status@broadcast') {
              return false;
          }
          if (typeof whatsappBot !== "undefined" && whatsappBot && whatsappBot.sock) {
              await whatsappBot.sendMessageWithTyping(jid, { text }, 800);
              return true;
          }
          return false;
      } catch (e) {
          console.error('Error sending WA message via IPC', e);
          return false;
      }
  });
  // ============================================================
  // AUTO-UPDATER — Smart Resumable Download + Local Squirrel Staging
  // ============================================================
  let lastUpdaterSnapshot = {
    event: 'idle',
    appVersion: app.getVersion(),
    updatedAt: Date.now(),
  };

  const sendUpdateEvent = (event, data = {}) => {
    lastUpdaterSnapshot = {
      event,
      appVersion: app.getVersion(),
      updatedAt: Date.now(),
      ...data,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater-event', { event, ...data });
    }
  };

  if (!isDev) {
    const { createSmartSquirrelUpdater } = require('./squirrelAutoUpdater');
    const feed = 'https://github.com/air8800/desktop-app-legacy-build-windows-7-8/releases/latest/download';

    smartUpdater = createSmartSquirrelUpdater({
      app,
      autoUpdater,
      feedUrl: feed,
      sendUpdateEvent,
      userDataPath: app.getPath('userData'),
      electronNet: net,
    });

    // Delay first check slightly so UI + auth settle cleanly
    setTimeout(() => {
      smartUpdater?.checkForUpdates();
    }, 3500);

    // Re-check every 2 hours — skip if already downloaded
    setInterval(() => {
      if (smartUpdater && !smartUpdater.isDownloaded()) {
        smartUpdater.checkForUpdates();
      }
    }, 2 * 60 * 60 * 1000);

    // Auto-recover updater & WhatsApp connection when Windows wakes from sleep/overnight hibernation
    try {
      powerMonitor.on('resume', () => {
        if (smartUpdater && !smartUpdater.isDownloaded()) {
          smartUpdater.onNetworkOnline();
        }
        if (whatsappBot && typeof whatsappBot.ensureConnected === 'function') {
          whatsappBot.ensureConnected();
        }
      });
    } catch {}
  }

  // Ensure WhatsApp paired session, background PDF worker, and jobs are cleanly saved/stopped on quit
  app.on('before-quit', () => {
    try {
      whatsappBot?.prepareForQuit?.();
    } catch {}
    try {
      pdfWorkerClient?.shutdown?.();
    } catch {}
  });

  const startupOAuthUrl = getProtocolUrlFromArgv(process.argv);
  if (startupOAuthUrl) deliverOAuthUrl(startupOAuthUrl);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('app-quit-confirmed', async () => {
  allowQuit = true;
  if (mainWindow) mainWindow.close();
  return { success: true };
});

// Auto-updater IPC handlers — called by the renderer UI
ipcMain.handle('updater-install-now', async () => {
  try {
    const activePrints = nativePrintEngine?.getActivePrintCount ? nativePrintEngine.getActivePrintCount() : 0;
    const activeDownloads = downloadManager?.getActiveDownloads ? downloadManager.getActiveDownloads().length : 0;
    if (activePrints > 0 || activeDownloads > 0) {
      return {
        success: false,
        busy: true,
        error: 'A print job or download is currently in progress. Please wait for it to finish before installing the update.'
      };
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater-event', { event: 'installing' });
    }
    smartUpdater?.dispose?.();
    if (mapsPopupWindow && !mapsPopupWindow.isDestroyed()) {
      try { mapsPopupWindow.close(); } catch {}
    }
    // Release WhatsApp sockets cleanly & persist session/dedup state before installer restarts app
    if (whatsappBot && typeof whatsappBot.prepareForQuit === 'function') {
      try { whatsappBot.prepareForQuit(); } catch {}
    } else if (whatsappBot && typeof whatsappBot.saveJobs === 'function') {
      try { whatsappBot.saveJobs(); } catch {}
    }
    allowQuit = true;
    const store = new Store();
    store.set('updateCompleted', true); // flag for next boot
    setTimeout(() => {
      try {
        autoUpdater.quitAndInstall();
      } catch (err) {
        console.error('quitAndInstall failed:', err);
      }
    }, 300);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('get-update-completed-status', () => {
  const store = new Store();
  return store.get('updateCompleted', false);
});

ipcMain.handle('clear-update-completed-status', () => {
  const store = new Store();
  store.set('updateCompleted', false);
  return true;
});

ipcMain.handle('updater-check-now', async () => {
  try {
    if (!isDev && smartUpdater) {
      return await smartUpdater.checkForUpdates();
    }
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message };
  }
});

ipcMain.handle('updater-get-version', () => {
  return { version: app.getVersion() };
});

ipcMain.handle('updater-get-status', () => {
  return lastUpdaterSnapshot || { event: 'idle', appVersion: app.getVersion() };
});

ipcMain.handle('updater-network-online', () => {
  if (!isDev && smartUpdater && typeof smartUpdater.onNetworkOnline === 'function') {
    smartUpdater.onNetworkOnline();
  }
  return { success: true };
});

// ============================================================================
// RECIPE-BASED PDF PROCESSING
// ============================================================================

ipcMain.handle('process-pdf-with-recipe', async (event, pdfUrl, recipe) => {
  try {
    console.log('🔄 Processing PDF with recipe:', { pdfUrl, hasRecipe: !!recipe });

    if (!recipeProcessor && !pdfWorkerClient) {
      throw new Error('Recipe processor not loaded');
    }

    const result = pdfWorkerClient
      ? await pdfWorkerClient.processRecipePdf(pdfUrl, recipe)
      : await recipeProcessor.processRemotePdfWithRecipe(pdfUrl, recipe);

    if (result.success) {
      console.log('✅ PDF processed successfully:', result.processedPath);

      const processedStat = await fs.promises.stat(result.processedPath);
      const localProtocolUrl = `local-pdf://read?path=${encodeURIComponent(result.processedPath)}&v=${Date.now()}`;

      // Only inline small PDFs as base64 data URLs; large PDFs stream via local-pdf:// to prevent IPC/RAM spikes
      let processedUrl = localProtocolUrl;
      if (processedStat.size <= 10 * 1024 * 1024) {
        const pdfBuffer = await fs.promises.readFile(result.processedPath);
        processedUrl = `data:application/pdf;base64,${pdfBuffer.toString('base64')}`;
      } else {
        console.log(`📄 Using streaming local-pdf:// URL for large processed PDF (${Math.round(processedStat.size / 1024 / 1024)}MB)`);
      }

      return {
        success: true,
        processedPath: result.processedPath,
        processedUrl,
        processed: result.processed,
        originalSize: result.originalSize,
        processedSize: processedStat.size
      };
    } else {
      console.error('❌ PDF processing failed:', result.error);
      return { success: false, error: result.error };
    }
  } catch (error) {
    console.error('❌ Recipe processing error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-temp-processed-pdf', async (_event, pdfBytes) => {
  try {
    if (!pdfBytes || !(pdfBytes instanceof Uint8Array || ArrayBuffer.isView(pdfBytes) || Buffer.isBuffer(pdfBytes))) {
      throw new Error('Invalid PDF byte buffer');
    }
    const outDir = path.join(os.tmpdir(), 'xerox-processed-pdfs');
    if (!fs.existsSync(outDir)) {
      fs.mkdirSync(outDir, { recursive: true });
    }
    const outPath = path.join(outDir, `cleaned_${Date.now()}_${require('crypto').randomUUID().slice(0, 8)}.pdf`);
    fs.writeFileSync(outPath, Buffer.from(pdfBytes.buffer, pdfBytes.byteOffset, pdfBytes.byteLength));
    return { success: true, processedPath: outPath };
  } catch (error) {
    console.error('❌ Failed to save processed PDF bytes:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// QR CODE FUNCTIONS
// ============================================================================

ipcMain.handle('save-qr-image', async (event, imageData) => {
  try {
    store.set('payment-qr', imageData);
    return { success: true };
  } catch (error) {
    console.error('Error saving QR image:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-qr-image', async () => {
  try {
    const qrImage = store.get('payment-qr');
    return { success: true, data: qrImage };
  } catch (error) {
    console.error('Error getting QR image:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('upload-qr-image', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['jpg', 'png', 'jpeg'] }],
    });

    if (result.canceled) {
      return { success: false, error: 'File selection canceled' };
    }

    store.set('payment-qr', result.filePaths[0]);
    return { success: true, path: result.filePaths[0] };
  } catch (error) {
    console.error('Error uploading QR image:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('expand-url', async (_event, url) => expandMapsUrl(url));

async function expandMapsUrl(url) {
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  };
  const response = await fetch(url, { method: 'GET', redirect: 'follow', headers });
  const finalUrl = response.url || url;
  if (finalUrl === url && isShortMapsHost(url)) {
    throw new Error('Share link did not expand');
  }
  return finalUrl;
}

const SCRAPE_MAPS_ADDRESS_JS = `(function() {
  const clean = (s) => (s || '').replace(/^Address:\\s*/i, '').trim();
  const btn = document.querySelector('button[data-item-id="address"]');
  if (btn) {
    const label = btn.getAttribute('aria-label') || btn.innerText;
    if (label) return clean(label);
  }
  for (const el of document.querySelectorAll('.Io6YTe.fontBodyMedium, .rogA2c .Io6YTe, [class*="Io6YTe"]')) {
    const t = (el.innerText || '').trim();
    if (t.length > 20 && /\\d{6}/.test(t)) return clean(t);
  }
  return null;
})()`;

async function scrapeAddressFromWebContents(webContents) {
  await new Promise((r) => setTimeout(r, 3500));
  return webContents.executeJavaScript(SCRAPE_MAPS_ADDRESS_JS);
}

async function fetchAddressFromMapsPage(expandedUrl) {
  if (mapsPopupWindow && !mapsPopupWindow.isDestroyed()) {
    const openUrl = mapsPopupWindow.webContents.getURL();
    if (isGoogleMapsUrl(openUrl)) {
      try {
        const address = await scrapeAddressFromWebContents(mapsPopupWindow.webContents);
        if (address) return address;
      } catch {
        /* fall through to hidden window */
      }
    }
  }

  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      show: false,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: false },
    });
    const timeout = setTimeout(() => {
      if (!win.isDestroyed()) win.destroy();
      reject(new Error('Timed out reading address from Google Maps'));
    }, 25000);

    win.webContents.on('did-finish-load', async () => {
      try {
        const address = await scrapeAddressFromWebContents(win.webContents);
        clearTimeout(timeout);
        if (!win.isDestroyed()) win.destroy();
        if (address) resolve(address);
        else reject(new Error('Could not read street address from this Maps link'));
      } catch (err) {
        clearTimeout(timeout);
        if (!win.isDestroyed()) win.destroy();
        reject(err);
      }
    });

    win.webContents.on('did-fail-load', () => {
      clearTimeout(timeout);
      if (!win.isDestroyed()) win.destroy();
      reject(new Error('Failed to load Google Maps page'));
    });

    win.loadURL(expandedUrl);
  });
}

ipcMain.handle('fetch-maps-place-address', async (_event, url) => {
  try {
    const expandedUrl = await expandMapsUrl(url);
    const address = await fetchAddressFromMapsPage(expandedUrl);
    return { address, expandedUrl };
  } catch (error) {
    console.error('fetch-maps-place-address:', error);
    throw error;
  }
});

function isShortMapsHost(url) {
  const lower = String(url).toLowerCase();
  return (
    lower.includes('maps.app.goo.gl') ||
    lower.includes('goo.gl/maps') ||
    lower.includes('g.page/')
  );
}

ipcMain.handle('get-maps-window-url', async () => {
  if (!mapsPopupWindow || mapsPopupWindow.isDestroyed()) {
    throw new Error('Click Open Maps first, then search for your shop and pin it.');
  }
  const url = mapsPopupWindow.webContents.getURL();
  if (!isGoogleMapsUrl(url)) {
    throw new Error('In Maps, open your shop pin first, then click Get link from Maps.');
  }
  return url;
});

// ============================================================================
// PRINTER FUNCTIONS
// ============================================================================

ipcMain.handle('get-printers', async () => {
  try {
    let printers = [];

    if (process.platform === 'win32') {
      try {
        // --- Port-based virtual printer detection ---
        // Physical printers use USB/LPT/COM/WSD/IP ports.
        // Virtual/software printers use PORTPROMPT, FILE, NUL, TS (RDP), etc.
        const PHYSICAL_PORT_PREFIXES = ['USB', 'LPT', 'COM', 'WSD-', 'IP_', 'IP '];

        // Name-based fallback for printers that might have non-standard ports
        const VIRTUAL_NAME_KEYWORDS = [
          'pdf', 'xps', 'fax', 'onenote', 'microsoft print', 'microsoft xps',
          'adobe pdf', 'cutepdf', 'dopdf', 'bullzip', 'foxit', 'nitro',
          'primopdf', 'pdf24', 'pdfcreator', 'print to', 'send to',
          'snagit', 'camtasia', 'image writer', 'ghostscript', 'docuprint'
        ];

        const isVirtualByPort = (portName) => {
          if (!portName) return false;
          const up = portName.toUpperCase().trim();
          if (!up) return false;
          if (PHYSICAL_PORT_PREFIXES.some(p => up.startsWith(p))) return false;
          if (up.startsWith('\\\\')) return false;
          if (/^\d{1,3}(\.\d{1,3}){3}/.test(up)) return false;
          if (/^TS\d+/i.test(up)) return true;
          const markers = ['PORTPROMPT', 'FILE', 'NUL', 'XPSPORT', 'SHRFAX', 'PDF', 'ONENOTE', 'FAX'];
          return markers.some(m => up.includes(m));
        };

        const isVirtualByName = (name) => {
          const lower = name.toLowerCase();
          return VIRTUAL_NAME_KEYWORDS.some(kw => lower.includes(kw));
        };

        // Fetch Name, PrinterStatus, IsDefault, PortName, SupportedSizes & SupportsColor.
        // Uses PowerShell 2.0-safe Base64 tab-delimited output (no ConvertTo-Json so Windows 7 SP1 works cleanly!).
        const psScript = `
$tab = [char]9
function ToB64([string]$s) {
    if ([string]::IsNullOrEmpty($s)) { return "" }
    return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s))
}
if (Get-Command Get-Printer -ErrorAction SilentlyContinue) {
    $printers = Get-Printer
    $wmiCaps = @{}
    try {
        Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
            $wmiCaps[$_.Name] = ($_.Capabilities -and ($_.Capabilities -contains 2))
        }
    } catch {}
    $seen = @{}
    foreach ($p in $printers) {
        $seen[$p.Name] = $true
        $sizes = @()
        $supportsColor = $false
        if ($wmiCaps.ContainsKey($p.Name) -and $wmiCaps[$p.Name]) {
            $supportsColor = $true
        }
        try {
            $config = Get-PrintConfiguration -PrinterName $p.Name -ErrorAction SilentlyContinue
            if ($config -and $config.Color) {
                $supportsColor = $true
            }
            if ($config.PrintCapabilitiesXML) {
                [xml]$xml = $config.PrintCapabilitiesXML
                $ns = new-object Xml.XmlNamespaceManager $xml.NameTable
                $ns.AddNamespace('psf', 'http://schemas.microsoft.com/windows/2003/08/printing/printschemaframework')
                $nodes = $xml.SelectNodes('//psf:Feature[@name=''psk:PageMediaSize'']/psf:Option', $ns)
                foreach ($node in $nodes) {
                    $sizes += $node.name.Replace('psk:', '').Replace('ns0001:', '')
                }
                $colorNodes = $xml.SelectNodes('//psf:Feature[@name=''psk:PageOutputColor'']/psf:Option', $ns)
                foreach ($cnode in $colorNodes) {
                    if ($cnode.name -match 'Color') {
                        $supportsColor = $true
                    }
                }
            }
        } catch {}
        $statusVal = if ($p.PrinterStatus -eq 1 -or $p.PrinterStatus -eq 0 -or [string]$p.PrinterStatus -eq 'Normal') { 1 } else { 0 }
        $defVal = if ($p.IsDefault) { '1' } else { '0' }
        $colVal = if ($supportsColor) { '1' } else { '0' }
        $sizesJoined = ($sizes -join ',')
        Write-Output ("PRINTER" + $tab + (ToB64 $p.Name) + $tab + $statusVal + $tab + $defVal + $tab + (ToB64 $p.PortName) + $tab + (ToB64 $sizesJoined) + $tab + $colVal + $tab + (ToB64 $p.DriverName))
    }
    try {
        Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
            if ($seen.ContainsKey($_.Name)) { return }
            $isReady = ($_.PrinterStatus -eq 3 -or $_.PrinterStatus -eq 4 -or ($_.WorkOffline -eq $false -and $_.PrinterState -eq 0))
            $supportsColor = $false
            try { if ($_.Capabilities -and ($_.Capabilities -contains 2)) { $supportsColor = $true } } catch {}
            $statusVal = if ($isReady) { 1 } else { 0 }
            $defVal = if ($_.Default) { '1' } else { '0' }
            $colVal = if ($supportsColor) { '1' } else { '0' }
            Write-Output ("PRINTER" + $tab + (ToB64 $_.Name) + $tab + $statusVal + $tab + $defVal + $tab + (ToB64 $_.PortName) + $tab + "" + $tab + $colVal + $tab + (ToB64 $_.DriverName))
        }
    } catch {}
} else {
    $wmiPrinters = Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue
    foreach ($p in $wmiPrinters) {
        $isReady = ($p.PrinterStatus -eq 3 -or $p.PrinterStatus -eq 4 -or ($p.WorkOffline -eq $false -and $p.PrinterState -eq 0))
        $supportsColor = $false
        try {
            if ($p.Capabilities -and ($p.Capabilities -contains 2)) {
                $supportsColor = $true
            }
        } catch {}
        $statusVal = if ($isReady) { 1 } else { 0 }
        $defVal = if ($p.Default) { '1' } else { '0' }
        $colVal = if ($supportsColor) { '1' } else { '0' }
        Write-Output ("PRINTER" + $tab + (ToB64 $p.Name) + $tab + $statusVal + $tab + $defVal + $tab + (ToB64 $p.PortName) + $tab + "" + $tab + $colVal + $tab + (ToB64 $p.DriverName))
    }
}
`;
        const encodedCommand = Buffer.from(psScript, 'utf16le').toString('base64');
        const { stdout } = await execPromise(`powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodedCommand}`, { timeout: 25000 });
        if (stdout) {
          const fromB64 = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');
          const lines = stdout.split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('PRINTER\t'));
          printers = lines.map(line => {
            const parts = line.split('\t');
            const name = fromB64(parts[1]);
            const statusNum = Number(parts[2] || 0);
            const isDefault = parts[3] === '1';
            const portName = fromB64(parts[4]);
            const rawSizes = fromB64(parts[5]);
            const supportsColor = parts[6] === '1';
            const driverName = fromB64(parts[7]);
            const physicalPort = portName && !isVirtualByPort(portName) && (
              PHYSICAL_PORT_PREFIXES.some(p => portName.toUpperCase().trim().startsWith(p)) ||
              portName.trim().startsWith('\\\\') ||
              /^\d{1,3}(\.\d{1,3}){3}/.test(portName.trim())
            );
            const isVirtual = nativePrintEngine?.isVirtualPrinter
              ? nativePrintEngine.isVirtualPrinter(name, driverName, portName)
              : (
                isVirtualByPort(portName) ||
                isVirtualByName(driverName) ||
                (!physicalPort && !driverName && isVirtualByName(name))
              );
            return {
              name,
              driverName,
              portName,
              status: statusNum === 1 ? 'Ready' : 'Not Ready',
              isVirtual,
              default: isDefault,
              supportedPaperSizes: rawSizes ? rawSizes.split(',').filter(Boolean) : [],
              supportsColor
            };
          }).filter(p => p.name);
        }
      } catch (error) {
        console.error('Error getting system printers:', error);
      }
    } else if (process.platform === 'darwin') {
      try {
        // macOS printer detection
        const { stdout } = await execPromise('lpstat -p');
        const printerLines = stdout.split('\n').filter(line => line.startsWith('printer'));
        printers = printerLines.map(line => {
          const name = line.split(' ')[1];
          return {
            name: name,
            status: 'Ready',
            default: false
          };
        });
      } catch (error) {
        console.error('Error getting macOS printers:', error);
      }
    } else {
      try {
        // Linux printer detection
        const { stdout } = await execPromise('lpstat -p');
        const printerLines = stdout.split('\n').filter(line => line.includes('printer'));
        printers = printerLines.map(line => {
          const name = line.split(' ')[1];
          return {
            name: name,
            status: 'Ready',
            default: false
          };
        });
      } catch (error) {
        console.error('Error getting Linux printers:', error);
      }
    }

    // A failed full scan must not invent a single "Microsoft Print to PDF" queue.
    // Ask WMI for every installed queue, including custom names, before giving up.
    if (printers.length === 0 && process.platform === 'win32') {
      try {
        const fallbackScript = `
$tab = [char]9
function ToB64([string]$s) {
    if ([string]::IsNullOrEmpty($s)) { return "" }
    return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s))
}
Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue | ForEach-Object {
    $isReady = ($_.PrinterStatus -eq 3 -or $_.PrinterStatus -eq 4 -or ($_.WorkOffline -eq $false -and $_.PrinterState -eq 0))
    $supportsColor = $false
    try { if ($_.Capabilities -and ($_.Capabilities -contains 2)) { $supportsColor = $true } } catch {}
    $statusVal = if ($isReady) { 1 } else { 0 }
    $defVal = if ($_.Default) { '1' } else { '0' }
    $colVal = if ($supportsColor) { '1' } else { '0' }
    Write-Output ("PRINTER" + $tab + (ToB64 $_.Name) + $tab + $statusVal + $tab + $defVal + $tab + (ToB64 $_.PortName) + $tab + "" + $tab + $colVal + $tab + (ToB64 $_.DriverName))
}
`;
        const encodedFallback = Buffer.from(fallbackScript, 'utf16le').toString('base64');
        const { stdout: fbOut } = await execPromise(`powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodedFallback}`, { timeout: 20000 });
        const fromB64 = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');
        const lines = String(fbOut || '').split(/\r?\n/).map(l => l.trim()).filter(l => l.startsWith('PRINTER\t'));
        printers = lines.map(line => {
          const parts = line.split('\t');
          const name = fromB64(parts[1]);
          const portName = fromB64(parts[4]);
          const driverName = fromB64(parts[7]);
          return {
            name,
            driverName,
            portName,
            status: Number(parts[2] || 0) === 1 ? 'Ready' : 'Not Ready',
            isVirtual: nativePrintEngine?.isVirtualPrinter
              ? nativePrintEngine.isVirtualPrinter(name, driverName, portName)
              : false,
            default: parts[3] === '1',
            supportedPaperSizes: [],
            supportsColor: parts[6] === '1'
          };
        }).filter(p => p.name);
      } catch (error) {
        console.error('WMI printer fallback failed:', error);
      }
    }

    // For non-Windows platforms or fallback, assign all sizes if missing
    const printersWithPaperSizes = printers.map(printer => {
      return {
        ...printer,
        supportedPaperSizes: (printer.supportedPaperSizes && printer.supportedPaperSizes.length > 0) 
          ? printer.supportedPaperSizes 
          : getAvailablePaperSizes().map(size => size.key)
      };
    });

    try {
      nativePrintEngine?.setPrinterMetadataCache?.(printersWithPaperSizes);
    } catch {}

    return { success: true, printers: printersWithPaperSizes };
  } catch (error) {
    console.error('Error getting printers:', error);
    return { success: false, error: error.message };
  }
});

let isPollingPrinterQueues = false;
let lastPrinterQueuesResult = { success: true, queues: {} };

ipcMain.handle('get-printer-queues', async () => {
  if (isPollingPrinterQueues) {
    return lastPrinterQueuesResult;
  }
  isPollingPrinterQueues = true;
  try {
    if (process.platform !== 'win32') {
      return { success: true, queues: {} };
    }

    const psScript = `
$tab = [char]9
function ToB64([string]$s) {
    if ([string]::IsNullOrEmpty($s)) { return "" }
    return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s))
}
$counts = @{}
$jobErrors = @{}
$jobs = Get-WmiObject -Class Win32_PrintJob -ErrorAction SilentlyContinue
foreach ($j in $jobs) {
    $rawName = [string]$j.Name
    $idx = $rawName.LastIndexOf(',')
    $prn = if ($idx -gt 0) { $rawName.Substring(0, $idx).Trim() } else { $rawName.Trim() }
    if (-not $prn) { continue }
    $st = [string]$j.JobStatus
    $sm = [int]($j.StatusMask)
    $isDeleting = ($st -match 'Deleting') -or (($sm -band 4) -ne 0) -or (($sm -band 256) -ne 0) -or (($sm -band 4096) -ne 0)
    if (-not $isDeleting) {
        if (-not $counts.ContainsKey($prn)) { $counts[$prn] = 0 }
        $counts[$prn] = $counts[$prn] + 1
    }
    if (($st -match 'Error|PaperOut|Offline|Blocked|User Intervention') -or (($sm -band 2) -ne 0) -or (($sm -band 32) -ne 0) -or (($sm -band 64) -ne 0) -or (($sm -band 1024) -ne 0)) {
        $jobErrors[$prn] = if ($st) { $st } else { [string]$j.Status }
    }
}
$printers = Get-WmiObject -Class Win32_Printer -ErrorAction SilentlyContinue
foreach ($p in $printers) {
    $pname = [string]$p.Name
    $cnt = if ($counts.ContainsKey($pname)) { $counts[$pname] } else { 0 }
    $hasErr = $false
    $errTxt = ""
    if ($jobErrors.ContainsKey($pname)) {
        $hasErr = $true
        $errTxt = $jobErrors[$pname]
    } elseif ($p.WorkOffline -eq $true -or $p.PrinterStatus -eq 7) {
        $hasErr = $true
        $errTxt = "Offline"
    } elseif ($p.DetectedErrorState -in 4,5,6,8,9,10) {
        $hasErr = $true
        $errTxt = switch ([int]$p.DetectedErrorState) {
            4 { "Out of Paper" }
            5 { "Paper Jam" }
            6 { "Cover Open" }
            8 { "Offline" }
            default { "Printer Error" }
        }
    }
    $errFlag = if ($hasErr) { '1' } else { '0' }
    Write-Output ("QUEUE" + $tab + (ToB64 $pname) + $tab + $cnt + $tab + $errFlag + $tab + (ToB64 $errTxt))
}
`;
    const encodedCommand = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execPromise(`powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encodedCommand}`, { timeout: 10000 });
    const queues = {};
    if (stdout) {
      const fromB64 = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');
      for (const line of stdout.split(/\r?\n/)) {
        if (!line.startsWith('QUEUE\t')) continue;
        const parts = line.split('\t');
        const name = fromB64(parts[1]);
        if (!name) continue;
        queues[name] = {
          activeJobs: Number(parts[2] || 0),
          hasError: parts[3] === '1',
          errorText: fromB64(parts[4]) || null
        };
      }
    }
    lastPrinterQueuesResult = { success: true, queues };
    return lastPrinterQueuesResult;
  } catch (error) {
    console.warn('⚠️ get-printer-queues failed:', error.message);
    return { success: false, queues: lastPrinterQueuesResult.queues || {}, error: error.message };
  } finally {
    isPollingPrinterQueues = false;
  }
});

ipcMain.handle('register-custom-paper-sizes', async (event, sizes) => {
  try {
    if (paperSizeConfig && paperSizeConfig.addCustomPaperSize) {
      sizes.forEach(size => {
        paperSizeConfig.addCustomPaperSize(size);
      });
      return { success: true };
    }
    return { success: false, error: 'Custom paper size registration not supported' };
  } catch (error) {
    console.error('Error registering custom paper sizes:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// PRINT FUNCTIONS WITH PAPER SIZE SUPPORT
// ============================================================================

// Download file from URL - IMPROVED WITH BETTER ERROR HANDLING AND URL ENCODING
async function downloadFile(fileUrl, filename) {
  try {
    const tempDir = path.join(os.tmpdir(), 'xerox-print-jobs');
    if (!fs.existsSync(tempDir)) {
      fs.mkdirSync(tempDir, { recursive: true });
    }

    const timestamp = Date.now();
    const fileExtension = path.extname(filename);
    const baseName = path.basename(filename, fileExtension);

    // Create a simpler filename to avoid path length issues
    const simplifiedBaseName = baseName
      .replace(/[^a-zA-Z0-9]/g, '_')  // Replace non-alphanumeric with underscore
      .substring(0, 50);              // Limit length

    const uniqueFilename = `${simplifiedBaseName}_${timestamp}${fileExtension}`;
    const filePath = path.join(tempDir, uniqueFilename);

    console.log('📥 Downloading file:', { fileUrl, filePath });

    // Check if URL needs encoding
    let processedUrl = fileUrl;
    if (fileUrl.includes(' ') || fileUrl.includes('%20')) {
      // URL already has spaces or encoded spaces, ensure proper encoding
      processedUrl = encodeURI(decodeURI(fileUrl));
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 90000) : null;
    let response;
    try {
      response = await fetch(processedUrl, controller ? { signal: controller.signal } : undefined);
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const fileBuffer = await response.arrayBuffer();
    fs.writeFileSync(filePath, Buffer.from(fileBuffer));

    if (!fs.existsSync(filePath)) {
      throw new Error('File download failed - file not found after download');
    }

    const stats = fs.statSync(filePath);
    if (stats.size === 0) {
      throw new Error('File download failed - downloaded file is empty');
    }

    return filePath;
  } catch (error) {
    console.error('❌ Download error:', error);
    throw error;
  }
}

// Main print function with paper size & margin support
ipcMain.handle('download-and-print-file', async (event, fileUrl, filename, printerName, copies = 1, paperSize = 'A4', colorMode = 'BW', printType = 'Single', nupPages = 1, nupOrientation = 'portrait', orderMark = null, printPrefs = null) => {
  try {
    console.log('🖨️ Starting print job with ALL parameters:', {
      fileUrl: fileUrl ? (fileUrl.length > 50 ? fileUrl.substring(0, 50) + '...' : fileUrl) : 'undefined',
      filename,
      printerName,
      copies,
      paperSize,
      colorMode,
      printType,
      nupPages,
      nupOrientation,
      printPrefs
    });

    const normalizedPaper = paperSizeConfig?.normalizePaperSizeKey
      ? paperSizeConfig.normalizePaperSizeKey(paperSize)
      : paperSize;
    if (!isSupportedPaperSize(normalizedPaper)) {
      console.warn(`Unsupported paper size: ${paperSize}, defaulting to A4`);
      paperSize = 'A4';
    } else {
      paperSize = normalizedPaper;
    }

    let filePath;

    // Unwrap local-pdf:// protocol URLs cleanly if passed to print
    let resolvedInput = fileUrl;
    if (resolvedInput && typeof resolvedInput === 'string' && resolvedInput.startsWith('local-pdf:')) {
      try {
        const parsed = new URL(resolvedInput);
        const paramPath = parsed.searchParams.get('path');
        if (paramPath) {
          resolvedInput = paramPath;
        }
      } catch {}
    }

    if (resolvedInput === '__whatsapp__') {
      throw new Error('WhatsApp local file path is not ready yet. Please retry in a moment.');
    }

    // Check if resolvedInput is actually a local file path that exists
    if (resolvedInput && typeof resolvedInput === 'string' && fs.existsSync(resolvedInput)) {
      console.log('📂 File exists locally, skipping download:', resolvedInput);
      filePath = resolvedInput;
    } else {
      // If a stale temp processed path was passed (e.g. during Reprint), fall back to original source if supplied
      let fallbackInput = printPrefs?.fallbackFileUrl;
      if (fallbackInput && typeof fallbackInput === 'string' && fallbackInput.startsWith('local-pdf:')) {
        try {
          const parsed = new URL(fallbackInput);
          const paramPath = parsed.searchParams.get('path');
          if (paramPath) fallbackInput = paramPath;
        } catch {}
      }
      if (fallbackInput && typeof fallbackInput === 'string' && fs.existsSync(fallbackInput)) {
        console.log('📂 Recovered fallback local file:', fallbackInput);
        filePath = fallbackInput;
      } else {
        const dlTarget = (resolvedInput && !/^[A-Za-z]:\\/.test(resolvedInput) && !resolvedInput.startsWith('\\\\'))
          ? resolvedInput
          : (fallbackInput || resolvedInput);
        filePath = await downloadFile(dlTarget, filename);
        console.log('📁 File downloaded to:', filePath);
      }
    }

    // Check if it's a PDF file
    const isPdf = path.extname(filePath).toLowerCase() === '.pdf';

    if (isPdf) {
      return await nativePrintEngine.printPdfNatively(filePath, printerName, {
        paperSize,
        copies,
        colorMode,
        printType,
        nupPages: nupPages || 1,
        nupOrientation: nupOrientation || (nupPages > 1 ? 'landscape' : 'portrait'),
        orderMark: orderMark || null,
        margin: printPrefs?.margin,
        selectedPages: printPrefs?.selectedPages || null,
        preferEngine: printPrefs?.preferEngine || null,
        allowRawFallback: Boolean(printPrefs?.allowRawFallback)
      }, isDev);
    } else {
      // Use direct printing for non-PDF files
      if (process.platform === 'win32') {
        return await directPrint.printFileDirectly(filePath, printerName, paperSize, copies, colorMode, printType, nupPages || 1, nupOrientation);
      } else {
        // For other platforms, use a simpler approach with duplex support
        const duplexOption = printType === 'Double' ? '-o sides=two-sided-long-edge' : '-o sides=one-sided';
        const colorOption = colorMode === 'Color' ? '' : '-o ColorModel=Gray';
        const printCommand = `lp -d "${printerName}" -n ${copies} -o media=${paperSize} ${duplexOption} ${colorOption} "${filePath}"`;

        console.log('🖨️ Executing print command:', printCommand);
        await execPromise(printCommand);

        return {
          success: true,
          message: `Print job sent to ${printerName} with ${paperSize} paper size, ${copies} copies, ${colorMode} mode, ${printType} printing`,
          command: process.platform === 'darwin' ? 'macOS lp' : 'Linux lp'
        };
      }
    }
  } catch (error) {
    console.error('❌ Print job failed:', error);
    return {
      success: false,
      error: error.message,
      paperSize
    };
  }
});

// Test printing function using a real PDF calibration sheet via the active PDF print engine
ipcMain.handle('test-print', async (event, printerName, paperSize = 'A4') => {
  try {
    console.log('🧪 Testing printer with real PDF sheet:', { printerName, paperSize });

    const normalized = paperSizeConfig?.normalizePaperSizeKey
      ? paperSizeConfig.normalizePaperSizeKey(paperSize)
      : paperSize;
    paperSize = isSupportedPaperSize(normalized) ? normalized : 'A4';

    const pdfRes = await directPrint.createTestPdfFile(paperSize, printerName);
    if (!pdfRes.success || !pdfRes.filePath) {
      throw new Error(pdfRes.error || 'Failed to generate test PDF');
    }

    if (process.platform === 'win32') {
      const printRes = await nativePrintEngine.printPdfNatively(pdfRes.filePath, printerName, {
        paperSize,
        copies: 1,
        colorMode: 'BW',
        printType: 'Single',
        nupPages: 1,
        margin: 'off'
      }, isDev);

      setTimeout(() => {
        try {
          if (fs.existsSync(pdfRes.filePath)) fs.unlinkSync(pdfRes.filePath);
        } catch {}
      }, 15000);

      return printRes;
    } else {
      const printCommand = `lp -d "${printerName}" -o media=${paperSize} "${pdfRes.filePath}"`;
      await execPromise(printCommand);
      try {
        fs.unlinkSync(pdfRes.filePath);
      } catch {}

      return {
        success: true,
        message: `Test print PDF sent to ${printerName} with ${paperSize} paper size`,
        command: process.platform === 'darwin' ? 'macOS lp' : 'Linux lp'
      };
    }
  } catch (error) {
    console.error('❌ Test print failed:', error);
    return {
      success: false,
      error: error.message,
      paperSize,
      printerName
    };
  }
});

// Open file in default application (for manual printing)
ipcMain.handle('open-file-for-printing', async (event, fileUrl, filename) => {
  try {
    console.log('📂 Opening file for manual printing:', filename);

    // Download file first - using improved download function
    const filePath = await downloadFile(fileUrl, filename);

    // Open file with default application
    await shell.openPath(filePath);

    console.log('✅ File opened successfully');
    return {
      success: true,
      message: `Opened ${filename} for manual printing`,
      filePath
    };
  } catch (error) {
    console.error('❌ Failed to open file:', error);
    return { success: false, error: error.message };
  }
});

// Clean up old print files
ipcMain.handle('cleanup-print-files', async () => {
  try {
    const tempDir = path.join(os.tmpdir(), 'xerox-print-jobs');

    if (fs.existsSync(tempDir)) {
      const files = fs.readdirSync(tempDir);
      const now = Date.now();
      const maxAge = 24 * 60 * 60 * 1000; // 24 hours

      let cleanedCount = 0;

      for (const file of files) {
        const filePath = path.join(tempDir, file);
        const stats = fs.statSync(filePath);

        if (now - stats.mtime.getTime() > maxAge) {
          fs.unlinkSync(filePath);
          cleanedCount++;
        }
      }

      console.log(`🧹 Cleaned up ${cleanedCount} old print files`);
      return { success: true, cleanedCount };
    }

    return { success: true, cleanedCount: 0 };
  } catch (error) {
    console.error('❌ Cleanup failed:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// JOB MANAGEMENT FUNCTIONS
// ============================================================================

const activeSessionPrintJobIds = new Set();

ipcMain.handle('mark-job-printing', async (_event, jobId) => {
  try {
    if (jobId) {
      activeSessionPrintJobIds.add(jobId);
    }
    if (whatsappBot && jobId) {
      whatsappBot.markJobPrinting(jobId);
    }
    return { success: true, jobId };
  } catch (error) {
    console.error('Error marking job as printing:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('mark-job-pending', async (_event, jobId) => {
  try {
    if (jobId) {
      activeSessionPrintJobIds.delete(jobId);
    }
    if (whatsappBot && jobId) {
      whatsappBot.markJobPending(jobId);
    }
    return { success: true, jobId };
  } catch (error) {
    console.error('Error reverting job to pending:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('get-active-print-jobs', async () => {
  return { success: true, jobIds: Array.from(activeSessionPrintJobIds) };
});

ipcMain.handle('mark-job-printed', async (event, jobId) => {
  try {
    if (jobId) {
      activeSessionPrintJobIds.delete(jobId);
    }
    console.log('✅ Job marked as printed:', jobId);
    if (downloadManager) {
      downloadManager.markAsPrinted(jobId);
    }
    if (whatsappBot) {
      whatsappBot.markJobPrinted(jobId);
    }
    return { success: true, jobId };
  } catch (error) {
    console.error('Error marking job as printed:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// DOWNLOAD MANAGER FUNCTIONS
// ============================================================================

ipcMain.handle('download-start', async (event, jobId, fileUrl, filename) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    const result = await downloadManager.startDownload(jobId, fileUrl, filename);
    return result;
  } catch (error) {
    console.error('❌ Download start error:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-pause', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    return downloadManager.pauseDownload(jobId);
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-resume', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    return downloadManager.resumeDownload(jobId);
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-cancel', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    return downloadManager.cancelDownload(jobId);
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-delete', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    const dmResult = downloadManager.deleteDownloadedFile(jobId);
    if (whatsappBot && jobId) {
      whatsappBot.removeJob(jobId, { onlyIfFinished: true });
    }
    return dmResult;
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-status', async () => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    return { success: true, ...downloadManager.getStatus() };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-get-path', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    const filePath = downloadManager.getFilePath(jobId);
    return { success: !!filePath, filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-is-ready', async (event, jobId) => {
  try {
    if (!downloadManager) throw new Error('Download manager not loaded');
    return { success: true, ready: downloadManager.isDownloaded(jobId) };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Read local PDF file and return as base64 data URL (for PDF.js compatibility)
ipcMain.handle('read-local-pdf', async (event, filePath) => {
  try {
    const fs = require('fs');

    if (!fs.existsSync(filePath)) {
      return { success: false, error: 'File not found: ' + filePath };
    }

    console.log('📂 [MAIN] Reading local PDF file:', filePath);
    const startTime = Date.now();

    const fileBuffer = fs.readFileSync(filePath);
    const base64 = fileBuffer.toString('base64');
    const dataUrl = `data:application/pdf;base64,${base64}`;

    const duration = Date.now() - startTime;
    console.log(`✅ [MAIN] Local PDF read in ${duration}ms (${Math.round(fileBuffer.length / 1024)}KB)`);

    return { success: true, dataUrl, size: fileBuffer.length };
  } catch (error) {
    console.error('❌ [MAIN] Failed to read local PDF:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// SYSTEM UTILITIES
// ============================================================================
ipcMain.handle('open-path', async (event, filePath) => {
  try {
    if (!filePath || typeof filePath !== 'string' || !filePath.trim()) {
      return 'File is still downloading or not ready yet.';
    }
    const resolvedPath = filePath.trim();
    if (!fs.existsSync(resolvedPath) || !fs.statSync(resolvedPath).isFile()) {
      return 'File not found on disk yet.';
    }
    const { shell } = require('electron');
    return await shell.openPath(resolvedPath);
  } catch (error) {
    console.error('Error opening path:', error);
    return error.message;
  }
});

// ============================================================================
// PAPER SIZE FUNCTIONS
// ============================================================================

// Get available paper sizes
ipcMain.handle('get-available-paper-sizes', async () => {
  try {
    const paperSizes = getAvailablePaperSizes();
    return {
      success: true,
      paperSizes
    };
  } catch (error) {
    console.error('Error getting paper sizes:', error);
    return { success: false, error: error.message };
  }
});

// ============================================================================
// DIRECT PRINTING FUNCTION FOR WINDOWS
// ============================================================================

// Direct printing for Windows (PDFs route cleanly through Native Print Engine)
ipcMain.handle('direct-print-windows', async (event, filePath, printerName, paperSize = 'A4', copies = 1, colorMode = 'BW', printType = 'Single', nupPages = 1, nupOrientation = 'portrait', orderMark = null, printPrefs = null) => {
  try {
    console.log('🖨️ Direct Windows printing:', { filePath, printerName, paperSize, copies, colorMode, printType, nupPages, nupOrientation });

    if (process.platform !== 'win32') {
      throw new Error('Direct Windows printing is only available on Windows');
    }

    const isPdf = path.extname(filePath).toLowerCase() === '.pdf';

    if (isPdf) {
      return await nativePrintEngine.printPdfNatively(filePath, printerName, {
        paperSize,
        copies,
        colorMode,
        printType,
        nupPages: nupPages || 1,
        nupOrientation: nupOrientation || (nupPages > 1 ? 'landscape' : 'portrait'),
        orderMark: orderMark || null,
        margin: printPrefs?.margin,
        selectedPages: printPrefs?.selectedPages || null,
        preferEngine: printPrefs?.preferEngine || null,
        allowRawFallback: Boolean(printPrefs?.allowRawFallback)
      }, isDev);
    }

    // For non-PDF files, use direct print helper
    const result = await directPrint.printFileDirectly(filePath, printerName, paperSize, copies, colorMode, printType, nupPages, nupOrientation);
    return result;
  } catch (error) {
    console.error('❌ Direct Windows printing failed:', error);
    return {
      success: false,
      error: error.message,
      filePath,
      printerName
    };
  }
});

// ============================================================================
// PAPER SIZE & TEST PRINT HELPERS
// ============================================================================

ipcMain.handle('force-paper-size', async (_event, printerName, paperSize) => {
  return {
    success: true,
    printerName,
    paperSize,
    message: 'Paper size is enforced per job by Native Print Engine'
  };
});

ipcMain.handle('create-test-print-with-paper-size', async (_event, printerName, paperSize = 'A4') => {
  try {
    const pdfRes = await directPrint.createTestPdfFile(paperSize, printerName);
    if (!pdfRes.success) return pdfRes;
    return await nativePrintEngine.printPdfNatively(pdfRes.filePath, printerName, {
      paperSize,
      copies: 1,
      colorMode: 'BW',
      printType: 'Single',
      margin: 'off'
    }, isDev);
  } catch (error) {
    return { success: false, error: error.message, printerName, paperSize };
  }
});

// ============================================================================
// TEST PRINT FUNCTIONS FOR DIFFERENT PAPER SIZES
// ============================================================================

// Create and print test image for specific paper size
ipcMain.handle('create-test-image', async (event, paperSize) => {
  try {
    console.log('🧪 Creating test image for paper size:', paperSize);

    if (!isSupportedPaperSize(paperSize)) {
      console.warn(`Unsupported paper size: ${paperSize}, defaulting to A4`);
      paperSize = 'A4';
    }

    const result = await directPrint.createTestImageFile(paperSize);
    return result;
  } catch (error) {
    console.error('❌ Test image creation failed:', error);
    return {
      success: false,
      error: error.message,
      paperSize
    };
  }
});

// Create and print test PDF for specific paper size
ipcMain.handle('create-test-pdf', async (event, paperSize) => {
  try {
    console.log('🧪 Creating test PDF for paper size:', paperSize);

    if (!isSupportedPaperSize(paperSize)) {
      console.warn(`Unsupported paper size: ${paperSize}, defaulting to A4`);
      paperSize = 'A4';
    }

    const result = await directPrint.createTestPdfFile(paperSize);
    return result;
  } catch (error) {
    console.error('❌ Test PDF creation failed:', error);
    return {
      success: false,
      error: error.message,
      paperSize
    };
  }
});

// ============================================================================
// PDF FUNCTIONS
// ============================================================================

// Get PDF information
ipcMain.handle('get-pdf-info', async (event, filePath) => {
  try {
    console.log('📄 Getting PDF info for:', filePath);

    // This would use PDF.js in a real implementation
    // For now, we'll return mock data
    return {
      success: true,
      info: {
        numPages: 5,
        pageSize: {
          width: 595,
          height: 842,
          unit: 'pt'
        },
        isPortrait: true,
        suggestedPaperSize: 'A4'
      }
    };
  } catch (error) {
    console.error('❌ Failed to get PDF info:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// Print PDF cleanly through Native Print Engine
ipcMain.handle('print-pdf', async (event, filePath, printerName, paperSize = 'A4', copies = 1, colorMode = 'BW', printType = 'Single', nupPages = 1, nupOrientation = 'portrait') => {
  try {
    return await nativePrintEngine.printPdfNatively(filePath, printerName, {
      paperSize,
      copies,
      colorMode,
      printType,
      nupPages,
      nupOrientation
    }, isDev);
  } catch (error) {
    console.error('❌ PDF printing failed:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// Find bundled PDF engines
ipcMain.handle('find-pdf-readers', async () => {
  const readers = [];
  if (nativePrintEngine.isPDFtoPrinterAvailable(isDev)) {
    readers.push({
      name: 'PDFtoPrinter',
      path: nativePrintEngine.getPDFtoPrinterPath(isDev),
      supportsCustomPaperSize: false,
      supportsSilentPrinting: true
    });
  }
  if (nativePrintEngine.isSumatraAvailable(isDev)) {
    readers.push({
      name: 'SumatraPDF',
      path: nativePrintEngine.getSumatraPath(isDev),
      supportsCustomPaperSize: true,
      supportsSilentPrinting: true
    });
  }
  return { success: true, readers };
});

ipcMain.handle('check-mupdf-installed', async () => {
  return { success: true, installed: false, version: null };
});

ipcMain.handle('check-cpdf-installed', async () => {
  return { success: true, installed: false, version: null };
});

// ============================================================================
// NATIVE PRINT ENGINE STATUS
// ============================================================================

ipcMain.handle('check-native-print-engine', async () => {
  try {
    const isPdfToPrinterAvailable = nativePrintEngine.isPDFtoPrinterAvailable(isDev);
    const isSumatraAvailable = nativePrintEngine.isSumatraAvailable(isDev);
    const pdfToPrinterPath = nativePrintEngine.getPDFtoPrinterPath(isDev);
    const sumatraPath = nativePrintEngine.getSumatraPath(isDev);
    const available = isPdfToPrinterAvailable || isSumatraAvailable;

    return {
      success: true,
      available,
      pdfToPrinterAvailable: isPdfToPrinterAvailable,
      sumatraAvailable: isSumatraAvailable,
      pdfToPrinterPath,
      sumatraPath,
      engine: 'Hybrid Vector Engine (pdf-lib + PDFtoPrinter + SumatraPDF)',
      features: {
        nupLayouts: true,
        paperSizeControl: true,
        silentPrinting: available,
        colorModeControl: true,
        duplexPrinting: isSumatraAvailable
      },
      message: available
        ? 'Hybrid Native Print Engine ready (PDFtoPrinter primary vector + SumatraPDF duplex/parallel helper)'
        : 'No bundled print binaries found in extraResources folder.'
    };
  } catch (error) {
    console.error('Error checking Native Print Engine:', error);
    return {
      success: false,
      error: error.message
    };
  }
});

// Cleanup temp files from Native Print Engine
ipcMain.handle('cleanup-native-engine-temp', async () => {
  try {
    const result = nativePrintEngine.cleanupTempFiles();
    return result;
  } catch (error) {
    console.error('Error cleaning up Native Print Engine temp files:', error);
    return {
      success: false,
      error: error.message
    };
  }
});