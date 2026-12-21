import React from 'react';

export type FlashAdsLoaderVariant =
  | 'fullPage'
  | 'section'
  | 'inline'
  | 'button'
  | 'upload'
  | 'sync';

interface FlashAdsLoaderProps {
  variant?: FlashAdsLoaderVariant;
  message?: string;
  progress?: number | null;
  className?: string;
}

const TvDisplayFrame: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <div
    aria-hidden="true"
    className={`relative mx-auto flex flex-col items-center ${compact ? 'w-20' : 'w-32'}`}
  >
    {/* Modern TV / Digital Signage Bezel */}
    <div
      className={`relative w-full overflow-hidden rounded-xl border-2 border-[#F36B32]/40 bg-[#FFF1E9] shadow-sm dark:border-[#F36B32]/50 dark:bg-gray-900 ${
        compact ? 'h-12' : 'h-20'
      }`}
    >
      {/* Subtle animated advertisement preview panels sliding inside the screen */}
      <div className="fa-tv-ad-track flex h-full w-[200%]">
        {/* Ad Slide 1 */}
        <div className="flex h-full w-1/2 items-center justify-between gap-2 bg-white px-2.5 dark:bg-gray-800">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#F36B32] text-[9px] font-black tracking-tight text-white shadow-xs">
            FA
          </div>
          <div className="flex flex-1 flex-col gap-1">
            <span className="block h-1.5 w-full rounded-full bg-[#F36B32]/80" />
            <span className="block h-1.5 w-3/4 rounded-full bg-[#E5E7EB] dark:bg-gray-600" />
          </div>
        </div>

        {/* Ad Slide 2 */}
        <div className="flex h-full w-1/2 items-center justify-between gap-2 bg-[#FFF1E9] px-2.5 dark:bg-gray-900">
          <div className="flex flex-1 flex-col gap-1">
            <span className="block h-1.5 w-4/5 rounded-full bg-[#222222]/75 dark:bg-white/80" />
            <span className="block h-1.5 w-full rounded-full bg-[#F36B32]/70" />
          </div>
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[#F36B32]/30 bg-white text-[9px] font-black text-[#F36B32] dark:bg-gray-800">
            AD
          </div>
        </div>
      </div>

      {/* Subtle glass reflection streak */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/15 to-white/30" />
    </div>

    {/* Minimal TV stand */}
    <div
      className={`h-1 rounded-b bg-[#E5E7EB] dark:bg-gray-700 ${compact ? 'w-6' : 'w-10'}`}
    />
    <div
      className={`h-0.5 rounded-full bg-[#F36B32]/50 ${compact ? 'w-10' : 'w-16'}`}
    />
  </div>
);

export const FlashAdsLoader: React.FC<FlashAdsLoaderProps> = ({
  variant = 'section',
  message,
  progress = null,
  className = '',
}) => {
  if (variant === 'button') {
    return (
      <span
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`inline-flex items-center gap-0.5 shrink-0 ${className}`}
      >
        <span className="sr-only">{message || 'Processing...'}</span>
        <span className="fa-bar-pulse h-2.5 w-0.5 rounded-full bg-current" />
        <span
          className="fa-bar-pulse h-3.5 w-0.5 rounded-full bg-current"
          style={{ animationDelay: '140ms' }}
        />
        <span
          className="fa-bar-pulse h-2.5 w-0.5 rounded-full bg-current"
          style={{ animationDelay: '280ms' }}
        />
      </span>
    );
  }

  if (variant === 'inline' || variant === 'sync') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`inline-flex items-center gap-2.5 text-xs font-medium text-[#777777] dark:text-gray-300 ${className}`}
      >
        <span
          aria-hidden="true"
          className="relative h-1.5 w-10 overflow-hidden rounded-full bg-[#FFF1E9] dark:bg-gray-700"
        >
          <span className="fa-progress-sweep block h-full w-1/2 rounded-full bg-[#F36B32]" />
        </span>
        <span>{message || (variant === 'sync' ? 'Syncing...' : 'Loading...')}</span>
      </div>
    );
  }

  if (variant === 'upload') {
    const safePct =
      typeof progress === 'number' && Number.isFinite(progress)
        ? Math.min(100, Math.max(0, Math.round(progress)))
        : null;
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`flex flex-col items-center gap-3 rounded-xl border border-[#F36B32]/25 bg-[#FFF1E9]/50 p-4 text-center dark:bg-gray-800/80 ${className}`}
      >
        <TvDisplayFrame compact />
        <div className="w-full max-w-[240px] space-y-1.5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#222222] dark:text-white">
            <span>{message || 'Uploading media...'}</span>
            {safePct !== null && <span className="text-[#F36B32]">{safePct}%</span>}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E5E7EB] dark:bg-gray-700">
            {safePct !== null ? (
              <div
                className="h-full rounded-full bg-[#F36B32] transition-all duration-200"
                style={{ width: `${safePct}%` }}
              />
            ) : (
              <div className="fa-progress-sweep h-full w-1/2 rounded-full bg-[#F36B32]" />
            )}
          </div>
        </div>
      </div>
    );
  }

  if (variant === 'fullPage') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className={`min-h-screen w-full flex flex-col items-center justify-center bg-[#FFFFFF] dark:bg-gray-950 px-6 ${className}`}
      >
        <div className="flex w-full max-w-xs flex-col items-center gap-4 text-center">
          <TvDisplayFrame />
          <div className="w-36 overflow-hidden rounded-full bg-[#FFF1E9] p-[1px] dark:bg-gray-800">
            <div className="fa-progress-sweep h-1 w-1/2 rounded-full bg-[#F36B32]" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold tracking-tight text-[#222222] dark:text-white">
              Flash <span className="text-[#F36B32]">Ads</span>
            </p>
            <p className="text-xs font-medium text-[#777777] dark:text-gray-400">
              {message || 'Preparing your digital signage workspace...'}
            </p>
          </div>
        </div>
      </div>
    );
  }

  // 'section' variant
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={`flex w-full flex-col items-center justify-center gap-3.5 rounded-2xl border border-[#E5E7EB] bg-[#FFFFFF] px-6 py-12 text-center dark:border-gray-700 dark:bg-gray-800 ${className}`}
    >
      <TvDisplayFrame compact />
      <div className="h-1 w-28 overflow-hidden rounded-full bg-[#FFF1E9] dark:bg-gray-700">
        <div className="fa-progress-sweep h-full w-1/2 rounded-full bg-[#F36B32]" />
      </div>
      <p className="text-xs font-medium text-[#777777] dark:text-gray-400">
        {message || 'Loading...'}
      </p>
    </div>
  );
};
