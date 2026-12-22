import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import {
  Monitor,
  Wifi,
  WifiOff,
  Film,
  ListVideo,
  RefreshCw,
  AlertCircle,
  Clock,
  Activity,
  Image as ImageIcon,
  ArrowRight,
} from 'lucide-react';
import { fetchDashboardSummary } from '../../services/dashboardService';
import { extractApiError, getRateLimitRemainingSeconds } from '../../services/api';
import { DashboardSummary } from '../../types';
import { ScreenStatusBadge } from '../../components/ui/ScreenStatusBadge';
import { FlashAdsLoader } from '../../components/ui/FlashAdsLoader';

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'Unknown size';
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function humanizeAction(action: string): string {
  return action.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export const DashboardPage: React.FC = () => {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSummary = useCallback(async (manual = false) => {
    if (manual) setIsRefreshing(true);
    else setIsLoading(true);
    setError(null);
    try {
      const data = await fetchDashboardSummary();
      setSummary(data);
    } catch (err) {
      setError(extractApiError(err, 'Failed to load dashboard summary.').message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timerId: number | null = null;

    const scheduleNext = (delayMs: number) => {
      if (cancelled) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(pollSummary, delayMs);
    };

    const pollSummary = async () => {
      if (cancelled) return;
      if (typeof document !== 'undefined' && document.hidden) {
        scheduleNext(30000);
        return;
      }
      const cooldownSec = getRateLimitRemainingSeconds();
      if (cooldownSec > 0) {
        scheduleNext(Math.max(30000, cooldownSec * 1000));
        return;
      }
      try {
        const data = await fetchDashboardSummary();
        if (!cancelled) {
          setSummary(data);
          setError(null);
        }
      } catch (err) {
        const parsed = extractApiError(err);
        if (parsed.status === 429 && parsed.retryAfterSeconds) {
          scheduleNext(Math.max(30000, parsed.retryAfterSeconds * 1000));
          return;
        }
      }
      scheduleNext(30000);
    };

    fetchDashboardSummary()
      .then((data) => {
        if (!cancelled) {
          setSummary(data);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(extractApiError(err, 'Failed to load dashboard summary.').message);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
          scheduleNext(30000);
        }
      });

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, []);

  const distributionData = summary
    ? [
        { name: 'Online', value: summary.onlineScreens, color: '#16A34A' },
        { name: 'Offline', value: summary.offlineScreens, color: '#DC2626' },
      ].filter((d) => d.value > 0)
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#222222] dark:text-white tracking-tight">
            Dashboard
          </h1>
          <p className="text-sm text-[#777777] dark:text-gray-400 mt-1">
            Live overview of your screens, media library, playlists, and recent activity.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadSummary(true)}
          disabled={isRefreshing || isLoading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-medium text-[#222222] dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60 self-start sm:self-auto transition"
        >
          <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#DC2626]/30 bg-red-50 dark:bg-red-900/20 text-[#DC2626] dark:text-red-300">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadSummary(true)}
            className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-red-700 self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {isLoading && !summary ? (
        <FlashAdsLoader variant="section" message="Loading dashboard overview..." />
      ) : null}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        {isLoading && !summary
          ? null
          : summary
          ? [
              {
                label: 'Total Screens',
                value: summary.totalScreens,
                sub: `${summary.pairedScreens} paired • ${summary.pendingScreens} pending`,
                icon: Monitor,
                accent: 'text-[#F36B32] bg-[#FFF1E9] dark:bg-orange-950/40',
                to: '/screens',
              },
              {
                label: 'Online Screens',
                value: summary.onlineScreens,
                sub: 'Active heartbeat',
                icon: Wifi,
                accent: 'text-[#16A34A] bg-green-50 dark:bg-green-950/40',
                to: '/screens',
              },
              {
                label: 'Offline Screens',
                value: summary.offlineScreens,
                sub: `${summary.revokedScreens} revoked`,
                icon: WifiOff,
                accent: 'text-[#DC2626] bg-red-50 dark:bg-red-950/40',
                to: '/screens',
              },
              {
                label: 'Uploaded Media',
                value: summary.totalContent,
                sub: `${summary.totalImages} img • ${summary.totalVideos} vid`,
                icon: Film,
                accent: 'text-[#F36B32] bg-[#FFF1E9] dark:bg-orange-950/40',
                to: '/content',
              },
              {
                label: 'Active Playlists',
                value: summary.activePlaylists ?? 0,
                sub: `${summary.totalPlaylists} total playlists`,
                icon: ListVideo,
                accent: 'text-[#F36B32] bg-[#FFF1E9] dark:bg-orange-950/40',
                to: '/playlists',
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <Link
                  key={card.label}
                  to={card.to}
                  className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-4 sm:p-5 hover:border-[#F36B32]/50 hover:shadow-sm transition flex flex-col justify-between gap-2.5 sm:gap-3 last:col-span-2 lg:last:col-span-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] sm:text-xs font-semibold text-[#777777] dark:text-gray-400">
                      {card.label}
                    </span>
                    <span className={`p-1.5 sm:p-2 rounded-xl shrink-0 ${card.accent}`}>
                      <Icon className="w-4 h-4" />
                    </span>
                  </div>
                  <div>
                    <p className="text-2xl sm:text-3xl font-bold text-[#222222] dark:text-white">
                      {card.value}
                    </p>
                    <p className="text-[11px] text-[#777777] dark:text-gray-400 mt-1">
                      {card.sub}
                    </p>
                  </div>
                </Link>
              );
            })
          : null}
      </div>

      {/* Charts + Screen Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#222222] dark:text-white">
            Online / Offline Distribution
          </h2>
          {isLoading ? (
            <div className="h-56 bg-gray-100 dark:bg-gray-700/50 rounded-xl animate-pulse" />
          ) : !summary || summary.totalScreens === 0 ? (
            <div className="h-56 flex flex-col items-center justify-center text-center text-sm text-[#777777]">
              <Monitor className="w-8 h-8 mb-2 text-[#E5E7EB]" />
              No screens registered yet
            </div>
          ) : (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={distributionData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2}
                    >
                      {distributionData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex items-center justify-center gap-6 text-xs">
                <span className="inline-flex items-center gap-1.5 text-[#222222] dark:text-gray-200 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#16A34A]" />
                  Online: {summary.onlineScreens}
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#222222] dark:text-gray-200 font-medium">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#DC2626]" />
                  Offline: {summary.offlineScreens}
                </span>
              </div>
            </>
          )}
        </div>

        <div className="lg:col-span-8 rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#222222] dark:text-white">
              Screen Status Overview
            </h2>
            <Link
              to="/screens"
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#F36B32] hover:underline"
            >
              View all <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 bg-gray-100 dark:bg-gray-700/50 rounded-xl animate-pulse" />
              ))}
            </div>
          ) : !summary?.screens || summary.screens.length === 0 ? (
            <p className="text-sm text-[#777777] text-center py-10">
              No screens found. Register a screen to start pairing.
            </p>
          ) : (
            <div className="overflow-x-auto -mx-5 px-5 sm:mx-0 sm:px-0">
              <table className="w-full min-w-[480px] text-sm">
                <thead>
                  <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-[#777777] border-b border-[#E5E7EB] dark:border-gray-700">
                    <th className="pb-2.5 pr-4">Screen</th>
                    <th className="pb-2.5 pr-4">Status</th>
                    <th className="pb-2.5 pr-4">Playlist</th>
                    <th className="pb-2.5 text-right">Last Seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E7EB] dark:divide-gray-700">
                  {summary.screens.slice(0, 8).map((scr) => {
                    const statusBadge =
                      scr.pairingStatus === 'revoked'
                        ? 'revoked'
                        : scr.pairingStatus === 'pending'
                        ? 'pending_verification'
                        : scr.deviceStatus;
                    return (
                      <tr key={scr.id}>
                        <td className="py-3 pr-4">
                          <Link
                            to={`/screens/${scr.id}`}
                            className="font-semibold text-[#222222] dark:text-white hover:text-[#F36B32]"
                          >
                            {scr.screenName}
                          </Link>
                          <p className="text-[11px] text-[#777777]">
                            {scr.orientation} • {scr.resolution}
                          </p>
                        </td>
                        <td className="py-3 pr-4">
                          <ScreenStatusBadge status={statusBadge} />
                        </td>
                        <td className="py-3 pr-4 text-xs text-[#777777] dark:text-gray-300">
                          {scr.assignedPlaylistName || 'Unassigned'}
                        </td>
                        <td className="py-3 text-right text-xs text-[#777777] whitespace-nowrap">
                          {formatTimestamp(scr.lastSeen)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Row: Recent Activity, Recent Content, Recent Playlists */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#F36B32]" />
            <h2 className="text-sm font-bold text-[#222222] dark:text-white">
              Recent Activity
            </h2>
          </div>
          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-10 bg-gray-100 dark:bg-gray-700/50 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : !summary?.recentActivity || summary.recentActivity.length === 0 ? (
            <p className="text-xs text-[#777777] py-6 text-center">
              No activity recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#E5E7EB] dark:divide-gray-700">
              {summary.recentActivity.slice(0, 8).map((entry) => (
                <div key={entry.id} className="py-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#222222] dark:text-white truncate">
                      {humanizeAction(entry.action)}
                    </span>
                    <span className="text-[11px] text-[#777777] shrink-0">
                      {formatTimestamp(entry.createdAt)}
                    </span>
                  </div>
                  <p className="text-xs text-[#777777] dark:text-gray-400 truncate">
                    {entry.entityName ? `${entry.entityName} — ` : ''}
                    {entry.details || entry.actorName}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#222222] dark:text-white">
              Recently Added Content
            </h2>
            <Link
              to="/content"
              className="text-xs font-semibold text-[#F36B32] hover:underline"
            >
              Library
            </Link>
          </div>
          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 bg-gray-100 dark:bg-gray-700/50 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : !summary?.recentContent || summary.recentContent.length === 0 ? (
            <p className="text-xs text-[#777777] py-6 text-center">
              No media uploaded yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {summary.recentContent.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-2 rounded-xl bg-gray-50 dark:bg-gray-700/40"
                >
                  <div className="w-12 h-9 rounded-lg bg-gray-200 dark:bg-gray-700 overflow-hidden shrink-0 flex items-center justify-center">
                    {item.thumbnailUrl ? (
                      <img
                        src={item.thumbnailUrl}
                        alt={item.fileName}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                    ) : item.fileType === 'video' ? (
                      <Film className="w-4 h-4 text-[#777777]" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-[#777777]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-[#222222] dark:text-white truncate">
                      {item.fileName}
                    </p>
                    <p className="text-[11px] text-[#777777]">
                      {formatBytes(item.fileSize)} • {item.duration}s
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#222222] dark:text-white">
              Recently Updated Playlists
            </h2>
            <Link
              to="/playlists"
              className="text-xs font-semibold text-[#F36B32] hover:underline"
            >
              Manage
            </Link>
          </div>
          {isLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-12 bg-gray-100 dark:bg-gray-700/50 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : !summary?.recentPlaylists || summary.recentPlaylists.length === 0 ? (
            <p className="text-xs text-[#777777] py-6 text-center">
              No playlists created yet.
            </p>
          ) : (
            <div className="space-y-2.5">
              {summary.recentPlaylists.map((pl) => (
                <Link
                  key={pl.id}
                  to={`/playlists/${pl.id}`}
                  className="block p-3 rounded-xl bg-gray-50 dark:bg-gray-700/40 hover:bg-[#FFF1E9] dark:hover:bg-gray-700 transition"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#222222] dark:text-white truncate">
                      {pl.name}
                    </p>
                    <span className="text-[11px] text-[#777777] inline-flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3" />
                      {formatTimestamp(pl.updatedAt)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#777777] mt-0.5">
                    {pl.itemCount} item{pl.itemCount === 1 ? '' : 's'} • {pl.totalDuration}s •{' '}
                    {pl.assignedScreenCount} screen{pl.assignedScreenCount === 1 ? '' : 's'}
                  </p>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
