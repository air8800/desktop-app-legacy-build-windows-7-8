import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  X, RotateCw, ZoomIn, ZoomOut, Move, Crop, Wand2, 
  Grid3X3, CheckSquare, Square, ChevronLeft, ChevronRight,
  Save, Undo2, RotateCcw, Maximize2, Hand
} from 'lucide-react';
import { getCachedPdfDocument } from '../utils/pdfUtils';
import { PAPER_SIZES, PaperSizeKey } from '../utils/pdfTransformations';
import { RecipeTransforms, RecipePage } from '../types';

// ────────────────────────── Types ──────────────────────────
interface PageEdit {
  rotation: 0 | 90 | 180 | 270;
  scale: number;       // percentage, 100 = original
  offsetX: number;     // pt offset on paper
  offsetY: number;     // pt offset on paper
  crop: { x: number; y: number; width: number; height: number } | null;
  selected: boolean;   // whether this page is included in print
  fitCropToPage: boolean;
}

interface SmartEditModalProps {
  fileUrl: string;
  totalPages: number;
  paperSize: string;
  initialEdits?: RecipePage[];
  initialSelectedPages?: number[];
  onSave: (pages: RecipePage[], selectedPages: number[]) => void;
  onClose: () => void;
}

// ─────────────────────── Default edits ───────────────────────
const defaultEdit = (): PageEdit => ({
  rotation: 0,
  scale: 100,
  offsetX: 0,
  offsetY: 0,
  crop: null,
  selected: true,
  fitCropToPage: false,
});

// ────────────────────── Component ──────────────────────────
const SmartEditModal: React.FC<SmartEditModalProps> = ({
  fileUrl,
  totalPages,
  paperSize,
  initialEdits,
  initialSelectedPages,
  onSave,
  onClose,
}) => {
  // ─── State ────────────────────────────────────────────────
  const [activePage, setActivePage] = useState(1);
  const [pageEdits, setPageEdits] = useState<PageEdit[]>([]);
  const [applyAll, setApplyAll] = useState(false);
  const [activeToolMode, setActiveToolMode] = useState<'none' | 'crop' | 'drag'>('none');
  const [nupValue, setNupValue] = useState(1);
  const [thumbnails, setThumbnails] = useState<Map<number, string>>(new Map());
  const [thumbsLoading, setThumbsLoading] = useState(true);

  // Preview canvas
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);

  // Drag state
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    offsetX: number;
    offsetY: number;
    pendingOffsetX: number;
    pendingOffsetY: number;
    rafId: number;
  } | null>(null);

  // Crop state
  const [cropRect, setCropRect] = useState<{ startX: number; startY: number; endX: number; endY: number } | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const cropStartRef = useRef<{ x: number; y: number } | null>(null);

  // ─── Initialise page edits ──────────────────────────────
  useEffect(() => {
    const edits: PageEdit[] = [];
    for (let i = 0; i < totalPages; i++) {
      const pageNum = i + 1;
      if (initialEdits && initialEdits[i]) {
        const ie = initialEdits[i];
        edits.push({
          rotation: ie.transforms.rotation,
          scale: ie.transforms.scale,
          offsetX: ie.transforms.offsetX || 0,
          offsetY: ie.transforms.offsetY || 0,
          crop: ie.transforms.crop,
          selected: initialSelectedPages ? initialSelectedPages.includes(pageNum) : true,
          fitCropToPage: ie.fitCropToPage,
        });
      } else {
        const de = defaultEdit();
        if (initialSelectedPages && initialSelectedPages.length > 0) {
          de.selected = initialSelectedPages.includes(pageNum);
        }
        edits.push(de);
      }
    }
    setPageEdits(edits);
  }, [totalPages, initialEdits, initialSelectedPages]);

  // ─── Generate thumbnails ───────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const generateThumbnails = async () => {
      setThumbsLoading(true);
      try {
        const pdfDoc = await getCachedPdfDocument(fileUrl);
        const newThumbs = new Map<number, string>();
        // Generate in batches of 5 for performance
        const batchSize = 5;
        for (let batch = 0; batch < Math.ceil(totalPages / batchSize); batch++) {
          if (cancelled) return;
          const startPage = batch * batchSize + 1;
          const endPage = Math.min(startPage + batchSize - 1, totalPages);
          const promises = [];
          for (let p = startPage; p <= endPage; p++) {
            promises.push((async (pageNum: number) => {
              try {
                const page = await pdfDoc.getPage(pageNum);
                const vp = page.getViewport({ scale: 0.15 });
                const canvas = document.createElement('canvas');
                canvas.width = vp.width;
                canvas.height = vp.height;
                const ctx = canvas.getContext('2d');
                if (ctx) {
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(0, 0, canvas.width, canvas.height);
                  await page.render({ canvasContext: ctx, viewport: vp }).promise;
                  newThumbs.set(pageNum, canvas.toDataURL('image/jpeg', 0.6));
                }
              } catch (e) {
                console.warn('Thumb render error for page', pageNum, e);
              }
            })(p));
          }
          await Promise.all(promises);
          if (!cancelled) setThumbnails(new Map(newThumbs));
        }
      } catch (e) {
        console.error('Failed to generate thumbnails:', e);
      }
      if (!cancelled) setThumbsLoading(false);
    };
    generateThumbnails();
    return () => { cancelled = true; };
  }, [fileUrl, totalPages]);

  // ─── Render preview ────────────────────────────────────
  const renderPreview = useCallback(async () => {
    const canvas = previewCanvasRef.current;
    const container = previewContainerRef.current;
    if (!canvas || !container || pageEdits.length === 0) return;

    const edit = pageEdits[activePage - 1];
    if (!edit) return;

    try {
      const pdfDoc = await getCachedPdfDocument(fileUrl);
      const page = await pdfDoc.getPage(activePage);
      const baseVp = page.getViewport({ scale: 1.0 });

      // Paper dimensions
      const paper = PAPER_SIZES[paperSize as PaperSizeKey] || PAPER_SIZES.A4;
      const containerRect = container.getBoundingClientRect();
      const maxW = containerRect.width - 40;
      const maxH = containerRect.height - 40;

      // Scale paper to fit container
      const paperScale = Math.min(maxW / paper.width, maxH / paper.height, 1.5);
      const displayPaperW = paper.width * paperScale;
      const displayPaperH = paper.height * paperScale;

      canvas.width = displayPaperW * (window.devicePixelRatio || 1);
      canvas.height = displayPaperH * (window.devicePixelRatio || 1);
      canvas.style.width = `${displayPaperW}px`;
      canvas.style.height = `${displayPaperH}px`;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      ctx.scale(dpr, dpr);

      // Draw paper background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, displayPaperW, displayPaperH);

      // Draw paper shadow/border
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1;
      ctx.strokeRect(0.5, 0.5, displayPaperW - 1, displayPaperH - 1);

      // Calculate content placement
      const userScale = edit.scale / 100;
      const rotation = edit.rotation;

      // Get effective dimensions after rotation
      let contentW = baseVp.width;
      let contentH = baseVp.height;
      if (rotation === 90 || rotation === 270) {
        [contentW, contentH] = [contentH, contentW];
      }

      // Apply crop if set
      let cropX = 0, cropY = 0, cropW = contentW, cropH = contentH;
      if (edit.crop) {
        cropX = edit.crop.x;
        cropY = edit.crop.y;
        cropW = edit.crop.width;
        cropH = edit.crop.height;
      }

      // Scale content to fit paper with margins
      const margin = 20 * paperScale;
      const availW = displayPaperW - 2 * margin;
      const availH = displayPaperH - 2 * margin;
      const fitScale = Math.min(availW / (cropW * userScale), availH / (cropH * userScale));
      const finalContentW = cropW * userScale * fitScale * paperScale;
      const finalContentH = cropH * userScale * fitScale * paperScale;

      // Center on paper + user offset
      const offsetX = (edit.offsetX || 0) * paperScale;
      const offsetY = (edit.offsetY || 0) * paperScale;
      const drawX = (displayPaperW - finalContentW) / 2 + offsetX;
      const drawY = (displayPaperH - finalContentH) / 2 + offsetY;

      // Render PDF page to offscreen canvas
      const renderScale = fitScale * userScale * paperScale;
      const pdfVp = page.getViewport({ scale: renderScale, rotation });
      const offCanvas = document.createElement('canvas');
      offCanvas.width = pdfVp.width;
      offCanvas.height = pdfVp.height;
      const offCtx = offCanvas.getContext('2d');
      if (offCtx) {
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offCanvas.width, offCanvas.height);
        await page.render({ canvasContext: offCtx, viewport: pdfVp }).promise;
      }

      // Draw the rendered page onto the paper canvas
      // Apply crop region
      if (edit.crop) {
        const srcX = cropX * renderScale;
        const srcY = cropY * renderScale;
        const srcW = cropW * renderScale;
        const srcH = cropH * renderScale;
        ctx.drawImage(offCanvas, srcX, srcY, srcW, srcH, drawX, drawY, finalContentW, finalContentH);
      } else {
        ctx.drawImage(offCanvas, 0, 0, offCanvas.width, offCanvas.height, drawX, drawY, finalContentW, finalContentH);
      }

      // Draw crop overlay if in crop mode and crop rect exists
      if (activeToolMode === 'crop' && cropRect) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(0, 0, displayPaperW, displayPaperH);
        // Clear the crop area
        const cX = Math.min(cropRect.startX, cropRect.endX);
        const cY = Math.min(cropRect.startY, cropRect.endY);
        const cW = Math.abs(cropRect.endX - cropRect.startX);
        const cH = Math.abs(cropRect.endY - cropRect.startY);
        ctx.clearRect(cX, cY, cW, cH);
        // Redraw content in crop area
        ctx.save();
        ctx.beginPath();
        ctx.rect(cX, cY, cW, cH);
        ctx.clip();
        if (edit.crop) {
          const srcX2 = cropX * renderScale;
          const srcY2 = cropY * renderScale;
          const srcW2 = cropW * renderScale;
          const srcH2 = cropH * renderScale;
          ctx.drawImage(offCanvas, srcX2, srcY2, srcW2, srcH2, drawX, drawY, finalContentW, finalContentH);
        } else {
          ctx.drawImage(offCanvas, 0, 0, offCanvas.width, offCanvas.height, drawX, drawY, finalContentW, finalContentH);
        }
        ctx.restore();
        // Crop border
        ctx.strokeStyle = '#3b82f6';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 3]);
        ctx.strokeRect(cX, cY, cW, cH);
        ctx.setLineDash([]);
        // Crop handles
        const handleSize = 8;
        ctx.fillStyle = '#3b82f6';
        [[cX, cY], [cX + cW, cY], [cX, cY + cH], [cX + cW, cY + cH]].forEach(([hx, hy]) => {
          ctx.fillRect(hx - handleSize / 2, hy - handleSize / 2, handleSize, handleSize);
        });
      }

      // Draw page not-selected overlay
      if (!edit.selected) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.15)';
        ctx.fillRect(0, 0, displayPaperW, displayPaperH);
        ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
        ctx.font = `bold ${16 * paperScale}px Inter, sans-serif`;
        ctx.textAlign = 'center';
        ctx.fillText('EXCLUDED FROM PRINT', displayPaperW / 2, displayPaperH / 2);
      }
      canvas.style.transform = '';
    } catch (e) {
      console.error('Preview render error:', e);
    }
  }, [activePage, pageEdits, fileUrl, paperSize, activeToolMode, cropRect]);

  useEffect(() => {
    renderPreview();
  }, [renderPreview]);

  // ─── Edit helpers ──────────────────────────────────────
  const updateEdit = useCallback((pageIndex: number, changes: Partial<PageEdit>) => {
    setPageEdits(prev => {
      const next = [...prev];
      if (applyAll) {
        for (let i = 0; i < next.length; i++) {
          next[i] = { ...next[i], ...changes };
        }
      } else {
        next[pageIndex] = { ...next[pageIndex], ...changes };
      }
      return next;
    });
  }, [applyAll]);

  const currentEdit = pageEdits[activePage - 1] || defaultEdit();

  // ─── Tool Handlers ─────────────────────────────────────

  const handleRotate = (direction: 'cw' | 'ccw') => {
    const current = currentEdit.rotation;
    let next: 0 | 90 | 180 | 270;
    if (direction === 'cw') {
      next = ((current + 90) % 360) as 0 | 90 | 180 | 270;
    } else {
      next = ((current - 90 + 360) % 360) as 0 | 90 | 180 | 270;
    }
    updateEdit(activePage - 1, { rotation: next });
  };

  const handleScaleChange = (newScale: number) => {
    updateEdit(activePage - 1, { scale: Math.max(25, Math.min(300, newScale)) });
  };

  const handleAutoAdjust = () => {
    // Reset to fit: scale 100%, no offset, no crop, rotation 0
    updateEdit(activePage - 1, {
      scale: 100,
      offsetX: 0,
      offsetY: 0,
      crop: null,
      rotation: 0,
      fitCropToPage: false,
    });
  };

  const handleResetPage = () => {
    updateEdit(activePage - 1, defaultEdit());
    setCropRect(null);
  };

  const togglePageSelection = (pageIndex: number) => {
    setPageEdits(prev => {
      const next = [...prev];
      next[pageIndex] = { ...next[pageIndex], selected: !next[pageIndex].selected };
      return next;
    });
  };

  const selectAll = () => {
    setPageEdits(prev => prev.map(e => ({ ...e, selected: true })));
  };

  const deselectAll = () => {
    setPageEdits(prev => prev.map(e => ({ ...e, selected: false })));
  };

  // ─── Mouse handlers for drag/crop ──────────────────────
  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (activeToolMode === 'drag') {
      if (dragStartRef.current?.rafId) {
        cancelAnimationFrame(dragStartRef.current.rafId);
      }
      setIsDragging(true);
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        offsetX: currentEdit.offsetX,
        offsetY: currentEdit.offsetY,
        pendingOffsetX: currentEdit.offsetX,
        pendingOffsetY: currentEdit.offsetY,
        rafId: 0,
      };
    } else if (activeToolMode === 'crop') {
      setIsCropping(true);
      cropStartRef.current = { x, y };
      setCropRect({ startX: x, startY: y, endX: x, endY: y });
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();

    if (activeToolMode === 'drag' && isDragging && dragStartRef.current) {
      const paper = PAPER_SIZES[paperSize as PaperSizeKey] || PAPER_SIZES.A4;
      const containerRect = previewContainerRef.current?.getBoundingClientRect();
      if (!containerRect) return;
      const paperScale = Math.min(
        (containerRect.width - 40) / paper.width,
        (containerRect.height - 40) / paper.height,
        1.5
      );
      const dxPx = e.clientX - dragStartRef.current.x;
      const dyPx = e.clientY - dragStartRef.current.y;
      const dx = dxPx / paperScale;
      const dy = dyPx / paperScale;
      dragStartRef.current.pendingOffsetX = dragStartRef.current.offsetX + dx;
      dragStartRef.current.pendingOffsetY = dragStartRef.current.offsetY + dy;

      if (!dragStartRef.current.rafId) {
        dragStartRef.current.rafId = requestAnimationFrame(() => {
          if (dragStartRef.current) dragStartRef.current.rafId = 0;
          if (previewCanvasRef.current) {
            previewCanvasRef.current.style.transform = `translate3d(${dxPx}px, ${dyPx}px, 0)`;
          }
        });
      }
    } else if (activeToolMode === 'crop' && isCropping) {
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      setCropRect(prev => prev ? { ...prev, endX: x, endY: y } : null);
    }
  };

  const handleCanvasMouseUp = () => {
    if (activeToolMode === 'drag') {
      setIsDragging(false);
      if (dragStartRef.current) {
        if (dragStartRef.current.rafId) {
          cancelAnimationFrame(dragStartRef.current.rafId);
        }
        const { offsetX, offsetY, pendingOffsetX, pendingOffsetY } = dragStartRef.current;
        dragStartRef.current = null;
        if (Math.abs(pendingOffsetX - offsetX) > 0.01 || Math.abs(pendingOffsetY - offsetY) > 0.01) {
          updateEdit(activePage - 1, {
            offsetX: pendingOffsetX,
            offsetY: pendingOffsetY,
          });
        } else if (previewCanvasRef.current) {
          previewCanvasRef.current.style.transform = '';
        }
      }
    } else if (activeToolMode === 'crop' && isCropping && cropRect) {
      setIsCropping(false);
      // Convert screen coords to PDF coords and save the crop
      const canvas = previewCanvasRef.current;
      if (!canvas) return;
      const paper = PAPER_SIZES[paperSize as PaperSizeKey] || PAPER_SIZES.A4;
      const containerRect = previewContainerRef.current?.getBoundingClientRect();
      if (!containerRect) return;
      const paperScale = Math.min(
        (containerRect.width - 40) / paper.width,
        (containerRect.height - 40) / paper.height,
        1.5
      );

      const cX = Math.min(cropRect.startX, cropRect.endX) / paperScale;
      const cY = Math.min(cropRect.startY, cropRect.endY) / paperScale;
      const cW = Math.abs(cropRect.endX - cropRect.startX) / paperScale;
      const cH = Math.abs(cropRect.endY - cropRect.startY) / paperScale;

      if (cW > 10 && cH > 10) {
        updateEdit(activePage - 1, {
          crop: { x: cX, y: cY, width: cW, height: cH },
        });
      }
      setCropRect(null);
    }
  };

  // ─── Save handler ─────────────────────────────────────
  const handleSave = () => {
    const recipePages: RecipePage[] = pageEdits.map((edit, i) => ({
      pageNumber: i + 1,
      originalDimensions: { width: 595, height: 842 }, // Will be filled from actual PDF
      transforms: {
        crop: edit.crop,
        rotation: edit.rotation,
        scale: edit.scale,
        offsetX: edit.offsetX,
        offsetY: edit.offsetY,
      },
      hasEdits: edit.rotation !== 0 || edit.scale !== 100 || edit.offsetX !== 0 || edit.offsetY !== 0 || edit.crop !== null,
      isCropped: edit.crop !== null,
      fitCropToPage: edit.fitCropToPage,
    }));

    const selectedPages = pageEdits
      .map((edit, i) => edit.selected ? i + 1 : -1)
      .filter(n => n > 0);

    onSave(recipePages, selectedPages);
  };

  // ─── Counts ────────────────────────────────────────────
  const selectedCount = pageEdits.filter(e => e.selected).length;
  const editedCount = pageEdits.filter(e =>
    e.rotation !== 0 || e.scale !== 100 || e.offsetX !== 0 || e.offsetY !== 0 || e.crop !== null
  ).length;

  // ─── Render ────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-[100] flex bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="flex flex-1 m-3 rounded-2xl overflow-hidden bg-white dark:bg-gray-900 shadow-2xl">

        {/* ─── Left: Thumbnail Strip ─── */}
        <div className="w-[140px] bg-gray-50 dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex flex-col">
          {/* Header */}
          <div className="p-3 border-b border-gray-200 dark:border-gray-700">
            <h4 className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase tracking-wider">Pages</h4>
            <div className="flex gap-1 mt-2">
              <button
                onClick={selectAll}
                className="text-[10px] px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 hover:bg-blue-200 dark:hover:bg-blue-800/50 transition-colors"
              >
                All
              </button>
              <button
                onClick={deselectAll}
                className="text-[10px] px-2 py-0.5 rounded bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-300 dark:hover:bg-gray-600 transition-colors"
              >
                None
              </button>
            </div>
          </div>

          {/* Scrollable thumbnails */}
          <div className="flex-1 overflow-y-auto p-2 space-y-2 scrollbar-thin">
            {Array.from({ length: totalPages }, (_, i) => {
              const pageNum = i + 1;
              const isActive = pageNum === activePage;
              const edit = pageEdits[i];
              const thumbSrc = thumbnails.get(pageNum);
              const isSelected = edit?.selected ?? true;
              const hasEdits = edit && (edit.rotation !== 0 || edit.scale !== 100 || edit.offsetX !== 0 || edit.offsetY !== 0 || edit.crop !== null);

              return (
                <div
                  key={pageNum}
                  className={`relative rounded-lg overflow-hidden cursor-pointer transition-all duration-200 group
                    ${isActive 
                      ? 'ring-2 ring-blue-500 shadow-lg shadow-blue-500/20 scale-[1.02]' 
                      : 'ring-1 ring-gray-200 dark:ring-gray-600 hover:ring-blue-300 hover:shadow-md'}
                    ${!isSelected ? 'opacity-40' : ''}
                  `}
                  onClick={() => setActivePage(pageNum)}
                >
                  {/* Thumbnail image */}
                  <div className="bg-white aspect-[3/4] flex items-center justify-center">
                    {thumbSrc ? (
                      <img src={thumbSrc} alt={`Page ${pageNum}`} className="w-full h-full object-contain" />
                    ) : (
                      <div className="w-full h-full bg-gray-100 dark:bg-gray-700 flex items-center justify-center">
                        <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                      </div>
                    )}
                  </div>

                  {/* Page number */}
                  <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-1.5 py-1">
                    <span className="text-[10px] font-bold text-white">{pageNum}</span>
                  </div>

                  {/* Selection checkbox */}
                  <button
                    className="absolute top-1 right-1 p-0.5 rounded bg-white/80 dark:bg-gray-800/80 opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePageSelection(i);
                    }}
                    title={isSelected ? 'Exclude from print' : 'Include in print'}
                  >
                    {isSelected ? (
                      <CheckSquare className="h-3.5 w-3.5 text-blue-600" />
                    ) : (
                      <Square className="h-3.5 w-3.5 text-gray-400" />
                    )}
                  </button>

                  {/* Edit indicator */}
                  {hasEdits && (
                    <div className="absolute top-1 left-1 w-2 h-2 rounded-full bg-orange-500 shadow" title="Has edits" />
                  )}
                </div>
              );
            })}
          </div>

          {/* Selection summary */}
          <div className="p-2 border-t border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800">
            <p className="text-[10px] text-gray-500 dark:text-gray-400 text-center">
              {selectedCount}/{totalPages} pages selected
            </p>
          </div>
        </div>

        {/* ─── Center: Preview ─── */}
        <div className="flex-1 flex flex-col bg-gray-100 dark:bg-gray-800">
          {/* Preview header */}
          <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-3">
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Wand2 className="h-4 w-4 text-blue-600" />
                Smart Edit
              </h3>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setActivePage(p => Math.max(1, p - 1))}
                  disabled={activePage <= 1}
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="text-sm font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded min-w-[70px] text-center">
                  Page {activePage} / {totalPages}
                </span>
                <button
                  onClick={() => setActivePage(p => Math.min(totalPages, p + 1))}
                  disabled={activePage >= totalPages}
                  className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {editedCount > 0 && (
                <span className="text-xs bg-orange-100 dark:bg-orange-900/40 text-orange-700 dark:text-orange-300 px-2 py-0.5 rounded-full">
                  {editedCount} page{editedCount > 1 ? 's' : ''} edited
                </span>
              )}
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/30 text-gray-500 hover:text-red-600 transition-colors"
                title="Close without saving"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Preview canvas area */}
          <div
            ref={previewContainerRef}
            className="flex-1 overflow-auto flex items-center justify-center p-6"
          >
            <div className="relative shadow-2xl bg-white rounded-lg overflow-hidden">
              <canvas
                ref={previewCanvasRef}
                className={`block ${
                  activeToolMode === 'drag' ? 'cursor-grab active:cursor-grabbing' :
                  activeToolMode === 'crop' ? 'cursor-crosshair' : 'cursor-default'
                }`}
                style={{ willChange: isDragging ? 'transform' : 'auto' }}
                onMouseDown={handleCanvasMouseDown}
                onMouseMove={handleCanvasMouseMove}
                onMouseUp={handleCanvasMouseUp}
                onMouseLeave={handleCanvasMouseUp}
              />
            </div>
          </div>

          {/* Bottom bar */}
          <div className="flex items-center justify-between px-4 py-2 bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-4">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                Paper: <strong>{paperSize}</strong>
              </span>
              <span className="text-xs text-gray-500 dark:text-gray-400">
                {selectedCount} of {totalPages} pages will print
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-4 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                className="px-5 py-1.5 text-sm rounded-lg bg-blue-600 text-white hover:bg-blue-700 transition-colors flex items-center gap-1.5 shadow-lg shadow-blue-500/25"
              >
                <Save className="h-3.5 w-3.5" />
                Save Edits
              </button>
            </div>
          </div>
        </div>

        {/* ─── Right: Tools Panel ─── */}
        <div className="w-[260px] bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col overflow-y-auto">
          {/* Apply scope toggle */}
          <div className="p-3 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-center gap-2 bg-gray-50 dark:bg-gray-800 rounded-lg p-1">
              <button
                onClick={() => setApplyAll(false)}
                className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-all ${
                  !applyAll
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'
                }`}
              >
                This Page
              </button>
              <button
                onClick={() => setApplyAll(true)}
                className={`flex-1 text-xs py-1.5 rounded-md font-medium transition-all ${
                  applyAll
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700'
                }`}
              >
                All Pages
              </button>
            </div>
          </div>

          <div className="p-3 space-y-4 flex-1">
            {/* ── Tool Mode Buttons ── */}
            <div>
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">Tool Mode</label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { mode: 'none' as const, icon: <Hand className="h-4 w-4" />, label: 'Select' },
                  { mode: 'crop' as const, icon: <Crop className="h-4 w-4" />, label: 'Crop' },
                  { mode: 'drag' as const, icon: <Move className="h-4 w-4" />, label: 'Drag' },
                ].map(t => (
                  <button
                    key={t.mode}
                    onClick={() => { setActiveToolMode(t.mode); setCropRect(null); }}
                    className={`flex flex-col items-center gap-1 py-2 rounded-lg text-xs font-medium transition-all ${
                      activeToolMode === t.mode
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    {t.icon}
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* ── Rotation ── */}
            <div>
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">Rotation</label>
              <div className="flex gap-1.5">
                <button
                  onClick={() => handleRotate('ccw')}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors text-xs font-medium"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> -90°
                </button>
                <div className="flex items-center justify-center px-3 py-2 rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 min-w-[50px]">
                  <span className="text-xs font-bold text-gray-900 dark:text-white">{currentEdit.rotation}°</span>
                </div>
                <button
                  onClick={() => handleRotate('cw')}
                  className="flex-1 flex items-center justify-center gap-1 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors text-xs font-medium"
                >
                  <RotateCw className="h-3.5 w-3.5" /> +90°
                </button>
              </div>
            </div>

            {/* ── Scale ── */}
            <div>
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">
                Scale: {currentEdit.scale}%
              </label>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => handleScaleChange(currentEdit.scale - 5)}
                  className="p-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                >
                  <ZoomOut className="h-3.5 w-3.5 text-gray-600 dark:text-gray-300" />
                </button>
                <input
                  type="range"
                  min="25"
                  max="300"
                  step="5"
                  value={currentEdit.scale}
                  onChange={e => handleScaleChange(parseInt(e.target.value))}
                  className="flex-1 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full appearance-none cursor-pointer accent-blue-600"
                />
                <button
                  onClick={() => handleScaleChange(currentEdit.scale + 5)}
                  className="p-1.5 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
                >
                  <ZoomIn className="h-3.5 w-3.5 text-gray-600 dark:text-gray-300" />
                </button>
              </div>
              {/* Quick scale presets */}
              <div className="flex gap-1 mt-2">
                {[50, 75, 100, 125, 150].map(s => (
                  <button
                    key={s}
                    onClick={() => handleScaleChange(s)}
                    className={`flex-1 py-1 rounded text-[10px] font-medium transition-colors ${
                      currentEdit.scale === s
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    {s}%
                  </button>
                ))}
              </div>
            </div>

            {/* ── Move / Offset ── */}
            <div>
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">
                Position (drag or manual)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-gray-400 mb-0.5 block">X offset</label>
                  <input
                    type="number"
                    value={Math.round(currentEdit.offsetX)}
                    onChange={e => updateEdit(activePage - 1, { offsetX: parseInt(e.target.value) || 0 })}
                    className="w-full px-2 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-gray-400 mb-0.5 block">Y offset</label>
                  <input
                    type="number"
                    value={Math.round(currentEdit.offsetY)}
                    onChange={e => updateEdit(activePage - 1, { offsetY: parseInt(e.target.value) || 0 })}
                    className="w-full px-2 py-1.5 text-xs bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-gray-900 dark:text-white"
                  />
                </div>
              </div>
            </div>

            {/* ── N-up Layout ── */}
            <div>
              <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2 block">Layout (N-up)</label>
              <div className="grid grid-cols-5 gap-1">
                {[1, 2, 4, 6, 9].map(n => (
                  <button
                    key={n}
                    onClick={() => setNupValue(n)}
                    className={`py-1.5 rounded-lg text-xs font-medium transition-all ${
                      nupValue === n
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'
                    }`}
                  >
                    {n === 1 ? '1' : `${n}`}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-1">
                {nupValue === 1 ? 'One page per sheet' : `${nupValue} pages per sheet`}
              </p>
            </div>

            {/* ── Crop Info ── */}
            {currentEdit.crop && (
              <div className="bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg p-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-blue-700 dark:text-blue-300">
                    <Crop className="h-3 w-3 inline mr-1" />
                    Crop Applied
                  </span>
                  <button
                    onClick={() => updateEdit(activePage - 1, { crop: null })}
                    className="text-[10px] text-red-500 hover:text-red-700 font-medium"
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ── Quick Actions ── */}
          <div className="p-3 border-t border-gray-200 dark:border-gray-700 space-y-2">
            <button
              onClick={handleAutoAdjust}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-gradient-to-r from-purple-500 to-blue-500 text-white text-xs font-semibold hover:from-purple-600 hover:to-blue-600 transition-all shadow-md shadow-purple-500/20"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Auto Adjust (Best Fit)
            </button>
            <button
              onClick={handleResetPage}
              className="w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 text-xs font-medium hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors"
            >
              <Undo2 className="h-3.5 w-3.5" />
              Reset {applyAll ? 'All Pages' : 'This Page'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SmartEditModal;
