import React from 'react';

export interface FlashAdsLogoProps {
  /** Visual size preset */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** Surface context for wordmark color (auto follows theme in light/dark shell) */
  variant?: 'auto' | 'light' | 'dark';
  /** Render only the standalone FA monogram tile */
  iconOnly?: boolean;
  /** Optional subtitle displayed below the wordmark */
  subtitle?: string;
  /** Additional classes on the outer container */
  className?: string;
}

const SIZE_MAP = {
  xs: { icon: 'w-6 h-6', text: 'text-sm', sub: 'text-[9px]', gap: 'gap-1.5' },
  sm: { icon: 'w-8 h-8', text: 'text-base sm:text-lg', sub: 'text-[10px]', gap: 'gap-2' },
  md: { icon: 'w-10 h-10', text: 'text-xl', sub: 'text-[10px]', gap: 'gap-3' },
  lg: { icon: 'w-12 h-12', text: 'text-2xl', sub: 'text-xs', gap: 'gap-3.5' },
} as const;

export const FlashAdsLogo: React.FC<FlashAdsLogoProps> = ({
  size = 'sm',
  variant = 'auto',
  iconOnly = false,
  subtitle,
  className = '',
}) => {
  const s = SIZE_MAP[size];
  const wordColor =
    variant === 'dark'
      ? 'text-white'
      : variant === 'light'
        ? 'text-[#222222]'
        : 'text-[#222222] dark:text-white';
  const subtitleColor =
    variant === 'dark'
      ? 'text-slate-400'
      : 'text-[#777777] dark:text-gray-400';

  return (
    <span className={`inline-flex items-center ${s.gap} shrink-0 ${className}`}>
      <img
        src="/flash-ads-mark.svg"
        alt="Flash Ads"
        className={`${s.icon} rounded-lg object-contain shrink-0 select-none`}
        draggable={false}
      />
      {!iconOnly && (
        <span className="flex flex-col leading-none">
          <span className={`${s.text} font-extrabold tracking-tight ${wordColor}`}>
            Flash <span className="text-[#F36B32]">Ads</span>
          </span>
          {subtitle && (
            <span
              className={`${s.sub} font-semibold uppercase tracking-wider mt-1 ${subtitleColor}`}
            >
              {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
};

