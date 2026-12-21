import React from 'react';
import { useApp } from '../../hooks/useApp';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();

  if (toasts.length === 0) return null;

  const icons = {
    success: <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />,
    error: <AlertCircle className="w-5 h-5 text-[#DC2626] shrink-0" />,
    warning: <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />,
    info: <Info className="w-5 h-5 text-[#F36B32] shrink-0" />,
  };

  const borders = {
    success: 'border-[#16A34A]/30 bg-white dark:bg-gray-800',
    error: 'border-[#DC2626]/30 bg-white dark:bg-gray-800',
    warning: 'border-amber-200 bg-white dark:bg-gray-800',
    info: 'border-[#F36B32]/30 bg-white dark:bg-gray-800',
  };

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-50 flex flex-col gap-2 max-h-[45vh] overflow-y-auto pointer-events-none"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg transition-all ${borders[toast.type]}`}
        >
          {icons[toast.type]}
          <div className="flex-1 min-w-0">
            <h4 className="text-sm font-semibold text-[#222222] dark:text-white break-words">
              {toast.title}
            </h4>
            {toast.message && (
              <p className="text-xs text-[#777777] dark:text-gray-300 mt-0.5 leading-relaxed break-words">
                {toast.message}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={() => removeToast(toast.id)}
            className="text-[#777777] hover:text-[#222222] dark:hover:text-white p-0.5 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
