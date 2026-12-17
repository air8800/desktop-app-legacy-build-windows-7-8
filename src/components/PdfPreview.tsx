import React, { useEffect, useRef, useState, useCallback } from 'react';
import { getPdfPageCount, getScaledPageDimensions } from '../utils/pdfUtils';
import {
  renderNupPreview,
  renderSinglePageOnPaper,
  renderSinglePageContentBitmap,
  applyGrayscaleFilter,
  applyScanCleanToPdfBytes,
  detectPdfDarkScanStrength,
  calculateNupOptimalScale,
  calculatePaperOptimalScale,
  drawSettingsIndicators,
  PAPER_SIZES,
  getPreviewPaperDimensions,
  PaperSizeKey,
  calculateTotalSheets,
  getSheetStartPage,
  getSheetPages,
  getSheetFromPage,
  calculateNupLayout,
  mapPaperCropToSourceCrop,
  mapSourceCropToPaperCrop
} from '../utils/pdfTransformations';
import { getCachedPrinters, getDefaultPrinter } from '../utils/printerCache';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Printer, Download, FileText, AlertTriangle, RefreshCw, Maximize, Minimize, Settings, X, RotateCcw, RotateCw, Sparkles } from 'lucide-react';
import { CropOverlay, CropRect } from './CropOverlay';
import { PageSetting } from '../types';
import {
  isImportantOrOfficialDocument,
  loadPrintOrderIdSetting,
} from '../utils/orderIdentification';
import { loadUniversalMargin } from '../utils/printPreferences';

interface PdfPreviewProps {
  fileUrl: string;
  fallbackUrl?: string;
  jobData?: {
    filename?: string;
    order_identification?: string | null;
    paper_size?: string;
    copies?: number;
    color_mode?: 'BW' | 'Color';
    print_type?: 'Single' | 'Double';
    pages_per_sheet?: number;
    nup_orientation?: 'portrait' | 'landscape';
    margin?: 'off' | 'low' | 'normal';
    selected_pages?: number[];
  };
  onPrint?: (printOptions: {
    printerName: string;
    paperSize: string;
    copies: number;
    colorMode: string;
    printType: string;
    nupPages: number;
    nupOrientation: string;
    excludedPages?: number[];
    contentScale?: PageSetting<number> | number;
    contentRotation?: PageSetting<number> | number;
    contentOffsetX?: PageSetting<number> | number;
    contentOffsetY?: PageSetting<number> | number;
    contentCrop?: PageSetting<CropRect | null>;
    margin?: 'off' | 'low' | 'normal';
    preProcessedPath?: string;
    scanClean?: PageSetting<number>;
    printOrderId?: boolean;
  }) => Promise<void>;
  onClose?: () => void;
  isProcessing?: boolean; // New prop to control external processing state
  isDownloading?: boolean; // New prop for download state
  downloadProgress?: number; // New prop for download progress
}

const PdfPreview: React.FC<PdfPreviewProps> = ({
  fileUrl: propFileUrl,
  fallbackUrl,
  jobData,
  onPrint,
  onClose,
  isProcessing = false,
  isDownloading = false,
  downloadProgress = 0
}) => {
  const [fileUrl, setFileUrl] = useState(propFileUrl);
  
  // Sync fileUrl from props when it changes
  useEffect(() => {
    setFileUrl(propFileUrl);
  }, [propFileUrl]);

  const mountStart = performance.now();
  // Use a ref to log only on mount, not every render
  const isFirstRender = useRef(true);
  if (isFirstRender.current) {
    console.log(`⚡ [PERF] PdfPreview MOUNTING at ${mountStart.toFixed(2)}ms`);
  }

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const renderLockRef = useRef(false);
  const renderTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const enhancementTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const renderVersionRef = useRef(0); // Track render version to prevent stale renders
  const thumbnailSidebarRef = useRef<HTMLDivElement>(null);
  const activeThumbnailRef = useRef<HTMLDivElement>(null);

  // PDF state - simplified to only track sheet number
  const [currentSheet, setCurrentSheet] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [scale, setScale] = useState(1.0);
  const [optimalScale, setOptimalScale] = useState(1.0);
  const [pageWidth, setPageWidth] = useState(0);
  const [pageHeight, setPageHeight] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState('Initializing...');
  const [isRendering, setIsRendering] = useState(false);
  const [isEnhancing, setIsEnhancing] = useState(false);
  const [showEnhancingBadge, setShowEnhancingBadge] = useState(false); // New state for delayed badge
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const maxRetries = 3;

  // Print settings - Pre-filled from job data if available
  const [printerName, setPrinterName] = useState('');
  const [paperSize, setPaperSize] = useState(jobData?.paper_size || 'A4');
  const [copies, setCopies] = useState(jobData?.copies || 1);
  const [copiesInput, setCopiesInput] = useState(String(jobData?.copies || 1));
  const isImportantDoc = isImportantOrOfficialDocument(jobData?.filename);
  const [printOrderId, setPrintOrderId] = useState<boolean>(() => {
    if (jobData?.order_identification === 'NONE') return false;
    if (isImportantDoc) return false;
    return loadPrintOrderIdSetting();
  });
  const [colorMode, setColorMode] = useState<'BW' | 'Color'>(jobData?.color_mode || 'BW');
  const [printType, setPrintType] = useState<'Single' | 'Double'>(jobData?.print_type || 'Single');
  const [nupPages, setNupPages] = useState<number>(jobData?.pages_per_sheet || 1); // 1, 2, 4, 6, 9
  const [nupOrientation, setNupOrientation] = useState<'portrait' | 'landscape'>(
    (jobData?.pages_per_sheet && jobData.pages_per_sheet > 1)
      ? (jobData?.nup_orientation || 'landscape')
      : (jobData?.nup_orientation || 'landscape')
  );
  
  // Custom transformations (Global vs Page Overrides)
  const [contentScale, setContentScale] = useState<PageSetting<number>>({ global: 1.0, overrides: {} });
  const [contentRotation, setContentRotation] = useState<PageSetting<number>>({ global: 0, overrides: {} });
  const [contentOffsetX, setContentOffsetX] = useState<PageSetting<number>>({ global: 0, overrides: {} });
  const [contentOffsetY, setContentOffsetY] = useState<PageSetting<number>>({ global: 0, overrides: {} });
  const [contentCrop, setContentCrop] = useState<PageSetting<CropRect | null>>({ global: null, overrides: {} });
  const [scanClean, setScanClean] = useState<PageSetting<number>>({ global: 0, overrides: {} });
  const [autoScanClean, setAutoScanClean] = useState<boolean>(() => {
    return localStorage.getItem('printget-auto-scan-clean') !== 'false';
  });
  const [autoScanStatus, setAutoScanStatus] = useState<'idle' | 'detecting' | 'applied' | 'clean' | 'manual'>('idle');
  const manualScanCleanTouchedRef = useRef<boolean>(false);
  const autoCleanSeqRef = useRef<number>(0);
  const [editMode, setEditMode] = useState<'all' | 'current'>('all');
  const [isCropMode, setIsCropMode] = useState<boolean>(false);
  const [initialCropBeforeEdit, setInitialCropBeforeEdit] = useState<CropRect | null>(null);
  const [cropOverlayInitialCrop, setCropOverlayInitialCrop] = useState<CropRect | null>(null);
  const cropOverlayCurrentCropRef = useRef<CropRect | null>(null);
  const [marginSetting, setMarginSetting] = useState<'off' | 'low' | 'normal'>(
    () => jobData?.margin || loadUniversalMargin()
  );

  // Live GPU preview state for smooth 60fps content scaling & zero-clipping single-page bitmap bounds
  const [draftContentScale, setDraftContentScale] = useState<number | null>(null);
  const scaleCommitTimerRef = useRef<NodeJS.Timeout | null>(null);
  const [singleContentDims, setSingleContentDims] = useState<{ baseDrawW: number; baseDrawH: number } | null>(null);
  const isManualZoomRef = useRef(false);

  // Drag state (GPU transform during drag -> commit once on release)
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef({
    x: 0,
    y: 0,
    initialOffsetX: 0,
    initialOffsetY: 0,
    pendingOffsetX: 0,
    pendingOffsetY: 0,
    rafId: 0
  });

  useEffect(() => {
    setCopiesInput(String(copies));
  }, [copies]);

  // Helper to update a PageSetting based on editMode
  const updateSetting = <T,>(
    setter: React.Dispatch<React.SetStateAction<PageSetting<T>>>,
    value: T | ((prevValue: T) => T),
    sheetToOverride: number
  ) => {
    setter(prev => {
      // Evaluate function if value is a setter callback
      const newValue = typeof value === 'function' 
        ? (value as Function)(editMode === 'all' ? prev.global : (prev.overrides[sheetToOverride] ?? prev.global)) 
        : value;

      if (editMode === 'all') {
        return { global: newValue, overrides: {} };
      } else {
        return { ...prev, overrides: { ...prev.overrides, [sheetToOverride]: newValue } };
      }
    });
  };

  // UI state
  const [availablePrinters, setAvailablePrinters] = useState<Array<{ name: string, status: string, default: boolean }>>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  // Thumbnail sidebar state
  const [thumbnails, setThumbnails] = useState<Map<number, string>>(new Map()); // pageNum -> data URL
  const [thumbnailsGenerating, setThumbnailsGenerating] = useState(false);
  const [excludedPages, setExcludedPages] = useState<Set<number>>(new Set());

  // Available paper sizes (including extended sizes supported by hybrid engine)
  const basePaperSizes = [
    { value: 'A3', label: 'A3 (297 × 420 mm)' },
    { value: 'A4', label: 'A4 (210 × 297 mm)' },
    { value: 'A5', label: 'A5 (148 × 210 mm)' },
    { value: 'B4', label: 'B4 (257 × 364 mm)' },
    { value: 'B5', label: 'B5 (182 × 257 mm)' },
    { value: 'Letter', label: 'Letter (8.5 × 11 inches)' },
    { value: 'Legal', label: 'Legal (8.5 × 14 inches)' },
    { value: 'Executive', label: 'Executive (7.25 × 10.5 inches)' },
    { value: 'Tabloid', label: 'Tabloid (11 × 17 inches)' }
  ];
  const paperSizes = basePaperSizes.some((s) => s.value === paperSize)
    ? basePaperSizes
    : [...basePaperSizes, { value: paperSize, label: paperSize }];


  // Derived values - calculate on demand, no separate state
  const excludedPagesArray = Array.from(excludedPages);
  const totalSheets = totalPages > 0 ? calculateTotalSheets(totalPages, nupPages, excludedPagesArray) : 0;
  const currentPage = nupPages > 1 ? getSheetStartPage(currentSheet, nupPages, totalPages, excludedPagesArray) : currentSheet;
  const editTargetPage = nupPages === 1 ? currentSheet : currentPage;

  const thumbsCacheRef = useRef<Map<number, string>>(new Map());
  const thumbPageKeysRef = useRef<Map<number, string>>(new Map());

  // Generate page thumbnails — uses the same renderSinglePageOnPaper pipeline
  // as the main preview so orientation, rotation, scale, crop, dark clean, and paper fit all match.
  useEffect(() => {
    if (totalPages === 0 || isLoading || error || isProcessing) return;

    const getPageThumbKey = (p: number) => JSON.stringify([
      fileUrl,
      paperSize,
      marginSetting,
      colorMode,
      contentScale.overrides[p] ?? contentScale.global,
      contentRotation.overrides[p] ?? contentRotation.global,
      contentOffsetX.overrides[p] ?? contentOffsetX.global,
      contentOffsetY.overrides[p] ?? contentOffsetY.global,
      contentCrop.overrides[p] ?? contentCrop.global,
      scanClean.overrides[p] ?? scanClean.global
    ]);

    let invalidatedAny = false;
    for (let p = 1; p <= totalPages; p++) {
      const nextKey = getPageThumbKey(p);
      if (thumbPageKeysRef.current.get(p) !== nextKey) {
        if (thumbsCacheRef.current.has(p)) {
          thumbsCacheRef.current.delete(p);
          invalidatedAny = true;
        }
        thumbPageKeysRef.current.set(p, nextKey);
      }
    }
    if (invalidatedAny) {
      setThumbnails(new Map(thumbsCacheRef.current));
    }

    const pagesToRender: number[] = [];
    if (totalPages <= 40) {
      for (let p = 1; p <= totalPages; p++) {
        if (!thumbsCacheRef.current.has(p)) pagesToRender.push(p);
      }
    } else {
      const startPage = Math.max(1, currentPage - 10);
      const endPage = Math.min(totalPages, currentPage + 15);
      if (!thumbsCacheRef.current.has(1)) pagesToRender.push(1);
      for (let p = startPage; p <= endPage; p++) {
        if (p !== 1 && !thumbsCacheRef.current.has(p)) pagesToRender.push(p);
      }
    }

    if (pagesToRender.length === 0) {
      setThumbnailsGenerating(false);
      return;
    }

    let cancelled = false;
    setThumbnailsGenerating(true);

    const generateThumbnails = async () => {
      const THUMB_SCALE = 0.20; // Small scale for thumbnails
      const marginFactor = marginSetting === 'off' ? 1.0 : marginSetting === 'low' ? 0.97 : 0.92;

      for (let idx = 0; idx < pagesToRender.length; idx++) {
        const p = pagesToRender[idx];
        if (cancelled) break;
        try {
          const offscreen = document.createElement('canvas');
          // Use the SAME render function as the main view so thumbnails are pixel-accurate
          await renderSinglePageOnPaper(
            fileUrl,
            p,
            offscreen,
            paperSize as PaperSizeKey,
            THUMB_SCALE,
            1.0,           // devicePixelRatio – low for thumbnails
            false,         // preventStyleResize
            marginFactor,
            contentScale,
            contentRotation,
            contentOffsetX,
            contentOffsetY,
            contentCrop,
            scanClean,
            colorMode !== 'BW'
          );
          if (cancelled) break;
          const dataUrl = offscreen.toDataURL('image/jpeg', 0.68);
          thumbsCacheRef.current.set(p, dataUrl);
          // Stream thumbnails progressively and yield on large batches
          if ((idx + 1) % 3 === 0 || idx === pagesToRender.length - 1) {
            if (!cancelled) {
              setThumbnails(new Map(thumbsCacheRef.current));
            }
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        } catch (e) {
          console.warn(`Thumbnail gen failed for page ${p}:`, e);
        }
      }

      if (!cancelled) {
        setThumbnails(new Map(thumbsCacheRef.current));
        setThumbnailsGenerating(false);
      }
    };

    const debounceMs = thumbsCacheRef.current.size > 0 ? 110 : 0;
    const timer = setTimeout(() => {
      if (!cancelled) generateThumbnails();
    }, debounceMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [totalPages, currentPage, isLoading, error, fileUrl, isProcessing, paperSize, contentScale, contentRotation, contentOffsetX, contentOffsetY, contentCrop, scanClean, colorMode, marginSetting]);

  // Scroll the active thumbnail into view when page changes
  useEffect(() => {
    if (activeThumbnailRef.current) {
      activeThumbnailRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }
  }, [currentSheet]);

  // Load PDF and printers on mount
  useEffect(() => {
    const effectStart = performance.now();
    if (isFirstRender.current) {
      console.log(`⚡ [PERF] PdfPreview useEffect (Mount Done) at ${effectStart.toFixed(2)}ms (Render took: ${(effectStart - mountStart).toFixed(2)}ms)`);
      isFirstRender.current = false;
    }

    loadPrinters(); // Always load printers

    // Reset thumbnails when a new file is loaded
    thumbsCacheRef.current = new Map();
    thumbPageKeysRef.current = new Map();
    setThumbnails(new Map());
    setThumbnailsGenerating(false);
    setExcludedPages(new Set());
    setScanClean({ global: 0, overrides: {} });
    manualScanCleanTouchedRef.current = false;
    setAutoScanStatus('idle');

    // Decouple PDF loading from mount to ensure instant modal appearance
    if (!isProcessing) {
      setTimeout(() => {
        loadPdf();
      }, 10);
    }
  }, [fileUrl, isProcessing]);

  // Sync margin from parent prop when it changes
  useEffect(() => {
    if (jobData?.margin && jobData.margin !== marginSetting) {
      setMarginSetting(jobData.margin);
    }
  }, [jobData?.margin]);

  // Re-render PDF when settings change - INSTANT for first page, minimal debounce for changes
  useEffect(() => {
    if (canvasRef.current && !isLoading && !error && totalPages > 0 && !isProcessing) {
      // Increment render version to invalidate any in-flight renders
      renderVersionRef.current += 1;

      // Clear any pending timeouts
      if (renderTimeoutRef.current) {
        clearTimeout(renderTimeoutRef.current);
      }
      if (enhancementTimeoutRef.current) {
        clearTimeout(enhancementTimeoutRef.current);
        enhancementTimeoutRef.current = null;
        // CRITICAL: Release lock when cancelling enhancement to prevent deadlock
        renderLockRef.current = false;
      }

      // OPTIMIZATION: Progressive rendering for instant feedback
      // First render at low quality (fast), then enhance to high quality
      const isFirstPage = currentSheet === 1 && scale === optimalScale;
    const delay = isFirstPage ? 0 : (nupPages === 1 ? 30 : 20);

      renderTimeoutRef.current = setTimeout(() => {
        // Start with low quality render for instant preview
        renderPreview(true);
      }, delay);
    }

    return () => {
      // Increment version to cancel any in-flight renders
      renderVersionRef.current += 1;

      // Clear pending timeouts
      if (renderTimeoutRef.current) {
        clearTimeout(renderTimeoutRef.current);
      }
      if (enhancementTimeoutRef.current) {
        clearTimeout(enhancementTimeoutRef.current);
        // CRITICAL: Release lock when cancelling enhancement to prevent deadlock
        renderLockRef.current = false;
        setIsRendering(false);
        setIsEnhancing(false);
      }
    };
  }, [currentSheet, scale, isLoading, error, fileUrl, totalPages, colorMode, printType, nupPages, nupOrientation, paperSize, optimalScale, isProcessing, marginSetting, contentScale, contentRotation, nupPages > 1 ? contentOffsetX : null, nupPages > 1 ? contentOffsetY : null, scanClean, isCropMode ? null : contentCrop, isCropMode, excludedPages]);
  // Handle N-up mode change
  const handleNupChange = (newNupPages: number) => {
    setNupPages(newNupPages);
    setCurrentSheet(1); // Reset to first sheet when changing N-up mode
  };

  // Effect to manage "Enhancing" badge delay
  useEffect(() => {
    let timeout: NodeJS.Timeout;
    if (isEnhancing) {
      // Only show badge if enhancing takes longer than 5 seconds
      timeout = setTimeout(() => {
        setShowEnhancingBadge(true);
      }, 5000); // 5 second delay as requested
    } else {
      setShowEnhancingBadge(false);
    }
    return () => clearTimeout(timeout);
  }, [isEnhancing]);

  // Render preview with all transformations applied
  const renderPreview = async (lowQuality: boolean = false, retryCount: number = 0) => {
    const renderStartTime = performance.now();
    console.log('⏱️ [RENDER TIMING] renderPreview() started:', lowQuality ? 'LOW QUALITY' : 'HIGH QUALITY');

    if (!canvasRef.current) {
      console.warn('⚠️ Canvas ref not available');
      return;
    }

    // Prevent multiple simultaneous renders - retry with exponential backoff (infinite retries)
    if (renderLockRef.current) {
      const delay = Math.min(10 * Math.pow(1.5, Math.min(retryCount, 10)), 100); // Exponential backoff, max 100ms
      console.log(`⏳ Render already in progress, scheduling retry #${retryCount + 1} in ${delay.toFixed(0)}ms`);
      setTimeout(() => renderPreview(lowQuality, retryCount + 1), delay);
      return;
    }

    // Capture render version to detect stale renders IMMEDIATELY after acquiring lock
    const myVersion = renderVersionRef.current;

    renderLockRef.current = true;

    // CRITICAL: Check version immediately after acquiring lock, before any work
    if (myVersion !== renderVersionRef.current) {
      console.log('🚫 Render superseded immediately after acquiring lock');
      renderLockRef.current = false;
      return;
    }

    if (lowQuality) {
      setIsRendering(true);
    } else {
      setIsEnhancing(true);
    }
    setError(null);

    try {
      // 1. Calculate paper box dimensions in CSS pixels
      let cssWidth = 0;
      let cssHeight = 0;

      if (nupPages > 1) {
        const layout = calculateNupLayout(paperSize as PaperSizeKey, nupPages, nupOrientation);
        cssWidth = layout.paperWidth * scale;
        cssHeight = layout.paperHeight * scale;
      } else {
        const paper = getPreviewPaperDimensions(String(paperSize));
        cssWidth = paper.width * scale;
        cssHeight = paper.height * scale;
      }

      // Check version before DOM update
      if (myVersion !== renderVersionRef.current) { renderLockRef.current = false; return; }

      // 2. Double Buffering: Render to Offscreen Canvas (Fixes "White Flash")
      const offscreenCanvas = document.createElement('canvas');
      const renderScale = lowQuality ? Math.max(0.35, scale * 0.45) : scale;
      const renderQuality = lowQuality ? 0.65 : (window.devicePixelRatio || 1);

      let singleDims: { baseDrawW: number; baseDrawH: number; paperWidth: number; paperHeight: number } | null = null;

      if (nupPages > 1) {
        if (canvasRef.current) {
          canvasRef.current.style.width = `${cssWidth}px`;
          canvasRef.current.style.height = `${cssHeight}px`;
        }
        const marginFactor = marginSetting === 'off' ? 1.0 : marginSetting === 'low' ? 0.97 : 0.92;
        await renderNupPreview(
          fileUrl,
          currentSheet,
          offscreenCanvas,
          paperSize as PaperSizeKey,
          nupPages,
          nupOrientation,
          renderScale,
          totalPages,
          true, // preventStyleResize: TRUE - we handle style manually above
          marginFactor,
          contentScale,
          contentRotation,
          contentOffsetX,
          contentOffsetY,
          excludedPagesArray,
          isCropMode ? undefined : contentCrop,
          scanClean,
          colorMode !== 'BW'
        );
      } else {
        // Render full unclipped single-page bitmap so drag/scale never clips content off-edge
        const marginFactor = marginSetting === 'off' ? 1.0 : marginSetting === 'low' ? 0.97 : 0.92;
        singleDims = await renderSinglePageContentBitmap(
          fileUrl,
          currentSheet,
          offscreenCanvas,
          paperSize as PaperSizeKey,
          renderScale,
          renderQuality,
          marginFactor,
          contentScale,
          contentRotation,
          isCropMode ? undefined : contentCrop,
          scanClean,
          colorMode !== 'BW'
        );
      }

      // 3. Commit Offscreen Buffer to Main Canvas (Atomic Update)
      if (myVersion !== renderVersionRef.current) {
        console.log('🚫 Render became stale during offscreen drawing, aborting commit');
        renderLockRef.current = false;
        setIsRendering(false);
        setIsEnhancing(false);
        return;
      }

      if (singleDims) {
        setSingleContentDims({ baseDrawW: singleDims.baseDrawW, baseDrawH: singleDims.baseDrawH });
        if (canvasRef.current) {
          canvasRef.current.style.width = `${singleDims.baseDrawW * scale}px`;
          canvasRef.current.style.height = `${singleDims.baseDrawH * scale}px`;
        }
      }

      const ctx = canvasRef.current.getContext('2d', { alpha: nupPages === 1 });
      if (ctx) {
        canvasRef.current.width = offscreenCanvas.width;
        canvasRef.current.height = offscreenCanvas.height;
        ctx.drawImage(offscreenCanvas, 0, 0);
      }

      // 4. Apply filters (if any) to MAIN canvas
      if (colorMode === 'BW') {
        applyGrayscaleFilter(canvasRef.current);
      }

      // Only clear temporary GPU drag translation in N-up mode (single-page transform holds position/scale)
      if (canvasRef.current && nupPages > 1) {
        canvasRef.current.style.transform = '';
      }

      const renderEndTime = performance.now();
      console.log('✅ Preview rendered successfully');
      setRetryCount(0);

      // If this was low quality render, schedule high quality enhancement
      if (lowQuality) {
        setIsRendering(false);
        enhancementTimeoutRef.current = setTimeout(() => {
          if (myVersion === renderVersionRef.current && renderLockRef.current && enhancementTimeoutRef.current) {
            enhancementTimeoutRef.current = null;
            renderLockRef.current = false;
            renderPreview(false); // Render high quality
          } else {
            renderLockRef.current = false;
          }
        }, 50);
        return;
      }
    } catch (err) {
      console.error('❌ Error rendering preview:', err);
      const errorMessage = err instanceof Error ? err.message : 'Unknown error';
      setError(`Failed to render PDF preview: ${errorMessage}`);

      if (retryCount < maxRetries) {
        setRetryCount(prev => prev + 1);
        renderLockRef.current = false;
        setTimeout(() => renderPreview(lowQuality, retryCount + 1), 200);
      }
    } finally {
      if (!lowQuality) {
        setIsRendering(false);
        setIsEnhancing(false);
        renderLockRef.current = false;
      }
    }
  };

  // Calculate optimal scale when container size changes or page changes
  useEffect(() => {
    const calculateOptimalScale = async () => {
      if (viewerRef.current && !isLoading && !error && totalPages > 0) {
        try {
          const containerRect = viewerRef.current.getBoundingClientRect();
          const containerWidth = containerRect.width - 32; // Account for padding
          const containerHeight = containerRect.height - 32;

          if (containerWidth > 0 && containerHeight > 0) {
            let newOptimalScale: number;

            // Calculate scale based on N-up setting
            if (nupPages > 1) {
              newOptimalScale = calculateNupOptimalScale(
                paperSize as PaperSizeKey,
                nupPages,
                nupOrientation,
                containerWidth,
                containerHeight
              );
            } else {
              // Use paper dimensions for optimal scale calculation
              newOptimalScale = calculatePaperOptimalScale(
                paperSize as PaperSizeKey,
                containerWidth,
                containerHeight
              );
            }

            setOptimalScale(newOptimalScale);
            if (!isManualZoomRef.current) {
              setScale(newOptimalScale);
            }

            console.log('📐 Optimal scale calculated:', {
              page: currentPage,
              nupPages,
              containerSize: { width: containerWidth, height: containerHeight },
              optimalScale: newOptimalScale.toFixed(3)
            });
          }
        } catch (error) {
          console.error('Error calculating optimal scale:', error);
        }
      }
    };

    calculateOptimalScale();

    // Recalculate on window resize
    const handleResize = () => {
      setTimeout(calculateOptimalScale, 100);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [currentPage, isLoading, error, fileUrl, totalPages, nupPages, nupOrientation, paperSize]);

  // Handle fullscreen toggle & clean unmount
  const [containerDims, setContainerDims] = useState<{ width: number; height: number } | null>(null);
  const [isLayoutReady, setIsLayoutReady] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen]);

  // NEW: Robust ResizeObserver for container
  // It ensures we only recalculate fit scale without wiping manual zoom when scrollbars appear
  useEffect(() => {
    if (!viewerRef.current) return;

    const observer = new ResizeObserver((entries) => {
      window.requestAnimationFrame(() => {
        if (!entries.length) return;

        const entry = entries[0];
        const { width, height } = entry.contentRect;

        if (width > 0 && height > 0) {
          setContainerDims(prev => {
            if (!prev || Math.abs(prev.width - width) > 2 || Math.abs(prev.height - height) > 2) {
              return { width, height };
            }
            return prev;
          });
        }
      });
    });

    observer.observe(viewerRef.current);
    return () => observer.disconnect();
  }, []);

  // Reset manual zoom lock when paper size, N-up layout, or file changes
  useEffect(() => {
    isManualZoomRef.current = false;
  }, [fileUrl, paperSize, nupPages, nupOrientation]);

  // Recalculate fit scale when container dimensions change (never override active manual zoom!)
  useEffect(() => {
    if (!containerDims || !fileUrl) return;

    const calculateScale = async () => {
      let newOptimalScale = 1.0;
      const { width: containerWidth, height: containerHeight } = containerDims;

      // Account for padding
      const effectiveWidth = containerWidth - 32;
      const effectiveHeight = containerHeight - 32;

      if (effectiveWidth <= 0 || effectiveHeight <= 0) return;

      try {
        if (nupPages > 1) {
          newOptimalScale = calculateNupOptimalScale(
            paperSize as PaperSizeKey,
            nupPages,
            nupOrientation,
            effectiveWidth,
            effectiveHeight
          );
        } else {
          newOptimalScale = calculatePaperOptimalScale(
            paperSize as PaperSizeKey,
            effectiveWidth,
            effectiveHeight
          );
        }

        setOptimalScale(newOptimalScale);
        if (!isManualZoomRef.current) {
          setScale(newOptimalScale);
        }

        if (!isLayoutReady) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              setTimeout(() => {
                setIsLayoutReady(true);
              }, 60);
            });
          });
        }
      } catch (e) {
        console.warn('Silent scale calc error:', e);
      }
    };

    calculateScale();
  }, [containerDims, fileUrl, nupPages, nupOrientation, paperSize]);


  const loadPdf = async () => {
    const loadStartTime = performance.now();
    console.log('⏱️ [PDF TIMING] loadPdf() started at:', new Date().toISOString());
    console.log('⏱️ [PDF TIMING] File URL length:', fileUrl.length);

    try {
      setIsLoading(true);
      setError(null);
      setLoadingStatus('Loading PDF...');

      console.log(`📄 Loading PDF (attempt ${retryCount + 1}/${maxRetries + 1})...`);

      // Get total pages (this triggers the download) with progress tracking
      const downloadStartTime = performance.now();
      console.log('⏱️ [PDF TIMING] Download started at +', (downloadStartTime - loadStartTime).toFixed(2), 'ms');
      setLoadingStatus('Downloading PDF...');
      const pageCount = await getPdfPageCount(fileUrl, (loaded, total) => {
        const percent = Math.round((loaded / total) * 100);
        setLoadingStatus(`Loading... ${percent}%`);
      });
      const downloadEndTime = performance.now();
      console.log(`📄 PDF loaded: ${pageCount} pages`);
      console.log('⏱️ [PDF TIMING] Download completed at +', (downloadEndTime - loadStartTime).toFixed(2), 'ms');
      console.log('⏱️ [PDF TIMING] Download duration:', (downloadEndTime - downloadStartTime).toFixed(2), 'ms');

      // Auto-detect landscape PDF and set default rotation to 90 degrees
      try {
        const firstPageDims = await getScaledPageDimensions(fileUrl, 1, 1.0);
        if (firstPageDims.width > firstPageDims.height) {
          console.log('🔄 Detected landscape PDF, defaulting rotation to 90°');
          setContentRotation({ global: 90, overrides: {} });
        } else {
          setContentRotation({ global: 0, overrides: {} });
        }
      } catch (e) {
        console.warn('Failed to detect page dimensions for auto-rotation default', e);
        setContentRotation({ global: 0, overrides: {} });
      }

      // Note: We NO LONGER calculate scale here manually.
      // We rely on setContainerDims / useEffect to trigger it once layout is stable.
      // This prevents the race condition.

      setTotalPages(pageCount);
      if (Array.isArray(jobData?.selected_pages) && jobData.selected_pages.length > 0 && pageCount > 0) {
        const keep = new Set(jobData.selected_pages.map(Number));
        const excluded = new Set<number>();
        for (let p = 1; p <= pageCount; p++) {
          if (!keep.has(p)) excluded.add(p);
        }
        setExcludedPages(excluded);
      }
      setCurrentSheet(1);
      setIsLoading(false);

      if (autoScanClean && !manualScanCleanTouchedRef.current) {
        const mySeq = ++autoCleanSeqRef.current;
        setAutoScanStatus('detecting');
        detectPdfDarkScanStrength(fileUrl, pageCount)
          .then((strength) => {
            if (mySeq !== autoCleanSeqRef.current || manualScanCleanTouchedRef.current) return;
            if (strength > 0) {
              setScanClean({ global: Math.min(20, strength), overrides: {} });
              setAutoScanStatus('applied');
            } else {
              setAutoScanStatus('clean');
            }
          })
          .catch(() => {
            if (mySeq === autoCleanSeqRef.current) setAutoScanStatus('idle');
          });
      }

      const loadEndTime = performance.now();
      console.log('⏱️ [PDF TIMING] loadPdf() completed at +', (loadEndTime - loadStartTime).toFixed(2), 'ms');
      console.log('⏱️ [PDF TIMING] Total load time:', (loadEndTime - loadStartTime).toFixed(2), 'ms');
    } catch (err) {
      console.error(`❌ Error loading PDF (attempt ${retryCount + 1}/${maxRetries + 1}):`, err);
      console.log('⏱️ [PDF TIMING] loadPdf() ERROR at +', (performance.now() - loadStartTime).toFixed(2), 'ms');

      if (retryCount >= 1 && fallbackUrl && fileUrl.startsWith('local-pdf:')) {
        console.warn(`🔄 local-pdf failed (File missing?). Falling back to remote URL: ${fallbackUrl}`);
        setLoadingStatus('Local file missing. Falling back to remote URL...');
        setFileUrl(fallbackUrl);
        setRetryCount(0); // Reset for the new URL
        return; // useEffect will trigger loadPdf again with the new URL
      }

      if (retryCount < maxRetries) {
        console.log(`🔄 Retrying... (${retryCount + 1}/${maxRetries})`);
        setLoadingStatus(`Retrying (${retryCount + 1}/${maxRetries})...`);
        setRetryCount(prev => prev + 1);
        setTimeout(() => loadPdf(), 300);
        return;
      }

      setError('Failed to load PDF. The file may be corrupted or not accessible.');
      setIsLoading(false);
    }
  };

  const loadPrinters = async () => {
    try {
      console.log('🖨️ Loading printers from cache...');
      const printers = await getCachedPrinters();

      if (printers && printers.length > 0) {
        setAvailablePrinters(printers);
        console.log('🖨️ Cached printers loaded:', printers.length);

        // Set default printer
        const defaultPrinter = await getDefaultPrinter();
        if (defaultPrinter) {
          setPrinterName(defaultPrinter.name);
          console.log('🖨️ Default printer set to:', defaultPrinter.name);
        }
      }
    } catch (error) {
      console.error('❌ Error loading cached printers:', error);
    }
  };

  // Navigation handlers - simplified
  const handlePreviousPage = () => {
    if (currentSheet > 1) {
      setCurrentSheet(currentSheet - 1);
    }
  };

  const handleNextPage = () => {
    if (currentSheet < totalSheets) {
      setCurrentSheet(currentSheet + 1);
    }
  };

  const minZoomScale = Math.max(0.15, optimalScale * 0.25);
  const maxZoomScale = Math.max(3.5, optimalScale * 4.0);

  // Enhanced zoom handlers with percentage-based steps
  const handleZoomIn = () => {
    isManualZoomRef.current = true;
    setScale(prevScale => {
      const newScale = Math.min(prevScale * 1.25, maxZoomScale);
      console.log('🔍 Zoom In - Scale changed to:', newScale.toFixed(3), `(${Math.round((newScale / optimalScale) * 100)}%)`);
      return newScale;
    });
  };

  const handleZoomOut = () => {
    isManualZoomRef.current = true;
    setScale(prevScale => {
      const newScale = Math.max(prevScale * 0.8, minZoomScale);
      console.log('🔍 Zoom Out - Scale changed to:', newScale.toFixed(3), `(${Math.round((newScale / optimalScale) * 100)}%)`);
      return newScale;
    });
  };

  // Reset to optimal scale (100% fit view)
  const handleResetZoom = () => {
    isManualZoomRef.current = false;
    setScale(optimalScale);
    console.log('🔍 Reset Zoom - Scale reset to optimal:', optimalScale.toFixed(3), '(100%)');
  };

  // Set specific zoom level
  const setZoomLevel = (level: number) => {
    isManualZoomRef.current = level !== 100;
    const newScale = Math.min(maxZoomScale, Math.max(minZoomScale, optimalScale * (level / 100)));
    setScale(newScale);
    console.log('🔍 Zoom Level Set:', `${level}%`, `(scale: ${newScale.toFixed(3)})`);
  };

  // Print handler - SIMPLIFIED
  const handlePrint = async () => {
    if (!onPrint || !printerName) {
      alert('Please select a printer before printing');
      return;
    }

    setIsPrinting(true);

    try {
      const hasScanClean = scanClean.global > 0 || Object.values(scanClean.overrides).some((v) => v > 0);
      const printOptions = {
        printerName: printerName,
        paperSize: paperSize,
        copies: copies,
        colorMode: colorMode,
        printType: printType,
        nupPages: nupPages,
        nupOrientation: nupPages > 1 ? nupOrientation : 'portrait',
        contentScale: contentScale,
        contentRotation: contentRotation,
        excludedPages: Array.from(excludedPages),
        contentOffsetX: contentOffsetX,
        contentOffsetY: contentOffsetY,
        contentCrop: contentCrop,
        margin: marginSetting,
        scanClean: hasScanClean ? scanClean : undefined,
        printOrderId
      };

      console.log('🖨️ PdfPreview: Printing with options:', printOptions);
      await onPrint(printOptions);

      console.log('✅ Print function completed successfully');

      // Show success notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'success',
          message: `Print job sent to ${printerName}${nupPages > 1 ? ` with ${nupPages} pages side-by-side` : ''}`
        }
      });
      window.dispatchEvent(event);

    } catch (error) {
      console.error('❌ Print error:', error);

      // Show error notification
      const event = new CustomEvent('show-notification', {
        detail: {
          type: 'error',
          message: `Print failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        }
      });
      window.dispatchEvent(event);
    } finally {
      setIsPrinting(false);
    }
  };

  const handleDownload = () => {
    // Create a link and trigger download
    const link = document.createElement('a');
    link.href = fileUrl;
    link.download = fileUrl.split('/').pop() || 'document.pdf';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleRetry = () => {
    setRetryCount(0);
    setError(null);
  };

  const toggleFullscreen = () => {
    setIsFullscreen(!isFullscreen);
  };


  return (
    <div
      className={`bg-white dark:bg-gray-800 rounded-lg shadow-lg flex flex-col ${isFullscreen ? 'fixed inset-0 z-50' : 'h-[80vh]'
        }`}
      ref={containerRef}
    >
      {/* SIMPLIFIED Header with essential controls only */}
      <div className="flex justify-between items-center py-3 px-4 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 rounded-t-lg flex-shrink-0">
        <div className="flex items-center space-x-3">
          <h3 className="text-lg font-bold text-gray-900 dark:text-white">PDF Preview</h3>

          {/* Page navigation */}
          <div className="flex items-center space-x-2">
            <button
              onClick={handlePreviousPage}
              disabled={currentSheet <= 1}
              className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              title={nupPages > 1 ? "Previous Sheet" : "Previous Page"}
            >
              <ChevronLeft className="h-4 w-4 text-gray-700 dark:text-gray-300" />
            </button>

            <div className="text-sm font-medium text-gray-700 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 px-3 py-1 rounded-md min-w-[80px] text-center">
              {nupPages > 1 ? (
                <span title={`Displaying pages ${getSheetPages(currentSheet, nupPages, totalPages).join(', ')}`}>
                  Sheet {currentSheet} / {totalSheets}
                </span>
              ) : (
                <span>Page {currentSheet} / {totalPages}</span>
              )}
            </div>

            <button
              onClick={handleNextPage}
              disabled={currentSheet >= totalSheets}
              className="p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              title={nupPages > 1 ? "Next Sheet" : "Next Page"}
            >
              <ChevronRight className="h-4 w-4 text-gray-700 dark:text-gray-300" />
            </button>
          </div>
        </div>

        {/* Center-header Print Order ID Toggle */}
        <div className="flex items-center gap-2 px-3">
          <button
            type="button"
            onClick={() => setPrintOrderId((prev) => !prev)}
            title={
              isImportantDoc
                ? 'Important/official document detected — Order ID defaults to OFF to avoid marking paper'
                : 'Toggle whether the Order ID stamp is printed on the paper'
            }
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-xs font-medium transition-colors cursor-pointer ${
              printOrderId
                ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                : 'bg-gray-100 dark:bg-gray-700/70 border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300'
            }`}
          >
            <span>Order ID on Paper</span>
            <span
              className={`relative inline-flex h-4 w-7 items-center rounded-full transition-colors ${
                printOrderId ? 'bg-blue-600' : 'bg-gray-400 dark:bg-gray-500'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 transform rounded-full bg-white transition-transform ${
                  printOrderId ? 'translate-x-3.5' : 'translate-x-0.5'
                }`}
              />
            </span>
            <span className="font-semibold">{printOrderId ? 'ON' : 'OFF'}</span>
          </button>
          {isImportantDoc && !printOrderId && (
            <span className="hidden xl:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
              Important doc · ID Off
            </span>
          )}
        </div>

        {/* Right side controls */}
        <div className="flex items-center space-x-2">
          {/* Zoom controls */}
          <button
            onClick={handleZoomOut}
            disabled={scale <= minZoomScale + 0.005}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Zoom Out (Ctrl+-)"
          >
            <ZoomOut className="h-4 w-4 text-gray-700 dark:text-gray-300" />
          </button>

          {/* Zoom dropdown */}
          <div className="relative group">
            <button
              onClick={handleResetZoom}
              className="text-sm font-medium text-gray-700 dark:text-gray-300 px-3 py-1 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors min-w-[60px] text-center"
              title="Click to reset zoom, hover for presets"
            >
              {Math.round((scale / optimalScale) * 100)}%
            </button>

            {/* Zoom presets dropdown */}
            <div className="hidden group-hover:block absolute top-full right-0 mt-1 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 py-1 z-50 min-w-[100px]">
              {[50, 75, 100, 125, 150, 200, 300].map(level => (
                <button
                  key={level}
                  onClick={() => setZoomLevel(level)}
                  className={`w-full px-4 py-2 text-sm text-left hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors ${Math.round((scale / optimalScale) * 100) === level
                    ? 'text-blue-600 dark:text-blue-400 font-medium'
                    : 'text-gray-700 dark:text-gray-300'
                    }`}
                >
                  {level}%
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={handleZoomIn}
            disabled={scale >= maxZoomScale - 0.005}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Zoom In (Ctrl++)"
          >
            <ZoomIn className="h-4 w-4 text-gray-700 dark:text-gray-300" />
          </button>

          {/* Action buttons */}
          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
          >
            {isFullscreen ?
              <Minimize className="h-4 w-4 text-gray-700 dark:text-gray-300" /> :
              <Maximize className="h-4 w-4 text-gray-700 dark:text-gray-300" />
            }
          </button>

          <button
            onClick={handleDownload}
            className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            title="Download"
          >
            <Download className="h-4 w-4 text-gray-700 dark:text-gray-300" />
          </button>

          {/* Close button */}
          {onClose && (
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 hover:text-red-600 dark:hover:text-red-400 transition-colors ml-2"
              title="Close"
            >
              <X className="h-5 w-5 text-gray-700 dark:text-gray-300" />
            </button>
          )}
        </div>
      </div>

      {/* SIMPLIFIED Main content area */}
      <div className="flex flex-1 overflow-hidden">

        {/* ── Thumbnail Sidebar ── */}
        {totalPages > 0 && !isLoading && !error && (() => {
          // Grayscale is the only CSS-level transform needed — rotation and scale
          // are already baked into the thumbnail images by renderSinglePageOnPaper.
          const thumbFilter = colorMode === 'BW' ? 'grayscale(1)' : 'none';

          return (
            <div
              ref={thumbnailSidebarRef}
              className="w-[88px] flex-shrink-0 bg-gray-50 dark:bg-gray-900 border-r border-gray-200 dark:border-gray-700 overflow-y-auto flex flex-col items-center py-2 gap-2 relative"
              style={{ scrollbarWidth: 'thin' }}
            >
              {/* Regenerating indicator */}
              {thumbnailsGenerating && (
                <div className="sticky top-0 z-10 w-full flex justify-center py-1 bg-blue-50 dark:bg-blue-900/30 border-b border-blue-200 dark:border-blue-700">
                  <div className="flex items-center gap-1 text-[9px] text-blue-600 dark:text-blue-400 font-medium">
                    <div className="w-2.5 h-2.5 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                    Updating...
                  </div>
                </div>
              )}

              {/* Clear exclusions button */}
              {excludedPages.size > 0 && (
                <div className="sticky top-0 z-20 w-full px-1 pt-1 pb-2 bg-gray-50/90 dark:bg-gray-900/90 backdrop-blur-sm border-b border-gray-200 dark:border-gray-700">
                  <button
                    onClick={() => setExcludedPages(new Set())}
                    className="w-full py-1 px-2 flex items-center justify-center gap-1 text-[10px] font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 hover:bg-red-100 dark:hover:bg-red-900/50 rounded transition-colors"
                  >
                    <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18"></path><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                    </svg>
                    Clear All
                  </button>
                </div>
              )}

              {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => {
                const targetSheet = getSheetFromPage(pageNum, nupPages, totalPages, excludedPagesArray);
                const isActive = currentSheet === targetSheet;
                const thumbUrl = thumbnails.get(pageNum);
                const isExcluded = excludedPages.has(pageNum);

                const toggleExclusion = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  setExcludedPages(prev => {
                    const next = new Set(prev);
                    if (next.has(pageNum)) next.delete(pageNum);
                    else next.add(pageNum);
                    return next;
                  });
                };

                return (
                  <div
                    key={pageNum}
                    ref={isActive ? activeThumbnailRef : undefined}
                    onClick={() => {
                      setCurrentSheet(targetSheet);
                    }}
                    className={`relative w-[72px] flex-shrink-0 flex flex-col items-center cursor-pointer rounded-lg p-1 transition-all duration-150 group ${
                      isActive && !isExcluded
                        ? 'ring-2 ring-blue-500 bg-blue-50 dark:bg-blue-900/30'
                        : 'hover:bg-gray-100 dark:hover:bg-gray-700/60'
                    }`}
                  >
                    {/* Thumbnail image */}
                    <div
                      className={`relative w-[60px] rounded overflow-hidden bg-white shadow-sm border transition-all duration-200 flex items-center justify-center ${
                        isActive && !isExcluded
                          ? 'border-blue-400'
                          : 'border-gray-200 dark:border-gray-600'
                      }`}
                      style={{ height: '85px' }}
                    >
                      {thumbUrl ? (
                        <img
                          src={thumbUrl}
                          alt={`Page ${pageNum}`}
                          draggable={false}
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'contain',
                            display: 'block',
                            opacity: isExcluded ? 0.28 : 1,
                            filter: thumbFilter,
                            transition: 'opacity 0.2s ease, filter 0.2s ease',
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-gray-800">
                          <div className="w-4 h-4 border-2 border-gray-300 dark:border-gray-600 border-t-blue-500 rounded-full animate-spin" />
                        </div>
                      )}

                      {/* Not Printed Overlay */}
                      {isExcluded && (
                        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                          <span className="bg-gray-800/80 dark:bg-black/80 text-white text-[9px] font-semibold px-2 py-0.5 rounded shadow-sm tracking-wide uppercase">
                            Skipped
                          </span>
                        </div>
                      )}

                      {/* Toggle button — top-right dot, appears all the time */}
                      <button
                        onClick={toggleExclusion}
                        title={isExcluded ? 'Click to include page' : 'Click to skip this page'}
                        className={`absolute top-1 right-1 w-4 h-4 rounded-full flex items-center justify-center transition-all duration-150 z-10 ${
                          isExcluded
                            ? 'opacity-100 bg-gray-400/80 dark:bg-gray-500/80 hover:bg-gray-500/90'
                            : 'opacity-100 bg-gray-800/50 dark:bg-gray-200/50 hover:bg-gray-800/70 dark:hover:bg-gray-200/70'
                        }`}
                      >
                        {isExcluded ? (
                          /* Show a small + to re-add */
                          <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="5" y1="2" x2="5" y2="8" />
                            <line x1="2" y1="5" x2="8" y2="5" />
                          </svg>
                        ) : (
                          /* Show a small - to exclude */
                          <svg viewBox="0 0 10 10" className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                            <line x1="2" y1="5" x2="8" y2="5" />
                          </svg>
                        )}
                      </button>
                    </div>

                    {/* Page number */}
                    <span
                      className={`mt-1 text-[10px] font-medium leading-none transition-colors ${
                        isExcluded
                          ? 'text-gray-400 dark:text-gray-600 line-through'
                          : isActive
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-gray-500 dark:text-gray-400'
                      }`}
                    >
                      {pageNum}
                    </span>
                  </div>
                );
              })}
            </div>
          );
        })()}

        {/* PDF Viewer - Takes most of the space */}
        <div
          className={`flex-1 overflow-auto bg-gray-100 dark:bg-gray-700 p-4 relative ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
          ref={viewerRef}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.preventDefault();
              if (e.deltaY < 0) handleZoomIn();
              else if (e.deltaY > 0) handleZoomOut();
            }
          }}
          onPointerDown={(e) => {
            if (isCropMode) return; // Disable drag when cropping
            if (e.button !== 0) return; // Only left click
            if (isLoading || error) return;

            const startOffX = contentOffsetX.overrides[currentSheet] ?? contentOffsetX.global;
            const startOffY = contentOffsetY.overrides[currentSheet] ?? contentOffsetY.global;
            if (dragStartRef.current.rafId) {
              cancelAnimationFrame(dragStartRef.current.rafId);
            }
            setIsDragging(true);
            dragStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              initialOffsetX: startOffX,
              initialOffsetY: startOffY,
              pendingOffsetX: startOffX,
              pendingOffsetY: startOffY,
              rafId: 0
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!isDragging) return;

            const dx = e.clientX - dragStartRef.current.x;
            const dy = e.clientY - dragStartRef.current.y;

            const nextOffX = dragStartRef.current.initialOffsetX + (dx / scale);
            const nextOffY = dragStartRef.current.initialOffsetY + (dy / scale);
            dragStartRef.current.pendingOffsetX = nextOffX;
            dragStartRef.current.pendingOffsetY = nextOffY;

            const activeCScale = draftContentScale ?? (contentScale.overrides[currentSheet] ?? contentScale.global);

            if (!dragStartRef.current.rafId) {
              dragStartRef.current.rafId = requestAnimationFrame(() => {
                dragStartRef.current.rafId = 0;
                if (canvasRef.current) {
                  if (nupPages === 1) {
                    const tx = nextOffX * scale;
                    const ty = nextOffY * scale;
                    canvasRef.current.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(${activeCScale})`;
                  } else {
                    canvasRef.current.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
                  }
                }
              });
            }
          }}
          onPointerUp={(e) => {
            if (!isDragging) return;
            setIsDragging(false);
            if (dragStartRef.current.rafId) {
              cancelAnimationFrame(dragStartRef.current.rafId);
              dragStartRef.current.rafId = 0;
            }
            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
            const { initialOffsetX, initialOffsetY, pendingOffsetX, pendingOffsetY } = dragStartRef.current;
            if (Math.abs(pendingOffsetX - initialOffsetX) > 0.01 || Math.abs(pendingOffsetY - initialOffsetY) > 0.01) {
              updateSetting(setContentOffsetX, pendingOffsetX, currentSheet);
              updateSetting(setContentOffsetY, pendingOffsetY, currentSheet);
            } else if (canvasRef.current) {
              if (nupPages === 1) {
                const activeCScale = draftContentScale ?? (contentScale.overrides[currentSheet] ?? contentScale.global);
                const tx = initialOffsetX * scale;
                const ty = initialOffsetY * scale;
                canvasRef.current.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(${activeCScale})`;
              } else {
                canvasRef.current.style.transform = '';
              }
            }
          }}
          onPointerCancel={(e) => {
            if (!isDragging) return;
            setIsDragging(false);
            if (dragStartRef.current.rafId) {
              cancelAnimationFrame(dragStartRef.current.rafId);
              dragStartRef.current.rafId = 0;
            }
            try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
            if (canvasRef.current) {
              if (nupPages === 1) {
                const activeCScale = draftContentScale ?? (contentScale.overrides[currentSheet] ?? contentScale.global);
                const tx = dragStartRef.current.initialOffsetX * scale;
                const ty = dragStartRef.current.initialOffsetY * scale;
                canvasRef.current.style.transform = `translate(calc(-50% + ${tx}px), calc(-50% + ${ty}px)) scale(${activeCScale})`;
              } else {
                canvasRef.current.style.transform = '';
              }
            }
          }}
        >
          {/* Loading overlay - shown while PDF is loading */}
          {isLoading && (
            <div className="absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-800 z-20">
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 border-4 border-blue-200 dark:border-blue-800 border-t-blue-600 rounded-full animate-spin mb-4"></div>
                <p className="text-gray-600 dark:text-gray-400 text-lg font-medium">Loading PDF...</p>
              </div>
            </div>
          )}

          {/* Error overlay - shown when there's an error */}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-800 z-20">
              <div className="flex flex-col items-center max-w-md">
                <div className="w-16 h-16 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center mb-4">
                  <FileText className="h-8 w-8 text-red-600 dark:red-400" />
                </div>
                <h3 className="text-lg font-medium text-red-600 dark:text-red-400 mb-2">Error Loading PDF</h3>
                <p className="text-gray-600 dark:text-gray-400 text-center mb-4">{error}</p>
                <button
                  onClick={handleRetry}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 flex items-center"
                >
                  <RefreshCw className="h-4 w-4 mr-2" />
                  Retry Loading
                </button>
              </div>
            </div>
          )}

          {/* Processing overlay - shown when edits are being applied */}
          {isProcessing && (
            <div className="absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-800 z-30">
              <div className="flex flex-col items-center">
                <div className="w-16 h-16 border-4 border-blue-200 dark:border-blue-800 border-t-blue-600 rounded-full animate-spin mb-4"></div>
                <p className="text-gray-600 dark:text-gray-400 text-lg font-medium">Applying edits...</p>
              </div>
            </div>
          )}

          {/* Rendering overlay - shown while initial render (low quality phase) */}
          {/* Also shown while waiting for Layout to be ready (fixes "Jump" glitch) */}
          {((isRendering && !isLoading && !error && !isProcessing) || (!isLayoutReady && !isLoading && !error)) && (
            <div className="absolute inset-0 flex items-center justify-center bg-gray-900/10 dark:bg-gray-900/30 z-10">
              <div className="bg-white dark:bg-gray-800 px-4 py-2 rounded-lg shadow-lg flex items-center">
                <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mr-2"></div>
                <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {!isLayoutReady ? 'Preparing layout...' : 'Loading preview...'}
                </span>
              </div>
            </div>
          )}

          {/* Download overlay - shown when file is downloading */}
          {isDownloading && (
            <div className="absolute inset-0 flex items-center justify-center bg-white dark:bg-gray-800 z-30">
              <div className="flex flex-col items-center max-w-xs w-full px-6">
                <div className="w-16 h-16 border-4 border-blue-200 dark:border-blue-800 border-t-blue-600 rounded-full animate-spin mb-4"></div>
                <p className="text-gray-900 dark:text-white text-lg font-medium mb-2">Downloading file...</p>
                <div className="w-full bg-gray-200 dark:bg-gray-700 rounded-full h-2.5 mb-1">
                  <div className="bg-blue-600 h-2.5 rounded-full transition-all duration-300" style={{ width: `${downloadProgress}%` }}></div>
                </div>
                <p className="text-sm text-gray-500 dark:text-gray-400">{Math.round(downloadProgress)}% complete</p>
              </div>
            </div>
          )}

          {/* Enhancing indicator - Top Right - ANIMATED AS REQUESTED */}
          {showEnhancingBadge && !isLoading && !error && !isRendering && !isProcessing && (
            <>
              <div className="absolute top-4 right-4 z-20 animate-fade-in-down">
                <div className="bg-blue-600 text-white px-3 py-1.5 rounded-full shadow-lg flex items-center space-x-2">
                  <div className="w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span className="text-xs font-bold tracking-wide">ENHANCING...</span>
                </div>
              </div>

              {/* Low Quality Warning - Bottom Center - TRANSPARENT OVERLAY AS REQUESTED */}
              <div className="absolute bottom-4 left-1/2 transform -translate-x-1/2 z-20 animate-fade-in-up">
                <div className="bg-black/50 backdrop-blur-sm text-white px-4 py-2 rounded-full shadow-md border border-white/20">
                  <p className="text-xs font-medium">To ensure fast loading, initial quality is reduced</p>
                </div>
              </div>
            </>
          )}

          {(() => {
            const paperBoxDims = nupPages > 1
              ? (() => {
                  const layout = calculateNupLayout(paperSize as PaperSizeKey, nupPages, nupOrientation);
                  return { width: layout.paperWidth * scale, height: layout.paperHeight * scale };
                })()
              : (() => {
                  const p = getPreviewPaperDimensions(String(paperSize));
                  return { width: p.width * scale, height: p.height * scale };
                })();

            const committedScaleVal = contentScale.overrides[currentSheet] ?? contentScale.global;
            const activeContentScale = draftContentScale ?? committedScaleVal;
            const activeOffsetX = contentOffsetX.overrides[currentSheet] ?? contentOffsetX.global;
            const activeOffsetY = contentOffsetY.overrides[currentSheet] ?? contentOffsetY.global;

            const singleStyle: React.CSSProperties = nupPages === 1 && singleContentDims
              ? {
                  position: 'absolute',
                  left: '50%',
                  top: '50%',
                  width: `${singleContentDims.baseDrawW * scale}px`,
                  height: `${singleContentDims.baseDrawH * scale}px`,
                  transformOrigin: 'center center',
                  transform: `translate(calc(-50% + ${activeOffsetX * scale}px), calc(-50% + ${activeOffsetY * scale}px)) scale(${activeContentScale})`,
                  touchAction: 'none',
                  willChange: isDragging || draftContentScale !== null ? 'transform' : 'auto'
                }
              : {
                  touchAction: 'none',
                  transformOrigin: 'center center',
                  transform: nupPages > 1 && draftContentScale !== null && committedScaleVal > 0
                    ? `scale(${draftContentScale / committedScaleVal})`
                    : undefined,
                  willChange: isDragging || draftContentScale !== null ? 'transform' : 'auto'
                };

            return (
              <div className="min-w-full min-h-full flex">
                <div
                  style={{ width: `${paperBoxDims.width}px`, height: `${paperBoxDims.height}px` }}
                  className={`m-auto shadow-xl bg-white rounded-lg overflow-hidden border border-gray-300 dark:border-gray-600 relative transition-opacity duration-300 flex-shrink-0 ${isLayoutReady ? 'opacity-100' : 'opacity-0'}`}
                >
                  <canvas
                    ref={canvasRef}
                    className="block"
                    style={singleStyle}
                  />
                  {isCropMode && (
                    <CropOverlay
                      initialCrop={cropOverlayInitialCrop}
                      onCropChange={(crop) => {
                        cropOverlayCurrentCropRef.current = crop;
                      }}
                      onApply={() => {}}
                      onClose={() => {}}
                    />
                  )}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Organized Print Settings Panel - Right sidebar */}
        <div className="w-80 border-l border-gray-200 dark:border-gray-700 bg-slate-50/70 dark:bg-gray-900/40 p-4 flex-shrink-0 overflow-y-auto">
          <h4 className="text-base font-bold text-gray-900 dark:text-white mb-4 flex items-center">
            <Printer className="h-4.5 w-4.5 mr-2 text-blue-600 dark:text-blue-400" />
            Print Settings
          </h4>

          <div className="space-y-4">
            {/* Section 1: Print Setup */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3.5 space-y-3 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                Print Setup
              </p>

              {/* Printer Selection */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Printer
                </label>
                <select
                  value={printerName}
                  onChange={(e) => setPrinterName(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">Choose Printer</option>
                  {availablePrinters.map((printer) => (
                    <option key={printer.name} value={printer.name}>
                      {printer.name} {printer.default ? '(Default)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Paper Size & Copies */}
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Paper Size
                  </label>
                  <select
                    value={paperSize}
                    onChange={(e) => setPaperSize(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg cursor-pointer focus:ring-2 focus:ring-blue-500"
                  >
                    {paperSizes.map((size) => (
                      <option key={size.value} value={size.value}>
                        {size.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Copies
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={copiesInput}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/[^0-9]/g, '');
                      setCopiesInput(digits);
                      if (digits !== '') {
                        const parsed = Math.min(999, Math.max(1, parseInt(digits, 10)));
                        setCopies(parsed);
                      }
                    }}
                    onBlur={() => {
                      const parsed = parseInt(copiesInput, 10);
                      const valid = Number.isFinite(parsed) && parsed >= 1 ? Math.min(999, parsed) : (copies || 1);
                      setCopies(valid);
                      setCopiesInput(String(valid));
                    }}
                    className="w-full px-2.5 py-2 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-blue-500 tabular-nums"
                  />
                </div>
              </div>

              {/* Color & Sides */}
              <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Color
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setColorMode('BW')}
                      className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${colorMode === 'BW'
                        ? 'bg-gray-700 text-white border-gray-700'
                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                    >
                      B&W
                    </button>
                    <button
                      type="button"
                      onClick={() => setColorMode('Color')}
                      className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${colorMode === 'Color'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                    >
                      Color
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Sides
                  </label>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => setPrintType('Single')}
                      className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${printType === 'Single'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                    >
                      Single
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrintType('Double')}
                      className={`px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${printType === 'Double'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                    >
                      Double
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Layout & Margin */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3.5 space-y-3 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                Layout &amp; Margin
              </p>

              {/* Pages per Sheet */}
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Layout (N-up)
                </label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleNupChange(1)}
                    className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${nupPages === 1
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                      }`}
                  >
                    Normal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNupChange(2)}
                    className={`flex-1 px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors ${nupPages === 2
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                      }`}
                  >
                    Booklet
                  </button>
                  <div className="flex-1 relative">
                    <select
                      value={nupPages > 2 ? nupPages : ''}
                      onChange={(e) => handleNupChange(parseInt(e.target.value))}
                      className={`w-full px-2 py-1.5 text-xs font-medium rounded-lg border transition-colors appearance-none text-center cursor-pointer ${nupPages > 2
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                    >
                      <option value="" disabled hidden>{nupPages > 2 ? `Micro ${nupPages}` : 'Micro'}</option>
                      <option value="4" className="text-gray-900 bg-white">Micro 4</option>
                      <option value="6" className="text-gray-900 bg-white">Micro 6</option>
                      <option value="9" className="text-gray-900 bg-white">Micro 9</option>
                    </select>
                  </div>
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  {nupPages === 1 ? 'One page per sheet' : `${nupPages} pages side-by-side`}
                  {nupPages > 1 && totalPages > 0 ? ` · ${totalSheets} sheet${totalSheets !== 1 ? 's' : ''} total` : ''}
                </p>
              </div>

              {/* Per-PDF Margin Selector */}
              <div className="space-y-1.5 pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="flex items-center justify-between">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Margin (This PDF)
                  </label>
                  <span className="text-[11px] font-medium text-blue-600 dark:text-blue-400">
                    {marginSetting === 'off' ? 'Off (100%)' : marginSetting === 'low' ? 'Low (97%)' : 'Normal (92%)'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {([
                    { id: 'off', label: 'Off' },
                    { id: 'low', label: 'Low' },
                    { id: 'normal', label: 'Normal' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setMarginSetting(opt.id)}
                      className={`py-1.5 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer ${
                        marginSetting === opt.id
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-gray-500 dark:text-gray-400">
                  Applies to this PDF only · Universal default in Settings
                </p>
              </div>
            </div>

            {/* Section 3: Page Adjustments (Scale, Crop, Position, Rotation) */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3.5 space-y-3.5 shadow-xs">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                  Page Adjustments
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setDraftContentScale(null);
                    setContentScale({ global: 1.0, overrides: {} });
                    setContentRotation({ global: 0, overrides: {} });
                    setContentOffsetX({ global: 0, overrides: {} });
                    setContentOffsetY({ global: 0, overrides: {} });
                    setContentCrop({ global: null, overrides: {} });
                    setScanClean({ global: 0, overrides: {} });
                    manualScanCleanTouchedRef.current = true;
                    setAutoScanStatus('manual');
                  }}
                  className="text-[11px] text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 font-medium transition-colors"
                >
                  Clear All Edits
                </button>
              </div>

              <div className="flex bg-gray-100 dark:bg-gray-900 p-1 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEditMode('all')}
                  className={`flex-1 text-xs font-medium py-1.5 rounded-md transition-all ${
                    editMode === 'all'
                      ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  Apply to All Pages
                </button>
                <button
                  type="button"
                  onClick={() => setEditMode('current')}
                  className={`flex-1 text-xs font-medium py-1.5 rounded-md transition-all ${
                    editMode === 'current'
                      ? 'bg-white dark:bg-gray-700 text-blue-600 dark:text-blue-400 shadow-sm'
                      : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-gray-200'
                  }`}
                >
                  Current Page Only
                </button>
              </div>

              {/* Scale Slider */}
              {(() => {
                const currentScaleVal = contentScale.overrides[editTargetPage] ?? contentScale.global;
                const displayScaleVal = draftContentScale ?? currentScaleVal;
                const scalePct = Math.max(0, Math.min(100, ((displayScaleVal - 0.5) / 1.5) * 100));
                const commitScaleValue = (val: number) => {
                  if (scaleCommitTimerRef.current) {
                    clearTimeout(scaleCommitTimerRef.current);
                    scaleCommitTimerRef.current = null;
                  }
                  setDraftContentScale(null);
                  updateSetting(setContentScale, val, editTargetPage);
                };
                return (
                  <div className="space-y-1.5">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Content Scale</span>
                      <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                        {Math.round(displayScaleVal * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.5"
                      max="2.0"
                      step="0.05"
                      value={displayScaleVal}
                      onChange={(e) => {
                        const val = parseFloat(e.target.value);
                        setDraftContentScale(val);
                        if (scaleCommitTimerRef.current) {
                          clearTimeout(scaleCommitTimerRef.current);
                        }
                        scaleCommitTimerRef.current = setTimeout(() => {
                          commitScaleValue(val);
                        }, 240);
                      }}
                      onPointerUp={() => {
                        if (draftContentScale !== null) {
                          commitScaleValue(draftContentScale);
                        }
                      }}
                      onKeyUp={() => {
                        if (draftContentScale !== null) {
                          commitScaleValue(draftContentScale);
                        }
                      }}
                      style={{ '--slider-pct': `${scalePct}%` } as React.CSSProperties}
                      className="pg-slider"
                    />
                  </div>
                );
              })()}

              {/* Position Reset (only show if offset exists) */}
              {((contentOffsetX.overrides[editTargetPage] ?? contentOffsetX.global) !== 0 ||
                 (contentOffsetY.overrides[editTargetPage] ?? contentOffsetY.global) !== 0) && (
                <div className="flex justify-between items-center pt-2 border-t border-gray-100 dark:border-gray-700">
                  <span className="text-xs text-gray-600 dark:text-gray-400">Custom Position</span>
                  <button
                    type="button"
                    onClick={() => {
                      updateSetting(setContentOffsetX, 0, editTargetPage);
                      updateSetting(setContentOffsetY, 0, editTargetPage);
                    }}
                    className="px-2.5 py-1 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50 rounded-md transition-colors"
                  >
                    Reset Center
                  </button>
                </div>
              )}

              {/* Crop Controls */}
              <div className="flex flex-col gap-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-medium text-gray-700 dark:text-gray-300">Crop Content</span>
                  {!isCropMode && (
                    <div className="flex gap-1.5">
                      {(contentCrop.overrides[editTargetPage] ?? contentCrop.global) && (
                        <button
                          type="button"
                          onClick={() => updateSetting(setContentCrop, null, editTargetPage)}
                          className="px-2 py-1 text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 hover:bg-red-100 dark:hover:bg-red-900/50 rounded-md transition-colors"
                        >
                          Clear Crop
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          if (nupPages > 1) {
                            alert("Please switch back to Normal view to apply a crop.");
                            return;
                          }
                          const currentCrop = contentCrop.overrides[editTargetPage] ?? contentCrop.global;
                          setInitialCropBeforeEdit(currentCrop);

                          if (currentCrop) {
                            try {
                              const pCrop = await mapSourceCropToPaperCrop(
                                fileUrl, editTargetPage,
                                PAPER_SIZES[paperSize as PaperSizeKey],
                                currentCrop,
                                contentRotation.overrides[editTargetPage] ?? contentRotation.global ?? 0,
                                marginSetting === 'off' ? 1.0 : marginSetting === 'low' ? 0.97 : 0.92,
                                contentScale.overrides[editTargetPage] ?? contentScale.global,
                                contentOffsetX.overrides[editTargetPage] ?? contentOffsetX.global,
                                contentOffsetY.overrides[editTargetPage] ?? contentOffsetY.global
                              );
                              setCropOverlayInitialCrop(pCrop);
                              cropOverlayCurrentCropRef.current = pCrop;
                            } catch (e) {
                              console.error(e);
                              const defaultCrop = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
                              setCropOverlayInitialCrop(defaultCrop);
                              cropOverlayCurrentCropRef.current = defaultCrop;
                            }
                          } else {
                            const defaultCrop = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
                            setCropOverlayInitialCrop(defaultCrop);
                            cropOverlayCurrentCropRef.current = defaultCrop;
                          }

                          setIsCropMode(true);
                        }}
                        className="px-2.5 py-1 text-xs font-medium rounded-md transition-colors text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/30 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                      >
                        {(contentCrop.overrides[editTargetPage] ?? contentCrop.global) ? 'Edit Crop' : 'Set Crop'}
                      </button>
                    </div>
                  )}
                </div>

                {isCropMode && (
                  <div className="flex justify-end gap-2 mt-1">
                    <button
                      type="button"
                      onClick={() => {
                        updateSetting(setContentCrop, initialCropBeforeEdit, editTargetPage);
                        setIsCropMode(false);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-md transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const currentCrop = cropOverlayCurrentCropRef.current;
                        if (currentCrop) {
                          try {
                            const sourceCrop = await mapPaperCropToSourceCrop(
                                fileUrl, editTargetPage,
                                PAPER_SIZES[paperSize as PaperSizeKey],
                                currentCrop,
                                contentRotation.overrides[editTargetPage] ?? contentRotation.global ?? 0,
                                marginSetting === 'off' ? 1.0 : marginSetting === 'low' ? 0.97 : 0.92,
                                contentScale.overrides[editTargetPage] ?? contentScale.global,
                                contentOffsetX.overrides[editTargetPage] ?? contentOffsetX.global,
                                contentOffsetY.overrides[editTargetPage] ?? contentOffsetY.global
                            );
                            updateSetting(setContentCrop, sourceCrop, editTargetPage);
                          } catch (e) {
                            console.error(e);
                          }
                        }
                        setIsCropMode(false);
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors shadow-sm"
                    >
                      Apply Crop
                    </button>
                  </div>
                )}
              </div>

              {/* Rotation */}
              <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-700">
                <div className="flex justify-between items-center">
                  <label className="block text-xs font-medium text-gray-700 dark:text-gray-300">
                    Rotation
                  </label>
                  <button
                    type="button"
                    onClick={() => updateSetting(setContentRotation, 0, editTargetPage)}
                    className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                    title="Reset to 0°"
                  >
                    {contentRotation.overrides[editTargetPage] ?? contentRotation.global}°
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {([0, 90, 180, 270] as const).map((angle) => {
                    const isActive = (contentRotation.overrides[editTargetPage] ?? contentRotation.global) === angle;
                    const labels: Record<number, string> = {
                      0: '0°',
                      90: '90°',
                      180: '180°',
                      270: '270°',
                    };
                    return (
                      <button
                        key={angle}
                        type="button"
                        onClick={() => updateSetting(setContentRotation, angle, editTargetPage)}
                        title={`Rotate ${angle}°`}
                        className={`flex flex-col items-center justify-center gap-0.5 py-2 rounded-lg border text-[10px] font-semibold transition-all ${
                          isActive
                            ? 'bg-blue-600 text-white border-blue-600 shadow-md'
                            : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-400 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                      >
                        <div
                          className="relative w-4 h-5 flex-shrink-0"
                          style={{ transform: `rotate(${angle}deg)`, transition: 'transform 0.2s' }}
                        >
                          <div className={`absolute inset-0 rounded-sm border-2 ${isActive ? 'border-white/70' : 'border-gray-400 dark:border-gray-500'}`} />
                          <div className={`absolute top-[3px] left-[2px] right-[2px] h-[1.5px] rounded-full ${isActive ? 'bg-white/70' : 'bg-gray-400 dark:border-gray-500'}`} />
                        </div>
                        <span>{labels[angle]}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => updateSetting(setContentRotation, (prev: number) => (prev - 90 + 360) % 360, editTargetPage)}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors text-gray-600 dark:text-gray-400"
                    title="Rotate 90° counterclockwise"
                  >
                    <RotateCcw size={13} />
                    −90°
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSetting(setContentRotation, (prev: number) => (prev + 90) % 360, editTargetPage)}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1.5 text-xs bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors text-gray-600 dark:text-gray-400"
                    title="Rotate 90° clockwise"
                  >
                    <RotateCw size={13} />
                    +90°
                  </button>
                </div>
              </div>
            </div>

            {/* Section 4: Image Cleanup */}
            <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3.5 space-y-2.5 shadow-xs">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
                Image Cleanup
              </p>

              <div className="flex justify-between items-center">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-gray-300">
                  <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  Clean Dark Scan
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none" title="Automatically detect dark camera shadows and clean them">
                    <span className="text-[11px] font-medium text-gray-600 dark:text-gray-300">Auto</span>
                    <input
                      type="checkbox"
                      checked={autoScanClean}
                      onChange={(e) => {
                        const enabled = e.target.checked;
                        setAutoScanClean(enabled);
                        localStorage.setItem('printget-auto-scan-clean', enabled ? 'true' : 'false');
                        if (!enabled) {
                          autoCleanSeqRef.current++;
                          manualScanCleanTouchedRef.current = false;
                          setScanClean({ global: 0, overrides: {} });
                          setAutoScanStatus('idle');
                        } else if (totalPages > 0) {
                          manualScanCleanTouchedRef.current = false;
                          const mySeq = ++autoCleanSeqRef.current;
                          setAutoScanStatus('detecting');
                          detectPdfDarkScanStrength(fileUrl, totalPages)
                            .then((strength) => {
                              if (mySeq !== autoCleanSeqRef.current) return;
                              const cappedStrength = strength > 0 ? Math.min(20, strength) : 0;
                              setScanClean({ global: cappedStrength, overrides: {} });
                              setAutoScanStatus(cappedStrength > 0 ? 'applied' : 'clean');
                            })
                            .catch(() => {
                              if (mySeq === autoCleanSeqRef.current) setAutoScanStatus('idle');
                            });
                        }
                      }}
                      className="sr-only peer"
                    />
                    <span className="relative w-8 h-4 bg-gray-300 dark:bg-gray-600 rounded-full peer peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:translate-x-4" />
                  </label>
                  <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 min-w-[32px] text-right tabular-nums">
                    {(scanClean.overrides[editTargetPage] ?? scanClean.global) === 0
                      ? 'Off'
                      : `${scanClean.overrides[editTargetPage] ?? scanClean.global}%`}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-4 gap-1">
                {([
                  { label: 'Off', val: 0 },
                  { label: 'Light', val: 5 },
                  { label: 'Med', val: 9 },
                  { label: 'Strong', val: 14 }
                ] as const).map((preset) => {
                  const currVal = scanClean.overrides[editTargetPage] ?? scanClean.global;
                  const active = preset.val === 0 ? currVal === 0 : Math.abs(currVal - preset.val) <= 1;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        manualScanCleanTouchedRef.current = true;
                        setAutoScanStatus('manual');
                        updateSetting(setScanClean, preset.val, editTargetPage);
                      }}
                      className={`py-1.5 px-1 text-[11px] font-medium rounded-md border transition-colors ${
                        active
                          ? 'bg-blue-600 text-white border-blue-600'
                          : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {(() => {
                const scanVal = scanClean.overrides[editTargetPage] ?? scanClean.global;
                const scanPct = Math.max(0, Math.min(100, scanVal));
                return (
                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="1"
                    value={scanVal}
                    onChange={(e) => {
                      manualScanCleanTouchedRef.current = true;
                      setAutoScanStatus('manual');
                      updateSetting(setScanClean, parseInt(e.target.value, 10) || 0, editTargetPage);
                    }}
                    style={{ '--slider-pct': `${scanPct}%` } as React.CSSProperties}
                    className="pg-slider"
                    title="Whitens dark/blackish camera shadows while keeping text crisp"
                  />
                );
              })()}

              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                {autoScanClean && autoScanStatus === 'detecting'
                  ? 'Checking pages for dark camera shadows...'
                  : autoScanClean && autoScanStatus === 'applied'
                    ? 'Auto-detected dark scan shadow and cleaned.'
                    : autoScanClean && autoScanStatus === 'clean'
                      ? 'Auto check: document background is already bright white.'
                      : 'Clears dark gray shadows from photo-taken PDFs.'}
              </p>
            </div>

            {/* Print Button */}
            {onPrint && (
              <button
                onClick={handlePrint}
                disabled={!printerName || isPrinting || isRendering}
                className="w-full px-4 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 flex items-center justify-center font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl"
              >
                {isPrinting ? (
                  <>
                    <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin mr-2"></div>
                    Printing...
                  </>
                ) : (
                  <>
                    <Printer className="h-5 w-5 mr-2" />
                    Print {nupPages > 1 ? `${nupPages}-up` : 'Normal'} ({colorMode})
                  </>
                )}
              </button>
            )}

            {!printerName && (
              <div className="p-3 bg-yellow-50 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-xl">
                <div className="flex items-center text-yellow-800 dark:text-yellow-300">
                  <AlertTriangle className="h-4 w-4 mr-2" />
                  <span className="text-sm font-medium">Select a printer</span>
                </div>
              </div>
            )}

            {/* Document Info */}
            <div className="p-3.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl">
              <h5 className="text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500 mb-2">
                Document Info
              </h5>
              <div className="text-xs text-gray-600 dark:text-gray-400 space-y-1">
                <div>Total Pages: {totalPages}</div>
                {nupPages > 1 && (
                  <>
                    <div>Total Sheets: {totalSheets}</div>
                    <div>Current Sheet: {currentSheet}</div>
                    <div>Pages on Sheet: {getSheetPages(currentSheet, nupPages, totalPages).join(', ')}</div>
                  </>
                )}
                {pageWidth > 0 && pageHeight > 0 && (
                  <div>Page Size: {Math.round(pageWidth)} × {Math.round(pageHeight)} pt</div>
                )}
                <div>Zoom: {Math.round(scale * 100)}%</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PdfPreview;