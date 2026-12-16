import React, { useState, useRef, useEffect } from 'react';
import ReactDOM from 'react-dom';
import { MoreVertical, Trash2, Eye, Download, FileText, Printer, AlertOctagon, Copy, Share2, ExternalLink, Check } from 'lucide-react';

interface ActionItem {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  color?: string;
  disabled?: boolean;
}

interface ActionMenuProps {
  items: ActionItem[];
  position?: 'left' | 'right';
  buttonClassName?: string;
}

const ActionMenu: React.FC<ActionMenuProps> = ({ 
  items,
  position = 'right',
  buttonClassName
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const menuRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const inTrigger = menuRef.current && menuRef.current.contains(target);
      const inDropdown = dropdownRef.current && dropdownRef.current.contains(target);
      if (!inTrigger && !inDropdown) {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = () => {
      if (isOpen) setIsOpen(false);
    };
    
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);
  
  const toggleMenu = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const menuWidth = 188;
      const estHeight = Math.min(items.length * 40 + 12, 340);
      const rawLeft = position === 'right' ? rect.right - menuWidth : rect.left;
      const clampedLeft = Math.max(8, Math.min(rawLeft, window.innerWidth - menuWidth - 8));
      const openAbove = rect.bottom + estHeight + 8 > window.innerHeight && rect.top > estHeight + 8;
      const top = openAbove ? Math.max(8, rect.top - estHeight - 5) : rect.bottom + 5;
      setCoords({ top, left: clampedLeft });
    }
    setIsOpen(!isOpen);
  };
  
  const handleItemClick = (e: React.MouseEvent, onClick: () => void) => {
    e.stopPropagation();
    onClick();
    setIsOpen(false);
  };
  
  return (
    <div className="relative" ref={menuRef}>
      <button
        ref={buttonRef}
        onClick={toggleMenu}
        className={buttonClassName || "btn-secondary p-2"}
        title="More options"
        aria-label="More options"
      >
        <MoreVertical className="h-4 w-4" />
      </button>
      
      {isOpen && ReactDOM.createPortal(
        <div 
          ref={dropdownRef}
          className="fixed z-[9999] bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 py-1 w-[188px]"
          style={{
            top: coords.top,
            left: coords.left
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {items.map((item, index) => (
            <button
              key={index}
              onClick={(e) => handleItemClick(e, item.onClick)}
              disabled={item.disabled}
              className={`w-full text-left px-4 py-2 flex items-center ${item.color || 'text-gray-700 dark:text-gray-300'} hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed`}
            >
              <span className="mr-3 flex-shrink-0">{item.icon}</span>
              <span className="text-sm font-medium truncate-1-line">{item.label}</span>
            </button>
          ))}
        </div>,
        document.body
      )}
    </div>
  );
};

// Predefined action menu items
export const createViewDetailsAction = (onView: () => void): ActionItem => ({
  icon: <Eye className="h-4 w-4" />,
  label: 'View Details',
  onClick: onView
});

export const createDeleteAction = (onDelete: () => void): ActionItem => ({
  icon: <Trash2 className="h-4 w-4" />,
  label: 'Delete Job',
  onClick: onDelete,
  color: 'text-red-600 dark:text-red-400'
});

export const createDownloadAction = (onDownload: () => void, disabled: boolean = false): ActionItem => ({
  icon: <Download className="h-4 w-4" />,
  label: 'Download File',
  onClick: onDownload,
  disabled
});

export const createPrintAction = (onPrint: () => void, disabled: boolean = false): ActionItem => ({
  icon: <Printer className="h-4 w-4" />,
  label: 'Print Now',
  onClick: onPrint,
  disabled
});

export const createPreviewAction = (onPreview: () => void, isPdf: boolean, disabled: boolean = false): ActionItem => ({
  icon: <FileText className="h-4 w-4" />,
  label: isPdf ? 'Preview PDF' : 'View File',
  onClick: onPreview,
  disabled
});

export const createCancelAction = (onCancel: () => void): ActionItem => ({
  icon: <AlertOctagon className="h-4 w-4" />,
  label: 'Cancel Job',
  onClick: onCancel,
  color: 'text-orange-600 dark:text-orange-400'
});

export const createCopyAction = (onCopy: () => void, label: string = 'Copy Details'): ActionItem => ({
  icon: <Copy className="h-4 w-4" />,
  label,
  onClick: onCopy
});

export const createShareAction = (onShare: () => void): ActionItem => ({
  icon: <Share2 className="h-4 w-4" />,
  label: 'Share Job',
  onClick: onShare
});

export const createOpenFileAction = (onOpen: () => void, disabled: boolean = false): ActionItem => ({
  icon: <ExternalLink className="h-4 w-4" />,
  label: 'Open File',
  onClick: onOpen,
  disabled
});

export const createMarkCompletedAction = (onComplete: () => void): ActionItem => ({
  icon: <Check className="h-4 w-4" />,
  label: 'Mark Completed',
  onClick: onComplete,
  color: 'text-green-600 dark:text-green-400'
});

export default ActionMenu;