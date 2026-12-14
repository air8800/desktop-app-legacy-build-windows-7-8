const fs = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);
const { PDFDocument, degrees } = require('pdf-lib');
const { applyOrderIdentificationToPdfBytes, applyOrderIdentificationToDoc } = require('./orderIdentificationMark');
const {
  PAPER_SIZES: CONFIG_PAPER_SIZES,
  normalizePaperSizeKey,
  getPaperDimensionsInPoints,
} = require('./paperSizeConfig');

const TEMP_DIR = path.join(os.tmpdir(), 'xerox-print-jobs');

if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// Margin factor mapping matching PdfPreview screen settings
const resolveMarginFactor = (margin, defaultFactor = 1.0) => {
  if (margin === 'off') return 1.0;
  if (margin === 'low') return 0.97;
  if (margin === 'normal') return 0.92;
  if (typeof margin === 'number' && Number.isFinite(margin)) {
    return Math.max(0.5, Math.min(1.0, margin));
  }
  return defaultFactor;
};

// SumatraPDF path helpers
// Automatically selects the correct binary for the OS architecture:
//   - 64-bit Windows → SumatraPDF.exe     (x64 build)
//   - 32-bit Windows → SumatraPDF-3.6.1-32.exe  (x86 build, runs via WOW64 on 64-bit too)
const getSumatraPath = (isDev) => {
  const is32bit = process.arch === 'ia32';
  const sumatraExe = is32bit ? 'SumatraPDF-3.6.1-32.exe' : 'SumatraPDF.exe';
  console.log(`🔍 [SumatraPDF] OS arch: ${process.arch} → using: ${sumatraExe}`);

  const base = isDev
    ? path.join(__dirname, '..', 'extraResources')
    : path.join(process.resourcesPath, 'extraResources');

  return path.join(base, sumatraExe);
};

const isSumatraAvailable = (isDev) => {
  const sumatraPath = getSumatraPath(isDev);
  return fs.existsSync(sumatraPath);
};

// PDFtoPrinter.exe path helpers (for silent vector-preserving printing)
const getPDFtoPrinterPath = (isDev) => {
  if (isDev) {
    return path.join(__dirname, '..', 'extraResources', 'PDFtoPrinter.exe');
  } else {
    return path.join(process.resourcesPath, 'extraResources', 'PDFtoPrinter.exe');
  }
};

const isPDFtoPrinterAvailable = (isDev) => {
  const pdfToPrinterPath = getPDFtoPrinterPath(isDev);
  return fs.existsSync(pdfToPrinterPath);
};

// ============================================================================
// PRINT JOB LOCKING
// - PDFtoPrinter.exe uses a single-instance wrapper mutex internally, so only
//   its ~1-3s handoff to the Windows Spooler is serialized globally.
// - SumatraPDF runs independently per process, so each printer gets its own
//   per-printer queue lock -> 4 different printers submit concurrently.
// ============================================================================
let pdfToPrinterLockPromise = Promise.resolve();
const sumatraPrinterLocks = new Map();

const acquirePrintLock = () => {
  let releaseLock;
  const previousLock = pdfToPrinterLockPromise;
  pdfToPrinterLockPromise = new Promise(resolve => {
    releaseLock = resolve;
  });
  return {
    waitForTurn: previousLock,
    release: releaseLock
  };
};

const acquirePrinterLock = (printerName) => {
  const key = String(printerName || '__default__').toLowerCase();
  let releaseLock;
  const previousLock = sumatraPrinterLocks.get(key) || Promise.resolve();
  const nextLock = new Promise(resolve => {
    releaseLock = resolve;
  });
  sumatraPrinterLocks.set(key, nextLock);
  return {
    waitForTurn: previousLock,
    release: () => {
      releaseLock();
      if (sumatraPrinterLocks.get(key) === nextLock) {
        sumatraPrinterLocks.delete(key);
      }
    }
  };
};

/**
 * Kill stale PDFtoPrinter.exe only when recovering from exit code 11 inside the lock.
 */
const killStalePDFtoPrinter = async () => {
  try {
    await execPromise('taskkill /IM PDFtoPrinter.exe /F 2>nul', { timeout: 5000 });
    console.log('🔪 Cleared stuck PDFtoPrinter process on retry');
    await new Promise(resolve => setTimeout(resolve, 600));
  } catch {
    // No process to kill — that's fine
  }
};

const VIRTUAL_PRINTER_KEYWORDS = [
  'pdf', 'xps', 'fax', 'onenote', 'microsoft print', 'microsoft xps',
  'foxit', 'cutepdf', 'dopdf', 'bullzip', 'nitro', 'primopdf',
  'pdf24', 'pdfcreator', 'adobe pdf', 'send to', 'print to'
];

const isVirtualPrinterName = (printerName) => {
  const lower = String(printerName || '').toLowerCase();
  return VIRTUAL_PRINTER_KEYWORDS.some((kw) => lower.includes(kw));
};

// Print with PDFtoPrinter.exe (silent, vector-preserving via Windows GDI)
// Sends PDF directly to printer via PDFtoPrinter.exe (pdf-lib handles all preprocessing)
const printWithPDFtoPrinter = async (filePath, printerName, options = {}, isDev = true) => {
  const {
    copies = 1,
    paperSize = 'A4',
    colorMode = 'Color',
    nupOrientation = 'portrait'
  } = options;

  const pdfToPrinterPath = getPDFtoPrinterPath(isDev);
  const virtualPrinter = isVirtualPrinterName(printerName);

  if (!fs.existsSync(pdfToPrinterPath)) {
    throw new Error(`PDFtoPrinter.exe not found at: ${pdfToPrinterPath}`);
  }

  console.log('🖨️ Using PDFtoPrinter.exe for vector-preserving print...');
  console.log('📄 Settings:', { paperSize, colorMode, copies, nupOrientation, virtualPrinter });

  const printFilePath = filePath;

  // Set printer paper size on Windows 8+ (physical & virtual drivers, graceful no-op on Windows 7)
  try {
    await setPrinterPaperSize(printerName, paperSize);
  } catch (psError) {
    console.warn('⚠️ Could not set printer paper size:', psError.message);
  }

  // PDFtoPrinter.exe syntax: PDFtoPrinter.exe "filename" ["printername"]
  const command = `"${pdfToPrinterPath}" "${printFilePath}" "${printerName}"`;
  console.log('🖨️ Executing PDFtoPrinter command:', command);

  // Acquire submission lock to serialize PDFtoPrinter calls without blocking Sumatra jobs
  const lock = acquirePrintLock();
  await lock.waitForTurn;

  try {
    const MAX_RETRIES = virtualPrinter ? 1 : 3;
    let lastError;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        await execPromise(command, { timeout: virtualPrinter ? 120000 : 60000 });
        lastError = null;
        break;
      } catch (execError) {
        lastError = execError;
        // Exit code 11 = "PDFtoPrinter is already at work"
        if (!virtualPrinter && execError.code === 11 && attempt < MAX_RETRIES) {
          const delay = attempt * 1500;
          console.warn(`⚠️ PDFtoPrinter busy (attempt ${attempt}/${MAX_RETRIES}), clearing stale instance and retrying in ${delay / 1000}s...`);
          await killStalePDFtoPrinter();
          await new Promise(resolve => setTimeout(resolve, delay));
        } else {
          throw execError;
        }
      }
    }
    if (lastError) throw lastError;

    console.log('✅ PDFtoPrinter print job sent successfully');

    return {
      success: true,
      engine: 'PDFtoPrinter',
      command,
      message: `Print job sent to ${printerName} via PDFtoPrinter (Vector): ${copies} copies, ${paperSize}, ${colorMode}`
    };
  } catch (error) {
    console.error('❌ PDFtoPrinter printing failed:', error.message);
    throw error;
  } finally {
    lock.release();
  }
};

/**
 * Set printer paper size on Windows 8+ when Set-PrintConfiguration exists.
 * Skips silently on Windows 7 (where PrintManagement module doesn't exist).
 */
const setPrinterPaperSize = async (printerName, paperSize) => {
  const dimInfo = getPaperDimensionsInPoints(paperSize);
  const winPaperSize = dimInfo.windowsCode;
  if (!winPaperSize) {
    console.warn(`⚠️ No numeric Windows DMPAPER code for: ${paperSize}, skipping Set-PrintConfiguration`);
    return;
  }

  try {
    const escapedPrinter = printerName.replace(/'/g, "''");
    const psCommand = `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "if (Get-Command Set-PrintConfiguration -ErrorAction SilentlyContinue) { $cfg = Get-PrintConfiguration -PrinterName '${escapedPrinter}' -ErrorAction SilentlyContinue; if (-not $cfg -or ([int]$cfg.PaperSize -ne ${winPaperSize} -and [string]$cfg.PaperSize -ne '${dimInfo.windowsName}')) { Set-PrintConfiguration -PrinterName '${escapedPrinter}' -PaperSize ${winPaperSize} -ErrorAction Stop } }"`;
    await execPromise(psCommand, { timeout: 10000 });
    console.log(`✅ Printer paper size set: ${dimInfo.key} (${winPaperSize}) on ${printerName}`);
  } catch (error) {
    console.warn(`⚠️ Set-PrintConfiguration skipped/failed (non-critical): ${error.message}`);
  }
};

const PAPER_SIZES = {
  'A2': { width: 1190.55, height: 1683.78 },
  'A3': { width: 841.89, height: 1190.55 },
  'A4': { width: 595.28, height: 841.89 },
  'A5': { width: 419.53, height: 595.28 },
  'A6': { width: 297.64, height: 419.53 },
  'B4': { width: 728.50, height: 1031.81 },
  'B5': { width: 515.91, height: 728.50 },
  'Letter': { width: 612, height: 792 },
  'Legal': { width: 612, height: 1008 },
  'Executive': { width: 522, height: 756 },
  'Statement': { width: 396, height: 612 },
  'Tabloid': { width: 792, height: 1224 }
};

const createNupLayout = async (
  pdfBytes,
  nupPages,
  targetPaperSize = 'A4',
  nupOrientation = 'portrait',
  contentScale = 1.0,
  contentRotation = 0,
  marginFactor = 0.92,
  orderMark = null
) => {
  try {
    console.log(`📊 Creating ${nupPages}-up layout with pdf-lib (${nupOrientation}, marginFactor=${marginFactor})...`);

    if (nupPages === 1) {
      return pdfBytes;
    }

    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const newPdf = await PDFDocument.create();

    const sourcePages = sourcePdf.getPages();
    const pageCount = sourcePages.length;

    const dimInfo = getPaperDimensionsInPoints(targetPaperSize);
    const basePaperSize = { width: dimInfo.width, height: dimInfo.height };

    const isLandscape = nupOrientation === 'landscape';
    const targetSize = isLandscape
      ? { width: basePaperSize.height, height: basePaperSize.width }
      : { width: basePaperSize.width, height: basePaperSize.height };

    let cols, rows;
    switch (nupPages) {
      case 2:
        if (isLandscape) {
          cols = 2; rows = 1;
        } else {
          cols = 1; rows = 2;
        }
        break;
      case 4:
        cols = 2; rows = 2;
        break;
      case 6:
        if (isLandscape) {
          cols = 3; rows = 2;
        } else {
          cols = 2; rows = 3;
        }
        break;
      case 9:
        cols = 3; rows = 3;
        break;
      default:
        cols = 2; rows = 2;
    }

    // Match PdfPreview calculateNupLayout (36pt outer margin, 18pt cell gap; scaled down safely on tiny custom cards)
    const shortSide = Math.min(targetSize.width, targetSize.height);
    const outerMargin = shortSide < 300 ? Math.round(shortSide * 0.06) : 36;
    const cellGap = shortSide < 300 ? Math.round(shortSide * 0.03) : 18;
    const cellWidth = (targetSize.width - (2 * outerMargin) - ((cols - 1) * cellGap)) / cols;
    const cellHeight = (targetSize.height - (2 * outerMargin) - ((rows - 1) * cellGap)) / rows;

    // Batch-embed ALL pages ONCE before loop to prevent duplicate font/image bloat
    const embeddedPages = await newPdf.embedPages(sourcePages);

    for (let i = 0; i < pageCount; i += nupPages) {
      const newPage = newPdf.addPage([targetSize.width, targetSize.height]);

      for (let j = 0; j < nupPages && (i + j) < pageCount; j++) {
        const sourcePageIndex = i + j;
        const sourcePage = sourcePages[sourcePageIndex];
        const embeddedPage = embeddedPages[sourcePageIndex];

        const col = j % cols;
        const row = Math.floor(j / cols);

        const x = outerMargin + col * (cellWidth + cellGap);
        const y = targetSize.height - outerMargin - ((row + 1) * cellHeight) - (row * cellGap);

        const sourceDims = embeddedPage.scale(1);
        let effectiveWidth = sourceDims.width;
        let effectiveHeight = sourceDims.height;

        let pageRotation = (sourcePage.getRotation().angle + contentRotation) % 360;
        if (pageRotation === 90 || pageRotation === 270) {
          [effectiveWidth, effectiveHeight] = [effectiveHeight, effectiveWidth];
        }

        const scaleX = cellWidth / effectiveWidth;
        const scaleY = cellHeight / effectiveHeight;
        const scale = Math.min(scaleX, scaleY) * marginFactor * contentScale;

        const scaledWidth = sourceDims.width * scale;
        const scaledHeight = sourceDims.height * scale;

        let offsetX, offsetY;
        if (pageRotation === 90) {
          offsetX = (cellWidth + scaledHeight) / 2;
          offsetY = (cellHeight - scaledWidth) / 2;
        } else if (pageRotation === 270) {
          offsetX = (cellWidth - scaledHeight) / 2;
          offsetY = (cellHeight + scaledWidth) / 2;
        } else if (pageRotation === 180) {
          offsetX = (cellWidth + scaledWidth) / 2;
          offsetY = (cellHeight + scaledHeight) / 2;
        } else {
          offsetX = (cellWidth - scaledWidth) / 2;
          offsetY = (cellHeight - scaledHeight) / 2;
        }

        newPage.drawPage(embeddedPage, {
          x: x + offsetX,
          y: y + offsetY,
          width: scaledWidth,
          height: scaledHeight,
          rotate: degrees(pageRotation)
        });
      }

      // Rotate landscape sheets 270 deg so they print cleanly on portrait tray paper
      if (isLandscape) {
        newPage.setRotation(degrees(270));
      }

      // Yield briefly per sheet so main process stays responsive during heavy N-up assembly
      await new Promise((resolve) => setImmediate(resolve));
    }

    if (orderMark && orderMark.enabled !== false && orderMark.orderIdentification !== 'NONE') {
      await applyOrderIdentificationToDoc(newPdf, orderMark, targetPaperSize);
    }

    const newPdfBytes = await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
    console.log(`✅ N-up layout created: ${Math.ceil(pageCount / nupPages)} sheets (${nupOrientation}, size=${(newPdfBytes.length / 1024 / 1024).toFixed(2)} MB)`);
    return newPdfBytes;

  } catch (error) {
    console.error('❌ N-up layout creation failed:', error);
    return pdfBytes;
  }
};

const resizePdfToPaperSize = async (
  pdfBytes,
  targetPaperSize = 'A4',
  nupPages = 1,
  contentScale = 1.0,
  contentRotation = 0,
  marginFactor = 1.0,
  orderMark = null
) => {
  try {
    const dimInfo = getPaperDimensionsInPoints(targetPaperSize);
    const finalTargetSize = { width: dimInfo.width, height: dimInfo.height };
    console.log(`📄 Resizing PDF to ${dimInfo.key} (${finalTargetSize.width}x${finalTargetSize.height}pt, marginFactor=${marginFactor}, nupPages=${nupPages})...`);

    const startTime = Date.now();
    console.log(`📦 Input file size: ${(pdfBytes.length / 1024 / 1024).toFixed(2)} MB`);

    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const newPdf = await PDFDocument.create();

    const sourcePages = sourcePdf.getPages();

    // Check if ANY page actually needs resizing, rotation correction, or margin inset
    let needsProcessing = false;
    const hasMargin = Math.abs(marginFactor - 1.0) > 0.001;
    for (let i = 0; i < sourcePages.length; i++) {
      const sourcePage = sourcePages[i];
      const pageRotation = sourcePage.getRotation().angle;
      const box = typeof sourcePage.getCropBox === 'function' ? sourcePage.getCropBox() : sourcePage.getMediaBox();
      let sourceWidth = box.width;
      let sourceHeight = box.height;
      if (pageRotation === 90 || pageRotation === 270) {
        [sourceWidth, sourceHeight] = [sourceHeight, sourceWidth];
      }

      const widthDiff = Math.abs(sourceWidth - finalTargetSize.width);
      const heightDiff = Math.abs(sourceHeight - finalTargetSize.height);

      if (widthDiff > 1 || heightDiff > 1 || pageRotation !== 0 || contentScale !== 1.0 || contentRotation !== 0 || hasMargin) {
        needsProcessing = true;
        break;
      }
    }

    if (!needsProcessing) {
      console.log('✨ PDF matches target paper size, margin, and rotation perfectly. Skipping resize processing.');
      return pdfBytes;
    }

    // Batch embed all pages to PREVENT resource duplication (bloat fix)
    const embeddedPages = await newPdf.embedPages(sourcePages);

    for (let i = 0; i < sourcePages.length; i++) {
      const sourcePage = sourcePages[i];
      const embeddedPage = embeddedPages[i];

      let pageRotation = sourcePage.getRotation().angle;
      const embeddedDims = embeddedPage.scale(1);
      let sourceWidth = embeddedDims.width;
      let sourceHeight = embeddedDims.height;

      if (pageRotation === 90 || pageRotation === 270) {
        [sourceWidth, sourceHeight] = [sourceHeight, sourceWidth];
      }

      const sourceIsLandscape = sourceWidth > sourceHeight;
      const targetIsPortrait = finalTargetSize.width < finalTargetSize.height;

      const finalTargetWidth = finalTargetSize.width;
      const finalTargetHeight = finalTargetSize.height;

      if (contentRotation === 0) {
        if (sourceIsLandscape && targetIsPortrait) {
          console.log('🔄 Visual Landscape on Portrait Paper: Auto-rotating content 90° (to 270°) to fit.');
          if (pageRotation === 0 || pageRotation === 180) {
            pageRotation = 270;
          }
        }
      } else {
        pageRotation = (pageRotation + contentRotation) % 360;
      }

      const newPage = newPdf.addPage([finalTargetWidth, finalTargetHeight]);

      let effectiveWidth = embeddedDims.width;
      let effectiveHeight = embeddedDims.height;

      if (pageRotation === 90 || pageRotation === 270) {
        [effectiveWidth, effectiveHeight] = [effectiveHeight, effectiveWidth];
      }

      const scaleX = finalTargetWidth / effectiveWidth;
      const scaleY = finalTargetHeight / effectiveHeight;
      const scale = Math.min(scaleX, scaleY) * marginFactor * contentScale;

      const scaledWidth = embeddedDims.width * scale;
      const scaledHeight = embeddedDims.height * scale;

      let x, y;
      if (pageRotation === 90) {
        x = (finalTargetWidth + scaledHeight) / 2;
        y = (finalTargetHeight - scaledWidth) / 2;
      } else if (pageRotation === 270) {
        x = (finalTargetWidth - scaledHeight) / 2;
        y = (finalTargetHeight + scaledWidth) / 2;
      } else if (pageRotation === 180) {
        x = (finalTargetWidth + scaledWidth) / 2;
        y = (finalTargetHeight + scaledHeight) / 2;
      } else {
        x = (finalTargetWidth - scaledWidth) / 2;
        y = (finalTargetHeight - scaledHeight) / 2;
      }

      newPage.drawPage(embeddedPage, {
        x: x,
        y: y,
        width: scaledWidth,
        height: scaledHeight,
        rotate: degrees(pageRotation)
      });

      if (i % 4 === 3) {
        await new Promise((resolve) => setImmediate(resolve));
      }
    }

    if (orderMark && orderMark.enabled !== false && orderMark.orderIdentification !== 'NONE') {
      await applyOrderIdentificationToDoc(newPdf, orderMark, targetPaperSize);
    }

    const newPdfBytes = await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
    console.log(`📦 Output file size: ${(newPdfBytes.length / 1024 / 1024).toFixed(2)} MB (${(Date.now() - startTime) / 1000}s) → ${dimInfo.key}`);
    return newPdfBytes;

  } catch (error) {
    console.error('❌ PDF resize failed:', error);
    return pdfBytes;
  }
};

const duplicatePdfPages = async (pdfBytes, copies) => {
  if (copies <= 1) return { pdfBytes, duplicated: true };
  if (pdfBytes.length > 30 * 1024 * 1024) {
    console.log(`⚠️ Skipping in-memory page duplication for large PDF (${(pdfBytes.length / 1024 / 1024).toFixed(1)} MB)`);
    return { pdfBytes, duplicated: false };
  }
  try {
    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const sourcePages = sourcePdf.getPages();
    if (sourcePages.length * copies > 150) {
      console.log(`⚠️ Skipping in-memory page duplication (${sourcePages.length} pages * ${copies} copies = ${sourcePages.length * copies} > 150)`);
      return { pdfBytes, duplicated: false };
    }

    console.log(`📄 Duplicating PDF pages (${copies} copies) for single-copy spooler...`);
    const newPdf = await PDFDocument.create();

    const copiedPages = await newPdf.copyPages(sourcePdf, sourcePages.map((_, i) => i));

    for (let i = 0; i < copies; i++) {
      copiedPages.forEach((page) => newPdf.addPage(page));
    }

    const newPdfBytes = await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
    console.log(`✅ PDF pages duplicated (compressed). New size: ${(newPdfBytes.length / 1024 / 1024).toFixed(2)} MB`);
    return { pdfBytes: newPdfBytes, duplicated: true };
  } catch (error) {
    console.error('❌ PDF page duplication failed:', error);
    return { pdfBytes, duplicated: false };
  }
};

const processPdf = async (inputPath, options = {}) => {
  try {
    const {
      paperSize = 'A4',
      nupPages = 1,
      nupOrientation = 'portrait',
      colorMode = 'BW',
      orderMark = null,
      copies = 1,
      contentScale = 1.0,
      contentRotation = 0,
      margin = undefined,
      skipDuplication = false,
      selectedPages = null,
    } = options;

    const marginFactor = resolveMarginFactor(margin, nupPages > 1 ? 0.92 : 1.0);
    console.log('🔄 Processing PDF with pdf-lib:', {
      paperSize, nupPages, nupOrientation, colorMode, copies, margin, marginFactor, skipDuplication
    });

    const originalBuffer = await fs.promises.readFile(inputPath);
    let pdfBytes = originalBuffer;
    let preDuplicated = skipDuplication ? false : true;
    let modified = false;

    // Apply selected_pages filter if provided and not yet stripped
    if (Array.isArray(selectedPages) && selectedPages.length > 0) {
      try {
        const filterDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const total = filterDoc.getPageCount();
        const keepSet = new Set(selectedPages.map(Number).filter((p) => Number.isInteger(p) && p >= 1 && p <= total));
        if (keepSet.size > 0 && keepSet.size < total) {
          for (let idx = total - 1; idx >= 0; idx--) {
            if (!keepSet.has(idx + 1)) {
              filterDoc.removePage(idx);
            }
          }
          pdfBytes = await filterDoc.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
          modified = true;
        }
      } catch (selErr) {
        console.warn('⚠️ Failed to apply selectedPages filter:', selErr.message);
      }
    }

    const shouldStampOrderMark = Boolean(
      orderMark &&
      orderMark.enabled !== false &&
      orderMark.orderIdentification !== 'NONE'
    );
    let stampedInTransformPass = false;

    if (nupPages > 1) {
      const nupResult = await createNupLayout(pdfBytes, nupPages, paperSize, nupOrientation, contentScale, contentRotation, marginFactor, shouldStampOrderMark ? orderMark : null);
      if (nupResult !== pdfBytes) {
        modified = true;
        if (shouldStampOrderMark) stampedInTransformPass = true;
      }
      pdfBytes = nupResult;
    } else {
      const resizedResult = await resizePdfToPaperSize(pdfBytes, paperSize, nupPages, contentScale, contentRotation, marginFactor, shouldStampOrderMark ? orderMark : null);
      if (resizedResult !== pdfBytes) {
        modified = true;
        if (shouldStampOrderMark) stampedInTransformPass = true;
      }
      pdfBytes = resizedResult;
    }
    await new Promise((resolve) => setImmediate(resolve));

    if (copies > 1 && !skipDuplication) {
      const dupResult = await duplicatePdfPages(pdfBytes, copies);
      if (dupResult.duplicated) modified = true;
      pdfBytes = dupResult.pdfBytes;
      preDuplicated = dupResult.duplicated;
      await new Promise((resolve) => setImmediate(resolve));
    }

    if (shouldStampOrderMark && !stampedInTransformPass) {
      const stampedResult = await applyOrderIdentificationToPdfBytes(pdfBytes, orderMark, paperSize);
      if (stampedResult !== pdfBytes) modified = true;
      pdfBytes = stampedResult;
      console.log('🏷️ Order identification applied:', orderMark);
    } else if (shouldStampOrderMark && stampedInTransformPass) {
      console.log('🏷️ Order identification applied inline (single-pass compile)');
    } else {
      console.log('🏷️ Order identification skipped (disabled / NONE)');
    }

    // Fast path: when no PDF transformation or stamping was needed, print the original file directly!
    if (!modified) {
      console.log('⚡ Skipping redundant temp PDF rewrite (printing original vector PDF directly)');
      return {
        success: true,
        outputPath: inputPath,
        originalPath: inputPath,
        preDuplicated: false
      };
    }

    const timestamp = Date.now();
    const outputPath = path.join(TEMP_DIR, `processed_${timestamp}.pdf`);
    await fs.promises.writeFile(outputPath, pdfBytes);

    console.log('✅ PDF processing complete:', outputPath);
    return {
      success: true,
      outputPath,
      originalPath: inputPath,
      preDuplicated
    };

  } catch (error) {
    console.error('❌ PDF processing failed:', error);
    return {
      success: false,
      error: error.message,
      outputPath: inputPath,
      preDuplicated: false
    };
  }
};


const printWithSumatra = async (filePath, printerName, options = {}, isDev = true) => {
  const lock = acquirePrinterLock(printerName);
  await lock.waitForTurn;

  try {
    const {
      paperSize = 'A4',
      copies = 1,
      colorMode = 'BW',
      printType = 'Single',
      nupOrientation = 'portrait'
    } = options;

    const sumatraPath = getSumatraPath(isDev);

    if (!fs.existsSync(sumatraPath)) {
      throw new Error(`SumatraPDF not found at: ${sumatraPath}. Please place SumatraPDF.exe in extraResources folder.`);
    }

    const dimInfo = getPaperDimensionsInPoints(paperSize);
    const settingsParts = [];
    settingsParts.push(`${Math.max(1, Number(copies) || 1)}x`);
    settingsParts.push(`paper=${dimInfo.sumatraPaperArg}`);
    // Fit scales to printable bounds safely
    settingsParts.push('fit');
    // DISABLED: monochrome flag causes SumatraPDF to force monochrome bitmap processing;
    // B&W vs Color is handled cleanly via dedicated Windows printer queues / driver preferences.
    // settingsParts.push(colorMode === 'Color' ? 'color' : 'monochrome');
    settingsParts.push(String(printType).toLowerCase() === 'double' ? 'duplexlong' : 'simplex');

    if (nupOrientation === 'landscape') {
      settingsParts.push('landscape');
    }

    const printSettings = settingsParts.join(',');

    const command = `"${sumatraPath}" -print-to "${printerName}" -print-settings "${printSettings}" -silent "${filePath}"`;
    const virtualPrinter = isVirtualPrinterName(printerName);

    console.log('🖨️ Executing SumatraPDF command (per-printer parallel):', command);

    await execPromise(command, { timeout: virtualPrinter ? 120000 : 60000 });

    console.log('✅ SumatraPDF print job sent successfully');

    return {
      success: true,
      engine: 'SumatraPDF',
      command,
      message: `Print job sent to ${printerName} via SumatraPDF: ${dimInfo.key}, ${copies} copies, ${colorMode}, ${printType}`
    };

  } catch (error) {
    console.error('❌ SumatraPDF printing failed:', error);
    throw error;
  } finally {
    lock.release();
  }
};

const printPdfNatively = async (filePath, printerName, options = {}, isDev = true) => {
  try {
    const {
      paperSize = 'A4',
      copies = 1,
      colorMode = 'BW',
      printType = 'Single',
      nupPages = 1,
      nupOrientation = 'portrait',
      orderMark = null,
      margin = undefined,
      selectedPages = null,
      preferEngine = null
    } = options;

    const normalizedPaperSize = normalizePaperSizeKey(paperSize);
    const dimInfo = getPaperDimensionsInPoints(normalizedPaperSize);
    const isDoubleSided = String(printType).toLowerCase() === 'double';
    const copyCount = Math.max(1, Number(copies) || 1);

    console.log('🖨️ Native Print Engine - Starting print job:', {
      filePath,
      printerName,
      paperSize: normalizedPaperSize,
      copies: copyCount,
      colorMode,
      printType,
      nupPages,
      nupOrientation,
      margin
    });

    const hasPdfToPrinter = isPDFtoPrinterAvailable(isDev);
    const hasSumatra = isSumatraAvailable(isDev);

    if (!hasPdfToPrinter && !hasSumatra) {
      throw new Error('No print engine found. Please add PDFtoPrinter.exe or SumatraPDF.exe to extraResources/');
    }

    let printFilePath = filePath;

    // Detect page orientation & page count from PDF BEFORE processing
    let detectedLandscape = false;
    let sourcePageCount = 1;
    let rawFileSize = 0;
    try {
      const pdfBytes = fs.readFileSync(filePath);
      rawFileSize = pdfBytes.length;
      const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      sourcePageCount = pdfDoc.getPageCount();
      if (sourcePageCount > 0) {
        const firstPage = pdfDoc.getPage(0);
        const box = typeof firstPage.getCropBox === 'function' ? firstPage.getCropBox() : firstPage.getMediaBox();
        const rotation = firstPage.getRotation().angle;

        let effectiveWidth = box.width;
        let effectiveHeight = box.height;
        if (rotation === 90 || rotation === 270) {
          [effectiveWidth, effectiveHeight] = [effectiveHeight, effectiveWidth];
        }

        detectedLandscape = effectiveWidth > effectiveHeight;
      }
      console.log(`📐 PDF detected: ${sourcePageCount}p, ${detectedLandscape ? 'LANDSCAPE' : 'PORTRAIT'}, ${(rawFileSize / 1024 / 1024).toFixed(2)} MB`);
    } catch (detectError) {
      console.warn('⚠️ Could not detect page orientation:', detectError.message);
    }

    // Respect user/preview N-up orientation cleanly; if 2+ pages per sheet and portrait was default fallback, keep passed value
    const nupLayoutOrientation = nupPages > 1
      ? (nupOrientation || (detectedLandscape ? 'landscape' : 'landscape'))
      : (detectedLandscape ? 'landscape' : nupOrientation);

    // Smart Hybrid Engine routing:
    // - PDFtoPrinter.exe (Primary Vector): smallest vector spools for single-sided standard paper (1-copy / safely pre-duplicated)
    // - SumatraPDF.exe (Hybrid Parallel): handles Double-Sided (duplex), Extended/Custom paper sizes,
    //   and oversized multi-copy jobs cleanly with zero PDF copy duplication.
    const virtualPrinter = isVirtualPrinterName(printerName);
    const exceedsPreDupCap = copyCount > 1 && (rawFileSize > 30 * 1024 * 1024 || sourcePageCount * copyCount > 150);
    const needsSumatraFeatures =
      preferEngine === 'sumatra' ||
      isDoubleSided ||
      !dimInfo.isPdfToPrinterStandardSize ||
      (isDoubleSided && copyCount > 1) ||
      exceedsPreDupCap;

    const useSumatraPrimary = hasSumatra && (needsSumatraFeatures || !hasPdfToPrinter);

    // If SumatraPDF handles the job directly, pass copies natively (skip RAM duplication completely!)
    const processResult = await processPdf(filePath, {
      paperSize: normalizedPaperSize,
      nupPages,
      nupOrientation: nupLayoutOrientation,
      colorMode,
      orderMark,
      copies: copyCount,
      margin,
      skipDuplication: useSumatraPrimary || virtualPrinter,
      selectedPages
    });

    if (processResult.success) {
      printFilePath = processResult.outputPath;
      console.log('📄 Using processed PDF:', printFilePath);
    }
    const remainingCopies = (processResult.success && processResult.preDuplicated) ? 1 : copyCount;

    const cleanupTemp = () => {
      if (printFilePath !== filePath && fs.existsSync(printFilePath)) {
        setTimeout(() => {
          try {
            if (fs.existsSync(printFilePath)) fs.unlinkSync(printFilePath);
          } catch (e) { }
        }, 10000);
      }
    };

    // Path A: SumatraPDF when duplex / custom paper / native multi-copy / fallback required
    if (useSumatraPrimary) {
      console.log(`🚀 Using SumatraPDF (${isDoubleSided ? 'Duplex' : !dimInfo.isPdfToPrinterStandardSize ? 'Custom/Extended Size' : 'Multi-copy/Fallback'})...`);
      try {
        await printWithSumatra(printFilePath, printerName, {
          copies: remainingCopies,
          paperSize: normalizedPaperSize,
          colorMode,
          printType,
          nupOrientation: 'portrait'
        }, isDev);

        cleanupTemp();
        return {
          success: true,
          engine: 'SumatraPDF',
          message: `Print job sent to ${printerName} via SumatraPDF: ${copyCount} copies, ${dimInfo.key}, ${printType}, ${colorMode}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      } catch (sumatraError) {
        // Never launch a second engine for virtual PDF/OneNote printers (avoids duplicate Save As dialogs!)
        if (!hasPdfToPrinter || virtualPrinter) throw sumatraError;
        console.warn('⚠️ SumatraPDF failed, falling back to PDFtoPrinter:', sumatraError.message);
      }
    }

    // Path B: PDFtoPrinter.exe (Primary Vector Sender for single-sided standard jobs)
    if (hasPdfToPrinter) {
      // On multi-copy or virtual printer (never spawn N separate Save As dialogs!), send once cleanly via Sumatra if multi-copy
      if (remainingCopies > 1 && hasSumatra) {
        await printWithSumatra(printFilePath, printerName, {
          copies: remainingCopies,
          paperSize: normalizedPaperSize,
          colorMode,
          printType,
          nupOrientation: 'portrait'
        }, isDev);
        cleanupTemp();
        return {
          success: true,
          engine: 'SumatraPDF',
          message: `Print job sent to ${printerName} via SumatraPDF: ${copyCount} copies, ${dimInfo.key}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      }

      console.log('🚀 Using PDFtoPrinter (primary — vector-preserving)...');
      try {
        const dispatchLoops = virtualPrinter ? 1 : remainingCopies;
        for (let copyIdx = 0; copyIdx < dispatchLoops; copyIdx++) {
          await printWithPDFtoPrinter(printFilePath, printerName, {
            copies: copyCount,
            paperSize: normalizedPaperSize,
            colorMode,
            nupOrientation: 'portrait'
          }, isDev);
        }

        console.log('✅ PDFtoPrinter print succeeded!');
        cleanupTemp();
        return {
          success: true,
          engine: 'PDFtoPrinter',
          message: `Print job sent to ${printerName} via PDFtoPrinter (Vector): ${copyCount} copies${remainingCopies === 1 && copyCount > 1 ? ' (pre-duplicated)' : ''}, ${dimInfo.key}, ${colorMode}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      } catch (pdfToPrinterError) {
        // Do not launch a second engine on virtual PDF/OneNote printers (prevents duplicate Save dialogs)
        if (!hasSumatra || virtualPrinter) {
          throw pdfToPrinterError;
        }
        console.warn('⚠️ PDFtoPrinter failed. Falling back to SumatraPDF:', pdfToPrinterError.message);
        await printWithSumatra(printFilePath, printerName, {
          copies: remainingCopies,
          paperSize: normalizedPaperSize,
          colorMode,
          printType,
          nupOrientation: 'portrait'
        }, isDev);

        cleanupTemp();
        return {
          success: true,
          engine: 'SumatraPDF',
          message: `Print job sent to ${printerName} via SumatraPDF (Fallback): ${copyCount} copies, ${dimInfo.key}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      }
    }

    throw new Error('No working print engine found.');

  } catch (error) {
    console.error('❌ Native Print Engine failed:', error);
    return {
      success: false,
      error: error.message,
      message: `Print failed: ${error.message}`
    };
  }
};

const cleanupTempFiles = () => {
  try {
    if (fs.existsSync(TEMP_DIR)) {
      const files = fs.readdirSync(TEMP_DIR);
      const now = Date.now();
      const maxAge = 60 * 60 * 1000;

      let cleanedCount = 0;

      for (const file of files) {
        const filePath = path.join(TEMP_DIR, file);
        const stats = fs.statSync(filePath);

        if (now - stats.mtime.getTime() > maxAge) {
          fs.unlinkSync(filePath);
          cleanedCount++;
        }
      }

      console.log(`🧹 Cleaned up ${cleanedCount} old temp files`);
      return { success: true, cleanedCount };
    }

    return { success: true, cleanedCount: 0 };
  } catch (error) {
    console.error('❌ Cleanup failed:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  printPdfNatively,
  processPdf,
  createNupLayout,
  resizePdfToPaperSize,
  isSumatraAvailable,
  getSumatraPath,
  cleanupTempFiles,
  PAPER_SIZES,
  resolveMarginFactor,
  // PDFtoPrinter functions (primary — vector-preserving GDI wrapper)
  getPDFtoPrinterPath,
  isPDFtoPrinterAvailable,
  printWithPDFtoPrinter
};
