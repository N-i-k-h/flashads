import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AppProvider } from './context/AppContext';
import { AuthProvider } from './context/AuthContext';
import { useAuth } from './hooks/useAuth';
import { AppLayout } from './components/layout/AppLayout';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { FlashAdsLoader } from './components/ui/FlashAdsLoader';

// Route-level code splitting keeps initial login/player bundles lean
const DashboardPage = lazy(() =>
  import('./features/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const ScreensPage = lazy(() =>
  import('./features/screens/ScreensPage').then((m) => ({ default: m.ScreensPage }))
);
const ScreenDetailPage = lazy(() =>
  import('./features/screens/ScreenDetailPage').then((m) => ({ default: m.ScreenDetailPage }))
);
const ContentPage = lazy(() =>
  import('./features/content/ContentPage').then((m) => ({ default: m.ContentPage }))
);
const PlaylistsPage = lazy(() =>
  import('./features/playlists/PlaylistsPage').then((m) => ({ default: m.PlaylistsPage }))
);
const PlaylistEditorPage = lazy(() =>
  import('./features/playlists/PlaylistEditorPage').then((m) => ({ default: m.PlaylistEditorPage }))
);
const LoginPage = lazy(() =>
  import('./features/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const ForgotPasswordPage = lazy(() =>
  import('./features/auth/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('./features/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const LegalPage = lazy(() =>
  import('./features/legal/LegalPage').then((m) => ({ default: m.LegalPage }))
);
const PlayerSetupPage = lazy(() =>
  import('./features/player/PlayerSetupPage').then((m) => ({ default: m.PlayerSetupPage }))
);
const PlayerPreviewPage = lazy(() =>
  import('./features/player/PlayerPreviewPage').then((m) => ({ default: m.PlayerPreviewPage }))
);

const RouteFallback: React.FC = () => (
  <FlashAdsLoader variant="fullPage" message="Loading Flash Ads..." />
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, isAuthLoading } = useAuth();

  if (isAuthLoading) {
    return (
      <FlashAdsLoader variant="fullPage" message="Verifying your session..." />
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

export const App: React.FC = () => {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <AppProvider>
          <BrowserRouter>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
                {/* Public Authentication & Legal routes */}
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<Navigate to="/login" replace />} />
                <Route path="/forgot-password" element={<ForgotPasswordPage />} />
                <Route path="/reset-password" element={<ResetPasswordPage />} />
                <Route path="/privacy" element={<LegalPage type="privacy" />} />
                <Route path="/terms" element={<LegalPage type="terms" />} />

                {/* Public Player Setup & Preview routes */}
                <Route path="/player/setup" element={<PlayerSetupPage />} />
                <Route path="/player/preview/:screenId" element={<PlayerPreviewPage />} />

                {/* Authenticated App Shell */}
                <Route
                  path="/"
                  element={
                    <ProtectedRoute>
                      <AppLayout />
                    </ProtectedRoute>
                  }
                >
                  <Route index element={<Navigate to="/dashboard" replace />} />
                  <Route path="dashboard" element={<DashboardPage />} />
                  <Route path="screens" element={<ScreensPage />} />
                  <Route path="screens/:id" element={<ScreenDetailPage />} />
                  <Route path="content" element={<ContentPage />} />
                  <Route path="playlists" element={<PlaylistsPage />} />
                  <Route path="playlists/:id" element={<PlaylistEditorPage />} />
                </Route>

                {/* Catch-all redirect */}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </AppProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
};

export default App;
