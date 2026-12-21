import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { Button } from '../../components/ui/Button';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';
import {
  Monitor,
  Upload,
  ListMusic,
  Users,
  TrendingUp,
  ArrowRight,
  Lock,
  Mail,
  AlertCircle
} from 'lucide-react';

export const LoginPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    setLoading(true);
    try {
      await login(email.trim(), password);
      navigate('/screens');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const featurePills = [
    { label: 'Manage Screens', icon: Monitor },
    { label: 'Upload Content', icon: Upload },
    { label: 'Create Playlists', icon: ListMusic },
    { label: 'Reach Audiences', icon: Users },
    { label: 'Grow Your Business', icon: TrendingUp },
  ];

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white font-sans">
      {/* Left Panel: White Login Form Panel */}
      <div className="w-full lg:w-1/2 flex flex-col justify-between p-8 sm:p-12 lg:p-16 xl:p-20 bg-white">
        {/* Brand Header */}
        <FlashAdsLogo size="md" variant="light" subtitle="Digital Signage Network" />

        {/* Login Form Center Box */}
        <div className="my-8 max-w-md w-full mx-auto">
          <div className="mb-8">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Sign In to Your Console
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-1.5 leading-relaxed">
              Enter your administrative credentials to manage displays and schedule digital broadcast campaigns.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            {errorMessage && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Work Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@flashads.io"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2057D5] focus:bg-white transition-all text-slate-900"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#2057D5] focus:bg-white transition-all text-slate-900"
                />
              </div>
            </div>

            <div className="flex items-center justify-between text-xs pt-1">
              <label className="flex items-center gap-2 cursor-pointer text-slate-600 font-medium select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500"
                />
                Remember this device
              </label>
              <Link to="/forgot-password" className="text-blue-600 hover:text-blue-800 font-semibold">
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              className="w-full mt-2 font-bold shadow-md shadow-blue-600/20"
              icon={<ArrowRight className="w-4 h-4" />}
            >
              Sign In to Flash Ads
            </Button>
          </form>
        </div>

        {/* Footer */}
        <div className="pt-6 border-t border-slate-100 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400 gap-2">
          <span>&copy; 2026 Flash Ads Global Network LLC. All rights reserved.</span>
          <div className="flex items-center gap-4">
            <Link to="/privacy" className="hover:text-slate-600">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-slate-600">Terms of Service</Link>
          </div>
        </div>
      </div>

      {/* Right Panel: Promotional Digital Signage Showcase */}
      <div className="w-full lg:w-1/2 relative bg-[#0B131E] text-white flex flex-col justify-between p-8 sm:p-12 lg:p-16 xl:p-20 overflow-hidden">
        {/* Background Atmospheric Gradient */}
        <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_top_right,rgba(255,90,31,0.18),transparent_48%),radial-gradient(circle_at_bottom_left,rgba(32,87,213,0.22),transparent_52%)]" />

        {/* Center Headline */}
        <div className="relative z-10 my-auto py-12 max-w-lg">
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white leading-tight tracking-tight">
            Turn Screens Into <span className="text-[#FF5A1F]">Opportunities</span>
          </h2>
          <p className="text-sm sm:text-base text-slate-300 mt-4 leading-relaxed font-normal">
            Broadcast dynamic commercial loops, stream live menus, and monetize foot-traffic across cafes, supermarkets, and corporate towers.
          </p>

          {/* 5 Feature Pills */}
          <div className="mt-8 flex flex-wrap gap-2.5">
            {featurePills.map((pill, idx) => {
              const Icon = pill.icon;
              return (
                <div
                  key={idx}
                  className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-xs font-medium text-slate-200 backdrop-blur-md transition-colors"
                >
                  <Icon className="w-4 h-4 text-orange-400" />
                  <span>{pill.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
