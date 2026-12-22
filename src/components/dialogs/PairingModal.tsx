import React, { useState, useEffect } from 'react';
import {
  X,
  Tv,
  Copy,
  Check,
  RefreshCw,
  Clock,
  Smartphone,
  Monitor,
  KeyRound,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { Screen, ScreenOrientation, VerificationCodePayload } from '../../types';
import { formatTimeRemaining } from '../../services/screenService';
import { extractApiError } from '../../services/api';
import { ScreenStatusBadge } from '../ui/ScreenStatusBadge';

interface PairingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScreenCreated?: (screenId: string) => void;
}

export const PairingModal: React.FC<PairingModalProps> = ({
  isOpen,
  onClose,
  onScreenCreated,
}) => {
  const { screens, registerScreenWithCode, generateVerificationCode, showToast } = useApp();

  const [step, setStep] = useState<'register' | 'code'>('register');
  const [screenName, setScreenName] = useState('');
  const [description, setDescription] = useState('');
  const [orientation, setOrientation] = useState<ScreenOrientation>('landscape');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [nameError, setNameError] = useState('');

  // Issued code state
  const [createdScreenId, setCreatedScreenId] = useState<string | null>(null);
  const [verificationCode, setVerificationCode] = useState<VerificationCodePayload | null>(null);
  const [copied, setCopied] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Live countdown ticker while code screen is open
  useEffect(() => {
    if (!isOpen || step !== 'code' || !verificationCode) return;
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isOpen, step, verificationCode]);

  if (!isOpen) return null;

  const liveScreen: Screen | undefined = createdScreenId
    ? screens.find((s) => s.id === createdScreenId)
    : undefined;

  const handleClose = () => {
    setStep('register');
    setScreenName('');
    setDescription('');
    setOrientation('landscape');
    setNameError('');
    setCreatedScreenId(null);
    setVerificationCode(null);
    setCopied(false);
    setIsSubmitting(false);
    setIsRegenerating(false);
    onClose();
  };

  const handleGenerateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = screenName.trim();
    if (!trimmed) {
      setNameError('Please enter a screen name.');
      return;
    }

    setIsSubmitting(true);
    setNameError('');
    try {
      const { screen, verificationCode: issued } = await registerScreenWithCode({
        name: trimmed,
        description: description.trim(),
        orientation,
        resolution: orientation === 'landscape' ? '1920 x 1080' : '1080 x 1920',
        defaultImageDuration: 10,
      });
      setCreatedScreenId(screen.id);
      setVerificationCode(issued);
      setNowMs(Date.now());
      setStep('code');
    } catch (err) {
      setNameError(extractApiError(err, 'Failed to register screen.').message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    if (!verificationCode) return;
    try {
      await navigator.clipboard.writeText(verificationCode.code);
      setCopied(true);
      showToast('success', 'Code Copied', `Copied ${verificationCode.code} to clipboard.`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('info', 'Verification Code', `Code: ${verificationCode.code}`);
    }
  };

  const handleRegenerateCode = async () => {
    if (!createdScreenId) return;
    setIsRegenerating(true);
    try {
      const nextCode = await generateVerificationCode(createdScreenId);
      if (nextCode) {
        setVerificationCode(nextCode);
        setNowMs(Date.now());
        setCopied(false);
      }
    } finally {
      setIsRegenerating(false);
    }
  };

  const expiryInfo = verificationCode
    ? formatTimeRemaining(verificationCode.expiresAt, nowMs)
    : { isExpired: false, label: '15:00', secondsLeft: 900 };

  const expiresAtFormatted = verificationCode
    ? new Date(verificationCode.expiresAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
      <div
        className="bg-white rounded-lg shadow-xl border border-gray-200 max-w-lg w-full max-h-[92dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-gray-100">
          <div className="flex items-center space-x-2.5">
            <div className="w-8 h-8 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center">
              <Tv className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-gray-900">
                {step === 'register' ? 'Add Screen' : 'Screen Verification Code'}
              </h3>
              <p className="text-xs text-gray-500">
                {step === 'register'
                  ? 'Register a new screen and generate a 6-digit pairing code'
                  : 'Provide this 6-digit code to your Flash Ads player'}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            className="text-gray-400 hover:text-gray-600 p-1.5 rounded-md hover:bg-gray-100 transition-colors"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Step 1: Admin Screen Registration */}
        {step === 'register' ? (
          <form onSubmit={handleGenerateSubmit} className="p-4 sm:p-6 space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Screen Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Reception Lobby Display"
                value={screenName}
                onChange={(e) => {
                  setScreenName(e.target.value);
                  setNameError('');
                }}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                autoFocus
              />
              {nameError && <p className="text-xs text-red-600 mt-1">{nameError}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Description (Optional)
              </label>
              <textarea
                rows={2}
                placeholder="e.g. Ground floor entrance waiting area screen"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 resize-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1.5">
                Screen Orientation
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-3">
                <button
                  type="button"
                  onClick={() => setOrientation('landscape')}
                  className={`flex items-center justify-center gap-2 p-2.5 border rounded-md text-xs font-medium transition-colors ${
                    orientation === 'landscape'
                      ? 'border-blue-600 bg-blue-50/50 text-blue-700 font-semibold'
                      : 'border-gray-200 hover:bg-gray-50 text-gray-700'
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                  <span>Landscape (16:9)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setOrientation('portrait')}
                  className={`flex items-center justify-center gap-2 p-2.5 border rounded-md text-xs font-medium transition-colors ${
                    orientation === 'portrait'
                      ? 'border-blue-600 bg-blue-50/50 text-blue-700 font-semibold'
                      : 'border-gray-200 hover:bg-gray-50 text-gray-700'
                  }`}
                >
                  <Smartphone className="w-4 h-4" />
                  <span>Portrait (9:16)</span>
                </button>
              </div>
            </div>

            <div className="bg-gray-50 rounded-md p-3.5 border border-gray-200 text-xs text-gray-600 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <p>
                A unique one-time <strong>6-digit verification code</strong> will be generated. The
                screen remains in <strong>Pending Verification</strong> until paired on the player.
              </p>
            </div>

            <div className="flex items-center justify-end space-x-2.5 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center space-x-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors shadow-xs disabled:opacity-50"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{isSubmitting ? 'Generating...' : 'Generate Verification Code'}</span>
              </button>
            </div>
          </form>
        ) : (
          /* Step 2: Display Generated 6-Digit Verification Code */
          <div className="p-4 sm:p-6 space-y-5">
            <div className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 bg-gray-50 border border-gray-200 rounded-md px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-gray-900 truncate">
                  {liveScreen?.name || screenName}
                </p>
                <p className="text-[11px] text-gray-500 font-mono truncate">
                  ID: {createdScreenId}
                </p>
              </div>
              <ScreenStatusBadge status={liveScreen?.status || 'pending_verification'} />
            </div>

            {/* 6-digit code showcase */}
            <div className="text-center space-y-3 py-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                6-Digit Verification Code
              </span>

              <div className="flex items-center justify-center gap-1.5 sm:gap-2" aria-label="Verification Code">
                {(verificationCode?.code || '000000').split('').map((digit, idx) => (
                  <div
                    key={idx}
                    className={`w-10 h-12 sm:w-11 sm:h-14 flex items-center justify-center rounded-lg border-2 text-xl sm:text-2xl font-bold font-mono select-all ${
                      expiryInfo.isExpired
                        ? 'border-rose-200 bg-rose-50 text-rose-400 line-through'
                        : 'border-blue-200 bg-blue-50/40 text-gray-900'
                    }`}
                  >
                    {digit}
                  </div>
                ))}
              </div>

              {/* Expiration + Copy + Regenerate */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-gray-700 bg-white border border-gray-300 hover:bg-gray-50 rounded-md transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-gray-500" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={handleRegenerateCode}
                  disabled={isRegenerating}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-md transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`} />
                  <span>Regenerate Code</span>
                </button>
              </div>

              <div
                className={`inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full ${
                  expiryInfo.isExpired
                    ? 'bg-rose-50 text-rose-700 border border-rose-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                {expiryInfo.isExpired ? (
                  <span>Code expired — click Regenerate Code</span>
                ) : (
                  <span>
                    Expires in <strong>{expiryInfo.label}</strong> (at {expiresAtFormatted})
                  </span>
                )}
              </div>
            </div>

            <div className="bg-gray-50 rounded-md p-3.5 border border-gray-200 text-xs text-gray-600 space-y-1.5">
              <p className="font-semibold text-gray-900">Next step on the player device:</p>
              <p>
                Open the player setup page at{' '}
                <a
                  href="/player/setup"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 font-semibold hover:underline inline-flex items-center gap-1"
                >
                  /player/setup
                  <ExternalLink className="w-3 h-3" />
                </a>{' '}
                and enter the 6-digit code above to verify and pair this screen.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 text-xs font-medium text-gray-700 hover:bg-gray-100 rounded-md transition-colors"
              >
                Close
              </button>
              {createdScreenId && onScreenCreated && (
                <button
                  type="button"
                  onClick={() => {
                    const id = createdScreenId;
                    handleClose();
                    onScreenCreated(id);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md shadow-xs transition-colors"
                >
                  View Screen Details
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
