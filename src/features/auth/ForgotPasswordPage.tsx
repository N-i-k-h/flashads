import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';
import { requestPasswordReset } from '../../services/authService';
import { extractApiError } from '../../services/api';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmed = email.trim();
    if (!trimmed) {
      setError('Please enter your administrator email address.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    setSuccessMessage(null);
    try {
      const res = await requestPasswordReset(trimmed);
      setSuccessMessage(res.message);
    } catch (err) {
      setError(
        extractApiError(
          err,
          'Unable to request password reset right now. Please try again later.'
        ).message
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center p-6 bg-[#FAFAFA] font-sans">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-sm border border-[#E5E7EB] p-8 sm:p-10">
        <div className="mb-6">
          <FlashAdsLogo size="sm" variant="light" />
        </div>

        {successMessage ? (
          <div className="text-center py-4 space-y-3">
            <CheckCircle2 className="w-12 h-12 text-[#16A34A] mx-auto" />
            <h2 className="text-lg font-bold text-[#222222]">Reset Request Submitted</h2>
            <p className="text-xs text-[#777777] leading-relaxed">{successMessage}</p>
            <Link
              to="/login"
              className="inline-block mt-4 text-xs font-bold text-[#F36B32] hover:underline"
            >
              Return to Sign In
            </Link>
          </div>
        ) : (
          <div>
            <h2 className="text-xl font-bold text-[#222222]">Forgot Password</h2>
            <p className="text-xs text-[#777777] mt-1 mb-6 leading-relaxed">
              Enter your administrator email address to request a single-use password reset link.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#222222] uppercase mb-1">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setError(null);
                    }}
                    placeholder="admin@flashads.io"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E5E7EB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
                  />
                </div>
              </div>

              {error && (
                <div className="flex items-start gap-2 p-3 rounded-xl border border-[#DC2626]/30 bg-red-50 text-xs text-[#DC2626]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-60 transition"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                Send Recovery Link
              </button>

              <div className="pt-2 flex items-center justify-between text-xs">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 font-semibold text-[#777777] hover:text-[#222222]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </Link>
                <Link
                  to="/reset-password"
                  className="font-semibold text-[#F36B32] hover:underline"
                >
                  Have a reset token?
                </Link>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
