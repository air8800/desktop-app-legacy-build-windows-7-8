const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { PDFDocument, degrees } = require('pdf-lib');
const { applyOrderIdentificationToPdfBytes, applyOrderIdentificationToDoc } = require('./orderIdentificationMark');
const {
  normalizePaperSizeKey,
  getPaperDimensionsInPoints,
  addCustomPaperSize,
} = require('./paperSizeConfig');

const TEMP_DIR = path.join(os.tmpdir(), 'xerox-print-jobs');

if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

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

const yieldToEventLoop = () => new Promise((resolve) => setImmediate(resolve));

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

const inspectLoadedPdf = (sourcePdf, rawFileSize) => {
  const sourcePageCount = sourcePdf.getPageCount();
  let detectedLandscape = false;
  let firstPageWidthPt = 595.28;
  let firstPageHeightPt = 841.89;

  if (sourcePageCount > 0) {
    const firstPage = sourcePdf.getPage(0);
    const box = typeof firstPage.getCropBox === 'function' ? firstPage.getCropBox() : firstPage.getMediaBox();
    const rotation = firstPage.getRotation().angle;
    let effectiveWidth = box.width;
    let effectiveHeight = box.height;
    if (rotation === 90 || rotation === 270) {
      [effectiveWidth, effectiveHeight] = [effectiveHeight, effectiveWidth];
    }
    firstPageWidthPt = effectiveWidth;
    firstPageHeightPt = effectiveHeight;
    detectedLandscape = effectiveWidth > effectiveHeight;
  }

  return {
    sourcePageCount,
    detectedLandscape,
    firstPageWidthPt,
    firstPageHeightPt,
    rawFileSize
  };
};

const buildNupPagesIntoDoc = async (
  newPdf,
  sourcePages,
  nupPages,
  targetPaperSize = 'A4',
  nupOrientation = 'portrait',
  contentScale = 1.0,
  contentRotation = 0,
  marginFactor = 0.92,
  repeatCount = 1
) => {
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
      if (isLandscape) { cols = 2; rows = 1; } else { cols = 1; rows = 2; }
      break;
    case 4:
      cols = 2; rows = 2;
      break;
    case 6:
      if (isLandscape) { cols = 3; rows = 2; } else { cols = 2; rows = 3; }
      break;
    case 9:
      cols = 3; rows = 3;
      break;
    default:
      cols = 2; rows = 2;
  }

  const shortSide = Math.min(targetSize.width, targetSize.height);
  const outerMargin = shortSide < 300 ? Math.round(shortSide * 0.06) : 36;
  const cellGap = shortSide < 300 ? Math.round(shortSide * 0.03) : 18;
  const cellWidth = (targetSize.width - (2 * outerMargin) - ((cols - 1) * cellGap)) / cols;
  const cellHeight = (targetSize.height - (2 * outerMargin) - ((rows - 1) * cellGap)) / rows;

  // Batch-embed all active source pages ONCE respecting explicit CropBox bounds & zero double-bloat
  const cropBoxes = sourcePages.map((sp) => {
    const box = typeof sp.getCropBox === 'function' ? sp.getCropBox() : sp.getMediaBox();
    return {
      left: box.x || 0,
      bottom: box.y || 0,
      right: (box.x || 0) + box.width,
      top: (box.y || 0) + box.height
    };
  });
  const embeddedPages = await newPdf.embedPages(sourcePages, cropBoxes);

  for (let copyIdx = 0; copyIdx < repeatCount; copyIdx++) {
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

        const pageRotation = (sourcePage.getRotation().angle + contentRotation) % 360;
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

      if (isLandscape) {
        newPage.setRotation(degrees(270));
      }

      await yieldToEventLoop();
    }
  }
};

const checkPagesNeedResize = (sourcePages, targetPaperSize, contentScale = 1.0, contentRotation = 0, marginFactor = 1.0) => {
  const dimInfo = getPaperDimensionsInPoints(targetPaperSize);
  const finalTargetSize = { width: dimInfo.width, height: dimInfo.height };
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
      return true;
    }
  }
  return false;
};

const buildResizedPagesIntoDoc = async (
  newPdf,
  sourcePages,
  targetPaperSize = 'A4',
  contentScale = 1.0,
  contentRotation = 0,
  marginFactor = 1.0,
  repeatCount = 1
) => {
  const dimInfo = getPaperDimensionsInPoints(targetPaperSize);
  const finalTargetWidth = dimInfo.width;
  const finalTargetHeight = dimInfo.height;
  const cropBoxes = sourcePages.map((sp) => {
    const box = typeof sp.getCropBox === 'function' ? sp.getCropBox() : sp.getMediaBox();
    return {
      left: box.x || 0,
      bottom: box.y || 0,
      right: (box.x || 0) + box.width,
      top: (box.y || 0) + box.height
    };
  });
  const embeddedPages = await newPdf.embedPages(sourcePages, cropBoxes);

  for (let copyIdx = 0; copyIdx < repeatCount; copyIdx++) {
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
      const targetIsPortrait = finalTargetWidth < finalTargetHeight;

      if (contentRotation === 0) {
        if (sourceIsLandscape && targetIsPortrait) {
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
        x,
        y,
        width: scaledWidth,
        height: scaledHeight,
        rotate: degrees(pageRotation)
      });

      if (i % 4 === 3) {
        await yieldToEventLoop();
      }
    }
  }
};

/**
 * Reads input PDF ONCE, extracts orientation & page metrics, decides engine routing
 * if routingContext is provided, and compiles N-up / resize / page filter / copies /
 * order ID into a single-pass save cleanly off the main thread.
 */
const compilePrintPdf = async (inputPath, options = {}) => {
  try {
    const startTime = Date.now();
    const {
      paperSize = 'A4',
      nupPages = 1,
      nupOrientation,
      colorMode = 'BW',
      orderMark = null,
      copies = 1,
      contentScale = 1.0,
      contentRotation = 0,
      margin = undefined,
      selectedPages = null,
      routingContext = null,
      customPaperSizes = null,
    } = options;

    if (Array.isArray(customPaperSizes)) {
      customPaperSizes.forEach(addCustomPaperSize);
    }

    const normalizedPaperSize = normalizePaperSizeKey(paperSize);
    const dimInfo = getPaperDimensionsInPoints(normalizedPaperSize);
    const copyCount = Math.max(1, Number(copies) || 1);
    const marginFactor = resolveMarginFactor(margin, nupPages > 1 ? 0.92 : 1.0);

    // SINGLE FILE READ + SINGLE PDF PARSE (strictly reject password-protected PDFs!)
    const originalBuffer = await fs.promises.readFile(inputPath);
    const rawFileSize = originalBuffer.length;
    let sourcePdf;
    try {
      sourcePdf = await PDFDocument.load(originalBuffer);
    } catch (loadErr) {
      const msg = String(loadErr?.message || '').toLowerCase();
      if (msg.includes('encrypt') || msg.includes('password')) {
        throw new Error('PDF_ENCRYPTED: This PDF is password-protected or locked. Please ask the customer for an unlocked file.');
      }
      throw loadErr;
    }
    const metadata = inspectLoadedPdf(sourcePdf, rawFileSize);
    const allPages = sourcePdf.getPages();
    const totalPages = allPages.length;

    // Resolve page filter in memory without intermediate save/reload
    let activeIndices = allPages.map((_, idx) => idx);
    let hasPageFilter = false;
    if (Array.isArray(selectedPages) && selectedPages.length > 0 && totalPages > 0) {
      const keepSet = new Set(selectedPages.map(Number).filter((p) => Number.isInteger(p) && p >= 1 && p <= totalPages));
      if (keepSet.size > 0 && keepSet.size < totalPages) {
        activeIndices = activeIndices.filter((idx) => keepSet.has(idx + 1));
        hasPageFilter = true;
      }
    }
    const activePages = hasPageFilter ? activeIndices.map((idx) => allPages[idx]) : allPages;
    const effectivePageCount = activePages.length;

    const resolvedNupOrientation = nupPages > 1
      ? (nupOrientation || 'landscape')
      : (metadata.detectedLandscape ? 'landscape' : (nupOrientation || 'portrait'));

    // Determine engine routing upfront using single-read metrics
    let useSumatraPrimary = false;
    if (routingContext) {
      const {
        hasSumatra = false,
        hasPdfToPrinter = false,
        isDoubleSided = false,
        isPdfToPrinterStandardSize = dimInfo.isPdfToPrinterStandardSize,
        preferEngine = null,
        needsSumatraForPaperChange = false,
      } = routingContext;

      const needsColorEnforcement =
        String(colorMode).toLowerCase() !== 'color' && routingContext.supportsColor !== false;
      const exceedsPreDupCap = copyCount > 1 && (rawFileSize > 30 * 1024 * 1024 || effectivePageCount * copyCount > 150);
      const needsSumatraFeatures =
        preferEngine === 'sumatra' ||
        isDoubleSided ||
        !isPdfToPrinterStandardSize ||
        needsSumatraForPaperChange ||
        needsColorEnforcement ||
        (isDoubleSided && copyCount > 1) ||
        exceedsPreDupCap;

      useSumatraPrimary = Boolean(hasSumatra && (needsSumatraFeatures || !hasPdfToPrinter));
    }

    const skipDuplication = typeof options.skipDuplication === 'boolean'
      ? options.skipDuplication
      : (useSumatraPrimary || Boolean(routingContext?.isVirtual));

    const isDoubleSided = Boolean(routingContext?.isDoubleSided);
    const shouldStampOrderMark = Boolean(
      orderMark &&
      orderMark.enabled !== false &&
      orderMark.orderIdentification !== 'NONE'
    );

    const outPagesPerCopy = nupPages > 1 ? Math.ceil(effectivePageCount / nupPages) : effectivePageCount;
    const canPreDuplicate =
      copyCount > 1 &&
      !skipDuplication &&
      rawFileSize <= 30 * 1024 * 1024 &&
      outPagesPerCopy * copyCount <= 150;
    const repeatCount = canPreDuplicate ? copyCount : 1;
    const preDuplicated = copyCount > 1 ? canPreDuplicate : false;

    // For multi-copy physical prints using SEPARATE_SLIP, print 1 cover slip separately once
    // instead of printing N duplicate cover slips!
    const splitSeparateSlipMultiCopy = Boolean(
      shouldStampOrderMark &&
      orderMark.orderIdentification === 'SEPARATE_SLIP' &&
      copyCount > 1 &&
      !preDuplicated
    );
    const docOrderMark = splitSeparateSlipMultiCopy
      ? null
      : (shouldStampOrderMark ? { ...orderMark, isDoubleSided } : null);

    const needsResize = nupPages <= 1 && checkPagesNeedResize(
      activePages,
      normalizedPaperSize,
      contentScale,
      contentRotation,
      marginFactor
    );

    const useObjectStreams = rawFileSize <= 5 * 1024 * 1024;
    let outBytes = null;
    let modified = false;

    if (nupPages > 1) {
      const newPdf = await PDFDocument.create();
      await buildNupPagesIntoDoc(
        newPdf,
        activePages,
        nupPages,
        normalizedPaperSize,
        resolvedNupOrientation,
        contentScale,
        contentRotation,
        marginFactor,
        repeatCount
      );
      if (docOrderMark) {
        await applyOrderIdentificationToDoc(newPdf, docOrderMark, normalizedPaperSize);
      }
      outBytes = await newPdf.save({ useObjectStreams });
      modified = true;
    } else if (needsResize) {
      const newPdf = await PDFDocument.create();
      await buildResizedPagesIntoDoc(
        newPdf,
        activePages,
        normalizedPaperSize,
        contentScale,
        contentRotation,
        marginFactor,
        repeatCount
      );
      if (docOrderMark) {
        await applyOrderIdentificationToDoc(newPdf, docOrderMark, normalizedPaperSize);
      }
      outBytes = await newPdf.save({ useObjectStreams });
      modified = true;
    } else if (canPreDuplicate) {
      const newPdf = await PDFDocument.create();
      const copied = await newPdf.copyPages(sourcePdf, activeIndices);
      for (let copyIdx = 0; copyIdx < copyCount; copyIdx++) {
        copied.forEach((p) => newPdf.addPage(p));
        await yieldToEventLoop();
      }
      if (docOrderMark) {
        await applyOrderIdentificationToDoc(newPdf, docOrderMark, normalizedPaperSize);
      }
      outBytes = await newPdf.save({ useObjectStreams });
      modified = true;
    } else {
      let stamped = false;
      if (hasPageFilter) {
        const keepSet = new Set(activeIndices);
        for (let idx = totalPages - 1; idx >= 0; idx--) {
          if (!keepSet.has(idx)) {
            sourcePdf.removePage(idx);
          }
        }
        modified = true;
      }
      if (docOrderMark) {
        stamped = await applyOrderIdentificationToDoc(sourcePdf, docOrderMark, normalizedPaperSize);
        if (stamped) modified = true;
      }
      if (modified) {
        outBytes = await sourcePdf.save({ useObjectStreams });
      }
    }

    const resultPayload = {
      success: true,
      originalPath: inputPath,
      preDuplicated,
      printSeparateSlipOnce: splitSeparateSlipMultiCopy,
      metadata: {
        ...metadata,
        effectivePageCount,
        nupLayoutOrientation: resolvedNupOrientation,
        compiledWithMargins: Boolean(nupPages > 1 || marginFactor < 0.999)
      },
      routing: {
        useSumatraPrimary,
        skipDuplication
      }
    };

    if (!modified || !outBytes) {
      console.log(`⚡ Single-pass compile: fast path (no rewrite, ${(Date.now() - startTime)}ms)`);
      return {
        ...resultPayload,
        outputPath: inputPath,
        skippedRewrite: true
      };
    }

    const outputPath = path.join(TEMP_DIR, `processed_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.pdf`);
    await fs.promises.writeFile(outputPath, outBytes);
    console.log(`✅ Single-pass compile complete: ${(outBytes.length / 1024 / 1024).toFixed(2)} MB in ${((Date.now() - startTime) / 1000).toFixed(2)}s -> ${outputPath}`);

    return {
      ...resultPayload,
      outputPath,
      skippedRewrite: false
    };
  } catch (error) {
    console.error('❌ compilePrintPdf failed:', error);
    return {
      success: false,
      error: error.message,
      outputPath: inputPath,
      originalPath: inputPath,
      preDuplicated: false,
      metadata: {
        sourcePageCount: 1,
        effectivePageCount: 1,
        detectedLandscape: false,
        rawFileSize: 0,
        nupLayoutOrientation: options?.nupPages > 1 ? 'landscape' : 'portrait'
      },
      routing: {
        useSumatraPrimary: false,
        skipDuplication: Boolean(options?.skipDuplication)
      }
    };
  }
};

// Backwards-compatible standalone wrappers using the shared helpers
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
    if (nupPages === 1) return pdfBytes;
    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const newPdf = await PDFDocument.create();
    await buildNupPagesIntoDoc(
      newPdf,
      sourcePdf.getPages(),
      nupPages,
      targetPaperSize,
      nupOrientation,
      contentScale,
      contentRotation,
      marginFactor,
      1
    );
    if (orderMark && orderMark.enabled !== false && orderMark.orderIdentification !== 'NONE') {
      await applyOrderIdentificationToDoc(newPdf, orderMark, targetPaperSize);
    }
    return await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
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
    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const sourcePages = sourcePdf.getPages();
    if (!checkPagesNeedResize(sourcePages, targetPaperSize, contentScale, contentRotation, marginFactor)) {
      return pdfBytes;
    }
    const newPdf = await PDFDocument.create();
    await buildResizedPagesIntoDoc(
      newPdf,
      sourcePages,
      targetPaperSize,
      contentScale,
      contentRotation,
      marginFactor,
      1
    );
    if (orderMark && orderMark.enabled !== false && orderMark.orderIdentification !== 'NONE') {
      await applyOrderIdentificationToDoc(newPdf, orderMark, targetPaperSize);
    }
    return await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
  } catch (error) {
    console.error('❌ PDF resize failed:', error);
    return pdfBytes;
  }
};

const duplicatePdfPages = async (pdfBytes, copies) => {
  if (copies <= 1) return { pdfBytes, duplicated: true };
  if (pdfBytes.length > 30 * 1024 * 1024) {
    return { pdfBytes, duplicated: false };
  }
  try {
    const sourcePdf = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
    const sourcePages = sourcePdf.getPages();
    if (sourcePages.length * copies > 150) {
      return { pdfBytes, duplicated: false };
    }
    const newPdf = await PDFDocument.create();
    const copiedPages = await newPdf.copyPages(sourcePdf, sourcePages.map((_, i) => i));
    for (let i = 0; i < copies; i++) {
      copiedPages.forEach((page) => newPdf.addPage(page));
    }
    const newPdfBytes = await newPdf.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
    return { pdfBytes: newPdfBytes, duplicated: true };
  } catch (error) {
    console.error('❌ PDF page duplication failed:', error);
    return { pdfBytes, duplicated: false };
  }
};

const processPdf = async (inputPath, options = {}) => {
  return await compilePrintPdf(inputPath, options);
};

module.exports = {
  TEMP_DIR,
  PAPER_SIZES,
  resolveMarginFactor,
  compilePrintPdf,
  processPdf,
  createNupLayout,
  resizePdfToPaperSize,
  duplicatePdfPages,
  applyOrderIdentificationToPdfBytes
};
