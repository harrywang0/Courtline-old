import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface CenteredChartInspectorProps {
  testId: string;
  ariaLabel: string;
  closeLabel: string;
  maxWidthClass?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const CenteredChartInspector: React.FC<CenteredChartInspectorProps> = ({
  testId,
  ariaLabel,
  closeLabel,
  maxWidthClass = 'w-[min(92vw,320px)]',
  onClose,
  children,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      data-testid={`${testId}-backdrop`}
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/45 backdrop-blur-[2px]"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        data-testid={testId}
        onClick={(e) => e.stopPropagation()}
        className={`relative rounded-xl border border-slate-200 dark:border-white/15 bg-white dark:bg-[#121821] px-4 py-3.5 shadow-2xl text-xs ${maxWidthClass}`}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={closeLabel}
          className="absolute top-2.5 right-2.5 w-7 h-7 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
        {children}
      </div>
    </div>,
    document.body
  );
};
