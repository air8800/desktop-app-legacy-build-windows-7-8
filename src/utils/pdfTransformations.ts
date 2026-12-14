import { PDFDocument } from 'pdf-lib';
import { getCachedPdfDocument } from './pdfUtils';
import { PageSetting } from '../types';

// Paper size dimensions in points (1 point = 1/72 inch)
export const PAPER_SIZES: Record<string, { width: number; height: number; label: string }> = {
  A2: { width: 1191, height: 1684, label: 'A2 (420 × 594 mm)' },
  A3: { width: 842, height: 1191, label: 'A3 (297 × 420 mm)' },
  A4: { width: 595, height: 842, label: 'A4 (210 × 297 mm)' },
  A5: { width: 420, height: 595, label: 'A5 (148 × 210 mm)' },
  A6: { width: 298, height: 420, label: 'A6 (105 × 148 mm)' },
  B4: { width: 729, height: 1032, label: 'B4 (257 × 364 mm)' },
  B5: { width: 516, height: 729, label: 'B5 (182 × 257 mm)' },
  Letter: { width: 612, height: 792, label: 'Letter (8.5 × 11 inches)' },
  Legal: { width: 612, height: 1008, label: 'Legal (8.5 × 14 inches)' },
  Executive: { width: 522, height: 756, label: 'Executive (7.25 × 10.5 inches)' },
  Statement: { width: 396, height: 612, label: 'Statement (5.5 × 8.5 inches)' },
  Tabloid: { width: 792, height: 1224, label: 'Tabloid (11 × 17 inches)' }
};

export type PaperSizeKey = keyof typeof PAPER_SIZES;

export const getPreviewPaperDimensions = (paperSize: string): { width: number; height: number; label: string } => {
  if (PAPER_SIZES[paperSize]) return PAPER_SIZES[paperSize];
  const ci = Object.keys(PAPER_SIZES).find((k) => k.toLowerCase() === String(paperSize || '').toLowerCase());
  if (ci) return PAPER_SIZES[ci];
  try {
    const customRaw = localStorage.getItem('custom-paper-sizes');
    if (customRaw) {
      const list = JSON.parse(customRaw);
      if (Array.isArray(list)) {
        const match = list.find((s: any) => s && (s.key === paperSize || s.name === paperSize));
        if (match && Number(match.width) > 0 && Number(match.height) > 0) {
          const factor = match.unit === 'in' ? 72 : 72 / 25.4;
          return {
            width: Math.round(Number(match.width) * factor),
            height: Math.round(Number(match.height) * factor),
            label: `${match.name || match.key} (${match.width} × ${match.height} ${match.unit || 'mm'})`,
          };
        }
      }
    }
  } catch {
    // ignore storage parse issues
  }
  return PAPER_SIZES.A4;
};

/**
 * Get the list of pages that are actually active (not excluded)
 */
export const getEffectivePages = (totalPages: number, excludedPages: number[] = []): number[] => {
  const excludedSet = new Set(excludedPages);
  return Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => !excludedSet.has(p));
};

/**
 * Calculate total number of sheets for N-up printing
 */
export const calculateTotalSheets = (totalPages: number, nupPages: number, excludedPages: number[] = []): number => {
  const activeCount = totalPages - excludedPages.length;
  if (nupPages <= 1) return activeCount;
  return Math.ceil(activeCount / nupPages);
};

/**
 * Get all page numbers that should appear on a given sheet
 */
export const getSheetPages = (sheetNumber: number, nupPages: number, totalPages: number, excludedPages: number[] = []): number[] => {
  const effectivePages = getEffectivePages(totalPages, excludedPages);
  const startIndex = (sheetNumber - 1) * nupPages;
  return effectivePages.slice(startIndex, Math.min(startIndex + nupPages, effectivePages.length));
};

/**
 * Get the starting page number for a given sheet
 */
export const getSheetStartPage = (sheetNumber: number, nupPages: number, totalPages: number, excludedPages: number[] = []): number => {
  const pages = getSheetPages(sheetNumber, nupPages, totalPages, excludedPages);
  return pages.length > 0 ? pages[0] : 1;
};

/**
 * Get which sheet contains a given page number
 */
export const getSheetFromPage = (pageNumber: number, nupPages: number, totalPages: number, excludedPages: number[] = []): number => {
  const effectivePages = getEffectivePages(totalPages, excludedPages);
  const index = effectivePages.indexOf(pageNumber);
  if (index === -1) return 1;
  return Math.floor(index / nupPages) + 1;
};

/**
 * Apply grayscale filter to canvas for B&W preview
 */
export const applyGrayscaleFilter = (canvas: HTMLCanvasElement): void => {
  const context = canvas.getContext('2d');
  if (!context) return;

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    // Use luminance calculation for accurate grayscale conversion
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    data[i] = gray;     // Red
    data[i + 1] = gray; // Green
    data[i + 2] = gray; // Blue
    // Alpha channel (data[i + 3]) remains unchanged
  }

  context.putImageData(imageData, 0, 0);
};

/**
 * Adaptive background & shadow cleaner for photographed/dark scanned PDF pages.
 * Estimates smooth local paper brightness on a coarse grid and lifts dark gray/yellowish
 * camera shadows to crisp paper white while keeping text & ink dark and sharp.
 */
export const applyScanCleanFilter = (
  canvas: HTMLCanvasElement,
  strength: number = 65,
  keepColor: boolean = true
): void => {
  const clampedStrength = Math.max(0, Math.min(100, strength));
  if (clampedStrength <= 0) return;

  const context = canvas.getContext('2d');
  if (!context) return;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 4 || h < 4) return;

  const imageData = context.getImageData(0, 0, w, h);
  const data = imageData.data;

  // Finer coarse grid (~16px cells) for accurate local illumination estimation even in folds & corners
  const cols = Math.max(10, Math.min(56, Math.round(w / 16)));
  const rows = Math.max(12, Math.min(72, Math.round(h / 16)));
  const gridBg = new Float32Array(cols * rows);
  const cellW = w / cols;
  const cellH = h / rows;

  const hist = new Uint16Array(64);
  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(h, Math.floor((gy + 1) * cellH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(w, Math.floor((gx + 1) * cellW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));
      hist.fill(0);
      let samples = 0;
      for (let y = y0; y < y1; y += stepY) {
        const rowOff = y * w * 4;
        for (let x = x0; x < x1; x += stepX) {
          const i = rowOff + x * 4;
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          const bin = Math.max(0, Math.min(63, lum >> 2));
          hist[bin]++;
          samples++;
        }
      }
      // ~80th percentile captures true local paper luminance while resisting text strokes & bright edge slivers
      const target = Math.max(1, Math.floor(samples * 0.80));
      let acc = 0;
      let bgBin = 63;
      for (let b = 0; b < 64; b++) {
        acc += hist[b];
        if (acc >= target) {
          bgBin = b;
          break;
        }
      }
      gridBg[gy * cols + gx] = Math.max(38, bgBin * 4 + 2);
    }
  }

  // Repair tiny isolated dark-ink blocks surrounded by bright paper, while preserving true corners/edges/creases
  const cleanedGrid = new Float32Array(gridBg);
  for (let gy = 1; gy < rows - 1; gy++) {
    for (let gx = 1; gx < cols - 1; gx++) {
      const idx = gy * cols + gx;
      const center = gridBg[idx];
      let brightNeighbors = 0;
      let neighborSum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nv = gridBg[(gy + dy) * cols + (gx + dx)];
          if (nv >= center + 48) brightNeighbors++;
          neighborSum += nv;
        }
      }
      if (brightNeighbors >= 6) {
        cleanedGrid[idx] = neighborSum / 8;
      }
    }
  }

  // Bilateral 5x5 smooth so uneven shadows stay crisp along folds/corners without bright neighbors washing out shadow tracking
  const smoothedBg = new Float32Array(cols * rows);
  for (let gy = 0; gy < rows; gy++) {
    for (let gx = 0; gx < cols; gx++) {
      const center = cleanedGrid[gy * cols + gx];
      let sum = 0;
      let wSum = 0;
      for (let dy = -2; dy <= 2; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= rows) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const nx = gx + dx;
          if (nx < 0 || nx >= cols) continue;
          const nv = cleanedGrid[ny * cols + nx];
          const diff = nv - center;
          const spatialW = 1 / (1 + dx * dx + dy * dy);
          const rangeW = Math.exp(-(diff * diff) / (2 * 34 * 34));
          const weight = spatialW * rangeW;
          sum += nv * weight;
          wSum += weight;
        }
      }
      smoothedBg[gy * cols + gx] = wSum > 0 ? sum / wSum : center;
    }
  }

  const sNorm = clampedStrength / 100;
  // Progressive curve starting near neutral at 0% so 5% / 9% / 14% / 20% clean gently without over-bleaching
  const whiteCutoff = 0.96 - 0.28 * sNorm;
  const blackFloor = 0.03 + 0.22 * sNorm;
  const invSpan = 1 / Math.max(0.10, whiteCutoff - blackFloor);
  const contrastGamma = 1.00 + 0.40 * sNorm;

  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / cellH - 0.5;
    const y0 = Math.max(0, Math.min(rows - 1, Math.floor(fy)));
    const y1 = Math.min(rows - 1, y0 + 1);
    const wy = Math.max(0, Math.min(1, fy - y0));

    const rOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      const fx = (x + 0.5) / cellW - 0.5;
      const x0 = Math.max(0, Math.min(cols - 1, Math.floor(fx)));
      const x1 = Math.min(cols - 1, x0 + 1);
      const wx = Math.max(0, Math.min(1, fx - x0));

      const b00 = smoothedBg[y0 * cols + x0];
      const b10 = smoothedBg[y0 * cols + x1];
      const b01 = smoothedBg[y1 * cols + x0];
      const b11 = smoothedBg[y1 * cols + x1];
      const localBg = (b00 * (1 - wx) + b10 * wx) * (1 - wy) + (b01 * (1 - wx) + b11 * wx) * wy;

      const i = rOff + x * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const ratio = lum / localBg;

      // Dark outer-edge camera border / deep shadowed vignette corner with minimal detail shouldn't crush nearby paper
      if (ratio >= whiteCutoff) {
        data[i] = 255;
        data[i + 1] = 255;
        data[i + 2] = 255;
      } else {
        let t = Math.max(0, Math.min(1, (ratio - blackFloor) * invSpan));
        t = Math.pow(t, contrastGamma);
        const targetLum = t * 255;
        if (!keepColor) {
          const v = Math.max(0, Math.min(255, Math.round(targetLum)));
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
        } else {
          // Desaturate upper paper tones softly so yellow/warm paper casts near margins vanish cleanly while vivid ink keeps color
          const grayLum = Math.max(0, Math.min(255, targetLum));
          const factor = lum > 4 ? targetLum / lum : 0;
          const cr = Math.max(0, Math.min(255, r * factor));
          const cg = Math.max(0, Math.min(255, g * factor));
          const cb = Math.max(0, Math.min(255, b * factor));
          const neutralBlend = t > 0.45 ? Math.min(1, Math.pow((t - 0.45) / 0.55, 1.15)) : 0;
          data[i] = Math.round(cr * (1 - neutralBlend) + grayLum * neutralBlend);
          data[i + 1] = Math.round(cg * (1 - neutralBlend) + grayLum * neutralBlend);
          data[i + 2] = Math.round(cb * (1 - neutralBlend) + grayLum * neutralBlend);
        }
      }
    }
  }

  context.putImageData(imageData, 0, 0);
};

/**
 * Computes whether a rendered page canvas looks like a photographed/shadowed dark scan
 * rather than a clean digital white PDF or solid dark graphic, returning recommended
 * scanClean strength (0 = clean/off, 48 = Light, 68 = Med, 86 = Strong).
 */
export const analyzeCanvasForDarkScan = (canvas: HTMLCanvasElement): number => {
  const ctx = canvas.getContext('2d');
  if (!ctx) return 0;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 16 || h < 16) return 0;

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  const cols = 8;
  const rows = 10;
  const cellW = w / cols;
  const cellH = h / rows;
  const hist = new Uint16Array(64);
  const cellPaper: number[] = [];
  let edgeSum = 0;
  let edgeCnt = 0;
  let centerSum = 0;
  let centerCnt = 0;
  let brightWhiteCells = 0;
  let grayShadowCells = 0;
  let inkedShadowCells = 0;

  for (let gy = 0; gy < rows; gy++) {
    const y0 = Math.floor(gy * cellH);
    const y1 = Math.min(h, Math.floor((gy + 1) * cellH));
    const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
    for (let gx = 0; gx < cols; gx++) {
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.min(w, Math.floor((gx + 1) * cellW));
      const stepX = Math.max(1, Math.floor((x1 - x0) / 8));

      hist.fill(0);
      let samples = 0;
      for (let y = y0; y < y1; y += stepY) {
        const rowOff = y * w * 4;
        for (let x = x0; x < x1; x += stepX) {
          const i = rowOff + x * 4;
          const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          hist[Math.max(0, Math.min(63, lum >> 2))]++;
          samples++;
        }
      }
      if (samples === 0) continue;

      const t15 = Math.max(1, Math.floor(samples * 0.15));
      const t88 = Math.max(1, Math.floor(samples * 0.88));
      let acc = 0;
      let bin15 = 0;
      let bin88 = 63;
      let got15 = false;
      for (let b = 0; b < 64; b++) {
        acc += hist[b];
        if (!got15 && acc >= t15) {
          bin15 = b;
          got15 = true;
        }
        if (acc >= t88) {
          bin88 = b;
          break;
        }
      }

      const p15 = bin15 * 4 + 2;
      const p88 = bin88 * 4 + 2;
      cellPaper.push(p88);
      const isEdgeOrCorner = gy === 0 || gy === rows - 1 || gx === 0 || gx === cols - 1;
      if (isEdgeOrCorner) {
        edgeSum += p88;
        edgeCnt++;
      } else {
        centerSum += p88;
        centerCnt++;
      }
      if (p88 >= 238) brightWhiteCells++;
      if (p88 >= 72 && p88 < 236) {
        grayShadowCells++;
        if (p88 - p15 >= 18) inkedShadowCells++;
      }
    }
  }

  if (cellPaper.length === 0) return 0;
  const sorted = [...cellPaper].sort((a, b) => a - b);
  const medianPaper = sorted[Math.floor(sorted.length * 0.5)];
  const p10Paper = sorted[Math.floor(sorted.length * 0.1)];
  const p90Paper = sorted[Math.floor(sorted.length * 0.9)];
  const totalCells = cellPaper.length;

  const whiteFraction = brightWhiteCells / totalCells;
  const shadowFraction = grayShadowCells / totalCells;
  const inkedShadowFraction = inkedShadowCells / totalCells;
  const unevenness = p90Paper - p10Paper;
  const edgeMean = edgeCnt > 0 ? edgeSum / edgeCnt : medianPaper;
  const centerMean = centerCnt > 0 ? centerSum / centerCnt : medianPaper;
  const hasDarkEdgeOrCornerVignette =
    edgeMean < centerMean - 22 && p10Paper < 195 && grayShadowCells >= Math.max(4, Math.floor(totalCells * 0.12));

  // Clean digital PDFs have mostly pure white paper background without dark corner/edge vignette
  if (medianPaper >= 238 && whiteFraction >= 0.72 && !hasDarkEdgeOrCornerVignette) {
    return 0;
  }

  // Solid very-dark graphics without text/paper contrast should stay untouched
  if (medianPaper < 70 && inkedShadowFraction < 0.15) {
    return 0;
  }

  const looksLikeDarkPhotoScan =
    hasDarkEdgeOrCornerVignette
    || (shadowFraction >= 0.30 && (inkedShadowFraction >= 0.12 || medianPaper >= 115))
    || (medianPaper < 232 && unevenness >= 20 && shadowFraction >= 0.20);

  if (!looksLikeDarkPhotoScan) {
    return 0;
  }

  // Keep Auto dark cleanup gentle and strictly capped at 20% max (user can manually increase beyond 20%)
  if (medianPaper >= 198 && edgeMean >= 165) return 7;
  if (medianPaper >= 152 && edgeMean >= 120) return 12;
  return 20;
};

/**
 * Samples up to 3 representative pages at lightweight resolution to detect whether a PDF
 * contains dark camera shadows and returns recommended scanClean strength (0 if clean).
 */
export const detectPdfDarkScanStrength = async (
  fileUrl: string,
  totalPages: number
): Promise<number> => {
  if (!fileUrl || totalPages <= 0) return 0;
  try {
    const pdfDocument = await getCachedPdfDocument(fileUrl);
    const samplePages = Array.from(new Set([
      1,
      totalPages > 2 ? Math.ceil(totalPages / 2) : 1,
      totalPages > 1 ? totalPages : 1
    ])).slice(0, 3);

    const detectedValues: number[] = [];
    for (const p of samplePages) {
      const page = await pdfDocument.getPage(p);
      const baseVp = page.getViewport({ scale: 1.0, rotation: page.rotate || 0 });
      const sampleScale = Math.max(0.12, Math.min(0.45, 180 / Math.max(1, baseVp.width)));
      const vp = page.getViewport({ scale: sampleScale, rotation: page.rotate || 0 });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(16, Math.round(vp.width));
      canvas.height = Math.max(16, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: ctx,
        viewport: vp,
        intent: 'display',
        annotationMode: 0
      }).promise;

      detectedValues.push(analyzeCanvasForDarkScan(canvas));
    }

    const positives = detectedValues.filter((v) => v > 0).sort((a, b) => a - b);
    if (positives.length === 0) return 0;
    return positives[Math.floor(positives.length / 2)];
  } catch (err) {
    console.warn('Auto dark-scan detection skipped:', err);
    return 0;
  }
};

/**
 * Generates a PDF byte buffer where pages with scanClean > 0 are rendered & shadow-cleaned
 * at crisp ~200 DPI while untouched pages are copied cleanly as original vectors.
 */
export const applyScanCleanToPdfBytes = async (
  fileUrl: string,
  scanClean: PageSetting<number>,
  keepColor: boolean = true,
  onProgress?: (done: number, total: number) => void
): Promise<Uint8Array> => {
  const pdfDocProxy = await getCachedPdfDocument(fileUrl);
  const rawBytes = await pdfDocProxy.getData();
  const srcPdf = await PDFDocument.load(rawBytes, { ignoreEncryption: true });
  const outPdf = await PDFDocument.create();
  const total = pdfDocProxy.numPages;
  const dpiScale = 200 / 72; // ~200 DPI crisp scan output

  for (let p = 1; p <= total; p++) {
    const strength = scanClean?.overrides?.[p] ?? scanClean?.global ?? 0;
    if (strength <= 0) {
      const [copied] = await outPdf.copyPages(srcPdf, [p - 1]);
      outPdf.addPage(copied);
    } else {
      const pageProxy = await pdfDocProxy.getPage(p);
      const baseViewport = pageProxy.getViewport({ scale: 1.0, rotation: 0 });
      const renderViewport = pageProxy.getViewport({ scale: dpiScale, rotation: 0 });

      const pageCanvas = document.createElement('canvas');
      pageCanvas.width = Math.max(1, Math.round(renderViewport.width));
      pageCanvas.height = Math.max(1, Math.round(renderViewport.height));
      const ctx = pageCanvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
        await pageProxy.render({
          canvasContext: ctx,
          viewport: renderViewport,
          intent: 'display',
          annotationMode: 0
        }).promise;
        applyScanCleanFilter(pageCanvas, strength, keepColor);
      }

      // Async off-thread JPEG encoding + yield frame so the app UI stays smooth
      const jpgBlob: Blob | null = await new Promise((resolve) =>
        pageCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.91)
      );
      const jpgBytes = jpgBlob
        ? new Uint8Array(await jpgBlob.arrayBuffer())
        : new Uint8Array(0);
      const embeddedJpg = await outPdf.embedJpg(jpgBytes);
      const outPage = outPdf.addPage([baseViewport.width, baseViewport.height]);
      outPage.drawImage(embeddedJpg, {
        x: 0,
        y: 0,
        width: baseViewport.width,
        height: baseViewport.height
      });
      if (pageProxy.rotate) {
        const srcPage = srcPdf.getPage(p - 1);
        outPage.setRotation(srcPage.getRotation());
      }
      // Help browser release temp canvas backing memory immediately
      pageCanvas.width = 0;
      pageCanvas.height = 0;
    }
    onProgress?.(p, total);
    // Yield to browser event loop between pages so scrolling/buttons never freeze
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return outPdf.save({ useObjectStreams: total <= 5 });
};

/**
 * Calculate dimensions for N-up layout
 */
export const calculateNupLayout = (
  paperSize: PaperSizeKey,
  nupPages: number,
  orientation: 'portrait' | 'landscape'
): {
  paperWidth: number;
  paperHeight: number;
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
  margin: number;
  gap: number;
} => {
  const paper = getPreviewPaperDimensions(String(paperSize));
  let paperWidth = paper.width;
  let paperHeight = paper.height;

  // Swap dimensions for landscape orientation
  if (orientation === 'landscape') {
    [paperWidth, paperHeight] = [paperHeight, paperWidth];
  }

  // Define margin and gap (match nativePrintEngine createNupLayout proportionally)
  const shortSide = Math.min(paperWidth, paperHeight);
  const margin = shortSide < 300 ? Math.round(shortSide * 0.06) : 36;
  const gap = shortSide < 300 ? Math.round(shortSide * 0.03) : 18;

  let columns = 1;
  let rows = 1;

  // Calculate grid layout based on N-up value
  if (nupPages === 2) {
    columns = 2;
    rows = 1;
  } else if (nupPages === 4) {
    columns = 2;
    rows = 2;
  } else if (nupPages === 6) {
    columns = 3;
    rows = 2;
  } else if (nupPages === 9) {
    columns = 3;
    rows = 3;
  }

  // Calculate cell dimensions
  const availableWidth = paperWidth - (2 * margin) - ((columns - 1) * gap);
  const availableHeight = paperHeight - (2 * margin) - ((rows - 1) * gap);
  const cellWidth = availableWidth / columns;
  const cellHeight = availableHeight / rows;

  return {
    paperWidth,
    paperHeight,
    columns,
    rows,
    cellWidth,
    cellHeight,
    margin,
    gap
  };
};

/**
 * Render PDF page with high quality and proper scaling for high-DPI displays
 */
export const renderHighQualityPdfPage = async (
  fileUrl: string,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number = 1.0,
  devicePixelRatio: number = window.devicePixelRatio || 1,
  preventStyleResize: boolean = false
): Promise<void> => {
  try {
    console.log('ðŸ–¼ï¸ Rendering single page:', { pageNumber, scale });

    const pdfDocument = await getCachedPdfDocument(fileUrl);

    // Validate page number
    if (pageNumber < 1 || pageNumber > pdfDocument.numPages) {
      throw new Error(`Invalid page number ${pageNumber}. Document has ${pdfDocument.numPages} pages.`);
    }

    const page = await pdfDocument.getPage(pageNumber);

    // Use moderate quality multiplier to prevent crashes and improve performance
    const qualityMultiplier = Math.min(1.5, devicePixelRatio);
    const viewport = page.getViewport({ scale: scale * qualityMultiplier });
    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('Could not get canvas context');
    }

    // Set canvas size for high quality rendering
    canvas.width = viewport.width;
    canvas.height = viewport.height;

    if (!preventStyleResize) {
      canvas.style.width = `${viewport.width / qualityMultiplier}px`;
      canvas.style.height = `${viewport.height / qualityMultiplier}px`;
    }

    // Clear canvas first with white background
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);

    // Enable image smoothing for better quality
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';

    // Render the page with optimal settings
    const renderContext = {
      canvasContext: context,
      viewport: viewport,
      intent: 'display',
      renderInteractiveForms: false,
      annotationMode: 0
    };

    await page.render(renderContext).promise;

    console.log('âœ¨ High-quality PDF page rendered:', {
      pageNumber,
      scale: scale.toFixed(2),
      dpr: devicePixelRatio,
      canvasSize: { width: canvas.width, height: canvas.height },
      displaySize: { width: canvas.style.width, height: canvas.style.height }
    });
  } catch (error) {
    console.error('Error rendering high-quality PDF page:', error);
    throw error;
  }
};

/**
 * Renders an unclipped single-page PDF bitmap (crop + rotation + scan-clean ready)
 * for smooth GPU drag/scale previews inside a clipped paper frame in PdfPreview.
 */
export const renderSinglePageContentBitmap = async (
  fileUrl: string,
  pageNumber: number,
  targetCanvas: HTMLCanvasElement,
  paperSize: PaperSizeKey,
  scale: number = 1.0,
  devicePixelRatio: number = 1.0,
  marginFactor: number = 0.92,
  contentScale?: PageSetting<number>,
  contentRotation?: PageSetting<number>,
  contentCrop?: PageSetting<CropRect | null>,
  scanClean?: PageSetting<number>,
  keepColor: boolean = true
): Promise<{ baseDrawW: number; baseDrawH: number; paperWidth: number; paperHeight: number }> => {
  const pdfDocument = await getCachedPdfDocument(fileUrl);
  const paper = getPreviewPaperDimensions(String(paperSize));
  const pScale = Math.max(0.5, contentScale?.overrides?.[pageNumber] ?? contentScale?.global ?? 1.0);
  const pRotation = contentRotation?.overrides?.[pageNumber] ?? contentRotation?.global ?? 0;
  const pCrop = contentCrop?.overrides?.[pageNumber] ?? contentCrop?.global ?? null;

  const page = await pdfDocument.getPage(pageNumber);
  const absoluteRotation = (page.rotate + pRotation) % 360;
  const baseViewport = page.getViewport({ scale: 1.0, rotation: absoluteRotation });

  const contentW = baseViewport.width;
  const contentH = baseViewport.height;
  let effectiveW = contentW;
  let effectiveH = contentH;
  let pdfCrop: { x: number; y: number; w: number; h: number } | null = null;

  if (pCrop) {
    let cx = pCrop.x, cy = pCrop.y, cw = pCrop.width, ch = pCrop.height;
    if (absoluteRotation === 90) {
      cx = 1 - pCrop.y - pCrop.height;
      cy = pCrop.x;
      cw = pCrop.height;
      ch = pCrop.width;
    } else if (absoluteRotation === 180) {
      cx = 1 - pCrop.x - pCrop.width;
      cy = 1 - pCrop.y - pCrop.height;
    } else if (absoluteRotation === 270) {
      cx = pCrop.y;
      cy = 1 - pCrop.x - pCrop.width;
      cw = pCrop.height;
      ch = pCrop.width;
    }
    pdfCrop = { x: cx, y: cy, w: cw, h: ch };
    effectiveW = cw * contentW;
    effectiveH = ch * contentH;
  }

  const baseFitScale = Math.min((paper.width * marginFactor) / effectiveW, (paper.height * marginFactor) / effectiveH);
  const baseDrawW = effectiveW * baseFitScale;
  const baseDrawH = effectiveH * baseFitScale;

  // Render full unclipped page bitmap scaled cleanly for current zoom & content scale (capped to keep GPU sharp without freezing)
  const qualityMultiplier = Math.min(1.5, devicePixelRatio);
  const renderScaleFactor = Math.min(baseFitScale * Math.max(1.0, pScale) * scale * qualityMultiplier, baseFitScale * 4.5);
  const fullViewport = page.getViewport({ scale: renderScaleFactor, rotation: absoluteRotation });

  const fullTempCanvas = document.createElement('canvas');
  fullTempCanvas.width = Math.max(1, Math.round(fullViewport.width));
  fullTempCanvas.height = Math.max(1, Math.round(fullViewport.height));
  const tempCtx = fullTempCanvas.getContext('2d');
  if (!tempCtx) throw new Error('Could not get temp canvas context');

  tempCtx.imageSmoothingEnabled = true;
  tempCtx.imageSmoothingQuality = 'high';
  await page.render({
    canvasContext: tempCtx,
    viewport: fullViewport,
    intent: 'display',
    annotationMode: 0
  }).promise;

  const pScanClean = scanClean?.overrides?.[pageNumber] ?? scanClean?.global ?? 0;
  if (pScanClean > 0) {
    applyScanCleanFilter(fullTempCanvas, pScanClean, keepColor);
  }

  let sx = 0, sy = 0, sw = fullTempCanvas.width, sh = fullTempCanvas.height;
  if (pdfCrop) {
    sx = Math.max(0, Math.round(pdfCrop.x * fullTempCanvas.width));
    sy = Math.max(0, Math.round(pdfCrop.y * fullTempCanvas.height));
    sw = Math.max(1, Math.round(pdfCrop.w * fullTempCanvas.width));
    sh = Math.max(1, Math.round(pdfCrop.h * fullTempCanvas.height));
  }

  targetCanvas.width = sw;
  targetCanvas.height = sh;
  const outCtx = targetCanvas.getContext('2d');
  if (!outCtx) throw new Error('Could not get content canvas context');
  outCtx.clearRect(0, 0, sw, sh);
  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = 'high';
  outCtx.drawImage(fullTempCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  return {
    baseDrawW,
    baseDrawH,
    paperWidth: paper.width,
    paperHeight: paper.height
  };
};

/**
 * Render N-up layout preview
 */
export const renderNupPreview = async (
  fileUrl: string,
  sheetNumber: number,
  canvas: HTMLCanvasElement,
  paperSize: PaperSizeKey,
  nupPages: number,
  orientation: 'portrait' | 'landscape',
  scale: number = 1.0,
  totalPdfPages: number,
  preventStyleResize: boolean = false,
  marginFactor: number = 0.95,
  contentScale?: PageSetting<number>,
  contentRotation?: PageSetting<number>,
  contentOffsetX?: PageSetting<number>,
  contentOffsetY?: PageSetting<number>,
  excludedPages: number[] = [],
  contentCrop?: PageSetting<{ x: number, y: number, width: number, height: number } | null>,
  scanClean?: PageSetting<number>,
  keepColor: boolean = true
): Promise<void> => {
  try {
    console.log('ðŸ”§ Starting N-up render:', { sheetNumber, nupPages, orientation, paperSize });

    const layout = calculateNupLayout(paperSize, nupPages, orientation);
    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('Could not get canvas context');
    }

    // Use moderate quality multiplier to prevent crashes and improve performance
    const qualityMultiplier = Math.min(1.5, window.devicePixelRatio || 1);
    const displayScale = scale * qualityMultiplier;

    // Set canvas size
    canvas.width = layout.paperWidth * displayScale;
    canvas.height = layout.paperHeight * displayScale;

    if (!preventStyleResize) {
      canvas.style.width = `${layout.paperWidth * scale}px`;
      canvas.style.height = `${layout.paperHeight * scale}px`;
    }

    // Clear canvas with white background
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);

    // Enable high quality rendering
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';

    // Draw paper border (subtle)
    context.strokeStyle = '#e0e0e0';
    context.lineWidth = 1 * displayScale;
    context.strokeRect(0, 0, canvas.width, canvas.height);

    // Load PDF document
    console.log('ðŸ“„ Loading PDF document...');
    const pdfDocument = await getCachedPdfDocument(fileUrl);
    console.log(`ðŸ“š PDF loaded: ${totalPdfPages} pages total`);

    // Get the pages that should appear on this sheet, respecting exclusions
    const pagesToRender = getSheetPages(sheetNumber, nupPages, totalPdfPages, excludedPages);
    console.log(`ðŸŽ¯ Rendering sheet ${sheetNumber} with pages:`, pagesToRender);

    // Render each page in the N-up grid
    let pageIndex = 0;

    outerLoop: for (let row = 0; row < layout.rows; row++) {
      for (let col = 0; col < layout.columns; col++) {
        // Stop if we've rendered all pages for this sheet
        if (pageIndex >= pagesToRender.length) {
          console.log(`âœ‹ Stopping at page index ${pageIndex} - all sheet pages rendered`);
          break outerLoop;
        }

        const currentPage = pagesToRender[pageIndex];

        try {
          console.log(`ðŸŽ¨ Rendering page ${currentPage} at position [${row}, ${col}]`);

          // Calculate position for this cell
          const x = (layout.margin + col * (layout.cellWidth + layout.gap)) * displayScale;
          const y = (layout.margin + row * (layout.cellHeight + layout.gap)) * displayScale;

          // Get the page
          const page = await pdfDocument.getPage(currentPage);

          // Extract page-specific settings or fallback to globals
          const pScale = contentScale?.overrides?.[currentPage] ?? contentScale?.global ?? 1.0;
          const pRotation = contentRotation?.overrides?.[currentPage] ?? contentRotation?.global ?? 0;
          const pOffsetX = contentOffsetX?.overrides?.[currentPage] ?? contentOffsetX?.global ?? 0;
          const pOffsetY = contentOffsetY?.overrides?.[currentPage] ?? contentOffsetY?.global ?? 0;
          const pCrop = contentCrop?.overrides?.[currentPage] ?? contentCrop?.global ?? null;

          // Calculate scale to fit in cell while maintaining aspect ratio
          const absoluteRotation = (page.rotate + pRotation) % 360;
          const baseViewport = page.getViewport({ scale: 1.0, rotation: absoluteRotation });
          
          let effectiveW = baseViewport.width;
          let effectiveH = baseViewport.height;
          let pdfCrop = null;

          if (pCrop) {
            let cx = pCrop.x, cy = pCrop.y, cw = pCrop.width, ch = pCrop.height;
            
            if (absoluteRotation === 90) {
              cx = 1 - pCrop.y - pCrop.height;
              cy = pCrop.x;
              cw = pCrop.height;
              ch = pCrop.width;
            } else if (absoluteRotation === 180) {
              cx = 1 - pCrop.x - pCrop.width;
              cy = 1 - pCrop.y - pCrop.height;
            } else if (absoluteRotation === 270) {
              cx = pCrop.y;
              cy = 1 - pCrop.x - pCrop.width;
              cw = pCrop.height;
              ch = pCrop.width;
            }

            pdfCrop = { x: cx, y: cy, w: cw, h: ch };
            effectiveW = cw * baseViewport.width;
            effectiveH = ch * baseViewport.height;
          }

          const scaleX = (layout.cellWidth * displayScale) / effectiveW;
          const scaleY = (layout.cellHeight * displayScale) / effectiveH;
          const pageScale = Math.min(scaleX, scaleY) * marginFactor * pScale;

          const scaledViewport = page.getViewport({ scale: pageScale, rotation: absoluteRotation });

          // Create temporary canvas for this page
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = scaledViewport.width;
          tempCanvas.height = scaledViewport.height;

          const tempContext = tempCanvas.getContext('2d');
          if (!tempContext) {
            console.warn(`âš ï¸ Could not get context for page ${currentPage}`);
            pageIndex++;
            continue;
          }

          // Clear temp canvas
          tempContext.clearRect(0, 0, tempCanvas.width, tempCanvas.height);
          tempContext.imageSmoothingEnabled = true;
          tempContext.imageSmoothingQuality = 'high';

          // Render page to temporary canvas
          await page.render({
            canvasContext: tempContext,
            viewport: scaledViewport,
            intent: 'display',
            renderInteractiveForms: false,
            annotationMode: 0
          }).promise;

          const pScanClean = scanClean?.overrides?.[currentPage] ?? scanClean?.global ?? 0;
          if (pScanClean > 0) {
            applyScanCleanFilter(tempCanvas, pScanClean, keepColor);
          }

          let sourceX = 0;
          let sourceY = 0;
          let sourceW = tempCanvas.width;
          let sourceH = tempCanvas.height;

          if (pdfCrop) {
            sourceX = pdfCrop.x * tempCanvas.width;
            sourceY = pdfCrop.y * tempCanvas.height;
            sourceW = pdfCrop.w * tempCanvas.width;
            sourceH = pdfCrop.h * tempCanvas.height;
          }

          // Calculate centered position in cell
          const drawW = effectiveW * pageScale;
          const drawH = effectiveH * pageScale;
          const offsetX = x + ((layout.cellWidth * displayScale - drawW) / 2);
          const offsetY = y + ((layout.cellHeight * displayScale - drawH) / 2);

          const finalOffsetX = offsetX + (pOffsetX * displayScale);
          const finalOffsetY = offsetY + (pOffsetY * displayScale);

          // Draw the rendered page onto main canvas
          context.save();
          context.imageSmoothingEnabled = true;
          context.imageSmoothingQuality = 'high';
          context.drawImage(tempCanvas, sourceX, sourceY, sourceW, sourceH, finalOffsetX, finalOffsetY, drawW, drawH);
          context.restore();

          // Draw cell border
          context.save();
          context.strokeStyle = '#d0d0d0';
          context.lineWidth = 0.5 * displayScale;
          context.strokeRect(x, y, layout.cellWidth * displayScale, layout.cellHeight * displayScale);
          context.restore();

          console.log(`âœ… Page ${currentPage} rendered successfully`);

          pageIndex++;
        } catch (pageError) {
          console.error(`âŒ Error rendering page ${currentPage}:`, pageError);
          pageIndex++;
          continue;
        }
      }
    }

    console.log('âœ¨ N-up layout rendered:', {
      nupPages,
      orientation,
      paperSize,
      layout: `${layout.columns}x${layout.rows}`,
      sheetNumber,
      pagesRendered: pagesToRender
    });
  } catch (error) {
    console.error('Error rendering N-up preview:', error);
    throw error;
  }
};

/**
 * Draw paper size boundary overlay
 */
export const drawPaperBoundary = (
  canvas: HTMLCanvasElement,
  paperSize: PaperSizeKey,
  scale: number = 1.0
): void => {
  const context = canvas.getContext('2d');
  if (!context) return;

  const paper = getPreviewPaperDimensions(String(paperSize));
  const devicePixelRatio = window.devicePixelRatio || 1;
  const displayScale = scale * devicePixelRatio;

  // Save current context state
  context.save();

  // Draw paper outline
  context.strokeStyle = '#2563eb';
  context.lineWidth = 2 * displayScale;
  context.setLineDash([10 * displayScale, 5 * displayScale]);
  context.strokeRect(0, 0, paper.width * displayScale, paper.height * displayScale);

  // Add paper size label
  context.fillStyle = '#2563eb';
  context.font = `bold ${12 * displayScale}px Arial`;
  const label = paper.label;
  context.fillText(label, 10 * displayScale, 20 * displayScale);

  // Restore context state
  context.restore();
};

/**
 * Calculate optimal scale for displaying PDF with N-up layout
 */
export const calculateNupOptimalScale = (
  paperSize: PaperSizeKey,
  nupPages: number,
  orientation: 'portrait' | 'landscape',
  containerWidth: number,
  containerHeight: number
): number => {
  const layout = calculateNupLayout(paperSize, nupPages, orientation);

  const scaleX = (containerWidth * 0.85) / layout.paperWidth;
  const scaleY = (containerHeight * 0.85) / layout.paperHeight;

  const optimalScale = Math.min(scaleX, scaleY);

  return Math.max(0.3, Math.min(optimalScale, 1.5));
};

/**
 * Calculate optimal scale for displaying a paper-sized preview in a container
 */
export const calculatePaperOptimalScale = (
  paperSize: PaperSizeKey,
  containerWidth: number,
  containerHeight: number
): number => {
  const paper = getPreviewPaperDimensions(String(paperSize));

  const scaleX = (containerWidth * 0.85) / paper.width;
  const scaleY = (containerHeight * 0.85) / paper.height;

  const optimalScale = Math.min(scaleX, scaleY);
  return Math.max(0.3, Math.min(optimalScale, 3.0));
};

/**
 * Render a single PDF page fitted onto a paper-sized canvas.
 * This simulates how the print engine will output the page:
 * - Canvas is the paper size
 * - PDF content is scaled to optimally fill the paper (fit-to-page)
 * - Auto-rotates landscape content on portrait paper for optimal space usage
 * - Content is centered on the paper
 */
export const renderSinglePageOnPaper = async (
  fileUrl: string,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  paperSize: PaperSizeKey,
  scale: number = 1.0,
  devicePixelRatio: number = window.devicePixelRatio || 1,
  preventStyleResize: boolean = false,
  marginFactor: number = 0.92,
  contentScale: PageSetting<number>,
  contentRotation: PageSetting<number>,
  contentOffsetX: PageSetting<number>,
  contentOffsetY: PageSetting<number>,
  contentCrop?: PageSetting<{ x: number, y: number, width: number, height: number } | null>,
  scanClean?: PageSetting<number>,
  keepColor: boolean = true
): Promise<void> => {
  try {
    const paper = getPreviewPaperDimensions(String(paperSize));

    const pdfDocument = await getCachedPdfDocument(fileUrl);
    if (pageNumber < 1 || pageNumber > pdfDocument.numPages) {
      throw new Error(`Invalid page number ${pageNumber}. Document has ${pdfDocument.numPages} pages.`);
    }

    const pScale = contentScale?.overrides?.[pageNumber] ?? contentScale?.global ?? 1.0;
    const pRotation = contentRotation?.overrides?.[pageNumber] ?? contentRotation?.global ?? 0;
    const pOffsetX = contentOffsetX?.overrides?.[pageNumber] ?? contentOffsetX?.global ?? 0;
    const pOffsetY = contentOffsetY?.overrides?.[pageNumber] ?? contentOffsetY?.global ?? 0;
    const pCrop = contentCrop?.overrides?.[pageNumber] ?? contentCrop?.global ?? null;

    const page = await pdfDocument.getPage(pageNumber);
    const absoluteRotation = (page.rotate + pRotation) % 360;
    const baseViewport = page.getViewport({ scale: 1.0, rotation: absoluteRotation });

    // Determine effective content dimensions at absoluteRotation
    const contentW = baseViewport.width;
    const contentH = baseViewport.height;

    let effectiveW = contentW;
    let effectiveH = contentH;
    let pdfCrop = null;
    
    if (pCrop) {
      // pCrop is now sourceCrop (relative to unrotated, unscaled original page).
      // We map it to pdfCrop (relative to the absoluteRotation rotated page).
      let cx = pCrop.x, cy = pCrop.y, cw = pCrop.width, ch = pCrop.height;
      
      if (absoluteRotation === 90) {
        cx = 1 - pCrop.y - pCrop.height;
        cy = pCrop.x;
        cw = pCrop.height;
        ch = pCrop.width;
      } else if (absoluteRotation === 180) {
        cx = 1 - pCrop.x - pCrop.width;
        cy = 1 - pCrop.y - pCrop.height;
      } else if (absoluteRotation === 270) {
        cx = pCrop.y;
        cy = 1 - pCrop.x - pCrop.width;
        cw = pCrop.height;
        ch = pCrop.width;
      }

      pdfCrop = { x: cx, y: cy, w: cw, h: ch };
      effectiveW = cw * contentW;
      effectiveH = ch * contentH;
    }

    // Scale content to fit within the paper canvas, maintaining aspect ratio.
    const fitScaleX = (paper.width * marginFactor) / effectiveW;
    const fitScaleY = (paper.height * marginFactor) / effectiveH;
    const fitScale = Math.min(fitScaleX, fitScaleY) * pScale;

    console.log('ðŸ“„ renderSinglePageOnPaper:', {
      pageNumber,
      paperSize,
      pageRotate: page.rotate,
      absoluteRotation,
      paperDims: `${paper.width}x${paper.height}`,
      contentDims: `${contentW.toFixed(0)}x${contentH.toFixed(0)}`,
      fitScale: fitScale.toFixed(3),
      viewScale: scale.toFixed(3)
    });

    // Quality multiplier for hi-DPI
    const qualityMultiplier = Math.min(1.5, devicePixelRatio);
    const displayScale = scale * qualityMultiplier;

    // Set canvas to paper dimensions at the display scale
    canvas.width = paper.width * displayScale;
    canvas.height = paper.height * displayScale;

    if (!preventStyleResize) {
      canvas.style.width = `${paper.width * scale}px`;
      canvas.style.height = `${paper.height * scale}px`;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not get canvas context');

    // White paper background
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw subtle paper border
    ctx.strokeStyle = '#d0d0d0';
    ctx.lineWidth = 1 * displayScale;
    ctx.strokeRect(0.5, 0.5, canvas.width - 1, canvas.height - 1);

    // Render the PDF page
    const finalViewport = page.getViewport({ scale: fitScale * qualityMultiplier, rotation: absoluteRotation });

    const tempCanvas = document.createElement('canvas');
    tempCanvas.width = finalViewport.width;
    tempCanvas.height = finalViewport.height;

    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) throw new Error('Could not get temp canvas context');

    tempCtx.imageSmoothingEnabled = true;
    tempCtx.imageSmoothingQuality = 'high';

    await page.render({
      canvasContext: tempCtx,
      viewport: finalViewport,
      intent: 'display',
      annotationMode: 0
    }).promise;

    const pScanClean = scanClean?.overrides?.[pageNumber] ?? scanClean?.global ?? 0;
    if (pScanClean > 0) {
      applyScanCleanFilter(tempCanvas, pScanClean, keepColor);
    }

    const scaledContentW = effectiveW * fitScale; 
    const scaledContentH = effectiveH * fitScale;
    const drawW = scaledContentW * displayScale;
    const drawH = scaledContentH * displayScale;

    const offsetX = (canvas.width - drawW) / 2;
    const offsetY = (canvas.height - drawH) / 2;

    const finalOffsetX = offsetX + (pOffsetX * displayScale);
    const finalOffsetY = offsetY + (pOffsetY * displayScale);
    
    let sourceX = 0;
    let sourceY = 0;
    let sourceW = tempCanvas.width;
    let sourceH = tempCanvas.height;
    
    if (pdfCrop) {
      sourceX = pdfCrop.x * tempCanvas.width;
      sourceY = pdfCrop.y * tempCanvas.height;
      sourceW = pdfCrop.w * tempCanvas.width;
      sourceH = pdfCrop.h * tempCanvas.height;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      tempCanvas,
      sourceX, sourceY, sourceW, sourceH,
      finalOffsetX, finalOffsetY,
      drawW, drawH
    );

    console.log('âœ¨ Paper preview rendered:', {
      pageNumber,
      paperSize,
      canvasSize: `${canvas.width}x${canvas.height}`,
      contentOnPaper: `${Math.round(drawW)}x${Math.round(drawH)}`,
      offset: `${Math.round(offsetX)},${Math.round(offsetY)}`
    });

  } catch (error) {
    console.error('Error rendering single page on paper:', error);
    throw error;
  }
};

/**
 * Add visual indicators overlay (settings badges)
 */
export const drawSettingsIndicators = (
  canvas: HTMLCanvasElement,
  settings: {
    paperSize: PaperSizeKey;
    colorMode: 'BW' | 'Color';
    printType: 'Single' | 'Double';
    nupPages: number;
    copies: number;
  }
): void => {
  const context = canvas.getContext('2d');
  if (!context) return;

  const devicePixelRatio = window.devicePixelRatio || 1;
  context.save();

  // Badge configuration
  const badgeHeight = 24 * devicePixelRatio;
  const badgePadding = 8 * devicePixelRatio;
  const badgeMargin = 10 * devicePixelRatio;
  const fontSize = 11 * devicePixelRatio;

  // Create badges array
  const badges = [
    { text: settings.paperSize, color: '#2563eb', bg: '#dbeafe' },
    { text: settings.colorMode, color: settings.colorMode === 'BW' ? '#4b5563' : '#059669', bg: settings.colorMode === 'BW' ? '#e5e7eb' : '#d1fae5' },
    { text: settings.printType === 'Double' ? 'Duplex' : 'Simplex', color: '#7c3aed', bg: '#ede9fe' },
    { text: settings.nupPages > 1 ? `${settings.nupPages}-up` : 'Normal', color: '#dc2626', bg: '#fee2e2' },
    { text: `${settings.copies}x`, color: '#ea580c', bg: '#ffedd5' }
  ];

  // Draw badges at top-right corner
  let xOffset = canvas.width - badgeMargin;
  const yOffset = badgeMargin;

  badges.reverse().forEach(badge => {
    context.font = `${fontSize}px Arial`;
    const textWidth = context.measureText(badge.text).width;
    const badgeWidth = textWidth + 2 * badgePadding;

    xOffset -= badgeWidth + badgeMargin / 2;

    // Draw badge background
    context.fillStyle = badge.bg;
    context.fillRect(xOffset, yOffset, badgeWidth, badgeHeight);

    // Draw badge border
    context.strokeStyle = badge.color;
    context.lineWidth = 1.5 * devicePixelRatio;
    context.strokeRect(xOffset, yOffset, badgeWidth, badgeHeight);

    // Draw badge text
    context.fillStyle = badge.color;
    context.textBaseline = 'middle';
    context.fillText(badge.text, xOffset + badgePadding, yOffset + badgeHeight / 2);
  });

  context.restore();
};

export async function mapPaperCropToSourceCrop(
  fileUrl: string, pageNumber: number, paper: { width: number, height: number },
  pCrop: { x: number, y: number, width: number, height: number },
  pRotation: number, marginFactor: number,
  pScale: number = 1.0, pOffsetX: number = 0, pOffsetY: number = 0
) {
  const pdfDocument = await getCachedPdfDocument(fileUrl);
  const page = await pdfDocument.getPage(pageNumber);
  
  const absoluteRotation = (page.rotate + pRotation) % 360;
  const baseViewport = page.getViewport({ scale: 1.0, rotation: absoluteRotation });
  const contentW = baseViewport.width;
  const contentH = baseViewport.height;

  const fitScaleX = (paper.width * marginFactor) / contentW;
  const fitScaleY = (paper.height * marginFactor) / contentH;
  const fitScale = Math.min(fitScaleX, fitScaleY) * pScale;
  
  const drawW = contentW * fitScale;
  const drawH = contentH * fitScale;
  const offsetX = (paper.width - drawW) / 2 + pOffsetX;
  const offsetY = (paper.height - drawH) / 2 + pOffsetY;

  const boxX = pCrop.x * paper.width;
  const boxY = pCrop.y * paper.height;
  const boxW = pCrop.width * paper.width;
  const boxH = pCrop.height * paper.height;

  let cx = (boxX - offsetX) / drawW;
  let cy = (boxY - offsetY) / drawH;
  let cw = boxW / drawW;
  let ch = boxH / drawH;

  if (cx < 0) { cw += cx; cx = 0; }
  if (cy < 0) { ch += cy; cy = 0; }
  if (cx + cw > 1) { cw = 1 - cx; }
  if (cy + ch > 1) { ch = 1 - cy; }
  cw = Math.max(0.01, cw);
  ch = Math.max(0.01, ch);

  let sx = cx, sy = cy, sw = cw, sh = ch;
  if (absoluteRotation === 90) {
    sx = cy;
    sy = 1 - cx - cw;
    sw = ch;
    sh = cw;
  } else if (absoluteRotation === 180) {
    sx = 1 - cx - cw;
    sy = 1 - cy - ch;
  } else if (absoluteRotation === 270) {
    sx = 1 - cy - ch;
    sy = cx;
    sw = ch;
    sh = cw;
  }
  return { x: sx, y: sy, width: sw, height: sh };
}

export async function mapSourceCropToPaperCrop(
  fileUrl: string, pageNumber: number, paper: { width: number, height: number },
  sourceCrop: { x: number, y: number, width: number, height: number },
  pRotation: number, marginFactor: number,
  pScale: number = 1.0, pOffsetX: number = 0, pOffsetY: number = 0
) {
  const pdfDocument = await getCachedPdfDocument(fileUrl);
  const page = await pdfDocument.getPage(pageNumber);
  const absoluteRotation = (page.rotate + pRotation) % 360;
  
  let cx = sourceCrop.x, cy = sourceCrop.y, cw = sourceCrop.width, ch = sourceCrop.height;
  if (absoluteRotation === 90) {
    cx = 1 - sourceCrop.y - sourceCrop.height;
    cy = sourceCrop.x;
    cw = sourceCrop.height;
    ch = sourceCrop.width;
  } else if (absoluteRotation === 180) {
    cx = 1 - sourceCrop.x - sourceCrop.width;
    cy = 1 - sourceCrop.y - sourceCrop.height;
  } else if (absoluteRotation === 270) {
    cx = sourceCrop.y;
    cy = 1 - sourceCrop.x - sourceCrop.width;
    cw = sourceCrop.height;
    ch = sourceCrop.width;
  }

  const baseViewport = page.getViewport({ scale: 1.0, rotation: absoluteRotation });
  const contentW = baseViewport.width;
  const contentH = baseViewport.height;

  const fitScaleX = (paper.width * marginFactor) / contentW;
  const fitScaleY = (paper.height * marginFactor) / contentH;
  const fitScale = Math.min(fitScaleX, fitScaleY) * pScale;
  
  const drawW = contentW * fitScale;
  const drawH = contentH * fitScale;
  const offsetX = (paper.width - drawW) / 2 + pOffsetX;
  const offsetY = (paper.height - drawH) / 2 + pOffsetY;

  return {
    x: (offsetX + cx * drawW) / paper.width,
    y: (offsetY + cy * drawH) / paper.height,
    width: (cw * drawW) / paper.width,
    height: (ch * drawH) / paper.height
  };
}
