import React from 'react';
import { ScreenStatus } from '../../types';
import { SCREEN_STATUS_META } from './screenStatusMeta';

interface ScreenStatusBadgeProps {
  status: ScreenStatus;
  variant?: 'pill' | 'overlay';
  className?: string;
}

export const ScreenStatusBadge: React.FC<ScreenStatusBadgeProps> = ({
  status,
  variant = 'pill',
  className = '',
}) => {
  const meta = SCREEN_STATUS_META[status] || SCREEN_STATUS_META.offline;

  if (variant === 'overlay') {
    return (
      <div
        className={`flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] shadow-xs ${meta.cardOverlayClass} ${className}`}
      >
        <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
        <span className={meta.textClass}>{meta.label}</span>
      </div>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full ${meta.badgeClass} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
      <span>{meta.label}</span>
    </span>
  );
};
