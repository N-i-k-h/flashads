import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Plus,
  Search,
  ListVideo,
  Pencil,
  Trash2,
  Monitor,
  Clock,
  Film,
  RefreshCw,
  AlertCircle,
  Loader2,
  Check,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { Playlist } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { FlashAdsLoader } from '../../components/ui/FlashAdsLoader';
import { extractApiError } from '../../services/api';

function formatDate(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTotalDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0s';
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins}m ${rem}s` : `${mins}m`;
}

export const PlaylistsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    playlists,
    screens,
    isLoadingData,
    dataError,
    refreshAllData,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    assignPlaylistScreens,
  } = useApp();

  const [searchQuery, setSearchQuery] = useState('');
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newScreenIds, setNewScreenIds] = useState<string[]>([]);
  const [createError, setCreateError] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState<Playlist | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameDesc, setRenameDesc] = useState('');
  const [renameError, setRenameError] = useState('');
  const [isRenaming, setIsRenaming] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<Playlist | null>(null);
  const [deleteConflict, setDeleteConflict] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Assign screens modal
  const [assignTarget, setAssignTarget] = useState<Playlist | null>(null);
  const [selectedScreenIds, setSelectedScreenIds] = useState<string[]>([]);
  const [isAssigning, setIsAssigning] = useState(false);

  const filteredPlaylists = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return playlists;
    return playlists.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
    );
  }, [playlists, searchQuery]);

  const getAssignedScreenNames = (playlist: Playlist): string[] => {
    const ids = playlist.assignedScreenIds || [];
    return ids.map((id) => {
      const fromScreens = screens.find((s) => s.id === id);
      if (fromScreens) return fromScreens.name;
      const fromPlaylist = playlist.assignedScreens?.find((s) => s.id === id);
      return fromPlaylist?.screenName || 'Screen';
    });
  };

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    try {
      await refreshAllData();
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreating) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateError('Playlist name is required.');
      return;
    }
    if (trimmed.length > 140) {
      setCreateError('Playlist name must be 140 characters or fewer.');
      return;
    }
    setIsCreating(true);
    setCreateError('');
    try {
      const created = await createPlaylist({
        name: trimmed,
        description: newDescription.trim(),
        assignedScreens: newScreenIds,
      });
      setCreateOpen(false);
      setNewName('');
      setNewDescription('');
      setNewScreenIds([]);
      navigate(`/playlists/${created.id}`);
    } catch (err) {
      setCreateError(extractApiError(err, 'Failed to create playlist.').message);
    } finally {
      setIsCreating(false);
    }
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameTarget || isRenaming) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('Playlist name is required.');
      return;
    }
    if (trimmed.length > 140) {
      setRenameError('Playlist name must be 140 characters or fewer.');
      return;
    }
    setIsRenaming(true);
    setRenameError('');
    try {
      await updatePlaylist(renameTarget.id, {
        name: trimmed,
        description: renameDesc.trim(),
      });
      setRenameTarget(null);
    } catch (err) {
      setRenameError(extractApiError(err, 'Failed to rename playlist.').message);
    } finally {
      setIsRenaming(false);
    }
  };

  const handleDeleteConfirm = async (force = false) => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await deletePlaylist(deleteTarget.id, force);
      setDeleteTarget(null);
      setDeleteConflict(null);
    } catch (err) {
      const parsed = extractApiError(err, 'Failed to delete playlist.');
      if (parsed.code === 'PLAYLIST_IN_USE') {
        setDeleteConflict(parsed.message);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const openAssignModal = (playlist: Playlist) => {
    setAssignTarget(playlist);
    setSelectedScreenIds([...(playlist.assignedScreenIds || [])]);
  };

  const handleAssignSubmit = async () => {
    if (!assignTarget || isAssigning) return;
    setIsAssigning(true);
    try {
      await assignPlaylistScreens(assignTarget.id, selectedScreenIds);
      setAssignTarget(null);
    } catch {
      // toast shown by AppContext
    } finally {
      setIsAssigning(false);
    }
  };

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#222222] dark:text-white tracking-tight">
            Playlists
          </h1>
          <p className="text-sm text-[#777777] dark:text-gray-400 mt-1">
            Organize images and videos into loops, configure durations, and assign to screens.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap w-full sm:w-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || isLoadingData}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-medium text-[#222222] dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-60 transition flex-1 sm:flex-none"
          >
            <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateError('');
              setNewName('');
              setNewDescription('');
              setNewScreenIds([]);
              setCreateOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold shadow-sm transition flex-1 sm:flex-none"
          >
            <Plus className="w-4 h-4" />
            Create Playlist
          </button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#777777] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search playlists..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 text-sm text-[#222222] dark:text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
        />
      </div>

      {dataError && !isLoadingData && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#DC2626]/30 bg-red-50 dark:bg-red-900/20 text-[#DC2626] dark:text-red-300">
          <div className="flex items-center gap-2.5 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{dataError}</span>
          </div>
          <button
            type="button"
            onClick={handleRefresh}
            className="px-3 py-1.5 rounded-lg bg-[#DC2626] text-white text-xs font-semibold hover:bg-red-700 transition self-start sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {isLoadingData && playlists.length === 0 ? (
        <FlashAdsLoader variant="section" message="Loading playlists..." />
      ) : filteredPlaylists.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-12 text-center">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF1E9] dark:bg-orange-950/40 text-[#F36B32] flex items-center justify-center mx-auto mb-4">
            <ListVideo className="w-6 h-6" />
          </div>
          <h3 className="text-base font-semibold text-[#222222] dark:text-white">
            {searchQuery.trim() ? 'No matching playlists' : 'No playlists yet'}
          </h3>
          <p className="text-sm text-[#777777] dark:text-gray-400 mt-1 max-w-sm mx-auto">
            {searchQuery.trim()
              ? 'Try clearing your search filter to view all playlists.'
              : 'Create your first playlist to group images and videos and assign them to screens.'}
          </p>
          {!searchQuery.trim() && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold transition"
            >
              <Plus className="w-4 h-4" />
              Create Playlist
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredPlaylists.map((playlist) => {
            const screenNames = getAssignedScreenNames(playlist);
            return (
              <div
                key={playlist.id}
                className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-5 flex flex-col justify-between gap-4 hover:border-[#F36B32]/50 hover:shadow-sm transition"
              >
                <div className="space-y-3 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/playlists/${playlist.id}`)}
                      className="text-left min-w-0 group"
                    >
                      <h3 className="text-base font-semibold text-[#222222] dark:text-white group-hover:text-[#F36B32] truncate transition">
                        {playlist.name}
                      </h3>
                      {playlist.description && (
                        <p className="text-xs text-[#777777] dark:text-gray-400 mt-0.5 line-clamp-2">
                          {playlist.description}
                        </p>
                      )}
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Rename ${playlist.name}`}
                        onClick={() => {
                          setRenameTarget(playlist);
                          setRenameValue(playlist.name);
                          setRenameDesc(playlist.description || '');
                          setRenameError('');
                        }}
                        className="p-1.5 rounded-lg text-[#777777] hover:text-[#F36B32] hover:bg-[#FFF1E9] dark:hover:bg-gray-700 transition"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${playlist.name}`}
                        onClick={() => {
                          setDeleteTarget(playlist);
                          setDeleteConflict(null);
                        }}
                        className="p-1.5 rounded-lg text-[#777777] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-900/20 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#777777] dark:text-gray-400">
                    <span className="inline-flex items-center gap-1">
                      <Film className="w-3.5 h-3.5 text-[#F36B32]" />
                      {playlist.items.length} item{playlist.items.length === 1 ? '' : 's'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-[#F36B32]" />
                      {formatTotalDuration(playlist.totalDuration)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Monitor className="w-3.5 h-3.5 text-[#F36B32]" />
                      {screenNames.length} screen{screenNames.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#777777] dark:text-gray-400">
                      Assigned Screens
                    </p>
                    {screenNames.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {screenNames.slice(0, 4).map((name, idx) => (
                          <span
                            key={`${playlist.id}-scr-${idx}`}
                            className="px-2 py-0.5 rounded-md bg-[#FFF1E9] dark:bg-orange-950/40 text-[#F36B32] text-xs font-medium truncate max-w-[160px]"
                          >
                            {name}
                          </span>
                        ))}
                        {screenNames.length > 4 && (
                          <span className="px-2 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700 text-[#777777] dark:text-gray-300 text-xs font-medium">
                            +{screenNames.length - 4} more
                          </span>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#777777] dark:text-gray-500 italic">
                        Not assigned to any screen
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-[#777777] dark:text-gray-400 pt-2 border-t border-[#E5E7EB] dark:border-gray-700">
                    <span>Created: {formatDate(playlist.createdAt)}</span>
                    <span>Updated: {formatDate(playlist.updatedAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate(`/playlists/${playlist.id}`)}
                    className="flex-1 min-w-[120px] px-3 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-xs font-semibold transition"
                  >
                    Open Editor
                  </button>
                  <button
                    type="button"
                    onClick={() => openAssignModal(playlist)}
                    className="flex-1 min-w-[120px] px-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-[#222222] dark:text-gray-200 hover:bg-[#FFF1E9] dark:hover:bg-gray-700 hover:border-[#F36B32]/40 text-xs font-semibold transition"
                  >
                    Assign Screens
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create Playlist Modal */}
      <Modal
        isOpen={createOpen}
        onClose={() => !isCreating && setCreateOpen(false)}
        title="Create Playlist"
        size="md"
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#222222] dark:text-gray-200 mb-1.5">
              Playlist Name
            </label>
            <input
              type="text"
              value={newName}
              onChange={(e) => {
                setNewName(e.target.value);
                setCreateError('');
              }}
              maxLength={140}
              placeholder="e.g., Summer Lobby Campaign"
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-[#222222] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#222222] dark:text-gray-200 mb-1.5">
              Description (Optional)
            </label>
            <textarea
              value={newDescription}
              onChange={(e) => setNewDescription(e.target.value)}
              maxLength={500}
              rows={2}
              placeholder="Short note about where this playlist plays..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-[#222222] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
            />
          </div>
          {screens.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-[#222222] dark:text-gray-200 mb-1.5">
                Assign to Screens (Optional)
              </label>
              <div className="max-h-40 overflow-y-auto border border-[#E5E7EB] dark:border-gray-700 rounded-xl divide-y divide-[#E5E7EB] dark:divide-gray-700">
                {screens.map((scr) => {
                  const checked = newScreenIds.includes(scr.id);
                  return (
                    <button
                      type="button"
                      key={scr.id}
                      onClick={() => toggleId(newScreenIds, scr.id, setNewScreenIds)}
                      className="w-full flex items-center justify-between px-3 py-2 text-left hover:bg-[#FFF1E9]/60 dark:hover:bg-gray-700/50 transition"
                    >
                      <span className="text-sm text-[#222222] dark:text-gray-200 truncate">
                        {scr.name}
                      </span>
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          checked
                            ? 'bg-[#F36B32] border-[#F36B32] text-white'
                            : 'border-[#E5E7EB] dark:border-gray-600'
                        }`}
                      >
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {createError && (
            <p className="text-xs text-[#DC2626] font-medium">{createError}</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isCreating}
              onClick={() => setCreateOpen(false)}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-sm font-medium text-[#222222] dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isCreating && <Loader2 className="w-4 h-4 animate-spin" />}
              Create & Edit
            </button>
          </div>
        </form>
      </Modal>

      {/* Rename Playlist Modal */}
      <Modal
        isOpen={Boolean(renameTarget)}
        onClose={() => !isRenaming && setRenameTarget(null)}
        title="Rename Playlist"
        size="sm"
      >
        <form onSubmit={handleRenameSubmit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[#222222] dark:text-gray-200 mb-1.5">
              Playlist Name
            </label>
            <input
              type="text"
              value={renameValue}
              onChange={(e) => {
                setRenameValue(e.target.value);
                setRenameError('');
              }}
              maxLength={140}
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-[#222222] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-[#222222] dark:text-gray-200 mb-1.5">
              Description
            </label>
            <textarea
              value={renameDesc}
              onChange={(e) => setRenameDesc(e.target.value)}
              maxLength={500}
              rows={2}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-900 text-sm text-[#222222] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#F36B32]/30 focus:border-[#F36B32]"
            />
          </div>
          {renameError && (
            <p className="text-xs text-[#DC2626] font-medium">{renameError}</p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isRenaming}
              onClick={() => setRenameTarget(null)}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-sm font-medium text-[#222222] dark:text-gray-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isRenaming}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isRenaming && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Name
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Playlist Confirmation Modal */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => {
          if (!isDeleting) {
            setDeleteTarget(null);
            setDeleteConflict(null);
          }
        }}
        title="Delete Playlist"
        size="sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-[#777777] dark:text-gray-300">
            Are you sure you want to delete{' '}
            <span className="font-semibold text-[#222222] dark:text-white">
              {deleteTarget?.name}
            </span>
            ? This action cannot be undone.
          </p>

          {deleteConflict && (
            <div className="p-3 rounded-xl border border-[#DC2626]/30 bg-red-50 dark:bg-red-900/20 text-xs text-[#DC2626] dark:text-red-300 font-medium">
              {deleteConflict}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => {
                setDeleteTarget(null);
                setDeleteConflict(null);
              }}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-sm font-medium text-[#222222] dark:text-gray-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isDeleting}
              onClick={() => handleDeleteConfirm(Boolean(deleteConflict))}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#DC2626] hover:bg-red-700 text-white text-sm font-semibold disabled:opacity-60"
            >
              {isDeleting && <Loader2 className="w-4 h-4 animate-spin" />}
              {deleteConflict ? 'Unassign & Delete' : 'Delete Playlist'}
            </button>
          </div>
        </div>
      </Modal>

      {/* Assign Screens Modal */}
      <Modal
        isOpen={Boolean(assignTarget)}
        onClose={() => !isAssigning && setAssignTarget(null)}
        title={`Assign Screens — ${assignTarget?.name || ''}`}
        size="md"
      >
        <div className="space-y-4">
          <p className="text-xs text-[#777777] dark:text-gray-400">
            Select one or more screens to play this playlist. Assigning a screen will automatically replace its previous playlist assignment.
          </p>

          {screens.length === 0 ? (
            <p className="text-sm text-[#777777] italic py-4 text-center">
              No screens registered yet. Create a screen first.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto border border-[#E5E7EB] dark:border-gray-700 rounded-xl divide-y divide-[#E5E7EB] dark:divide-gray-700">
              {screens.map((scr) => {
                const checked = selectedScreenIds.includes(scr.id);
                const currentlyOther =
                  scr.assignedPlaylistId &&
                  assignTarget &&
                  scr.assignedPlaylistId !== assignTarget.id;
                return (
                  <button
                    type="button"
                    key={scr.id}
                    onClick={() =>
                      toggleId(selectedScreenIds, scr.id, setSelectedScreenIds)
                    }
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#FFF1E9]/60 dark:hover:bg-gray-700/50 transition"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#222222] dark:text-white truncate">
                        {scr.name}
                      </p>
                      <p className="text-xs text-[#777777] dark:text-gray-400 truncate">
                        {scr.orientation} •{' '}
                        {scr.assignedPlaylistName
                          ? `Current: ${scr.assignedPlaylistName}`
                          : 'Unassigned'}
                        {currentlyOther && checked ? ' (will switch)' : ''}
                      </p>
                    </div>
                    <span
                      className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                        checked
                          ? 'bg-[#F36B32] border-[#F36B32] text-white'
                          : 'border-[#E5E7EB] dark:border-gray-600'
                      }`}
                    >
                      {checked && <Check className="w-3.5 h-3.5" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isAssigning}
              onClick={() => setAssignTarget(null)}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-sm font-medium text-[#222222] dark:text-gray-200"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isAssigning}
              onClick={handleAssignSubmit}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isAssigning && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Assignments
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
