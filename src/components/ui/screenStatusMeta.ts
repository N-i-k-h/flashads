import { ScreenStatus, VerificationStatus } from '../../types';

export const SCREEN_STATUS_META: Record<
  ScreenStatus,
  {
    label: string;
    dotClass: string;
    badgeClass: string;
    cardOverlayClass: string;
    textClass: string;
  }
> = {
  pending_verification: {
    label: 'Pending Verification',
    dotClass: 'bg-amber-500 animate-pulse',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200',
    cardOverlayClass: 'bg-white/95 backdrop-blur-xs',
    textClass: 'text-amber-700 font-semibold',
  },
  verified: {
    label: 'Verified',
    dotClass: 'bg-blue-500',
    badgeClass: 'bg-blue-50 text-blue-700 border border-blue-200',
    cardOverlayClass: 'bg-white/95 backdrop-blur-xs',
    textClass: 'text-blue-700 font-semibold',
  },
  online: {
    label: 'Online',
    dotClass: 'bg-emerald-500 animate-pulse',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    cardOverlayClass: 'bg-white/95 backdrop-blur-xs',
    textClass: 'text-emerald-700 font-semibold',
  },
  offline: {
    label: 'Offline',
    dotClass: 'bg-gray-400',
    badgeClass: 'bg-gray-100 text-gray-600 border border-gray-200',
    cardOverlayClass: 'bg-white/95 backdrop-blur-xs',
    textClass: 'text-gray-600 font-medium',
  },
  revoked: {
    label: 'Revoked',
    dotClass: 'bg-rose-500',
    badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200',
    cardOverlayClass: 'bg-white/95 backdrop-blur-xs',
    textClass: 'text-rose-700 font-semibold',
  },
};

export const VERIFICATION_STATUS_META: Record<
  VerificationStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  pending: {
    label: 'Pending Verification',
    badgeClass: 'bg-amber-50 text-amber-700 border border-amber-200',
    dotClass: 'bg-amber-500',
  },
  verified: {
    label: 'Verified',
    badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  revoked: {
    label: 'Revoked',
    badgeClass: 'bg-rose-50 text-rose-700 border border-rose-200',
    dotClass: 'bg-rose-500',
  },
};
