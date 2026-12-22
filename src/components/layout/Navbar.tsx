import React, { useState, useRef, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Moon,
  Sun,
  ChevronDown,
  LogOut,
  User as UserIcon,
  Shield,
  Monitor,
  MonitorPlay,
  FolderOpen,
  ListVideo,
  LayoutDashboard,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { useAuth } from '../../hooks/useAuth';
import { AccountProfileModal } from '../dialogs/AccountProfileModal';
import { FlashAdsLogo } from '../ui/FlashAdsLogo';

export const Navbar: React.FC = () => {
  const { theme, toggleTheme } = useApp();
  const { currentUser, logout } = useAuth();
  const [isAdminDropdownOpen, setIsAdminDropdownOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsAdminDropdownOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsAdminDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      // AuthContext clears session in finally; navigate safely to login
    } finally {
      setIsLoggingOut(false);
      setIsAdminDropdownOpen(false);
      navigate('/login');
    }
  };

  const initials = (currentUser?.name || 'AD')
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `inline-flex items-center justify-center md:justify-start gap-1 sm:gap-1.5 px-1.5 sm:px-3 py-2.5 md:py-1.5 md:h-full text-[11px] sm:text-xs md:text-sm font-medium transition-colors border-b-2 whitespace-nowrap ${isActive
      ? 'text-[#F36B32] border-[#F36B32] font-semibold'
      : 'text-[#777777] hover:text-[#222222] dark:text-gray-300 dark:hover:text-white border-transparent hover:border-[#E5E7EB]'
    }`;

  return (
    <header className="sticky top-0 z-40 w-full bg-white dark:bg-gray-900 border-b border-[#E5E7EB] dark:border-gray-800">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-3 md:gap-4 md:h-16">
          {/* Brand Logo */}
          <NavLink
            to="/dashboard"
            className="flex items-center group focus:outline-none shrink-0 h-14 md:h-full"
            aria-label="Flash Ads Dashboard"
          >
            <FlashAdsLogo size="sm" />
          </NavLink>

          {/* Primary Navigation: second full-width row on mobile, inline on md+ */}
          <nav
            aria-label="Primary navigation"
            className="order-last md:order-none w-full md:w-auto flex items-center justify-around md:justify-start gap-1 md:gap-2 md:h-full md:mr-auto md:ml-4 border-t md:border-t-0 border-[#E5E7EB] dark:border-gray-800 overflow-x-auto"
          >
            <NavLink to="/screens" className={navLinkClass}>
              <Monitor className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Screens</span>
            </NavLink>
            <NavLink to="/content" className={navLinkClass}>
              <FolderOpen className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Content / Library</span>
            </NavLink>
            <NavLink to="/playlists" className={navLinkClass}>
              <ListVideo className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Playlists</span>
            </NavLink>
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0 h-14 md:h-full">
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              className="p-2 text-[#777777] hover:text-[#222222] dark:hover:text-white hover:bg-gray-100 dark:hover:bg-gray-800 rounded-full transition-colors focus:outline-none"
              aria-label="Toggle theme"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4 text-amber-500" />
              )}
            </button>

            <div className="relative" ref={dropdownRef}>
              <button
                type="button"
                aria-expanded={isAdminDropdownOpen}
                aria-haspopup="menu"
                onClick={() => setIsAdminDropdownOpen((prev) => !prev)}
                className="flex items-center gap-2 p-1.5 rounded-lg text-sm font-medium text-[#222222] dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 border border-transparent hover:border-[#E5E7EB] dark:hover:border-gray-700 transition-colors focus:outline-none"
              >
                <div className="relative">
                  {currentUser?.avatar ? (
                    <img
                      src={currentUser.avatar}
                      alt={currentUser.name}
                      className="w-8 h-8 rounded-full object-cover ring-1 ring-[#E5E7EB]"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-[#F36B32] text-white text-xs font-bold flex items-center justify-center">
                      {initials}
                    </div>
                  )}
                  <span className="absolute bottom-0 right-0 w-2.5 h-2.5 bg-[#16A34A] rounded-full ring-2 ring-white dark:ring-gray-900" />
                </div>

                <span className="hidden md:inline-block text-xs font-semibold text-[#222222] dark:text-gray-200">
                  {currentUser?.name || 'Admin'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#777777]" />
              </button>

              {isAdminDropdownOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-[#E5E7EB] dark:border-gray-700 py-1.5 z-50"
                >
                  <div className="px-3.5 py-2 border-b border-[#E5E7EB] dark:border-gray-700">
                    <p className="text-xs font-semibold text-[#222222] dark:text-white truncate">
                      {currentUser?.name || 'Admin'}
                    </p>
                    <p className="text-[11px] text-[#777777] dark:text-gray-400 truncate">
                      {currentUser?.email || ''}
                    </p>
                    <div className="mt-1 flex items-center gap-1.5 text-[10px] font-medium text-[#F36B32] bg-[#FFF1E9] dark:bg-orange-950/40 px-2 py-0.5 rounded w-fit">
                      <Shield className="w-3 h-3" />
                      {currentUser?.role || 'Administrator'}
                    </div>
                  </div>

                  <div className="py-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminDropdownOpen(false);
                        navigate('/dashboard');
                      }}
                      className="w-full text-left flex items-center px-3.5 py-2 text-xs text-[#222222] dark:text-gray-200 hover:bg-[#FFF1E9] dark:hover:bg-gray-700"
                    >
                      <LayoutDashboard className="w-4 h-4 mr-2.5 text-[#777777]" />
                      Dashboard
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminDropdownOpen(false);
                        navigate('/screens');
                      }}
                      className="w-full text-left flex items-center px-3.5 py-2 text-xs text-[#222222] dark:text-gray-200 hover:bg-[#FFF1E9] dark:hover:bg-gray-700"
                    >
                      <MonitorPlay className="w-4 h-4 mr-2.5 text-[#777777]" />
                      Screens & Players
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAdminDropdownOpen(false);
                        setIsProfileModalOpen(true);
                      }}
                      className="w-full text-left flex items-center px-3.5 py-2 text-xs text-[#222222] dark:text-gray-200 hover:bg-[#FFF1E9] dark:hover:bg-gray-700"
                    >
                      <UserIcon className="w-4 h-4 mr-2.5 text-[#777777]" />
                      Account Profile
                    </button>
                  </div>

                  <div className="border-t border-[#E5E7EB] dark:border-gray-700 pt-1">
                    <button
                      type="button"
                      disabled={isLoggingOut}
                      onClick={handleLogout}
                      className="w-full text-left flex items-center px-3.5 py-2 text-xs text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-60"
                    >
                      <LogOut className="w-4 h-4 mr-2.5" />
                      {isLoggingOut ? 'Signing Out...' : 'Sign Out'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {isProfileModalOpen && (
        <AccountProfileModal
          isOpen={isProfileModalOpen}
          onClose={() => setIsProfileModalOpen(false)}
        />
      )}
    </header>
  );
};
