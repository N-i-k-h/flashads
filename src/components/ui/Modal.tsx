import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

// Reference-counted body scroll lock supports stacked modals safely
let activeModalLocks = 0;

function lockBodyScroll(): void {
  if (activeModalLocks === 0) {
    document.body.style.overflow = 'hidden';
  }
  activeModalLocks += 1;
}

function unlockBodyScroll(): void {
  activeModalLocks = Math.max(0, activeModalLocks - 1);
  if (activeModalLocks === 0) {
    document.body.style.overflow = '';
  }
}

interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl' | '6xl';
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '4xl' | '6xl';
  disableClose?: boolean;
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  maxWidth,
  size,
  disableClose = false,
}) => {
  const effectiveMaxWidth = maxWidth || size || 'lg';
  const dialogRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    lockBodyScroll();
    dialogRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !disableClose) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unlockBodyScroll();
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [isOpen, onClose, disableClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const maxWClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl',
    '4xl': 'max-w-4xl',
    '6xl': 'max-w-6xl',
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm">
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!disableClose) onClose();
        }}
      />
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`relative w-full ${maxWClasses[effectiveMaxWidth]} bg-white dark:bg-gray-800 rounded-2xl shadow-2xl border border-[#E5E7EB] dark:border-gray-700 flex flex-col max-h-[92dvh] overflow-hidden z-10 focus:outline-none`}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#E5E7EB] dark:border-gray-700 bg-gray-50/70 dark:bg-gray-800/80 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-semibold text-[#222222] dark:text-white leading-snug break-words">
              {title}
            </h3>
            {description && (
              <p className="text-xs text-[#777777] dark:text-gray-400 mt-0.5">{description}</p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close modal"
            disabled={disableClose}
            onClick={onClose}
            className="p-1.5 text-[#777777] hover:text-[#222222] dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors shrink-0 disabled:opacity-40"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
};
