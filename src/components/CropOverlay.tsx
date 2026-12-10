import React, { useState, useEffect, useRef } from 'react';

export interface CropRect {
  x: number; // 0 to 1
  y: number; // 0 to 1
  width: number; // 0 to 1
  height: number; // 0 to 1
}

interface CropOverlayProps {
  initialCrop?: CropRect | null;
  onCropChange: (crop: CropRect) => void;
  onClose: () => void;
  onApply: (crop: CropRect) => void;
}

export const CropOverlay: React.FC<CropOverlayProps> = ({
  initialCrop,
  onCropChange,
  onClose,
  onApply
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  
  const [crop, setCrop] = useState<CropRect>(
    initialCrop || { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
  );

  const [isDragging, setIsDragging] = useState<string | null>(null);
  const dragStartRef = useRef<{ x: number, y: number, initialCrop: CropRect } | null>(null);
  const moveRafRef = useRef<number>(0);

  // Notify parent of live changes
  useEffect(() => {
    onCropChange(crop);
  }, [crop, onCropChange]);

  useEffect(() => {
    return () => {
      if (moveRafRef.current) cancelAnimationFrame(moveRafRef.current);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent, handleType: string) => {
    e.stopPropagation();
    setIsDragging(handleType);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      initialCrop: { ...crop }
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current || !containerRef.current) return;

    const clientX = e.clientX;
    const clientY = e.clientY;
    if (moveRafRef.current) return;

    moveRafRef.current = requestAnimationFrame(() => {
      moveRafRef.current = 0;
      if (!dragStartRef.current || !containerRef.current) return;

      const containerRect = containerRef.current.getBoundingClientRect();
      const dx = (clientX - dragStartRef.current.x) / containerRect.width;
      const dy = (clientY - dragStartRef.current.y) / containerRect.height;

      const initial = dragStartRef.current.initialCrop;
      const newCrop = { ...initial };

      if (isDragging === 'center') {
        newCrop.x = Math.max(0, Math.min(1 - newCrop.width, initial.x + dx));
        newCrop.y = Math.max(0, Math.min(1 - newCrop.height, initial.y + dy));
      } else {
        if (isDragging.includes('left')) {
          const maxX = initial.x + initial.width - 0.05; // min width 5%
          newCrop.x = Math.max(0, Math.min(maxX, initial.x + dx));
          newCrop.width = initial.x + initial.width - newCrop.x;
        }
        if (isDragging.includes('right')) {
          const minW = 0.05;
          newCrop.width = Math.max(minW, Math.min(1 - newCrop.x, initial.width + dx));
        }
        if (isDragging.includes('top')) {
          const maxY = initial.y + initial.height - 0.05;
          newCrop.y = Math.max(0, Math.min(maxY, initial.y + dy));
          newCrop.height = initial.y + initial.height - newCrop.y;
        }
        if (isDragging.includes('bottom')) {
          const minH = 0.05;
          newCrop.height = Math.max(minH, Math.min(1 - newCrop.y, initial.height + dy));
        }
      }

      setCrop(newCrop);
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (moveRafRef.current) {
      cancelAnimationFrame(moveRafRef.current);
      moveRafRef.current = 0;
    }
    if (isDragging) {
      try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
      setIsDragging(null);
      dragStartRef.current = null;
    }
  };

  return (
    <div 
      ref={containerRef}
      className="absolute inset-0 z-50 overflow-hidden"
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      {/* Dark semi-transparent overlay using SVG for exact cutout */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none">
        <defs>
          <mask id="crop-mask">
            <rect width="100%" height="100%" fill="white" />
            <rect 
              x={`${crop.x * 100}%`} 
              y={`${crop.y * 100}%`} 
              width={`${crop.width * 100}%`} 
              height={`${crop.height * 100}%`} 
              fill="black" 
            />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(0, 0, 0, 0.6)" mask="url(#crop-mask)" />
      </svg>

      {/* Interactive Crop Box */}
      <div 
        className="absolute border-2 border-blue-500 shadow-[0_0_0_1px_rgba(255,255,255,0.5)] flex items-center justify-center cursor-move"
        style={{
          left: `${crop.x * 100}%`,
          top: `${crop.y * 100}%`,
          width: `${crop.width * 100}%`,
          height: `${crop.height * 100}%`,
        }}
        onPointerDown={(e) => handlePointerDown(e, 'center')}
      >
        {/* Helper text inside the box */}
        <div className="absolute inset-0 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity pointer-events-none">
          <span className="bg-blue-500/80 text-white text-xs px-2 py-1 rounded shadow-sm backdrop-blur-sm">
            Drag to move
          </span>
        </div>

        {/* Handles */}
        <div 
          className="absolute -top-1.5 -left-1.5 w-3 h-3 bg-white border border-blue-500 cursor-nwse-resize rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'top-left')}
        />
        <div 
          className="absolute -top-1.5 -right-1.5 w-3 h-3 bg-white border border-blue-500 cursor-nesw-resize rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'top-right')}
        />
        <div 
          className="absolute -bottom-1.5 -left-1.5 w-3 h-3 bg-white border border-blue-500 cursor-nesw-resize rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'bottom-left')}
        />
        <div 
          className="absolute -bottom-1.5 -right-1.5 w-3 h-3 bg-white border border-blue-500 cursor-nwse-resize rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'bottom-right')}
        />
        
        {/* Edge handles */}
        <div 
          className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 w-8 h-3 bg-transparent cursor-ns-resize hover:bg-blue-500/20 rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'top')}
        />
        <div 
          className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 w-8 h-3 bg-transparent cursor-ns-resize hover:bg-blue-500/20 rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'bottom')}
        />
        <div 
          className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-8 bg-transparent cursor-ew-resize hover:bg-blue-500/20 rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'left')}
        />
        <div 
          className="absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 w-3 h-8 bg-transparent cursor-ew-resize hover:bg-blue-500/20 rounded-full"
          onPointerDown={(e) => handlePointerDown(e, 'right')}
        />
      </div>
    </div>
  );
};
