/// <reference types="vite/client" />

interface Window {
  electron: {
    saveQRImage: (imageData: string) => Promise<{ success: boolean, error?: string }>;
    getQRImage: () => Promise<{ success: boolean, data: string | null, error?: string }>;
    uploadQRImage: () => Promise<{ success: boolean, path?: string, error?: string }>;
    getPrinters: () => Promise<{ success: boolean, printers: Array<{ name: string, status: string, isVirtual?: boolean, default: boolean, supportedPaperSizes?: string[], supportsColor?: boolean }>, error?: string }>;
    getPrinterQueues?: () => Promise<{ success: boolean, queues: Record<string, { activeJobs: number, hasError: boolean, errorText: string | null }>, error?: string }>;

    // Print job functions with paper size & margin support
    downloadAndPrintFile: (
      fileUrl: string,
      filename: string,
      printerName: string,
      copies?: number,
      paperSize?: string,
      colorMode?: string,
      printType?: string,
      nupPages?: number,
      nupOrientation?: string,
      orderMark?: {
        shopOrderNumber?: number | null;
        orderIdentification?: string | null;
        orderUuid?: string;
        slipBranding?: {
          shopName?: string;
          shopWebUrl?: string;
          qrImageUrl?: string | null;
        } | null;
      } | null,
      printPrefs?: {
        margin?: 'off' | 'low' | 'normal' | number;
        selectedPages?: number[] | null;
        preferEngine?: 'sumatra' | 'pdftoprinter' | null;
      } | null
    ) => Promise<{ success: boolean, engine?: string, message?: string, filePath?: string, printCommand?: string, paperSize?: string, error?: string }>;

    // 🔥 ENHANCED: Test printer function with paper size
    testPrint: (printerName: string, paperSize?: string) =>
      Promise<{ success: boolean, command?: string, paperSize?: string, error?: string }>;
    createTestImage?: (paperSize?: string) =>
      Promise<{ success: boolean; path?: string; imagePath?: string; error?: string }>;
    createTestPdf?: (paperSize?: string) =>
      Promise<{ success: boolean; path?: string; pdfPath?: string; error?: string }>;

    openFileForPrinting: (fileUrl: string, filename: string) =>
      Promise<{ success: boolean, message?: string, filePath?: string, error?: string }>;

    openPath: (filePath: string) => Promise<string>;

    cleanupPrintFiles: () => Promise<{ success: boolean, cleanedCount?: number, error?: string }>;

    markJobPrinted: (jobId: string) => Promise<{ success: boolean, jobId: string, error?: string }>;

    // 🔥 NEW: Paper size functions
    getAvailablePaperSizes: () => Promise<{ success: boolean, paperSizes?: Array<{ key: string, name: string, description: string, width: number, height: number, unit: string }>, error?: string }>;
    registerCustomPaperSizes: (sizes: any[]) => Promise<{ success: boolean, error?: string }>;

    // Direct Windows printing
    directPrintWindows: (filePath: string, printerName: string, paperSize: string, copies: number, colorMode?: string, printType?: string, nupPages?: number, nupOrientation?: string, orderMark?: any, printPrefs?: any) =>
      Promise<{ success: boolean, engine?: string, message?: string, error?: string }>;

    // 🔥 NEW: PDF functions
    getPdfInfo: (filePath: string) => Promise<{ success: boolean, info?: any, error?: string }>;
    printPdf: (filePath: string, printerName: string, paperSize: string, copies: number, colorMode?: string, printType?: string, nupPages?: number, nupOrientation?: string) =>
      Promise<{ success: boolean, message?: string, error?: string }>;
    findPdfReaders: () => Promise<{ success: boolean, readers?: any, error?: string }>;

    checkNativePrintEngine?: () => Promise<{
      success: boolean;
      available?: boolean;
      pdfToPrinterAvailable?: boolean;
      sumatraAvailable?: boolean;
      engine?: string;
      message?: string;
      error?: string;
    }>;

    // 🔥 NEW: MuPDF functions
    checkMuPDFInstalled: () => Promise<{ success: boolean, installed: boolean, version?: string, error?: string }>;

    // 🔥 NEW: cpdf functions
    checkCpdftInstalled: () => Promise<{ success: boolean, installed: boolean, version?: string, error?: string }>;



    // 🔥 NEW: Recipe-based PDF processing
    processPdfWithRecipe: (pdfUrl: string, recipe: any) => Promise<{
      success: boolean,
      processedPath?: string,
      processedUrl?: string,
      processed?: boolean,
      originalSize?: number,
      processedSize?: number,
      error?: string
    }>;
    saveTempProcessedPdf: (pdfBytes: Uint8Array) => Promise<{
      success: boolean,
      processedPath?: string,
      error?: string
    }>;

    // 📥 Download manager functions
    downloadStart: (jobId: string, fileUrl: string, filename: string) => Promise<{ success: boolean, filePath?: string, cached?: boolean, error?: string }>;
    downloadPause: (jobId: string) => Promise<{ success: boolean, error?: string }>;
    downloadResume: (jobId: string) => Promise<{ success: boolean, error?: string }>;
    downloadCancel: (jobId: string) => Promise<{ success: boolean, error?: string }>;
    downloadDelete: (jobId: string) => Promise<{ success: boolean, error?: string }>;
    downloadStatus: () => Promise<{ success: boolean, downloading?: any[], downloaded?: any[], error?: string }>;
    downloadGetPath: (jobId: string) => Promise<{ success: boolean, filePath?: string, error?: string }>;
    downloadIsReady: (jobId: string) => Promise<{ success: boolean, ready?: boolean, error?: string }>;
    onDownloadUpdate: (callback: (data: { downloading: any[], downloaded: any[] }) => void) => () => void;

    expandUrl: (url: string) => Promise<string>;
    fetchMapsPlaceAddress: (url: string) => Promise<{ address: string; expandedUrl: string }>;
    getMapsWindowUrl: () => Promise<string>;

    authGetSession: () => Promise<{ success: boolean; session?: unknown; error?: string }>;
    authSetSession: (session: unknown) => Promise<{ success: boolean; error?: string }>;
    authClearSession: () => Promise<{ success: boolean; error?: string }>;
    openExternalUrl: (url: string) => Promise<{ success: boolean; error?: string }>;
    partnerApiFetch: (
      path: string,
      options?: { method?: string; body?: unknown; headers?: Record<string, string> }
    ) => Promise<{ ok: boolean; status: number; data: unknown; error?: string }>;
    prepareOAuthRedirect: () => Promise<{ success: boolean; redirectUrl?: string; error?: string }>;
    stopOAuthRedirect: () => Promise<{ success: boolean }>;
    openOAuthSignIn: (url: string) => Promise<{ success: boolean; error?: string }>;
    onOAuthCallback: (callback: (url: string) => void) => () => void;

    onAppCloseRequested: (callback: () => void) => () => void;
    confirmAppQuit: () => Promise<{ success: boolean; error?: string }>;

    // 📂 Read local PDF file as base64 data URL (for PDF.js compatibility)
    readLocalPdf: (filePath: string) => Promise<{ success: boolean, dataUrl?: string, size?: number, error?: string }>;

    // 📱 WhatsApp Connect
    whatsappConnect: () => Promise<{ success: boolean }>;
    whatsappDisconnect: () => Promise<{ success: boolean }>;
    whatsappPause: (paused: boolean) => Promise<{ success: boolean; isPaused?: boolean; error?: string }>;
    whatsappResetQR: () => Promise<{ success: boolean; error?: string }>;
    whatsappLogoutAccount: () => Promise<{ success: boolean; error?: string }>;
    whatsappStatus: () => Promise<{
      success: boolean;
      status?: {
        status: string;
        qrCode: string | null;
        user: string | null;
        isPaused?: boolean;
        lastError?: string | null;
        statusDetail?: string | null;
      };
      error?: string;
    }>;
    whatsappGetJobs: () => Promise<{ success: boolean, jobs?: any[], error?: string }>;
    whatsappClearJobs: () => Promise<{ success: boolean; error?: string }>;
    whatsappRemoveJob: (jobId: string, options?: any) => Promise<{ success: boolean; error?: string }>;
    whatsappSetShopConfig: (config: {
      shopId?: string;
      ownerId?: string;
      userEmail?: string;
      printers?: any[];
      costs?: any[];
    }) => Promise<{ success: boolean; error?: string }>;
    whatsappSyncPaidJobs: (paidJobs: Array<{
      id: string;
      job_status?: string;
      shop_order_number?: number | null;
    }>) => Promise<{ success: boolean; updated?: boolean; error?: string }>;
    whatsappGetConnectHistory: (loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedPhones?: Record<string, number>;
      error?: string;
    }>;
    whatsappDeleteConnectHistory: (entryId: string, loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedPhones?: Record<string, number>;
      error?: string;
    }>;
    whatsappClearConnectHistory: (loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedPhones?: Record<string, number>;
      error?: string;
    }>;
    whatsappMergeConnectHistory: (remoteState: any, loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedPhones?: Record<string, number>;
      error?: string;
    }>;
    whatsappGetSharedFilesHistory: (loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedIds?: Record<string, number>;
      error?: string;
    }>;
    whatsappDeleteSharedFileHistory: (entryId: string, loginId?: string) => Promise<{
      success: boolean;
      blockedUnprinted?: boolean;
      loginId?: string;
      entries?: any[];
      deletedIds?: Record<string, number>;
      error?: string;
    }>;
    whatsappClearPrintedSharedHistory: (loginId?: string) => Promise<{
      success: boolean;
      removedCount?: number;
      loginId?: string;
      entries?: any[];
      deletedIds?: Record<string, number>;
      error?: string;
    }>;
    whatsappMergeSharedFilesHistory: (remoteState: any, loginId?: string) => Promise<{
      success: boolean;
      loginId?: string;
      entries?: any[];
      deletedIds?: Record<string, number>;
      error?: string;
    }>;
    
    onWhatsappQR: (callback: (qr: string) => void) => () => void;
    onWhatsappStatus: (callback: (status: any) => void) => () => void;
    onWhatsappJobs: (callback: (jobs: any[]) => void) => () => void;
    onWhatsappConnectHistory: (callback: (state: {
      loginId?: string;
      entries?: any[];
      deletedPhones?: Record<string, number>;
    }) => void) => () => void;
    onWhatsappSharedFilesHistory: (callback: (state: {
      loginId?: string;
      entries?: any[];
      deletedIds?: Record<string, number>;
    }) => void) => () => void;

    onUpdaterEvent?: (callback: (data: any) => void) => () => void;
    installUpdate?: () => Promise<{ success: boolean; error?: string }>;
    checkForUpdates?: () => Promise<{ success: boolean; error?: string }>;
    getAppVersion?: () => Promise<{ version: string }>;
    getUpdaterStatus?: () => Promise<{
      event: string;
      appVersion?: string;
      version?: string;
      percent?: number;
      message?: string;
      rawMessage?: string;
      retrying?: boolean;
      updatedAt?: number;
    }>;
    notifyUpdaterNetworkOnline?: () => Promise<{ success: boolean }>;
    getUpdateCompletedStatus?: () => Promise<boolean>;
    clearUpdateCompletedStatus?: () => Promise<boolean>;
  };
}