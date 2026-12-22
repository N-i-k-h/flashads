import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  ShieldOff,
  Lock,
  KeyRound,
  ArrowLeft,
  Tv,
  Play,
  Eye,
  EyeOff,
  Loader2,
} from 'lucide-react';
import { Playlist } from '../../types';
import {
  clearPlayerSessionForScreen,
  fetchPlayerPlaylistApi,
  getPlayerSessionForScreen,
  sendPlayerHeartbeatApi,
} from '../../services/screenService';
import { extractApiError } from '../../services/api';
import { ScreenStatusBadge } from '../../components/ui/ScreenStatusBadge';
import { FlashAdsLogo } from '../../components/ui/FlashAdsLogo';

const PlayerPreviewContent: React.FC<{ screenId: string }> = ({ screenId }) => {
  const navigate = useNavigate();

  const session = screenId ? getPlayerSessionForScreen(screenId) : null;
  const deviceToken = session?.deviceToken || '';

  const [loading, setLoading] = useState(Boolean(deviceToken));
  const [blockReason, setBlockReason] = useState<'REVOKED' | 'UNAUTHENTICATED' | 'ERROR' | null>(
    deviceToken ? null : 'UNAUTHENTICATED'
  );
  const [blockMessage, setBlockMessage] = useState('');
  const [screenName, setScreenName] = useState(session?.screenName || '');
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedItemIds, setFailedItemIds] = useState<string[]>([]);
  const [showHud, setShowHud] = useState(true);
  const [isOnline, setIsOnline] = useState(true);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const applyPlaylistError = useCallback(
    (err: unknown) => {
      if (!mountedRef.current) return;
      const parsed = extractApiError(err, 'Unable to authenticate player device.');
      if (parsed.code === 'DEVICE_REVOKED') {
        clearPlayerSessionForScreen(screenId);
        setPlaylist(null);
        setBlockReason('REVOKED');
        setBlockMessage(parsed.message);
      } else if (
        (parsed.status === 401 || parsed.status === 403) &&
        (parsed.code === 'DEVICE_UNAUTHORIZED' || parsed.code === 'SCREEN_UNAUTHENTICATED')
      ) {
        clearPlayerSessionForScreen(screenId);
        setPlaylist(null);
        setBlockReason('UNAUTHENTICATED');
        setBlockMessage(parsed.message);
      } else {
        // Keep polling on transient network/5xx errors without permanently halting playback
        setIsOnline(false);
        setBlockReason((prev) => (prev === null ? null : 'ERROR'));
        setBlockMessage(parsed.message);
      }
    },
    [screenId]
  );

  // Single initial fetch + periodic heartbeat/playlist sync every 15s (stops only on explicit revoke/unauth)
  useEffect(() => {
    if (!deviceToken) return;
    let cancelled = false;

    const syncCycle = async (sendBeat: boolean) => {
      try {
        if (sendBeat) {
          await sendPlayerHeartbeatApi(deviceToken);
          if (cancelled) return;
        }
        const res = await fetchPlayerPlaylistApi(deviceToken);
        if (cancelled) return;
        setScreenName(res.screen.screenName);
        setPlaylist(res.playlist);
        setBlockReason(null);
        setBlockMessage('');
        setIsOnline(true);
      } catch (err) {
        if (!cancelled) applyPlaylistError(err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void syncCycle(true);
    const interval = window.setInterval(() => {
      if (!cancelled && blockReason !== 'REVOKED' && blockReason !== 'UNAUTHENTICATED') {
        void syncCycle(true);
      }
    }, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [deviceToken, blockReason, applyPlaylistError]);

  const rawItems = !blockReason && playlist ? playlist.items : [];
  const items = rawItems.filter((i) => !failedItemIds.includes(i.id));
  const safeIndex = items.length > 0 ? activeIndex % items.length : 0;
  const currentItem = items.length > 0 ? items[safeIndex] : undefined;

  useEffect(() => {
    if (blockReason || items.length === 0 || !currentItem) return;
    // Videos advance naturally via onEnded so full video duration always plays
    if (currentItem.type === 'video') return;
    const durationMs = Math.max(1, currentItem.durationSeconds || 10) * 1000;
    const timer = window.setTimeout(() => {
      setActiveIndex((prev) => (prev + 1) % items.length);
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [blockReason, activeIndex, items.length, currentItem]);

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0F172A] text-white flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 text-blue-400 animate-spin" />
        <p className="text-sm text-slate-300">Verifying device credentials...</p>
      </div>
    );
  }

  if (blockReason) {
    const isRevoked = blockReason === 'REVOKED';

    return (
      <div className="min-h-screen bg-[#0F172A] text-white flex flex-col justify-between px-4 py-6 sm:px-6 lg:px-8">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
          <FlashAdsLogo size="sm" variant="dark" />
          <Link
            to="/screens"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white bg-slate-800/80 border border-slate-700 px-3 py-1.5 rounded-md"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Admin Console</span>
          </Link>
        </header>

        <main className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-5 shadow-2xl">
            <div
              className={`w-16 h-16 rounded-full mx-auto flex items-center justify-center border-2 ${
                isRevoked
                  ? 'bg-rose-500/10 border-rose-500/40 text-rose-400'
                  : 'bg-amber-500/10 border-amber-500/40 text-amber-400'
              }`}
            >
              {isRevoked ? <ShieldOff className="w-8 h-8" /> : <Lock className="w-8 h-8" />}
            </div>

            <div className="space-y-2">
              <h1 className="text-xl font-bold text-white">
                {isRevoked
                  ? 'Device Revoked'
                  : blockReason === 'ERROR'
                  ? 'Connection Unavailable (Retrying...)'
                  : 'Screen Not Authenticated'}
              </h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                {blockMessage ||
                  (isRevoked
                    ? 'This screen has been revoked by an administrator. Advertisement playback is blocked until a new 6-digit verification code is issued and verified.'
                    : 'Unauthenticated players cannot access assigned playlists. Pair this device with a valid 6-digit verification code from your administrator.')}
              </p>
            </div>

            <button
              type="button"
              onClick={() => navigate('/player/setup')}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition-colors"
            >
              <KeyRound className="w-4 h-4" />
              <span>Authenticate Screen</span>
            </button>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto text-center text-[11px] text-slate-500">
          Flash Ads Player • Security Gate Active
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex flex-col relative overflow-hidden">
      <div className="flex-1 flex items-center justify-center relative w-full min-h-screen">
        {items.length === 0 || !currentItem ? (
          <div className="text-center px-6 py-12 max-w-md space-y-4">
            <div className="w-16 h-16 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center mx-auto text-blue-400">
              <Tv className="w-8 h-8" />
            </div>
            <h1 className="text-xl font-bold text-white">Connected to Flash Ads</h1>
            <p className="text-sm text-slate-400">
              <strong>{screenName}</strong> is verified and online. Add media items to its assigned
              playlist in the admin console to begin playback.
            </p>
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              <span>Ready for Content</span>
            </div>
          </div>
        ) : currentItem.type === 'video' ? (
          <video
            key={currentItem.id}
            src={currentItem.url}
            autoPlay
            muted
            playsInline
            loop={items.length === 1}
            onEnded={() => {
              if (items.length > 1) {
                setActiveIndex((prev) => (prev + 1) % items.length);
              }
            }}
            onError={() =>
              setFailedItemIds((prev) =>
                prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]
              )
            }
            className="w-full h-screen object-contain bg-black"
          />
        ) : (
          <img
            key={currentItem.id}
            src={currentItem.url}
            alt={currentItem.filename}
            onError={() =>
              setFailedItemIds((prev) =>
                prev.includes(currentItem.id) ? prev : [...prev, currentItem.id]
              )
            }
            className="w-full h-screen object-contain bg-black"
          />
        )}
      </div>

      <button
        type="button"
        onClick={() => setShowHud((prev) => !prev)}
        className="fixed top-3 right-3 sm:top-4 sm:right-4 z-30 p-2 rounded-lg bg-black/60 hover:bg-black/80 border border-white/10 text-slate-300 hover:text-white backdrop-blur-md transition-colors"
        aria-label={showHud ? 'Hide player overlay' : 'Show player overlay'}
        title={showHud ? 'Hide player overlay' : 'Show player overlay'}
      >
        {showHud ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>

      {showHud && (
        <>
          <div className="fixed top-3 left-3 right-14 sm:top-4 sm:left-4 sm:right-auto z-20 flex flex-wrap items-center gap-2 sm:gap-3 bg-black/70 backdrop-blur-md border border-white/10 rounded-xl px-3 sm:px-3.5 py-2 max-w-[calc(100vw-4.5rem)]">
            <div className="flex items-center gap-2 min-w-0">
              <FlashAdsLogo size="xs" iconOnly />
              <span className="text-xs font-bold text-white truncate">{screenName}</span>
            </div>
            <ScreenStatusBadge status={isOnline ? 'online' : 'offline'} />
            {session?.deviceId && (
              <span className="hidden sm:inline text-[11px] font-mono text-slate-400">{session.deviceId}</span>
            )}
          </div>

          <div className="fixed bottom-3 left-3 right-3 sm:bottom-4 sm:left-4 sm:right-4 z-20 flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="bg-black/70 backdrop-blur-md border border-white/10 px-3 sm:px-3.5 py-2 rounded-xl text-xs text-white flex items-center gap-2 max-w-full min-w-0">
              <Play className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              {currentItem ? (
                <span className="truncate">
                  {safeIndex + 1} / {items.length} • {currentItem.filename}
                </span>
              ) : (
                <span>Waiting for assigned media</span>
              )}
            </div>
            <Link
              to="/screens"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-200 hover:text-white bg-black/70 border border-white/10 px-3 py-2 rounded-xl backdrop-blur-md"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Admin Console</span>
            </Link>
          </div>
        </>
      )}
    </div>
  );
};

export const PlayerPreviewPage: React.FC = () => {
  const { screenId = '' } = useParams<{ screenId: string }>();
  return <PlayerPreviewContent key={screenId} screenId={screenId} />;
};
