import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  ArrowLeft,
  GripVertical,
  Plus,
  Trash2,
  Save,
  Play,
  Monitor,
  Clock,
  Image as ImageIcon,
  Film,
  Loader2,
  Check,
  Search,
  ChevronRight,
  RefreshCw,
  Lock,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { MediaAsset, Playlist, PlaylistItem } from '../../types';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FlashAdsLoader } from '../../components/ui/FlashAdsLoader';
import { fetchContentList } from '../../services/contentService';
import { extractApiError } from '../../services/api';
import { formatDurationMMSS } from '../../utils/formatDuration';

interface SortableItemRowProps {
  item: PlaylistItem;
  index: number;
  durationText: string;
  onDurationChange: (mediaAssetId: string, value: string) => void;
  onDurationBlur: (mediaAssetId: string) => void;
  onRemove: (mediaAssetId: string) => void;
}

const SortableItemRow: React.FC<SortableItemRowProps> = ({
  item,
  index,
  durationText,
  onDurationChange,
  onDurationBlur,
  onRemove,
}) => {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.mediaAssetId });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 20 : 'auto',
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`flex flex-wrap sm:flex-nowrap items-center gap-3 p-3 rounded-xl border bg-white dark:bg-gray-800 transition ${
        isDragging
          ? 'border-[#F36B32] shadow-lg ring-2 ring-[#F36B32]/20'
          : 'border-[#E5E7EB] dark:border-gray-700 hover:border-[#F36B32]/40'
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder ${item.filename}`}
        className="cursor-grab active:cursor-grabbing p-1.5 rounded-lg text-[#777777] hover:text-[#F36B32] hover:bg-[#FFF1E9] dark:hover:bg-gray-700 shrink-0"
      >
        <GripVertical className="w-4 h-4" />
      </button>

      <span className="w-6 text-center text-xs font-bold text-[#777777] shrink-0">
        {index + 1}
      </span>

      <div className="w-16 h-11 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700 shrink-0 flex items-center justify-center">
        {item.thumbnailUrl ? (
          <img
            src={item.thumbnailUrl}
            alt={item.filename}
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        ) : item.type === 'video' ? (
          <Film className="w-5 h-5 text-[#777777]" />
        ) : (
          <ImageIcon className="w-5 h-5 text-[#777777]" />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-[#222222] dark:text-white truncate">
          {item.filename}
        </p>
        <p className="text-xs text-[#777777] dark:text-gray-400 uppercase tracking-wide">
          {item.type} • {item.orientation}
        </p>
      </div>

      <div className="flex items-center justify-end gap-2 w-full sm:w-auto ml-auto">
        {item.type === 'video' ? (
          <div
            className="text-xs text-[#777777] dark:text-gray-400 flex items-center gap-1.5"
            title="Video duration is detected automatically and cannot be edited."
          >
            <Lock className="w-3.5 h-3.5 text-[#F36B32]" aria-hidden="true" />
            <input
              type="text"
              readOnly
              disabled
              aria-readonly="true"
              value={
                item.durationSeconds && item.durationSeconds > 0
                  ? formatDurationMMSS(item.durationSeconds)
                  : 'Auto'
              }
              aria-label={`Duration for video ${item.filename} (read-only)`}
              className="w-16 px-2 py-1 rounded-lg border border-[#E5E7EB] dark:border-gray-700 bg-gray-100 dark:bg-gray-900/70 text-xs font-semibold text-[#222222] dark:text-gray-200 text-center cursor-not-allowed"
            />
            <span className="text-[11px]">
              {item.durationSeconds && item.durationSeconds > 0
                ? `${item.durationSeconds}s`
                : 'full video'}
            </span>
          </div>
        ) : (
          <label className="text-xs text-[#777777] dark:text-gray-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <input
              type="number"
              min={1}
              max={3600}
              value={durationText}
              onChange={(e) => onDurationChange(item.mediaAssetId, e.target.value)}
              onBlur={() => onDurationBlur(item.mediaAssetId)}
              aria-label={`Duration in seconds for ${item.filename}`}
              className="w-16 px-2 py-1 rounded-lg border border-[#E5E7EB] dark:border-gray-600 bg-white dark:bg-gray-900 text-xs font-semibold text-[#222222] dark:text-white text-center focus:outline-none focus:border-[#F36B32]"
            />
            <span>sec</span>
          </label>
        )}

        <button
          type="button"
          onClick={() => onRemove(item.mediaAssetId)}
          aria-label={`Remove ${item.filename}`}
          className="p-1.5 rounded-lg text-[#777777] hover:text-[#DC2626] hover:bg-red-50 dark:hover:bg-red-900/20 transition"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const PlaylistEditorPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { playlists, isLoadingData } = useApp();

  const playlist = useMemo(
    () => playlists.find((p) => p.id === id),
    [playlists, id]
  );

  if (isLoadingData && !playlist) {
    return (
      <FlashAdsLoader variant="section" message="Loading playlist..." className="my-6" />
    );
  }

  if (!playlist) {
    return (
      <div className="rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-12 text-center space-y-4">
        <h2 className="text-lg font-bold text-[#222222] dark:text-white">
          Playlist not found
        </h2>
        <button
          type="button"
          onClick={() => navigate('/playlists')}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F36B32] text-white text-sm font-semibold hover:bg-[#d95a26]"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Playlists
        </button>
      </div>
    );
  }

  return <PlaylistEditorContent key={playlist.id} playlist={playlist} />;
};

const PlaylistEditorContent: React.FC<{ playlist: Playlist }> = ({ playlist }) => {
  const navigate = useNavigate();
  const {
    screens,
    updatePlaylist,
    assignPlaylistScreens,
    showToast,
  } = useApp();

  const [name, setName] = useState(playlist.name);
  const [description, setDescription] = useState(playlist.description || '');
  const [draftItems, setDraftItems] = useState<PlaylistItem[]>(() =>
    [...playlist.items].sort((a, b) => a.order - b.order)
  );
  const [durationDrafts, setDurationDrafts] = useState<Record<string, string>>({});
  const [baseUpdatedAt, setBaseUpdatedAt] = useState<string | undefined>(playlist.updatedAt);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [libraryQuery, setLibraryQuery] = useState('');
  const [pickerAssets, setPickerAssets] = useState<MediaAsset[]>([]);
  const [isLoadingPicker, setIsLoadingPicker] = useState(true);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerRetryNonce, setPickerRetryNonce] = useState(0);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [confirmReloadOpen, setConfirmReloadOpen] = useState(false);

  // Assign modal
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedScreenIds, setSelectedScreenIds] = useState<string[]>([]);
  const [isAssigning, setIsAssigning] = useState(false);

  // Preview modal
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewIndex, setPreviewIndex] = useState(0);

  const hasExternalUpdate = Boolean(
    playlist.updatedAt && baseUpdatedAt && playlist.updatedAt !== baseUpdatedAt
  );

  // Dedicated picker fetch so playlists are not limited to the paginated 24 items in AppContext
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoadingPicker(true);
      setPickerError(null);
      try {
        const res = await fetchContentList(
          { page: 1, limit: 100, q: libraryQuery.trim() || undefined },
          controller.signal
        );
        if (!controller.signal.aborted) {
          setPickerAssets(res.items);
        }
      } catch (err) {
        if (
          controller.signal.aborted ||
          (err as { name?: string })?.name === 'CanceledError' ||
          (err as { code?: string })?.code === 'ERR_CANCELED'
        ) {
          return;
        }
        setPickerError(extractApiError(err, 'Failed to load media library.').message);
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPicker(false);
        }
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [libraryQuery, pickerRetryNonce]);

  // Warn before unloading tab/window with unsaved edits
  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  const safePreviewIndex = draftItems.length > 0 ? Math.min(previewIndex, draftItems.length - 1) : 0;

  useEffect(() => {
    if (!previewOpen || draftItems.length === 0) return;
    const current = draftItems[safePreviewIndex] || draftItems[0];
    // Videos advance naturally via onEnded so full video duration always plays
    if (current.type === 'video') return;
    const ms = Math.max(1, current.durationSeconds || 10) * 1000;
    const handle = window.setTimeout(() => {
      setPreviewIndex((prev) => (prev + 1) % draftItems.length);
    }, ms);
    return () => window.clearTimeout(handle);
  }, [previewOpen, safePreviewIndex, draftItems]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  const filteredLibrary = pickerAssets;

  const totalDuration = useMemo(
    () => draftItems.reduce((sum, i) => sum + (Number(i.durationSeconds) || 0), 0),
    [draftItems]
  );

  const reloadFromServer = () => {
    setName(playlist.name);
    setDescription(playlist.description || '');
    setDraftItems([...playlist.items].sort((a, b) => a.order - b.order));
    setDurationDrafts({});
    setBaseUpdatedAt(playlist.updatedAt);
    setIsDirty(false);
    setConfirmReloadOpen(false);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setDraftItems((prev) => {
      const oldIdx = prev.findIndex((i) => i.mediaAssetId === active.id);
      const newIdx = prev.findIndex((i) => i.mediaAssetId === over.id);
      if (oldIdx < 0 || newIdx < 0) return prev;
      return arrayMove(prev, oldIdx, newIdx).map((item, idx) => ({
        ...item,
        order: idx + 1,
      }));
    });
    setIsDirty(true);
  };

  const handleAddMedia = (asset: MediaAsset) => {
    if (draftItems.some((i) => i.mediaAssetId === asset.id)) {
      showToast('warning', 'Already in Playlist', `"${asset.filename}" is already added.`);
      return;
    }
    setDraftItems((prev) => [
      ...prev,
      {
        id: `temp-${asset.id}`,
        mediaAssetId: asset.id,
        filename: asset.filename,
        type: asset.type,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl || (asset.type === 'image' ? asset.url : ''),
        orientation: asset.orientation,
        durationSeconds:
          asset.type === 'video'
            ? asset.durationSeconds && asset.durationSeconds > 0
              ? asset.durationSeconds
              : null
            : Math.min(3600, Math.max(1, asset.durationSeconds || 10)),
        durationExact: asset.durationExact ?? null,
        durationDetected: asset.durationDetected,
        order: prev.length + 1,
      },
    ]);
    setIsDirty(true);
  };

  const handleDurationChange = (mediaAssetId: string, rawValue: string) => {
    const target = draftItems.find((i) => i.mediaAssetId === mediaAssetId);
    if (target?.type === 'video') return;
    setDurationDrafts((prev) => ({ ...prev, [mediaAssetId]: rawValue }));
    const parsed = parseInt(rawValue, 10);
    if (!Number.isNaN(parsed) && parsed >= 1 && parsed <= 3600) {
      setDraftItems((prev) =>
        prev.map((item) =>
          item.mediaAssetId === mediaAssetId
            ? { ...item, durationSeconds: parsed }
            : item
        )
      );
    }
    setIsDirty(true);
  };

  const handleDurationBlur = (mediaAssetId: string) => {
    const target = draftItems.find((i) => i.mediaAssetId === mediaAssetId);
    if (target?.type === 'video') return;
    const raw = durationDrafts[mediaAssetId];
    if (raw === undefined) return;
    const parsed = parseInt(raw, 10);
    const normalized = Number.isNaN(parsed) ? 10 : Math.min(3600, Math.max(1, parsed));
    setDraftItems((prev) =>
      prev.map((item) =>
        item.mediaAssetId === mediaAssetId
          ? { ...item, durationSeconds: normalized }
          : item
      )
    );
    setDurationDrafts((prev) => {
      const next = { ...prev };
      delete next[mediaAssetId];
      return next;
    });
  };

  const handleRemoveItem = (mediaAssetId: string) => {
    setDraftItems((prev) =>
      prev
        .filter((item) => item.mediaAssetId !== mediaAssetId)
        .map((item, idx) => ({ ...item, order: idx + 1 }))
    );
    setDurationDrafts((prev) => {
      const next = { ...prev };
      delete next[mediaAssetId];
      return next;
    });
    setIsDirty(true);
  };

  const handleSave = async () => {
    if (isSaving) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      showToast('error', 'Validation Error', 'Playlist name cannot be empty.');
      return;
    }
    setIsSaving(true);
    try {
      const saved = await updatePlaylist(playlist.id, {
        name: trimmedName,
        description: description.trim(),
        items: draftItems.map((item, idx) => {
          if (item.type === 'video') {
            return {
              ...item,
              order: idx + 1,
              durationSeconds:
                item.durationSeconds && item.durationSeconds > 0
                  ? item.durationSeconds
                  : null,
            };
          }
          const draft = durationDrafts[item.mediaAssetId];
          const parsedDraft = draft !== undefined ? parseInt(draft, 10) : NaN;
          const secs = !Number.isNaN(parsedDraft)
            ? parsedDraft
            : Number(item.durationSeconds) || 10;
          return {
            ...item,
            order: idx + 1,
            durationSeconds: Math.min(3600, Math.max(1, secs)),
          };
        }),
      });
      setDraftItems([...saved.items].sort((a, b) => a.order - b.order));
      setDurationDrafts({});
      setBaseUpdatedAt(saved.updatedAt);
      setIsDirty(false);
    } catch {
      // handled by toast
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAssignments = async () => {
    if (isAssigning) return;
    setIsAssigning(true);
    try {
      const updated = await assignPlaylistScreens(playlist.id, selectedScreenIds);
      if (!isDirty) {
        setBaseUpdatedAt(updated.updatedAt);
      }
      setAssignOpen(false);
    } catch {
      // handled by toast
    } finally {
      setIsAssigning(false);
    }
  };

  const assignedCount = playlist.assignedScreenIds?.length || 0;
  const activePreviewItem = draftItems[safePreviewIndex] || draftItems[0];

  return (
    <div className="space-y-6">
      {hasExternalUpdate && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900">
          <span>
            {isDirty
              ? 'This playlist was updated elsewhere while you have unsaved edits. Your draft is preserved.'
              : 'A newer version of this playlist is available from the server.'}
          </span>
          <button
            type="button"
            onClick={() => (isDirty ? setConfirmReloadOpen(true) : reloadFromServer())}
            className="inline-flex items-center gap-1.5 font-semibold text-amber-800 hover:underline shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Reload latest
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-0">
          <button
            type="button"
            onClick={() => {
              if (isDirty) {
                setConfirmLeaveOpen(true);
              } else {
                navigate('/playlists');
              }
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#777777] hover:text-[#F36B32] transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Playlists
          </button>

          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setIsDirty(true);
              }}
              maxLength={140}
              aria-label="Playlist name"
              className="text-xl font-bold text-[#222222] dark:text-white bg-transparent border-b-2 border-transparent hover:border-[#E5E7EB] focus:border-[#F36B32] focus:outline-none px-1 py-0.5 min-w-0 flex-1"
            />
          </div>
          <input
            type="text"
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              setIsDirty(true);
            }}
            maxLength={500}
            placeholder="Add a description..."
            aria-label="Playlist description"
            className="text-sm text-[#777777] dark:text-gray-400 bg-transparent border-b border-transparent hover:border-[#E5E7EB] focus:border-[#F36B32] focus:outline-none px-1 py-0.5 w-full max-w-xl"
          />

          <div className="flex flex-wrap items-center gap-4 text-xs text-[#777777] dark:text-gray-400">
            <span>{draftItems.length} items</span>
            <span>Total loop: {totalDuration}s</span>
            <span>
              {assignedCount} screen{assignedCount === 1 ? '' : 's'} assigned
            </span>
            {isDirty && (
              <span className="text-[#F36B32] font-semibold">Unsaved changes</span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={draftItems.length === 0}
            onClick={() => {
              setPreviewIndex(0);
              setPreviewOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-medium text-[#222222] dark:text-gray-200 hover:border-[#F36B32] disabled:opacity-50"
          >
            <Play className="w-4 h-4 text-[#F36B32]" />
            Preview
          </button>

          <button
            type="button"
            onClick={() => {
              setSelectedScreenIds([...(playlist.assignedScreenIds || [])]);
              setAssignOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 text-sm font-medium text-[#222222] dark:text-gray-200 hover:border-[#F36B32]"
          >
            <Monitor className="w-4 h-4 text-[#F36B32]" />
            Assign ({assignedCount})
          </button>

          <button
            type="button"
            disabled={isSaving || !isDirty}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-50 transition"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            Save Changes
          </button>
        </div>
      </div>

      {/* Main Editor Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Sequence (Drag-and-Drop) */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold uppercase tracking-wider text-[#222222] dark:text-gray-200">
              Playback Sequence
            </h2>
            <span className="text-xs text-[#777777]">Drag handle to reorder</span>
          </div>

          {draftItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-10 text-center">
              <p className="text-sm font-medium text-[#222222] dark:text-white">
                This playlist is empty
              </p>
              <p className="text-xs text-[#777777] mt-1">
                Click any item in the Media Library panel to add it to this loop.
              </p>
            </div>
          ) : (
            <DndContext
              sensors={sensors}
              collisionDetection={closestCenter}
              onDragEnd={handleDragEnd}
            >
              <SortableContext
                items={draftItems.map((i) => i.mediaAssetId)}
                strategy={verticalListSortingStrategy}
              >
                <div className="space-y-2.5">
                  {draftItems.map((item, idx) => (
                    <SortableItemRow
                      key={item.mediaAssetId}
                      item={item}
                      index={idx}
                      durationText={
                        durationDrafts[item.mediaAssetId] ?? String(item.durationSeconds)
                      }
                      onDurationChange={handleDurationChange}
                      onDurationBlur={handleDurationBlur}
                      onRemove={handleRemoveItem}
                    />
                  ))}
                </div>
              </SortableContext>
            </DndContext>
          )}
        </div>

        {/* Media Library Picker */}
        <div className="lg:col-span-5 rounded-2xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-800 p-4 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-[#222222] dark:text-gray-200">
            Content Library
          </h2>
          <div className="relative">
            <Search className="w-4 h-4 text-[#777777] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={libraryQuery}
              onChange={(e) => setLibraryQuery(e.target.value)}
              placeholder="Search uploaded media..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 bg-white dark:bg-gray-900 text-xs text-[#222222] dark:text-white focus:outline-none focus:border-[#F36B32]"
            />
          </div>

          {isLoadingPicker ? (
            <div className="flex items-center justify-center py-8">
              <FlashAdsLoader variant="inline" message="Loading media library..." />
            </div>
          ) : pickerError ? (
            <div className="text-center py-6 space-y-2">
              <p className="text-xs text-[#DC2626]">{pickerError}</p>
              <button
                type="button"
                onClick={() => setPickerRetryNonce((n) => n + 1)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-[#E5E7EB] text-xs font-semibold text-[#222222] hover:bg-gray-50"
              >
                <RefreshCw className="w-3 h-3" />
                Retry
              </button>
            </div>
          ) : filteredLibrary.length === 0 ? (
            <p className="text-xs text-[#777777] italic text-center py-6">
              {!libraryQuery.trim()
                ? 'No uploaded media yet. Upload images or videos in Content.'
                : 'No media matches your search.'}
            </p>
          ) : (
            <div className="max-h-[460px] overflow-y-auto space-y-2 pr-1">
              {filteredLibrary.map((asset) => {
                const alreadyAdded = draftItems.some(
                  (i) => i.mediaAssetId === asset.id
                );
                return (
                  <div
                    key={asset.id}
                    className="flex items-center gap-3 p-2.5 rounded-xl border border-[#E5E7EB] dark:border-gray-700 hover:border-[#F36B32]/40 transition"
                  >
                    <div className="w-14 h-10 rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-700 shrink-0 flex items-center justify-center">
                      {asset.thumbnailUrl ? (
                        <img
                          src={asset.thumbnailUrl}
                          alt={asset.filename}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.currentTarget as HTMLImageElement).style.display = 'none';
                          }}
                        />
                      ) : asset.type === 'video' ? (
                        <Film className="w-4 h-4 text-[#777777]" />
                      ) : (
                        <ImageIcon className="w-4 h-4 text-[#777777]" />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-[#222222] dark:text-white truncate">
                        {asset.filename}
                      </p>
                      <p className="text-[11px] text-[#777777] uppercase">
                        {asset.type} •{' '}
                        {asset.type === 'video'
                          ? asset.durationSeconds && asset.durationSeconds > 0
                            ? `${formatDurationMMSS(asset.durationSeconds)} (${asset.durationSeconds}s auto)`
                            : 'Auto (full video)'
                          : `${asset.durationSeconds || 10}s`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={alreadyAdded}
                      onClick={() => handleAddMedia(asset)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold shrink-0 transition ${
                        alreadyAdded
                          ? 'bg-[#FFF1E9] text-[#F36B32] opacity-70 cursor-not-allowed'
                          : 'bg-[#F36B32] hover:bg-[#d95a26] text-white'
                      }`}
                    >
                      {alreadyAdded ? (
                        <>
                          <Check className="w-3 h-3" />
                          Added
                        </>
                      ) : (
                        <>
                          <Plus className="w-3 h-3" />
                          Add
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Assign Screens Modal */}
      <Modal
        isOpen={assignOpen}
        onClose={() => !isAssigning && setAssignOpen(false)}
        title={`Assign Screens — ${name}`}
        size="md"
      >
        <div className="space-y-4">
          {screens.length === 0 ? (
            <p className="text-sm text-[#777777] text-center py-4">
              No screens available yet.
            </p>
          ) : (
            <div className="max-h-72 overflow-y-auto border border-[#E5E7EB] dark:border-gray-700 rounded-xl divide-y divide-[#E5E7EB] dark:divide-gray-700">
              {screens.map((scr) => {
                const checked = selectedScreenIds.includes(scr.id);
                return (
                  <button
                    type="button"
                    key={scr.id}
                    onClick={() =>
                      setSelectedScreenIds((prev) =>
                        prev.includes(scr.id)
                          ? prev.filter((x) => x !== scr.id)
                          : [...prev, scr.id]
                      )
                    }
                    className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#FFF1E9]/60 dark:hover:bg-gray-700/50 transition"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#222222] dark:text-white truncate">
                        {scr.name}
                      </p>
                      <p className="text-xs text-[#777777] truncate">
                        {scr.orientation} •{' '}
                        {scr.assignedPlaylistName || 'Unassigned'}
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
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isAssigning}
              onClick={() => setAssignOpen(false)}
              className="px-4 py-2 rounded-xl border border-[#E5E7EB] dark:border-gray-700 text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isAssigning}
              onClick={handleSaveAssignments}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#F36B32] hover:bg-[#d95a26] text-white text-sm font-semibold disabled:opacity-60"
            >
              {isAssigning && <Loader2 className="w-4 h-4 animate-spin" />}
              Save Assignments
            </button>
          </div>
        </div>
      </Modal>

      {/* Playlist Preview Modal */}
      <Modal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`Preview — ${name} (${safePreviewIndex + 1}/${draftItems.length})`}
        size="lg"
      >
        {activePreviewItem ? (
          <div className="space-y-4">
            <div className="relative aspect-video bg-black rounded-xl overflow-hidden flex items-center justify-center">
              {activePreviewItem.url ? (
                activePreviewItem.type === 'video' ? (
                  <video
                    key={activePreviewItem.mediaAssetId}
                    src={activePreviewItem.url}
                    autoPlay
                    muted
                    loop={draftItems.length === 1}
                    onEnded={() => {
                      if (draftItems.length > 1) {
                        setPreviewIndex((prev) => (prev + 1) % draftItems.length);
                      }
                    }}
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <img
                    key={activePreviewItem.mediaAssetId}
                    src={activePreviewItem.url}
                    alt={activePreviewItem.filename}
                    className="w-full h-full object-contain"
                  />
                )
              ) : (
                <div className="text-center text-gray-300 space-y-2 px-6">
                  {activePreviewItem.type === 'video' ? (
                    <Film className="w-10 h-10 mx-auto text-[#F36B32]" />
                  ) : (
                    <ImageIcon className="w-10 h-10 mx-auto text-[#F36B32]" />
                  )}
                  <p className="text-sm font-semibold">{activePreviewItem.filename}</p>
                  <p className="text-xs text-gray-400">
                    Media preview URL unavailable (object storage not configured).
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#777777]">
              <span className="truncate font-medium text-[#222222] dark:text-white">
                {activePreviewItem.filename} (
                {activePreviewItem.durationSeconds && activePreviewItem.durationSeconds > 0
                  ? `${activePreviewItem.durationSeconds}s`
                  : 'full video'}
                )
              </span>
              <button
                type="button"
                onClick={() =>
                  setPreviewIndex((prev) => (prev + 1) % draftItems.length)
                }
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#FFF1E9] text-[#F36B32] font-semibold shrink-0"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        isOpen={confirmLeaveOpen}
        onClose={() => setConfirmLeaveOpen(false)}
        onConfirm={() => navigate('/playlists')}
        title="Discard Unsaved Changes?"
        message="You have unsaved changes in this playlist. Leaving now will discard your edits."
        confirmLabel="Discard & Leave"
        variant="danger"
      />

      <ConfirmDialog
        isOpen={confirmReloadOpen}
        onClose={() => setConfirmReloadOpen(false)}
        onConfirm={reloadFromServer}
        title="Reload Latest Playlist?"
        message="Reloading the latest server version will overwrite your unsaved local edits."
        confirmLabel="Reload Latest"
        variant="primary"
      />
    </div>
  );
};
