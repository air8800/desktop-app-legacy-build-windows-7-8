import React, { useEffect, useRef, useState } from 'react';
import { renderPdfPage } from '../utils/pdfUtils';
import { FileText } from 'lucide-react';

// Define window.electron if not defined
declare global {
  interface Window {
    electron?: any;
  }
}

interface PdfThumbnailProps {
  fileUrl: string;
  fallbackClassName?: string;
  className?: string;
  canvasClassName?: string;
  scale?: number;
}

// In-memory LRU thumbnail image cache so moving cards between Queue / Completed doesn't re-parse large PDFs
const thumbnailCache = new Map<string, string>();
const MAX_THUMB_CACHE = 60;

export const PdfThumbnail: React.FC<PdfThumbnailProps> = ({ 
  fileUrl, 
  fallbackClassName = 'h-10 w-10 text-gray-400',
  className = 'w-full h-full',
  canvasClassName = 'w-full h-full object-cover',
  scale = 0.2 // Small scale for thumbnail
}) => {
  const cacheKey = fileUrl ? `${fileUrl}|${scale}` : '';
  const initialCached = cacheKey ? thumbnailCache.get(cacheKey) || null : null;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cachedSrc, setCachedSrc] = useState<string | null>(initialCached);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(!initialCached);

  useEffect(() => {
    let isMounted = true;
    
    const loadThumbnail = async () => {
      if (!fileUrl) return;

      const hit = cacheKey ? thumbnailCache.get(cacheKey) : undefined;
      if (hit) {
        if (isMounted) {
          setCachedSrc(hit);
          setError(false);
          setLoading(false);
        }
        return;
      }

      if (!canvasRef.current) return;
      
      // Don't try to render whatsapp placeholders directly
      if (fileUrl === '__whatsapp__' || fileUrl === '__whatsapp_downloading__') {
        if (isMounted) {
          setError(true);
          setLoading(false);
        }
        return;
      }
      
      try {
        setCachedSrc(null);
        setLoading(true);
        setError(false);
        
        let finalUrl = fileUrl;
        // If it's a local absolute path (Windows C:\ or Unix /) and not already a URL scheme
        if ((fileUrl.match(/^[a-zA-Z]:\\/) || fileUrl.startsWith('/')) && !fileUrl.startsWith('http') && !fileUrl.startsWith('data:') && !fileUrl.startsWith('local-pdf:')) {
          finalUrl = `local-pdf://read?path=${encodeURIComponent(fileUrl)}`;
        }
        
        await renderPdfPage(finalUrl, 1, canvasRef.current, scale);
        if (canvasRef.current && cacheKey) {
          try {
            const dataUrl = canvasRef.current.toDataURL('image/jpeg', 0.72);
            if (thumbnailCache.size >= MAX_THUMB_CACHE) {
              const oldest = thumbnailCache.keys().next().value;
              if (oldest) thumbnailCache.delete(oldest);
            }
            thumbnailCache.set(cacheKey, dataUrl);
          } catch {}
        }
      } catch (err) {
        console.error('Failed to render PDF thumbnail:', err);
        if (isMounted) setError(true);
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    loadThumbnail();

    return () => {
      isMounted = false;
    };
  }, [fileUrl, scale, cacheKey]);

  if (error || fileUrl === '__whatsapp__' || fileUrl === '__whatsapp_downloading__') {
    return <FileText className={fallbackClassName} />;
  }

  if (cachedSrc) {
    return (
      <div className={`relative flex items-center justify-center overflow-hidden ${className}`}>
        <img src={cachedSrc} alt="" className={canvasClassName} />
      </div>
    );
  }

  return (
    <div className={`relative flex items-center justify-center overflow-hidden ${className}`}>
      <canvas 
        ref={canvasRef} 
        className={canvasClassName}
        style={{ opacity: loading ? 0 : 1, transition: 'opacity 0.2s' }}
      />
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center">
           <FileText className={`opacity-50 ${fallbackClassName}`} />
        </div>
      )}
    </div>
  );
};
