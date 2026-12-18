const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld(
  "electron",
  {
    // QR Code functions
    saveQRImage: (imageData) => ipcRenderer.invoke("save-qr-image", imageData),
    getQRImage: () => ipcRenderer.invoke("get-qr-image"),
    uploadQRImage: () => ipcRenderer.invoke("upload-qr-image"),

    // Printer functions
    getPrinters: () => ipcRenderer.invoke("get-printers"),
    getPrinterQueues: () => ipcRenderer.invoke("get-printer-queues"),

    // Print job functions with paper size & margin support
    downloadAndPrintFile: (fileUrl, filename, printerName, copies, paperSize, colorMode, printType, nupPages, nupOrientation, orderMark, printPrefs) =>
      ipcRenderer.invoke("download-and-print-file", fileUrl, filename, printerName, copies, paperSize, colorMode, printType, nupPages, nupOrientation, orderMark, printPrefs),

    // Test printer function with paper size
    testPrint: (printerName, paperSize) =>
      ipcRenderer.invoke("test-print", printerName, paperSize),

    openFileForPrinting: (fileUrl, filename) =>
      ipcRenderer.invoke("open-file-for-printing", fileUrl, filename),

    openPath: (filePath) => ipcRenderer.invoke("open-path", filePath),

    cleanupPrintFiles: () => ipcRenderer.invoke("cleanup-print-files"),

    // Job management
    markJobPrinted: (jobId) => ipcRenderer.invoke("mark-job-printed", jobId),
    markJobPrinting: (jobId) => ipcRenderer.invoke("mark-job-printing", jobId),
    markJobPending: (jobId) => ipcRenderer.invoke("mark-job-pending", jobId),
    getActivePrintJobs: () => ipcRenderer.invoke("get-active-print-jobs"),

    // Paper size functions
    getAvailablePaperSizes: () => ipcRenderer.invoke("get-available-paper-sizes"),
    registerCustomPaperSizes: (sizes) => ipcRenderer.invoke("register-custom-paper-sizes", sizes),

    // Direct Windows printing function
    directPrintWindows: (filePath, printerName, paperSize, copies, colorMode, printType, nupPages, nupOrientation, orderMark, printPrefs) =>
      ipcRenderer.invoke("direct-print-windows", filePath, printerName, paperSize, copies, colorMode, printType, nupPages, nupOrientation, orderMark, printPrefs),

    // Test print functions for different paper sizes
    createTestImage: (paperSize) => ipcRenderer.invoke("create-test-image", paperSize),
    createTestPdf: (paperSize) => ipcRenderer.invoke("create-test-pdf", paperSize),

    // Advanced paper size control functions
    forcePaperSize: (printerName, paperSize) =>
      ipcRenderer.invoke("force-paper-size", printerName, paperSize),

    createTestPrintWithPaperSize: (printerName, paperSize) =>
      ipcRenderer.invoke("create-test-print-with-paper-size", printerName, paperSize),

    // PDF functions
    getPdfInfo: (filePath) => ipcRenderer.invoke("get-pdf-info", filePath),
    findPdfReaders: () => ipcRenderer.invoke("find-pdf-readers"),

    // Hybrid Print Engine status
    checkNativePrintEngine: () => ipcRenderer.invoke("check-native-print-engine"),

    // MuPDF functions (legacy compatibility)
    checkMuPDFInstalled: () => ipcRenderer.invoke("check-mupdf-installed"),

    // cpdf functions
    checkCpdftInstalled: () => ipcRenderer.invoke("check-cpdf-installed"),


    // Recipe-based PDF processing
    processPdfWithRecipe: (pdfUrl, recipe) =>
      ipcRenderer.invoke("process-pdf-with-recipe", pdfUrl, recipe),
    saveTempProcessedPdf: (pdfBytes) =>
      ipcRenderer.invoke("save-temp-processed-pdf", pdfBytes),

    // WhatsApp Message
    sendWhatsappMessage: (senderJid, message) =>
      ipcRenderer.invoke("send-whatsapp-message", senderJid, message),

    // Push Supabase shop_order_number to main process for instant payment link generation
    waSetJobOrderNumber: (jobId, orderNumber) =>
      ipcRenderer.invoke("wa-set-job-order-number", jobId, orderNumber),

    // Expand short URLs
    expandUrl: (url) => ipcRenderer.invoke("expand-url", url),
    fetchMapsPlaceAddress: (url) => ipcRenderer.invoke("fetch-maps-place-address", url),
    getMapsWindowUrl: () => ipcRenderer.invoke("get-maps-window-url"),

    // Auth session (electron-store)
    authGetSession: () => ipcRenderer.invoke("auth-get-session"),
    authSetSession: (session) => ipcRenderer.invoke("auth-set-session", session),
    authClearSession: () => ipcRenderer.invoke("auth-clear-session"),
    openExternalUrl: (url) => ipcRenderer.invoke("open-external-url", url),
    partnerApiFetch: (path, options) => ipcRenderer.invoke("partner-api-fetch", { path, ...options }),
    prepareOAuthRedirect: () => ipcRenderer.invoke("prepare-oauth-redirect"),
    stopOAuthRedirect: () => ipcRenderer.invoke("stop-oauth-redirect"),
    openOAuthSignIn: (url) => ipcRenderer.invoke("open-oauth-sign-in", url),
    onOAuthCallback: (callback) => {
      const handler = (_event, url) => callback(url);
      ipcRenderer.on("oauth-callback", handler);
      return () => ipcRenderer.removeListener("oauth-callback", handler);
    },

    // App lifecycle — close confirmation from renderer
    onAppCloseRequested: (callback) => {
      const handler = () => callback();
      ipcRenderer.on("app-close-requested", handler);
      return () => ipcRenderer.removeListener("app-close-requested", handler);
    },
    confirmAppQuit: () => ipcRenderer.invoke("app-quit-confirmed"),

    // Download manager functions
    downloadStart: (jobId, fileUrl, filename) =>
      ipcRenderer.invoke("download-start", jobId, fileUrl, filename),
    downloadPause: (jobId) => ipcRenderer.invoke("download-pause", jobId),
    downloadResume: (jobId) => ipcRenderer.invoke("download-resume", jobId),
    downloadCancel: (jobId) => ipcRenderer.invoke("download-cancel", jobId),
    downloadDelete: (jobId) => ipcRenderer.invoke("download-delete", jobId),
    downloadStatus: () => ipcRenderer.invoke("download-status"),
    downloadGetPath: (jobId) => ipcRenderer.invoke("download-get-path", jobId),
    downloadIsReady: (jobId) => ipcRenderer.invoke("download-is-ready", jobId),

    // Read local PDF file as base64 data URL (for PDF.js compatibility)
    readLocalPdf: (filePath) => ipcRenderer.invoke("read-local-pdf", filePath),
    readLocalFile: (filePath) => ipcRenderer.invoke("read-local-file", filePath),

    onDownloadUpdate: (callback) => {
      ipcRenderer.on("download-update", (event, data) => callback(data));
      return () => ipcRenderer.removeAllListeners("download-update");
    },

    // WhatsApp Connect functions
    whatsappConnect: () => ipcRenderer.invoke("whatsapp-connect"),
    whatsappDisconnect: () => ipcRenderer.invoke("whatsapp-disconnect"),
    whatsappPause: (paused) => ipcRenderer.invoke("whatsapp-pause", paused),
    whatsappResetQR: () => ipcRenderer.invoke("whatsapp-reset-qr"),
    whatsappRequestPairingCode: (phoneNumber, customCode) => ipcRenderer.invoke("whatsapp-request-pairing-code", phoneNumber, customCode),
    whatsappLogoutAccount: () => ipcRenderer.invoke("whatsapp-logout-account"),
    whatsappStatus: () => ipcRenderer.invoke("whatsapp-status"),
    whatsappEnsureConnected: () => ipcRenderer.invoke("whatsapp-ensure-connected"),
    whatsappGetJobs: () => ipcRenderer.invoke("whatsapp-get-jobs"),
    whatsappClearJobs: () => ipcRenderer.invoke("whatsapp-clear-jobs"),
    whatsappRemoveJob: (jobId, options) => ipcRenderer.invoke("whatsapp-remove-job", jobId, options),
    whatsappSyncPaidJobs: (paidJobs) => ipcRenderer.invoke("whatsapp-sync-paid-jobs", paidJobs),
    whatsappGetConnectHistory: (loginId) => ipcRenderer.invoke("whatsapp-get-connect-history", loginId),
    whatsappDeleteConnectHistory: (entryId, loginId) => ipcRenderer.invoke("whatsapp-delete-connect-history", entryId, loginId),
    whatsappClearConnectHistory: (loginId) => ipcRenderer.invoke("whatsapp-clear-connect-history", loginId),
    whatsappMergeConnectHistory: (remoteState, loginId) => ipcRenderer.invoke("whatsapp-merge-connect-history", remoteState, loginId),
    whatsappGetSharedFilesHistory: (loginId) => ipcRenderer.invoke("whatsapp-get-shared-files-history", loginId),
    whatsappDeleteSharedFileHistory: (entryId, loginId) => ipcRenderer.invoke("whatsapp-delete-shared-file-history", entryId, loginId),
    whatsappClearPrintedSharedHistory: (loginId) => ipcRenderer.invoke("whatsapp-clear-printed-shared-history", loginId),
    whatsappMergeSharedFilesHistory: (remoteState, loginId) => ipcRenderer.invoke("whatsapp-merge-shared-files-history", remoteState, loginId),
    getJobCount: () => ipcRenderer.invoke('get-job-count'),
    getWaJobs: () => ipcRenderer.invoke('get-wa-jobs'),
    getPdfPageCount: (filePath) => ipcRenderer.invoke('get-pdf-page-count', filePath),
    sendWaMessage: (jid, text) => ipcRenderer.invoke('send-wa-message', jid, text),
    getWaLidMapping: () => ipcRenderer.invoke('get-wa-lid-mapping'),
    
    onWhatsappQR: (callback) => {
      const handler = (event, qr) => callback(qr);
      ipcRenderer.on("whatsapp-qr-update", handler);
      return () => ipcRenderer.removeListener("whatsapp-qr-update", handler);
    },
    onWhatsappStatus: (callback) => {
      const handler = (event, status) => callback(status);
      ipcRenderer.on("whatsapp-status-update", handler);
      return () => ipcRenderer.removeListener("whatsapp-status-update", handler);
    },
    onWhatsappJobs: (callback) => {
      const handler = (event, jobs) => callback(jobs);
      ipcRenderer.on("whatsapp-jobs-update", handler);
      return () => ipcRenderer.removeListener("whatsapp-jobs-update", handler);
    },
    onWhatsappConnectHistory: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on("whatsapp-connect-history-update", handler);
      return () => ipcRenderer.removeListener("whatsapp-connect-history-update", handler);
    },
    onWhatsappSharedFilesHistory: (callback) => {
      const handler = (_event, state) => callback(state);
      ipcRenderer.on("whatsapp-shared-files-history-update", handler);
      return () => ipcRenderer.removeListener("whatsapp-shared-files-history-update", handler);
    },
    whatsappSetShopConfig: (config) => ipcRenderer.invoke("whatsapp-set-shop-config", config),

    // ── Auto-Updater bridge ──────────────────────────────────────────────────
    onUpdaterEvent: (callback) => {
      const handler = (_event, data) => callback(data);
      ipcRenderer.on("updater-event", handler);
      return () => ipcRenderer.removeListener("updater-event", handler);
    },
    installUpdate: () => ipcRenderer.invoke("updater-install-now"),
    checkForUpdates: () => ipcRenderer.invoke("updater-check-now"),
    getAppVersion: () => ipcRenderer.invoke("updater-get-version"),
    getUpdaterStatus: () => ipcRenderer.invoke("updater-get-status"),
    notifyUpdaterNetworkOnline: () => ipcRenderer.invoke("updater-network-online"),
    getUpdateCompletedStatus: () => ipcRenderer.invoke("get-update-completed-status"),
    clearUpdateCompletedStatus: () => ipcRenderer.invoke("clear-update-completed-status"),
  }
);