import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Lock, KeyRound, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';
import { confirmPasswordReset } from '../../services/authService';
import { extractApiError } from '../../services/api';

export const ResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const [token, setToken] = useState(searchParams.get('token') || '');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    const trimmedToken = token.trim();
    if (trimmedToken.length < 32) {
      setError('Enter a valid password reset token.');
      return;
    }
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const res = await confirmPasswordReset(trimmedToken, newPassword);
      setSuccessMessage(res.message);
    } catch (err) {
      setError(
        extractApiError(err, 'Unable to reset password. Check the token and try again.').message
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
            <h2 className="text-lg font-bold text-[#222222]">Password Updated</h2>
            <p className="text-xs text-[#777777] leading-relaxed">{successMessage}</p>
            <Link
              to="/login"
              className="inline-block mt-4 px-5 py-2.5 rounded-xl bg-[#F36B32] text-white text-xs font-bold hover:bg-[#d95a26]"
            >
              Sign In
            </Link>
          </div>
        ) : (
          <div>
            <h2 className="text-xl font-bold text-[#222222]">Set New Password</h2>
            <p className="text-xs text-[#777777] mt-1 mb-6 leading-relaxed">
              Enter your single-use reset token and choose a new administrator password.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#222222] uppercase mb-1">
                  Reset Token
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      setError(null);
                    }}
                    placeholder="Paste your reset token"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E5E7EB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#222222] uppercase mb-1">
                  New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="Minimum 8 characters"
                    className="w-full pl-9 pr-3 py-2.5 text-sm border border-[#E5E7EB] rounded-xl focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#222222] uppercase mb-1">
                  Confirm New Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder="Re-enter new password"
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
                Reset Password
              </button>

              <div className="pt-2 text-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#777777] hover:text-[#222222]"
                >
                  <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
                </Link>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
