import React, { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  Loader2,
  ShieldCheck,
  Tv,
  ArrowLeft,
} from 'lucide-react';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';
import { verifyPlayerCodeApi } from '../../services/screenService';
import { extractApiError } from '../../services/api';

export const PlayerSetupPage: React.FC = () => {
  const navigate = useNavigate();

  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [phase, setPhase] = useState<'input' | 'verifying' | 'success'>('input');
  const [errorTitle, setErrorTitle] = useState('');
  const [errorDetail, setErrorDetail] = useState('');
  const [pairedScreenName, setPairedScreenName] = useState('');

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const redirectTimerRef = useRef<number | null>(null);

  useEffect(() => {
    inputRefs.current[0]?.focus();
    return () => {
      if (redirectTimerRef.current !== null) {
        window.clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const fullCode = digits.join('');

  const handleDigitChange = (index: number, rawValue: string) => {
    const clean = rawValue.replace(/\D/g, '');
    setErrorTitle('');
    setErrorDetail('');

    if (!clean) {
      const next = [...digits];
      next[index] = '';
      setDigits(next);
      return;
    }

    if (clean.length > 1) {
      const next = [...digits];
      const chars = clean.slice(0, 6 - index).split('');
      chars.forEach((ch, offset) => {
        next[index + offset] = ch;
      });
      setDigits(next);
      const nextFocusIndex = Math.min(index + chars.length, 5);
      inputRefs.current[nextFocusIndex]?.focus();
      return;
    }

    const next = [...digits];
    next[index] = clean;
    setDigits(next);

    if (index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (digits[index]) {
        const next = [...digits];
        next[index] = '';
        setDigits(next);
      } else if (index > 0) {
        const next = [...digits];
        next[index - 1] = '';
        setDigits(next);
        inputRefs.current[index - 1]?.focus();
      }
      setErrorTitle('');
      setErrorDetail('');
      e.preventDefault();
      return;
    }

    if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
      e.preventDefault();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
      e.preventDefault();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) {
      setErrorTitle('Invalid Verification Code');
      setErrorDetail('Clipboard did not contain numeric digits. Enter a 6-digit code.');
      return;
    }

    const next = ['', '', '', '', '', ''];
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i];
    }
    setDigits(next);
    setErrorTitle('');
    setErrorDetail('');

    const focusIdx = Math.min(pasted.length, 5);
    inputRefs.current[focusIdx]?.focus();
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase !== 'input') return;

    if (fullCode.length !== 6 || digits.some((d) => !/^\d$/.test(d))) {
      setErrorTitle('Incomplete Verification Code');
      setErrorDetail('Please enter all 6 numeric digits provided by your administrator.');
      const firstEmpty = digits.findIndex((d) => !d);
      inputRefs.current[firstEmpty >= 0 ? firstEmpty : 0]?.focus();
      return;
    }

    setPhase('verifying');
    setErrorTitle('');
    setErrorDetail('');

    try {
      const response = await verifyPlayerCodeApi(fullCode);
      setPairedScreenName(response.screen.name);
      setPhase('success');

      redirectTimerRef.current = window.setTimeout(() => {
        navigate(`/player/preview/${response.screen.id}`, { replace: true });
      }, 1600);
    } catch (err) {
      const parsed = extractApiError(err, 'Invalid Verification Code');
      setPhase('input');
      setErrorTitle('Invalid Verification Code');
      setErrorDetail(parsed.message !== 'Invalid Verification Code' ? parsed.message : 'Check the 6-digit code with your administrator and try again.');
      inputRefs.current[0]?.focus();
    }
  };

  return (
    <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-2">
        <FlashAdsLogo size="sm" variant="dark" />

        <Link
          to="/screens"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 hover:bg-slate-800 border border-slate-700 px-3 py-1.5 rounded-md transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Admin Console</span>
        </Link>
      </header>

      <main className="flex-1 flex items-center justify-center py-6 sm:py-10">
        <div className="w-full max-w-lg bg-slate-900/90 border border-slate-800 rounded-2xl shadow-2xl p-5 sm:p-10">
          {phase === 'success' ? (
            <div className="text-center py-6 space-y-5 animate-in fade-in duration-300">
              <div className="relative mx-auto w-20 h-20 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full bg-emerald-500/20 animate-ping" />
                <div className="relative w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center text-emerald-400 shadow-lg">
                  <CheckCircle2 className="w-9 h-9" />
                </div>
              </div>

              <div className="space-y-2">
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Screen Verified Successfully
                </h1>
                {pairedScreenName && (
                  <p className="text-xs font-medium text-emerald-300">
                    Paired to display: {pairedScreenName}
                  </p>
                )}
              </div>

              <div className="inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-slate-800/90 border border-slate-700 text-sm text-slate-200">
                <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                <span>Connecting to Flash Ads</span>
              </div>
            </div>
          ) : (
            <form onSubmit={handleVerifySubmit} className="space-y-6" noValidate>
              <div className="text-center space-y-2">
                <div className="w-12 h-12 rounded-xl bg-blue-500/10 border border-blue-500/20 text-blue-400 flex items-center justify-center mx-auto mb-3">
                  <Tv className="w-6 h-6" />
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  Authenticate Your Screen
                </h1>
                <p className="text-sm text-slate-400 max-w-sm mx-auto">
                  Enter the 6-digit verification code provided by your administrator.
                </p>
              </div>

              <div className="space-y-3">
                <div
                  className="flex items-center justify-center gap-1.5 sm:gap-3"
                  role="group"
                  aria-label="6-digit verification code"
                >
                  {digits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        inputRefs.current[index] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={6}
                      aria-label={`Digit ${index + 1}`}
                      value={digit}
                      disabled={phase === 'verifying'}
                      onChange={(e) => handleDigitChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      onPaste={handlePaste}
                      onFocus={(e) => e.target.select()}
                      className={`w-10 h-12 sm:w-14 sm:h-16 text-center text-xl sm:text-3xl font-bold font-mono rounded-xl border-2 bg-slate-950/80 text-white focus:outline-none transition-all ${
                        errorTitle
                          ? 'border-rose-500/80 focus:border-rose-400 focus:ring-2 focus:ring-rose-500/30'
                          : digit
                          ? 'border-blue-500 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/30'
                          : 'border-slate-700 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/30'
                      }`}
                    />
                  ))}
                </div>

                {errorTitle && (
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-200"
                  >
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-rose-300">{errorTitle}</p>
                      {errorDetail && <p className="text-rose-200/80 mt-0.5">{errorDetail}</p>}
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={phase === 'verifying'}
                className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl shadow-lg shadow-blue-600/20 transition-all disabled:opacity-60"
              >
                {phase === 'verifying' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  <>
                    <span>Verify &amp; Connect</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="pt-2 border-t border-slate-800 flex items-center justify-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                <span>Single-use 6-digit pairing • Independent device binding</span>
              </div>
            </form>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-[11px] text-slate-500">
        Flash Ads Digital Signage Player • Pair via Admin Console → Screens → Add Screen
      </footer>
    </div>
  );
};
