import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Settings as SettingsIcon,
  Clock,
  Play,
  Save,
  Plus,
  Trash2,
  GripVertical,
  Search,
  Upload,
  Check,
  CheckCircle2,
  X,
  ChevronUp,
  ChevronDown,
  Monitor,
  Smartphone,
  Sparkles,
  KeyRound,
  ShieldOff,
  Copy,
  ExternalLink,
  AlertTriangle,
  AlertCircle,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Tv,
  Film,
  Image as ImageIcon,
  ListVideo,
  Lock,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { MediaAsset, PlaylistItem, ScreenOrientation } from '../../types';
import { ScreenStatusBadge } from '../../components/ui/ScreenStatusBadge';
import { SCREEN_STATUS_META, VERIFICATION_STATUS_META } from '../../components/ui/screenStatusMeta';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Modal } from '../../components/ui/Modal';
import { FlashAdsLoader } from '../../components/ui/FlashAdsLoader';
import { formatTimeRemaining } from '../../services/screenService';
import { fetchContentList } from '../../services/contentService';
import { extractApiError } from '../../services/api';
import { formatDurationMMSS } from '../../utils/formatDuration';

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
const ACCEPTED_UPLOAD_TYPES =
  'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime';
const ALLOWED_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);
const DELETE_SCREEN_MESSAGE =
  'Are you sure you want to delete this screen? Its device access will be revoked and its screen assignment will be removed. This action cannot be undone.';
const EMPTY_PLAYLIST_ITEMS: PlaylistItem[] = [];

interface ScreenUploadQueueItem {
  key: string;
  fileName: string;
  fileType: 'image' | 'video';
  sizeBytes: number;
  progress: number;
  status: 'queued' | 'uploading' | 'assigning' | 'done' | 'upload_failed' | 'assign_failed';
  error?: string;
  uploadedAsset?: MediaAsset;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isSupportedMediaFile(file: File): boolean {
  if (ALLOWED_MIME_TYPES.has(file.type)) return true;
  if (file.type.startsWith('image/') || file.type.startsWith('video/')) return true;
  return /\.(png|jpe?g|webp|gif|mp4|webm|mov)$/i.test(file.name);
}

function inferMediaType(file: File): 'image' | 'video' {
  if (file.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(file.name)) {
    return 'video';
  }
  return 'image';
}

export const ScreenDetailPage: React.FC = () => {
  const { id = '' } = useParams<{ id: string }>();
  return <ScreenDetailContent key={id} id={id} />;
};

const ScreenDetailContent: React.FC<{ id: string }> = ({ id }) => {
  const navigate = useNavigate();
  const {
    screens,
    playlists,
    isLoadingData,
    getScreenPlaylist,
    saveScreenPlaylist,
    addContentToScreenPlaylist,
    removeContentFromScreenPlaylist,
    uploadMediaFile,
    createPlaylist,
    updateScreen,
    deleteScreen,
    generateVerificationCode,
    revokeScreenDevice,
    showToast
  } = useApp();

  // Find screen
  const screen = screens.find((s) => s.id === id);

  // Active Tab: only 'content' or 'details'
  const [activeTab, setActiveTab] = useState<'content' | 'details'>('content');

  // Playlist items state (null means cleanly synced with persisted backend playlist)
  const [draftItems, setDraftItems] = useState<PlaylistItem[] | null>(null);
  const savedPlaylist = screen ? getScreenPlaylist(screen.id) : undefined;
  const playlistItems = draftItems ?? savedPlaylist?.items ?? EMPTY_PLAYLIST_ITEMS;
  const isSaved = draftItems === null;

  // Content library search & filter (dedicated server picker fetch — not capped at 24 paginated items)
  const [mediaSearch, setMediaSearch] = useState('');
  const [mediaTypeFilter, setMediaTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [pickerAssets, setPickerAssets] = useState<MediaAsset[]>([]);
  const [isLoadingPicker, setIsLoadingPicker] = useState(true);
  const [pickerError, setPickerError] = useState<string | null>(null);

  // Modals
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isHoursModalOpen, setIsHoursModalOpen] = useState(false);
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [previewActiveIndex, setPreviewActiveIndex] = useState(0);
  const [isRevokeDialogOpen, setIsRevokeDialogOpen] = useState(false);
  const [isRegenConfirmOpen, setIsRegenConfirmOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDeletingScreen, setIsDeletingScreen] = useState(false);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'code' | 'id' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Direct screen upload modal state (Upload Content + Upload Playlist)
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [uploadModalTab, setUploadModalTab] = useState<'files' | 'playlist'>('files');
  const [uploadQueue, setUploadQueue] = useState<ScreenUploadQueueItem[]>([]);
  const [isUploadingQueue, setIsUploadingQueue] = useState(false);
  const [isDragOverUpload, setIsDragOverUpload] = useState(false);
  const [pickerRefreshNonce, setPickerRefreshNonce] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  // Upload Playlist tab state (Assign Existing OR Create New Playlist with media upload)
  const [playlistModalMode, setPlaylistModalMode] = useState<'existing' | 'new'>('existing');
  const [playlistSearch, setPlaylistSearch] = useState('');
  const [selectedExistingPlaylistId, setSelectedExistingPlaylistId] = useState('');
  const [isAssigningExistingPlaylist, setIsAssigningExistingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDescription, setNewPlaylistDescription] = useState('');
  const [newPlaylistFiles, setNewPlaylistFiles] = useState<File[]>([]);
  const [playlistUploadQueue, setPlaylistUploadQueue] = useState<ScreenUploadQueueItem[]>([]);
  const [pendingPlaylistAssets, setPendingPlaylistAssets] = useState<MediaAsset[]>([]);
  const [isCreatingPlaylistUpload, setIsCreatingPlaylistUpload] = useState(false);
  const [playlistCreateError, setPlaylistCreateError] = useState<string | null>(null);
  const [isDragOverPlaylistUpload, setIsDragOverPlaylistUpload] = useState(false);
  const playlistFileInputRef = useRef<HTMLInputElement>(null);
  const uploadBatchSeqRef = useRef(0);

  // Settings form state
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editOrientation, setEditOrientation] = useState<ScreenOrientation>('landscape');
  const [editDefaultDuration, setEditDefaultDuration] = useState(10);
  const [editAssignedPlaylistId, setEditAssignedPlaylistId] = useState<string>('');
  const [isSavingPlaylist, setIsSavingPlaylist] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [isSavingHours, setIsSavingHours] = useState(false);

  // Operating Hours form state
  const [hoursStart, setHoursStart] = useState('07:00');
  const [hoursEnd, setHoursEnd] = useState('22:00');
  const [hoursDays, setHoursDays] = useState<string[]>(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);

  const openSettingsModal = () => {
    if (!screen) return;
    setEditName(screen.name);
    setEditDesc(screen.description || '');
    setEditOrientation(screen.orientation);
    setEditDefaultDuration(screen.defaultImageDuration || 10);
    setEditAssignedPlaylistId(screen.assignedPlaylistId || '');
    setIsSettingsModalOpen(true);
  };

  const openHoursModal = () => {
    if (!screen) return;
    setHoursStart(screen.operatingHours?.start || '07:00');
    setHoursEnd(screen.operatingHours?.end || '22:00');
    setHoursDays(screen.operatingHours?.days || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    setIsHoursModalOpen(true);
  };

  // Dedicated media library picker fetch so screen editor sees up to 100 matching items across the full library
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setIsLoadingPicker(true);
      setPickerError(null);
      try {
        const res = await fetchContentList(
          {
            page: 1,
            limit: 100,
            q: mediaSearch.trim() || undefined,
            fileType: mediaTypeFilter,
          },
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
  }, [mediaSearch, mediaTypeFilter, pickerRefreshNonce]);

  useEffect(() => {
    return () => {
      uploadAbortRef.current?.abort();
    };
  }, []);

  // Warn before unloading browser tab when playlist edits are unsaved
  useEffect(() => {
    if (draftItems === null) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [draftItems]);

  // Playlist preview auto loop (videos advance naturally via onEnded)
  useEffect(() => {
    if (!isPreviewModalOpen || playlistItems.length === 0) return;
    const currentItem = playlistItems[previewActiveIndex];
    if (currentItem?.type === 'video') return;
    const duration = (currentItem?.durationSeconds || 5) * 1000;
    const timer = setTimeout(() => {
      setPreviewActiveIndex((prev) => (prev + 1) % playlistItems.length);
    }, duration);
    return () => clearTimeout(timer);
  }, [isPreviewModalOpen, previewActiveIndex, playlistItems]);

  // Countdown tick for active verification code in Screen Details
  useEffect(() => {
    if (activeTab !== 'details' || !screen?.activeVerificationCode) {
      return;
    }
    const interval = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [activeTab, screen?.activeVerificationCode]);

  const handleCopyText = async (value: string, field: 'code' | 'id') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      showToast('success', field === 'code' ? 'Code Copied' : 'Screen ID Copied', value);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      showToast('info', field === 'code' ? 'Verification Code' : 'Screen ID', value);
    }
  };

  const handleGenerateNewCodeClick = async () => {
    if (!screen) return;
    if (screen.status === 'online' || screen.status === 'verified' || screen.status === 'offline') {
      setIsRegenConfirmOpen(true);
      return;
    }
    await generateVerificationCode(screen.id);
  };

  if (isLoadingData && !screen) {
    return (
      <FlashAdsLoader variant="section" message="Loading screen details..." className="my-6" />
    );
  }

  if (!screen) {
    return (
      <div className="text-center py-20">
        <h2 className="text-base font-semibold text-gray-900">Screen not found</h2>
        <p className="text-xs text-gray-500 mt-1 mb-4">The screen may have been deleted.</p>
        <button
          onClick={() => navigate('/screens')}
          className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Screens
        </button>
      </div>
    );
  }

  // Server-filtered media picker list
  const filteredLibrary = pickerAssets;

  // Adding media to playlist
  const handleAddMedia = (asset: MediaAsset) => {
    if (playlistItems.some((item) => item.mediaAssetId === asset.id)) {
      showToast('info', 'Already in Playlist', `"${asset.filename}" is already assigned to this playlist.`);
      return;
    }
    const newItem: PlaylistItem = {
      id: `pli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mediaAssetId: asset.id,
      filename: asset.filename,
      type: asset.type,
      url: asset.url,
      thumbnailUrl: asset.thumbnailUrl,
      orientation: asset.orientation,
      durationSeconds:
        asset.type === 'video'
          ? asset.durationSeconds && asset.durationSeconds > 0
            ? asset.durationSeconds
            : null
          : screen.defaultImageDuration || 10,
      durationExact: asset.durationExact ?? null,
      durationDetected: asset.durationDetected,
      order: playlistItems.length + 1,
    };
    setDraftItems([...playlistItems, newItem]);
  };

  const handleRemovePlaylistItem = async (item: PlaylistItem) => {
    if (draftItems !== null) {
      setDraftItems(draftItems.filter((i) => i.id !== item.id));
      return;
    }
    if (removingItemId) return;
    setRemovingItemId(item.id);
    try {
      await removeContentFromScreenPlaylist(screen.id, item.mediaAssetId);
    } catch {
      // toast shown by AppContext
    } finally {
      setRemovingItemId(null);
    }
  };

  const openUploadModal = (tab: 'files' | 'playlist' = 'files') => {
    setUploadModalTab(tab);
    if (!isUploadingQueue && !isCreatingPlaylistUpload) {
      setUploadQueue([]);
      setPlaylistUploadQueue([]);
      setPendingPlaylistAssets([]);
      setPlaylistCreateError(null);
      setNewPlaylistFiles([]);
      setNewPlaylistName('');
      setNewPlaylistDescription('');
      setPlaylistSearch('');
      setSelectedExistingPlaylistId(screen?.assignedPlaylistId || '');
      setPlaylistModalMode(playlists.length > 0 ? 'existing' : 'new');
    }
    setIsDragOverUpload(false);
    setIsDragOverPlaylistUpload(false);
    setIsUploadModalOpen(true);
  };

  const closeUploadModal = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
    setIsUploadingQueue(false);
    setIsCreatingPlaylistUpload(false);
    setIsDragOverUpload(false);
    setIsDragOverPlaylistUpload(false);
    setIsUploadModalOpen(false);
  };

  const handleAssignExistingPlaylist = async () => {
    if (!screen || !selectedExistingPlaylistId || isAssigningExistingPlaylist) return;
    setIsAssigningExistingPlaylist(true);
    setPlaylistCreateError(null);
    try {
      await updateScreen(screen.id, { assignedPlaylist: selectedExistingPlaylistId });
      setDraftItems(null);
      setIsUploadModalOpen(false);
    } catch (err) {
      setPlaylistCreateError(
        err instanceof Error ? err.message : 'Failed to assign playlist to this screen.'
      );
    } finally {
      setIsAssigningExistingPlaylist(false);
    }
  };

  const stagePlaylistFiles = (fileList: FileList | File[] | null) => {
    if (!fileList || isCreatingPlaylistUpload) return;
    const incoming = Array.from(fileList);
    if (playlistFileInputRef.current) {
      playlistFileInputRef.current.value = '';
    }
    if (incoming.length === 0) return;

    const accepted: File[] = [];
    let rejectedMsg: string | null = null;
    for (const file of incoming) {
      if (!isSupportedMediaFile(file)) {
        rejectedMsg = `"${file.name}" has an unsupported format. Use PNG, JPG, WebP, GIF, MP4, WebM, or MOV.`;
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        rejectedMsg = `"${file.name}" exceeds the 100 MB maximum upload size.`;
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length > 0) {
      setNewPlaylistFiles((prev) => [...prev, ...accepted]);
    }
    setPlaylistCreateError(rejectedMsg);
  };

  const finalizeCreatePlaylistFromAssets = async (
    trimmedName: string,
    assets: MediaAsset[]
  ) => {
    if (!screen) return;
    const itemsPayload = assets.map((asset, idx) => ({
      contentId: asset.id,
      order: idx + 1,
      duration:
        asset.type === 'video'
          ? asset.durationSeconds && asset.durationSeconds > 0
            ? asset.durationSeconds
            : null
          : screen.defaultImageDuration || 10,
    }));

    await createPlaylist({
      name: trimmedName,
      description: newPlaylistDescription.trim(),
      assignedScreens: [screen.id],
      items: itemsPayload,
    });
    setDraftItems(null);
    setPendingPlaylistAssets([]);
    setNewPlaylistFiles([]);
    setNewPlaylistName('');
    setNewPlaylistDescription('');
    setPlaylistUploadQueue([]);
    setPlaylistCreateError(null);
    setIsUploadModalOpen(false);
  };

  const handleCreateAndUploadPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!screen || isCreatingPlaylistUpload) return;
    const trimmedName = newPlaylistName.trim();
    if (!trimmedName) {
      setPlaylistCreateError('Please enter a playlist name.');
      return;
    }
    if (pendingPlaylistAssets.length === 0 && newPlaylistFiles.length === 0) {
      setPlaylistCreateError('Add at least one image or video file for this playlist.');
      return;
    }

    setPlaylistCreateError(null);
    setIsCreatingPlaylistUpload(true);

    // Retry path: if media already uploaded to R2, NEVER re-upload duplicate files
    if (pendingPlaylistAssets.length > 0 && newPlaylistFiles.length === 0) {
      try {
        await finalizeCreatePlaylistFromAssets(trimmedName, pendingPlaylistAssets);
      } catch (err) {
        setPlaylistCreateError(
          err instanceof Error
            ? err.message
            : 'Uploaded media is saved in Content Library, but creating the playlist failed. Click Retry.'
        );
      } finally {
        setIsCreatingPlaylistUpload(false);
      }
      return;
    }

    const batchId = `b${++uploadBatchSeqRef.current}`;
    const rows: ScreenUploadQueueItem[] = newPlaylistFiles.map((file, idx) => ({
      key: `pl-${batchId}-${idx}-${file.name}`,
      fileName: file.name,
      fileType: inferMediaType(file),
      sizeBytes: file.size,
      progress: 0,
      status: 'queued',
    }));
    setPlaylistUploadQueue(rows);

    const collectedAssets: MediaAsset[] = [...pendingPlaylistAssets];
    let failedCount = 0;
    let wasAborted = false;

    try {
      for (let i = 0; i < newPlaylistFiles.length; i += 1) {
        const file = newPlaylistFiles[i];
        const rowKey = rows[i].key;
        const fileType = rows[i].fileType;
        const controller = new AbortController();
        uploadAbortRef.current = controller;

        setPlaylistUploadQueue((prev) =>
          prev.map((row) =>
            row.key === rowKey ? { ...row, status: 'uploading', progress: 0, error: undefined } : row
          )
        );

        try {
          const defaultDuration =
            fileType === 'video' ? undefined : screen.defaultImageDuration || 10;
          const uploadedAsset = await uploadMediaFile(
            file,
            {
              orientation: screen.orientation,
              ...(defaultDuration !== undefined ? { duration: defaultDuration } : {}),
            },
            (percent) => {
              setPlaylistUploadQueue((prev) =>
                prev.map((row) => (row.key === rowKey ? { ...row, progress: percent } : row))
              );
            },
            controller.signal
          );
          collectedAssets.push(uploadedAsset);
          setPickerRefreshNonce((n) => n + 1);
          setPlaylistUploadQueue((prev) =>
            prev.map((row) =>
              row.key === rowKey
                ? { ...row, status: 'done', progress: 100, uploadedAsset }
                : row
            )
          );
        } catch (err) {
          if (controller.signal.aborted) {
            wasAborted = true;
            setPlaylistUploadQueue((prev) =>
              prev.map((row) =>
                row.key === rowKey
                  ? { ...row, status: 'upload_failed', error: 'Upload cancelled.' }
                  : row
              )
            );
            break;
          }
          failedCount += 1;
          const message = err instanceof Error ? err.message : 'Upload failed.';
          setPlaylistUploadQueue((prev) =>
            prev.map((row) =>
              row.key === rowKey ? { ...row, status: 'upload_failed', error: message } : row
            )
          );
        }
      }

      if (wasAborted) {
        if (collectedAssets.length > 0) {
          setPendingPlaylistAssets(collectedAssets);
          setNewPlaylistFiles([]);
        }
        return;
      }

      if (collectedAssets.length === 0) {
        setPlaylistCreateError('All uploads failed. Please check the files and try again.');
        return;
      }

      // Persist uploaded assets before creating the playlist so a create failure can retry without re-uploading
      setPendingPlaylistAssets(collectedAssets);
      setNewPlaylistFiles([]);

      try {
        await finalizeCreatePlaylistFromAssets(trimmedName, collectedAssets);
        if (failedCount > 0) {
          showToast(
            'warning',
            'Playlist Created With Partial Uploads',
            `${failedCount} file${failedCount === 1 ? '' : 's'} failed to upload and were skipped.`
          );
        }
      } catch (err) {
        setPlaylistCreateError(
          err instanceof Error
            ? err.message
            : 'Files uploaded to Content Library, but creating the playlist failed. Click Retry Playlist Creation.'
        );
      }
    } finally {
      uploadAbortRef.current = null;
      setIsCreatingPlaylistUpload(false);
    }
  };

  const assignUploadedAssetToScreen = async (asset: MediaAsset, durationSeconds?: number) => {
    const updatedPlaylist = await addContentToScreenPlaylist(
      screen.id,
      asset,
      asset.type === 'video' ? undefined : durationSeconds
    );
    // Preserve unsaved local playlist edits if the user had a draft open
    setDraftItems((prev) => {
      if (prev === null) return null;
      if (prev.some((item) => item.mediaAssetId === asset.id)) return prev;
      const persisted = updatedPlaylist.items.find((item) => item.mediaAssetId === asset.id);
      const nextItem: PlaylistItem = persisted || {
        id: `pli-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mediaAssetId: asset.id,
        filename: asset.filename,
        type: asset.type,
        url: asset.url,
        thumbnailUrl: asset.thumbnailUrl,
        orientation: asset.orientation,
        durationSeconds:
          asset.type === 'video'
            ? asset.durationSeconds && asset.durationSeconds > 0
              ? asset.durationSeconds
              : null
            : durationSeconds ?? (screen.defaultImageDuration || 10),
        durationExact: asset.durationExact ?? null,
        durationDetected: asset.durationDetected,
        order: prev.length + 1,
      };
      return [...prev, nextItem];
    });
  };

  const handleRetryAssignment = async (queueKey: string) => {
    const target = uploadQueue.find((row) => row.key === queueKey);
    if (!target?.uploadedAsset) return;
    setUploadQueue((prev) =>
      prev.map((row) =>
        row.key === queueKey ? { ...row, status: 'assigning', error: undefined } : row
      )
    );
    try {
      await assignUploadedAssetToScreen(target.uploadedAsset);
      setUploadQueue((prev) =>
        prev.map((row) =>
          row.key === queueKey ? { ...row, status: 'done', progress: 100, error: undefined } : row
        )
      );
      showToast(
        'success',
        'Added to Screen',
        `"${target.uploadedAsset.filename}" is now assigned to "${screen.name}".`
      );
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to assign uploaded media to this screen.';
      setUploadQueue((prev) =>
        prev.map((row) =>
          row.key === queueKey ? { ...row, status: 'assign_failed', error: message } : row
        )
      );
    }
  };

  const handleUploadFiles = async (fileList: FileList | File[] | null) => {
    if (!fileList || isUploadingQueue) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const batchId = `b${++uploadBatchSeqRef.current}`;
    const validPairs: Array<{ key: string; file: File; fileType: 'image' | 'video' }> = [];
    const entries: ScreenUploadQueueItem[] = files.map((file, idx) => {
      const key = `${batchId}-${idx}-${file.name}`;
      const fileType = inferMediaType(file);
      if (!isSupportedMediaFile(file)) {
        return {
          key,
          fileName: file.name,
          fileType,
          sizeBytes: file.size,
          progress: 0,
          status: 'upload_failed',
          error: 'Unsupported format. Upload PNG, JPG, WebP, GIF, MP4, WebM, or MOV.',
        };
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        return {
          key,
          fileName: file.name,
          fileType,
          sizeBytes: file.size,
          progress: 0,
          status: 'upload_failed',
          error: 'File exceeds the 100 MB maximum upload size.',
        };
      }
      validPairs.push({ key, file, fileType });
      return {
        key,
        fileName: file.name,
        fileType,
        sizeBytes: file.size,
        progress: 0,
        status: 'queued',
      };
    });

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }

    setUploadQueue((prev) => [...prev, ...entries]);
    if (validPairs.length === 0) return;

    setIsUploadingQueue(true);
    let assignedCount = 0;
    let assignFailCount = 0;
    let wasAborted = false;

    try {
      for (const { key, file, fileType } of validPairs) {
        const controller = new AbortController();
        uploadAbortRef.current = controller;

        setUploadQueue((prev) =>
          prev.map((row) =>
            row.key === key ? { ...row, status: 'uploading', progress: 0, error: undefined } : row
          )
        );

        let uploadedAsset: MediaAsset;
        const defaultDuration =
          fileType === 'video' ? undefined : screen.defaultImageDuration || 10;

        try {
          uploadedAsset = await uploadMediaFile(
            file,
            {
              orientation: screen.orientation,
              ...(defaultDuration !== undefined ? { duration: defaultDuration } : {}),
            },
            (percent) => {
              setUploadQueue((prev) =>
                prev.map((row) => (row.key === key ? { ...row, progress: percent } : row))
              );
            },
            controller.signal
          );
        } catch (err) {
          if (controller.signal.aborted) {
            wasAborted = true;
            setUploadQueue((prev) =>
              prev.map((row) =>
                row.key === key
                  ? { ...row, status: 'upload_failed', error: 'Upload cancelled.' }
                  : row
              )
            );
            break;
          }
          const message = err instanceof Error ? err.message : 'Failed to upload file.';
          setUploadQueue((prev) =>
            prev.map((row) =>
              row.key === key ? { ...row, status: 'upload_failed', error: message } : row
            )
          );
          continue;
        }

        // Refresh right-hand Content Library picker immediately without page reload
        setPickerRefreshNonce((n) => n + 1);

        // Save uploadedAsset reference immediately so retry NEVER re-uploads to R2
        setUploadQueue((prev) =>
          prev.map((row) =>
            row.key === key
              ? { ...row, status: 'assigning', progress: 100, uploadedAsset }
              : row
          )
        );

        try {
          await assignUploadedAssetToScreen(
            uploadedAsset,
            uploadedAsset.type === 'video' ? undefined : defaultDuration
          );
          assignedCount += 1;
          setUploadQueue((prev) =>
            prev.map((row) =>
              row.key === key ? { ...row, status: 'done', progress: 100, error: undefined } : row
            )
          );
        } catch (err) {
          assignFailCount += 1;
          const message =
            err instanceof Error
              ? err.message
              : 'Uploaded to Content Library, but adding to this screen failed. Click Retry Assignment.';
          setUploadQueue((prev) =>
            prev.map((row) =>
              row.key === key
                ? { ...row, status: 'assign_failed', progress: 100, uploadedAsset, error: message }
                : row
            )
          );
        }
      }
    } finally {
      uploadAbortRef.current = null;
      setIsUploadingQueue(false);
    }

    if (!wasAborted && assignedCount > 0 && assignFailCount === 0) {
      showToast(
        'success',
        'Added to Screen',
        `${assignedCount} file${assignedCount === 1 ? '' : 's'} uploaded to Content Library and added to "${screen.name}".`
      );
    }
  };

  const handleConfirmDeleteScreen = async () => {
    if (isDeletingScreen) return;
    setIsDeletingScreen(true);
    try {
      await deleteScreen(screen.id);
      setIsDeleteModalOpen(false);
      navigate('/screens');
    } catch {
      // toast shown by AppContext
    } finally {
      setIsDeletingScreen(false);
    }
  };

  const handleUpdateDuration = (itemId: string, duration: number) => {
    setDraftItems(
      playlistItems.map((item) =>
        item.id === itemId && item.type !== 'video'
          ? { ...item, durationSeconds: Math.max(1, duration) }
          : item
      )
    );
  };

  const handleMoveItem = (index: number, direction: 'up' | 'down') => {
    const newItems = [...playlistItems];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newItems.length) return;
    const temp = newItems[index];
    newItems[index] = newItems[targetIndex];
    newItems[targetIndex] = temp;
    setDraftItems(newItems);
  };

  const handleSavePlaylist = async () => {
    if (isSavingPlaylist) return;
    setIsSavingPlaylist(true);
    try {
      await saveScreenPlaylist(screen.id, playlistItems);
      setDraftItems(null);
    } catch {
      // toast shown by AppContext
    } finally {
      setIsSavingPlaylist(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingSettings) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      showToast('error', 'Validation Error', 'Screen name cannot be empty.');
      return;
    }
    setIsSavingSettings(true);
    try {
      await updateScreen(screen.id, {
        name: trimmed,
        description: editDesc.trim(),
        orientation: editOrientation,
        defaultImageDuration: Math.min(300, Math.max(1, Number(editDefaultDuration) || 10)),
        assignedPlaylist: editAssignedPlaylistId || null,
      });
      setIsSettingsModalOpen(false);
    } catch {
      // toast shown by AppContext
    } finally {
      setIsSavingSettings(false);
    }
  };

  const handleSaveHours = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingHours) return;
    if (hoursDays.length === 0) {
      showToast('error', 'Validation Error', 'Select at least one active operating day.');
      return;
    }
    setIsSavingHours(true);
    try {
      await updateScreen(screen.id, {
        operatingHours: {
          start: hoursStart,
          end: hoursEnd,
          days: hoursDays,
        },
      });
      setIsHoursModalOpen(false);
    } catch {
      // toast shown by AppContext
    } finally {
      setIsSavingHours(false);
    }
  };

  const totalDuration = playlistItems.reduce((acc, item) => acc + (item.durationSeconds || 0), 0);

  // Drag and drop support
  const handleDragStart = (e: React.DragEvent, asset: MediaAsset) => {
    e.dataTransfer.setData('text/plain', JSON.stringify(asset));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    try {
      const data = e.dataTransfer.getData('text/plain');
      if (data) {
        const asset = JSON.parse(data) as MediaAsset;
        handleAddMedia(asset);
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Back button */}
      <div>
        <Link
          to="/screens"
          className="inline-flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-900 font-medium transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Screens</span>
        </Link>
      </div>

      {/* Top Screen Header Banner (AbleSign Style) */}
      <div className="bg-white border border-gray-200 rounded-lg p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 sm:gap-4 min-w-0">
          {/* Screen Thumbnail */}
          <div className="relative w-20 h-14 sm:w-24 sm:h-16 rounded-md bg-slate-900 overflow-hidden border border-gray-200 shrink-0 flex items-center justify-center">
            {screen.thumbnail ? (
              <img
                src={screen.thumbnail}
                alt={screen.name}
                className={`w-full h-full object-cover ${screen.status === 'revoked' ? 'grayscale opacity-75' : ''}`}
              />
            ) : (
              <Tv className="w-6 h-6 text-slate-400" />
            )}
            <span
              className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full ring-2 ring-white ${SCREEN_STATUS_META[screen.status]?.dotClass.replace(' animate-pulse', '') || 'bg-gray-400'
                }`}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base sm:text-lg font-bold text-gray-900 tracking-tight break-words">{screen.name}</h1>
              <ScreenStatusBadge status={screen.status} />
            </div>

            <p className="text-xs text-gray-500 mt-0.5 break-words">{screen.description || 'Digital signage display'}</p>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-400 mt-2">
              <span>Last seen: <strong className="text-gray-600 font-medium">{screen.lastSeen}</strong></span>
              <span className="hidden sm:inline">•</span>
              <span className="flex items-center gap-1">
                {screen.orientation === 'portrait' ? (
                  <>
                    <Smartphone className="w-3 h-3 text-gray-500" />
                    <span className="text-gray-600 font-medium">Portrait (9:16)</span>
                  </>
                ) : (
                  <>
                    <Monitor className="w-3 h-3 text-gray-500" />
                    <span className="text-gray-600 font-medium">Landscape (16:9)</span>
                  </>
                )}
              </span>
              <span className="hidden sm:inline">•</span>
              <span>Playlist: <strong className="text-gray-700 font-medium">{playlistItems.length} items ({totalDuration}s)</strong></span>
            </div>
          </div>
        </div>

        {/* Header Actions: Upload Content, Upload Playlist, Hours, Settings, Delete */}
        <div className="flex flex-wrap items-center gap-2 pt-2 md:pt-0 border-t md:border-t-0 border-gray-100">
          <button
            type="button"
            onClick={() => openUploadModal('files')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-md shadow-xs transition-colors"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Upload Content</span>
          </button>

          <button
            type="button"
            onClick={() => openUploadModal('playlist')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F36B32] bg-[#FFF1E9] border border-[#F36B32]/40 hover:bg-orange-100 rounded-md transition-colors"
          >
            <ListVideo className="w-3.5 h-3.5" />
            <span>Upload Playlist</span>
          </button>

          <button
            type="button"
            onClick={openHoursModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-md transition-colors"
          >
            <Clock className="w-3.5 h-3.5 text-gray-500" />
            <span>Operating Hours</span>
          </button>

          <button
            type="button"
            onClick={openSettingsModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-md transition-colors"
          >
            <SettingsIcon className="w-3.5 h-3.5 text-gray-500" />
            <span>Settings</span>
          </button>

          <button
            type="button"
            onClick={() => setIsDeleteModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#DC2626] bg-white border border-rose-200 hover:bg-rose-50 rounded-md transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Screen</span>
          </button>
        </div>
      </div>

      {/* AbleSign Tabs: Content & Screen Details (NO WEBSITES TAB) */}
      <div className="border-b border-gray-200">
        <nav className="flex space-x-6">
          <button
            onClick={() => setActiveTab('content')}
            className={`py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === 'content'
                ? 'text-[#F36B32] border-[#F36B32] font-semibold'
                : 'text-[#777777] hover:text-[#222222] border-transparent'
              }`}
          >
            Content
          </button>
          <button
            onClick={() => setActiveTab('details')}
            className={`py-2 text-sm font-medium border-b-2 transition-colors ${activeTab === 'details'
                ? 'text-[#F36B32] border-[#F36B32] font-semibold'
                : 'text-[#777777] hover:text-[#222222] border-transparent'
              }`}
          >
            Screen Details
          </button>
        </nav>
      </div>

      {/* TAB 1: CONTENT (Two-Column Layout) */}
      {activeTab === 'content' && (
        <div className="space-y-4">
          {(screen.status === 'pending_verification' || screen.status === 'revoked') && (
            <div
              className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg border text-xs ${screen.status === 'revoked'
                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  {screen.status === 'revoked'
                    ? 'This device has been revoked. Advertisement playback is blocked until a new pairing code is generated and verified.'
                    : 'Screen is Pending Verification. The player cannot access this playlist until paired with its 6-digit verification code.'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className="font-semibold underline shrink-0 text-left sm:text-right"
              >
                Open Pairing Details →
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Side: Screen Content (7 Cols) */}
            <div className="lg:col-span-7 bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-5 flex flex-col min-h-0 lg:min-h-[500px]">
              {/* Screen Content Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 mb-3 border-b border-gray-100">
                <div>
                  <h2 className="text-sm font-bold text-[#222222]">Screen Content</h2>
                  <p className="text-xs text-[#777777]">
                    {playlistItems.length} {playlistItems.length === 1 ? 'item' : 'items'} • Loop cycle: {totalDuration}s
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openUploadModal('files')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F36B32] bg-[#FFF1E9] border border-[#F36B32]/30 hover:bg-orange-100 rounded-md transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Upload Content</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => openUploadModal('playlist')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#222222] bg-white border border-[#E5E7EB] hover:border-[#F36B32]/50 hover:bg-[#FFF1E9]/60 rounded-md transition-colors"
                  >
                    <ListVideo className="w-3.5 h-3.5 text-[#F36B32]" />
                    <span>Upload Playlist</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (screen.status === 'pending_verification' || screen.status === 'revoked') {
                        showToast(
                          'warning',
                          'Playback Blocked',
                          screen.status === 'revoked'
                            ? 'Revoked screens cannot play advertisements.'
                            : 'Unauthenticated screens must be verified before playing ads.'
                        );
                        return;
                      }
                      setPreviewActiveIndex(0);
                      setIsPreviewModalOpen(true);
                    }}
                    disabled={
                      playlistItems.length === 0 ||
                      screen.status === 'pending_verification' ||
                      screen.status === 'revoked'
                    }
                    title={
                      screen.status === 'pending_verification' || screen.status === 'revoked'
                        ? 'Verify screen pairing before previewing playback'
                        : 'Preview playlist'
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#222222] bg-white border border-[#E5E7EB] hover:bg-gray-50 rounded-md transition-colors disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5 text-[#F36B32] fill-current" />
                    <span>Preview</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSavePlaylist}
                    disabled={isSavingPlaylist}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md shadow-xs transition-colors disabled:opacity-60 ${!isSaved
                        ? 'bg-[#F36B32] hover:bg-[#d95a26] text-white'
                        : 'bg-gray-100 text-[#222222] hover:bg-gray-200'
                      }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingPlaylist ? 'Saving...' : isSaved ? 'Saved' : 'Save Changes'}</span>
                  </button>
                </div>
              </div>

              {/* Playlist Drop / Items Area */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={handleDrop}
                className={`flex-1 rounded-md p-2 transition-colors ${playlistItems.length === 0
                    ? 'border-2 border-dashed border-[#E5E7EB] flex flex-col items-center justify-center text-center p-8 bg-gray-50/50'
                    : 'space-y-2'
                  }`}
              >
                {playlistItems.length === 0 ? (
                  <div>
                    <div className="w-10 h-10 rounded-full bg-[#FFF1E9] text-[#F36B32] flex items-center justify-center mx-auto mb-2">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <h4 className="text-xs font-semibold text-[#222222]">No content on this screen yet</h4>
                    <p className="text-xs text-[#777777] max-w-xs mt-1 mb-3">
                      Upload new media directly to this screen, or click "+" on any item in the Content Library.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openUploadModal('files')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-md transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Upload Content</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openUploadModal('playlist')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F36B32] bg-[#FFF1E9] border border-[#F36B32]/40 hover:bg-orange-100 rounded-md transition-colors"
                      >
                        <ListVideo className="w-3.5 h-3.5" />
                        <span>Upload Playlist</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  playlistItems.map((item, index) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 p-2.5 bg-white border border-[#E5E7EB] hover:border-gray-300 rounded-md shadow-2xs group transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* Reorder index / Grip */}
                        <div className="flex items-center gap-1 text-gray-400 shrink-0">
                          <span className="text-xs font-mono font-medium text-[#777777] w-4 text-center">
                            {index + 1}
                          </span>
                          <GripVertical className="w-3.5 h-3.5 text-gray-300" />
                        </div>

                        {/* Item Thumbnail */}
                        <div className="relative w-12 h-9 rounded bg-slate-900 overflow-hidden shrink-0 border border-[#E5E7EB] flex items-center justify-center">
                          {item.type === 'video' ? (
                            <Film className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-slate-400" />
                          )}
                          {item.thumbnailUrl && (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.filename}
                              className="absolute inset-0 w-full h-full object-cover"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          )}
                        </div>

                        {/* Filename and details */}
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#222222] truncate max-w-[180px] sm:max-w-xs">
                            {item.filename}
                          </p>
                          <span className="text-[10px] uppercase font-semibold text-[#777777]">
                            {item.type} •{' '}
                            {item.durationSeconds && item.durationSeconds > 0
                              ? `${item.durationSeconds}s`
                              : 'Auto'}
                          </span>
                        </div>
                      </div>

                      {/* Controls: Duration, Up/Down, Remove from screen */}
                      <div className="flex items-center gap-2 shrink-0 ml-auto">
                        {/* Duration Input (read-only for videos) */}
                        {item.type === 'video' ? (
                          <div
                            className="flex items-center gap-1 text-xs text-[#777777]"
                            title="Video duration is detected automatically and cannot be edited."
                          >
                            <Lock className="w-3 h-3 text-[#F36B32]" aria-hidden="true" />
                            <input
                              type="text"
                              readOnly
                              disabled
                              aria-readonly="true"
                              aria-label={`Duration for video ${item.filename} (read-only)`}
                              value={
                                item.durationSeconds && item.durationSeconds > 0
                                  ? formatDurationMMSS(item.durationSeconds)
                                  : 'Auto'
                              }
                              className="w-14 text-center py-1 text-xs font-semibold border border-[#E5E7EB] bg-gray-100 text-[#222222] rounded cursor-not-allowed"
                            />
                            <span className="text-[11px] text-[#777777]">
                              {item.durationSeconds && item.durationSeconds > 0 ? 'sec' : ''}
                            </span>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1 text-xs text-[#777777]">
                            <input
                              type="number"
                              min={1}
                              max={3600}
                              aria-label={`Duration for ${item.filename}`}
                              value={item.durationSeconds ?? 10}
                              onChange={(e) => handleUpdateDuration(item.id, parseInt(e.target.value) || 5)}
                              className="w-12 text-center py-1 text-xs border border-[#E5E7EB] rounded focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32] focus:outline-none"
                            />
                            <span className="text-[11px] text-[#777777]">sec</span>
                          </div>
                        )}

                        {/* Up/Down buttons */}
                        <div className="flex flex-col">
                          <button
                            type="button"
                            onClick={() => handleMoveItem(index, 'up')}
                            disabled={index === 0}
                            className="text-gray-400 hover:text-[#222222] disabled:opacity-20 p-0.5"
                            title="Move up"
                          >
                            <ChevronUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleMoveItem(index, 'down')}
                            disabled={index === playlistItems.length - 1}
                            className="text-gray-400 hover:text-[#222222] disabled:opacity-20 p-0.5"
                            title="Move down"
                          >
                            <ChevronDown className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* Remove from screen (keeps file in Content Library) */}
                        <button
                          type="button"
                          disabled={removingItemId === item.id}
                          onClick={() => void handleRemovePlaylistItem(item)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#777777] hover:text-[#DC2626] rounded hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors disabled:opacity-50"
                          title="Remove from screen (keeps file in Content Library)"
                          aria-label={`Remove ${item.filename} from screen`}
                        >
                          {removingItemId === item.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
                          <span className="hidden sm:inline">Remove from screen</span>
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Right Side: Content Library (5 Cols) */}
            <div className="lg:col-span-5 bg-white border border-[#E5E7EB] rounded-lg p-3.5 sm:p-5 flex flex-col min-h-0 lg:min-h-[500px]">
              {/* Heading */}
              <div className="flex items-center justify-between pb-3 mb-3 border-b border-gray-100">
                <div>
                  <h2 className="text-sm font-bold text-[#222222]">Content Library</h2>
                  <p className="text-xs text-[#777777]">Click or drag media into this screen</p>
                </div>
                <Link
                  to="/content"
                  className="text-xs text-[#F36B32] hover:underline inline-flex items-center gap-1 font-medium"
                >
                  <ExternalLink className="w-3 h-3" /> Open Library
                </Link>
              </div>

              {/* Filter and Search controls */}
              <div className="space-y-2 mb-3">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    placeholder="Search media..."
                    value={mediaSearch}
                    onChange={(e) => setMediaSearch(e.target.value)}
                    className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-gray-50 border border-[#E5E7EB] rounded focus:outline-none focus:bg-white focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32]"
                  />
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setMediaTypeFilter('all')}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${mediaTypeFilter === 'all'
                        ? 'bg-[#F36B32] text-white font-semibold'
                        : 'bg-gray-100 text-[#777777] hover:bg-gray-200'
                      }`}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaTypeFilter('image')}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${mediaTypeFilter === 'image'
                        ? 'bg-[#F36B32] text-white font-semibold'
                        : 'bg-gray-100 text-[#777777] hover:bg-gray-200'
                      }`}
                  >
                    Images
                  </button>
                  <button
                    type="button"
                    onClick={() => setMediaTypeFilter('video')}
                    className={`px-2.5 py-1 rounded text-xs transition-colors ${mediaTypeFilter === 'video'
                        ? 'bg-[#F36B32] text-white font-semibold'
                        : 'bg-gray-100 text-[#777777] hover:bg-gray-200'
                      }`}
                  >
                    Videos
                  </button>
                </div>
              </div>

              {/* Vertical media list */}
              <div className="flex-1 overflow-y-auto space-y-2 max-h-[460px] pr-1">
                {isLoadingPicker ? (
                  <div className="flex items-center justify-center py-10">
                    <FlashAdsLoader variant="inline" message="Loading media library..." />
                  </div>
                ) : pickerError ? (
                  <div className="text-center py-10 space-y-2">
                    <p className="text-xs text-[#DC2626]">{pickerError}</p>
                    <button
                      type="button"
                      onClick={() => setPickerRefreshNonce((n) => n + 1)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-md border border-[#E5E7EB] text-xs font-semibold text-[#222222] hover:bg-gray-50"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Retry
                    </button>
                  </div>
                ) : filteredLibrary.length === 0 ? (
                  <div className="text-center py-10 text-xs text-[#777777]">
                    No matching media found
                  </div>
                ) : (
                  filteredLibrary.map((asset) => (
                    <div
                      key={asset.id}
                      draggable
                      onDragStart={(e) => handleDragStart(e, asset)}
                      onClick={() => handleAddMedia(asset)}
                      className="flex items-center justify-between p-2 rounded-md border border-gray-100 hover:border-[#F36B32]/40 hover:bg-[#FFF1E9]/60 cursor-pointer transition-all group"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="relative w-12 h-9 rounded bg-slate-900 overflow-hidden shrink-0 border border-[#E5E7EB] flex items-center justify-center">
                          {asset.type === 'video' ? (
                            <Film className="w-4 h-4 text-slate-400" />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-slate-400" />
                          )}
                          {asset.thumbnailUrl && (
                            <img
                              src={asset.thumbnailUrl}
                              alt={asset.filename}
                              className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform"
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-[#222222] truncate">
                            {asset.filename}
                          </p>
                          <p className="text-[10px] text-[#777777]">
                            {asset.type.toUpperCase()} • {asset.uploadDate}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleAddMedia(asset);
                        }}
                        className="p-1 rounded text-[#F36B32] hover:bg-[#FFF1E9] transition-colors"
                        title="Add to screen"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: SCREEN DETAILS (NO WEBSITES TAB) */}
      {activeTab === 'details' && (
        <div className="space-y-6 max-w-4xl">
          {/* Pairing Details Section */}
          <div className="bg-white border border-gray-200 rounded-lg p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100 mb-5">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <h2 className="text-base font-bold text-gray-900">Pairing Details</h2>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Device verification state, pairing history, and access controls
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleGenerateNewCodeClick}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-600 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md transition-colors"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Generate New Code</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsRevokeDialogOpen(true)}
                  disabled={screen.status === 'revoked'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-600 bg-white hover:bg-rose-50 border border-rose-200 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  <span>Revoke Device</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-y-4 gap-x-6 text-xs">
              <div>
                <span className="block text-gray-400 font-medium">Screen Name</span>
                <span className="text-sm font-semibold text-gray-900">{screen.name}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Screen ID</span>
                <div className="flex items-center gap-1.5 mt-0.5 min-w-0">
                  <span className="font-mono text-gray-800 bg-gray-50 px-2 py-0.5 rounded border border-gray-200 break-all">
                    {screen.id}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(screen.id, 'id')}
                    className="p-1 text-gray-400 hover:text-gray-700 rounded hover:bg-gray-100"
                    title="Copy Screen ID"
                  >
                    {copiedField === 'id' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Verification Status</span>
                <div className="mt-1">
                  {(() => {
                    const vMeta = VERIFICATION_STATUS_META[screen.verificationStatus];
                    return (
                      <span
                        className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full ${vMeta.badgeClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${vMeta.dotClass}`} />
                        <span>{vMeta.label}</span>
                      </span>
                    );
                  })()}
                </div>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Pairing Date</span>
                <span className="text-gray-800 font-medium">
                  {screen.pairingDate || 'Not paired yet'}
                </span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Last Authenticated Time</span>
                <span className="text-gray-800 font-medium">
                  {screen.lastAuthenticatedAt || 'Never'}
                </span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Device Status</span>
                <div className="flex items-center gap-2 mt-1">
                  <ScreenStatusBadge status={screen.status} />
                  {screen.pairedDeviceId && (
                    <span className="font-mono text-[11px] text-gray-500">
                      ({screen.pairedDeviceId})
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Active Verification Code Box (when pending verification) */}
            {screen.verificationStatus === 'pending' && screen.activeVerificationCode && (
              <div className="mt-5 pt-5 border-t border-gray-100">
                {(() => {
                  const expiry = formatTimeRemaining(
                    screen.activeVerificationCode.expiresAt,
                    nowMs
                  );
                  return (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-blue-50/50 border border-blue-200 rounded-lg p-4">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                          Active 6-Digit Pairing Code
                        </span>
                        <div className="flex flex-wrap items-center gap-2 mt-1.5">
                          <span className="text-xl sm:text-2xl font-bold font-mono tracking-[0.16em] sm:tracking-[0.2em] text-gray-900 bg-white px-3 py-1 rounded border border-blue-200">
                            {screen.activeVerificationCode.code}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleCopyText(screen.activeVerificationCode!.code, 'code')
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-gray-700 bg-white border border-gray-200 hover:bg-gray-50 rounded-md"
                          >
                            {copiedField === 'code' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-col sm:items-end gap-1.5 text-xs">
                        <span
                          className={`inline-flex items-center gap-1 font-medium px-2 py-0.5 rounded-full ${expiry.isExpired
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-800'
                            }`}
                        >
                          <Clock className="w-3 h-3" />
                          {expiry.isExpired
                            ? 'Code expired — generate a new code'
                            : `Expires in ${expiry.label}`}
                        </span>
                        <a
                          href="/player/setup"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                        >
                          <span>Open Player Setup (/player/setup)</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}

            {screen.verificationStatus === 'pending' && !screen.activeVerificationCode && (
              <div className="mt-5 p-3.5 bg-amber-50 border border-amber-200 rounded-md text-xs text-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <span>
                  Verification codes are stored securely as hashes and are only displayed when generated. Click <strong>Generate New Code</strong> to issue a fresh 6-digit code.
                </span>
                <a
                  href="/player/setup"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-blue-700 hover:underline font-semibold shrink-0"
                >
                  <span>Open /player/setup</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}

            {screen.status === 'revoked' && (
              <div className="mt-5 p-3.5 bg-rose-50 border border-rose-200 rounded-md text-xs text-rose-800 flex items-center justify-between gap-3">
                <span>
                  Device access is revoked. Playback is disabled until you generate a new code and
                  re-authenticate the player.
                </span>
              </div>
            )}
          </div>

          {/* Screen Information Card (Existing AbleSign Info) */}
          <div className="bg-white border border-gray-200 rounded-lg p-4 sm:p-6">
            <div className="flex items-center justify-between pb-4 border-b border-gray-100 mb-5">
              <div>
                <h2 className="text-base font-bold text-gray-900">Screen Information</h2>
                <p className="text-xs text-gray-500">
                  Hardware parameters, registration date, and assignment
                </p>
              </div>
              <button
                onClick={openSettingsModal}
                className="px-3 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 border border-blue-200 rounded-md transition-colors"
              >
                Edit Details
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-y-4 gap-x-6 text-xs">
              <div>
                <span className="block text-gray-400 font-medium">Screen Name</span>
                <span className="text-sm font-semibold text-gray-900">{screen.name}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Description</span>
                <span className="text-gray-700">{screen.description || 'None provided'}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Device Status</span>
                <div className="mt-1">
                  <ScreenStatusBadge status={screen.status} />
                </div>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Orientation</span>
                <span className="font-medium text-gray-800 capitalize">
                  {screen.orientation} ({screen.orientation === 'landscape' ? '16:9' : '9:16'})
                </span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Resolution</span>
                <span className="font-mono text-gray-700">{screen.resolution || '1920 x 1080'}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Registered Date</span>
                <span className="text-gray-700">{screen.registeredDate}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Last Seen Online</span>
                <span className="text-gray-700">{screen.lastSeen}</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Active Playlist</span>
                <span className="text-gray-800 font-semibold">
                  {screen.assignedPlaylistName || 'Unassigned'}
                </span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Default Image Duration</span>
                <span className="text-gray-700">{screen.defaultImageDuration || 10} seconds</span>
              </div>

              <div>
                <span className="block text-gray-400 font-medium">Operating Hours Schedule</span>
                <span className="text-gray-700">
                  {screen.operatingHours
                    ? `${screen.operatingHours.start} - ${screen.operatingHours.end} (${screen.operatingHours.days.join(', ')})`
                    : 'All day (24/7)'}
                </span>
              </div>
            </div>
          </div>

          {/* Danger Zone: Delete Screen */}
          <div className="bg-white border border-rose-200 rounded-lg p-4 sm:p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-bold text-[#DC2626]">Danger Zone</h2>
                <p className="text-xs text-[#777777] mt-0.5">
                  Deleting this screen revokes device access and removes its playlist assignment. Media files in Content Library are preserved.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(true)}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-red-700 rounded-md transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Screen</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Upload Content & Upload Playlist Modal */}
      <Modal
        isOpen={isUploadModalOpen}
        onClose={closeUploadModal}
        title={uploadModalTab === 'playlist' ? 'Upload Playlist' : 'Upload Content'}
        description={
          uploadModalTab === 'playlist'
            ? `Assign an existing playlist or upload media files as a new playlist for "${screen.name}".`
            : `Upload images or videos directly to "${screen.name}". Files are saved once to Content Library and added to this screen automatically.`
        }
        maxWidth="lg"
      >
        <div className="space-y-4">
          {/* Primary mode switch: Upload Files vs Upload Playlist */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-gray-100 border border-[#E5E7EB]">
            <button
              type="button"
              disabled={isUploadingQueue || isCreatingPlaylistUpload}
              onClick={() => setUploadModalTab('files')}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all disabled:opacity-60 ${
                uploadModalTab === 'files'
                  ? 'bg-white text-[#F36B32] shadow-xs'
                  : 'text-[#777777] hover:text-[#222222]'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Upload Files</span>
            </button>
            <button
              type="button"
              disabled={isUploadingQueue || isCreatingPlaylistUpload}
              onClick={() => {
                setUploadModalTab('playlist');
                setPlaylistCreateError(null);
                if (!selectedExistingPlaylistId && screen.assignedPlaylistId) {
                  setSelectedExistingPlaylistId(screen.assignedPlaylistId);
                }
              }}
              className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-all disabled:opacity-60 ${
                uploadModalTab === 'playlist'
                  ? 'bg-white text-[#F36B32] shadow-xs'
                  : 'text-[#777777] hover:text-[#222222]'
              }`}
            >
              <ListVideo className="w-3.5 h-3.5" />
              <span>Upload Playlist</span>
            </button>
          </div>

          {uploadModalTab === 'files' ? (
            <>
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragOverUpload(true);
                }}
                onDragLeave={() => setIsDragOverUpload(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragOverUpload(false);
                  void handleUploadFiles(e.dataTransfer.files);
                }}
                className={`border-2 border-dashed rounded-xl p-5 sm:p-6 text-center transition-colors ${isDragOverUpload
                    ? 'border-[#F36B32] bg-[#FFF1E9]'
                    : 'border-[#E5E7EB] bg-gray-50/70 hover:border-[#F36B32]/50'
                  }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_UPLOAD_TYPES}
                  aria-label="Choose image or video files"
                  onChange={(e) => void handleUploadFiles(e.target.files)}
                  className="hidden"
                />
                <div className="w-11 h-11 rounded-full bg-[#FFF1E9] text-[#F36B32] flex items-center justify-center mx-auto mb-2.5">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-[#222222]">
                  Drag &amp; drop images or videos here
                </p>
                <p className="text-xs text-[#777777] mt-1">
                  PNG, JPG, WebP, GIF, MP4, WebM, or MOV • Max 100 MB per file • Multiple files supported
                </p>
                <button
                  type="button"
                  disabled={isUploadingQueue}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-lg transition-colors disabled:opacity-60"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{isUploadingQueue ? 'Uploading...' : 'Select Files'}</span>
                </button>
              </div>

              {uploadQueue.length > 0 && (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {uploadQueue.map((row) => (
                    <div
                      key={row.key}
                      className="p-3 rounded-lg border border-[#E5E7EB] bg-white space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-8 h-8 rounded-md bg-[#FFF1E9] text-[#F36B32] flex items-center justify-center shrink-0">
                            {row.fileType === 'video' ? (
                              <Film className="w-4 h-4" />
                            ) : (
                              <ImageIcon className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#222222] truncate">
                              {row.fileName}
                            </p>
                            <p className="text-[11px] text-[#777777]">
                              {row.fileType.toUpperCase()} • {formatBytes(row.sizeBytes)}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1 text-[11px] font-medium">
                          {row.status === 'queued' && (
                            <span className="text-[#777777]">Queued</span>
                          )}
                          {row.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1 text-[#F36B32]">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>{row.progress}%</span>
                            </span>
                          )}
                          {row.status === 'assigning' && (
                            <span className="inline-flex items-center gap-1 text-[#F36B32]">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Assigning...</span>
                            </span>
                          )}
                          {row.status === 'done' && (
                            <span className="inline-flex items-center gap-1 text-[#16A34A]">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Added</span>
                            </span>
                          )}
                          {(row.status === 'upload_failed' || row.status === 'assign_failed') && (
                            <span className="inline-flex items-center gap-1 text-[#DC2626]">
                              <AlertCircle className="w-3.5 h-3.5" />
                              <span>
                                {row.status === 'assign_failed' ? 'Not Assigned' : 'Failed'}
                              </span>
                            </span>
                          )}
                        </div>
                      </div>

                      {(row.status === 'uploading' || row.status === 'assigning') && (
                        <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#F36B32] transition-all duration-200"
                            style={{ width: `${row.status === 'assigning' ? 100 : row.progress}%` }}
                          />
                        </div>
                      )}

                      {row.error && (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#DC2626] bg-rose-50 border border-rose-200 rounded-md px-2.5 py-1.5">
                          <span>{row.error}</span>
                          {row.status === 'assign_failed' && row.uploadedAsset && (
                            <button
                              type="button"
                              onClick={() => void handleRetryAssignment(row.key)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded transition-colors shrink-0"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>Retry Assignment</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E5E7EB]">
                <span className="text-[11px] text-[#777777]">
                  Files upload once to R2 and stay in Content Library.
                </span>
                <button
                  type="button"
                  onClick={closeUploadModal}
                  className="px-4 py-1.5 text-xs font-medium text-[#222222] bg-white border border-[#E5E7EB] hover:bg-gray-50 rounded-lg"
                >
                  {isUploadingQueue ? 'Cancel Upload' : 'Close'}
                </button>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              {/* Sub-mode switch: Existing Playlist vs Create & Upload New Playlist */}
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  disabled={isCreatingPlaylistUpload}
                  onClick={() => {
                    setPlaylistModalMode('existing');
                    setPlaylistCreateError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                    playlistModalMode === 'existing'
                      ? 'bg-[#FFF1E9] border-[#F36B32]/40 text-[#F36B32]'
                      : 'bg-white border-[#E5E7EB] text-[#777777] hover:text-[#222222]'
                  }`}
                >
                  Select Existing ({playlists.length})
                </button>
                <button
                  type="button"
                  disabled={isCreatingPlaylistUpload}
                  onClick={() => {
                    setPlaylistModalMode('new');
                    setPlaylistCreateError(null);
                  }}
                  className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                    playlistModalMode === 'new'
                      ? 'bg-[#FFF1E9] border-[#F36B32]/40 text-[#F36B32]'
                      : 'bg-white border-[#E5E7EB] text-[#777777] hover:text-[#222222]'
                  }`}
                >
                  New Playlist Upload
                </button>
              </div>

              {playlistModalMode === 'existing' ? (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={playlistSearch}
                      onChange={(e) => setPlaylistSearch(e.target.value)}
                      placeholder="Search existing playlists..."
                      className="w-full pl-9 pr-3 py-2 text-xs border border-[#E5E7EB] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32]"
                    />
                  </div>

                  {(() => {
                    const q = playlistSearch.trim().toLowerCase();
                    const matches = playlists.filter(
                      (pl) =>
                        !q ||
                        pl.name.toLowerCase().includes(q) ||
                        (pl.description || '').toLowerCase().includes(q)
                    );
                    if (playlists.length === 0) {
                      return (
                        <div className="text-center py-8 px-4 rounded-xl border border-dashed border-[#E5E7EB] bg-gray-50/70 space-y-2">
                          <ListVideo className="w-7 h-7 text-[#F36B32] mx-auto" />
                          <p className="text-xs font-semibold text-[#222222]">No playlists yet</p>
                          <p className="text-[11px] text-[#777777]">
                            Switch to <strong>New Playlist Upload</strong> to create one and upload media right here.
                          </p>
                        </div>
                      );
                    }
                    if (matches.length === 0) {
                      return (
                        <p className="text-xs text-[#777777] text-center py-6">
                          No playlists match your search.
                        </p>
                      );
                    }
                    return (
                      <div className="max-h-60 overflow-y-auto border border-[#E5E7EB] rounded-xl divide-y divide-[#E5E7EB]">
                        {matches.map((pl) => {
                          const isSelected = selectedExistingPlaylistId === pl.id;
                          const isCurrent = screen.assignedPlaylistId === pl.id;
                          return (
                            <button
                              key={pl.id}
                              type="button"
                              onClick={() => setSelectedExistingPlaylistId(pl.id)}
                              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors ${
                                isSelected ? 'bg-[#FFF1E9]' : 'bg-white hover:bg-gray-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-semibold text-[#222222] truncate">
                                    {pl.name}
                                  </span>
                                  {isCurrent && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-[#16A34A] border border-emerald-200">
                                      Current
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#777777] mt-0.5">
                                  {pl.items.length} item{pl.items.length === 1 ? '' : 's'} •{' '}
                                  {pl.totalDuration}s • {pl.assignedScreenIds?.length || 0} screen
                                  {(pl.assignedScreenIds?.length || 0) === 1 ? '' : 's'}
                                </p>
                              </div>
                              <span
                                className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                                  isSelected
                                    ? 'bg-[#F36B32] border-[#F36B32] text-white'
                                    : 'border-[#E5E7EB]'
                                }`}
                              >
                                {isSelected && <Check className="w-3 h-3" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {playlistCreateError && (
                    <div className="flex items-start gap-2 text-xs text-[#DC2626] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{playlistCreateError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E5E7EB]">
                    <button
                      type="button"
                      onClick={closeUploadModal}
                      className="px-4 py-1.5 text-xs font-medium text-[#222222] bg-white border border-[#E5E7EB] hover:bg-gray-50 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={
                        !selectedExistingPlaylistId ||
                        isAssigningExistingPlaylist ||
                        selectedExistingPlaylistId === screen.assignedPlaylistId
                      }
                      onClick={() => void handleAssignExistingPlaylist()}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-lg disabled:opacity-50 transition-colors"
                    >
                      {isAssigningExistingPlaylist ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ListVideo className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {selectedExistingPlaylistId === screen.assignedPlaylistId
                          ? 'Already Assigned'
                          : isAssigningExistingPlaylist
                          ? 'Assigning...'
                          : 'Assign Playlist'}
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleCreateAndUploadPlaylist(e)} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-semibold text-[#222222] mb-1">
                      Playlist Name <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={140}
                      disabled={isCreatingPlaylistUpload}
                      value={newPlaylistName}
                      onChange={(e) => {
                        setNewPlaylistName(e.target.value);
                        setPlaylistCreateError(null);
                      }}
                      placeholder="e.g. Weekend Promo Loop"
                      className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#222222] mb-1">
                      Description (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={500}
                      disabled={isCreatingPlaylistUpload}
                      value={newPlaylistDescription}
                      onChange={(e) => setNewPlaylistDescription(e.target.value)}
                      placeholder="Optional note about this playlist"
                      className="w-full px-3 py-2 text-xs border border-[#E5E7EB] rounded-lg focus:outline-none focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32]"
                    />
                  </div>

                  {pendingPlaylistAssets.length === 0 && (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragOverPlaylistUpload(true);
                      }}
                      onDragLeave={() => setIsDragOverPlaylistUpload(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragOverPlaylistUpload(false);
                        stagePlaylistFiles(e.dataTransfer.files);
                      }}
                      className={`border-2 border-dashed rounded-xl p-4 sm:p-5 text-center transition-colors ${
                        isDragOverPlaylistUpload
                          ? 'border-[#F36B32] bg-[#FFF1E9]'
                          : 'border-[#E5E7EB] bg-gray-50/70 hover:border-[#F36B32]/50'
                      }`}
                    >
                      <input
                        ref={playlistFileInputRef}
                        type="file"
                        multiple
                        accept={ACCEPTED_UPLOAD_TYPES}
                        aria-label="Choose playlist media files"
                        onChange={(e) => stagePlaylistFiles(e.target.files)}
                        className="hidden"
                      />
                      <ListVideo className="w-7 h-7 text-[#F36B32] mx-auto mb-1.5" />
                      <p className="text-xs font-semibold text-[#222222]">
                        Select multiple images or videos for this playlist
                      </p>
                      <p className="text-[11px] text-[#777777] mt-0.5">
                        Uploaded once to Content Library • Video duration detected automatically
                      </p>
                      <button
                        type="button"
                        disabled={isCreatingPlaylistUpload}
                        onClick={() => playlistFileInputRef.current?.click()}
                        className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#F36B32] bg-[#FFF1E9] border border-[#F36B32]/40 hover:bg-orange-100 rounded-lg transition-colors disabled:opacity-60"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>Add Media Files</span>
                      </button>
                    </div>
                  )}

                  {newPlaylistFiles.length > 0 && playlistUploadQueue.length === 0 && (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {newPlaylistFiles.map((file, idx) => (
                        <div
                          key={`${file.name}-${idx}`}
                          className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-[#E5E7EB] bg-white text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[11px] font-mono text-[#777777] w-4 text-center shrink-0">
                              {idx + 1}
                            </span>
                            {inferMediaType(file) === 'video' ? (
                              <Film className="w-3.5 h-3.5 text-[#F36B32] shrink-0" />
                            ) : (
                              <ImageIcon className="w-3.5 h-3.5 text-[#F36B32] shrink-0" />
                            )}
                            <span className="truncate font-medium text-[#222222]">{file.name}</span>
                          </div>
                          <button
                            type="button"
                            disabled={isCreatingPlaylistUpload}
                            onClick={() =>
                              setNewPlaylistFiles((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label={`Remove ${file.name} from playlist upload`}
                            className="p-1 text-[#777777] hover:text-[#DC2626] shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {playlistUploadQueue.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                      {playlistUploadQueue.map((row) => (
                        <div
                          key={row.key}
                          className="p-2.5 rounded-lg border border-[#E5E7EB] bg-white space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="truncate font-medium text-[#222222]">
                              {row.fileName}
                            </span>
                            {row.status === 'uploading' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#F36B32] shrink-0">
                                <Loader2 className="w-3 h-3 animate-spin" />
                                {row.progress}%
                              </span>
                            )}
                            {row.status === 'done' && (
                              <span className="inline-flex items-center gap-1 text-[11px] text-[#16A34A] shrink-0">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Uploaded
                              </span>
                            )}
                            {row.status === 'queued' && (
                              <span className="text-[11px] text-[#777777] shrink-0">Queued</span>
                            )}
                            {row.status === 'upload_failed' && (
                              <span className="text-[11px] text-[#DC2626] shrink-0">Failed</span>
                            )}
                          </div>
                          {row.status === 'uploading' && (
                            <div className="w-full h-1.5 bg-gray-100 rounded-full overflow-hidden">
                              <div
                                className="h-full bg-[#F36B32] transition-all duration-200"
                                style={{ width: `${row.progress}%` }}
                              />
                            </div>
                          )}
                          {row.error && (
                            <p className="text-[11px] text-[#DC2626]">{row.error}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {playlistCreateError && (
                    <div className="flex items-start gap-2 text-xs text-[#DC2626] bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{playlistCreateError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#E5E7EB]">
                    <button
                      type="button"
                      onClick={closeUploadModal}
                      className="px-4 py-1.5 text-xs font-medium text-[#222222] bg-white border border-[#E5E7EB] hover:bg-gray-50 rounded-lg"
                    >
                      {isCreatingPlaylistUpload ? 'Cancel Upload' : 'Cancel'}
                    </button>
                    <button
                      type="submit"
                      disabled={isCreatingPlaylistUpload}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-lg disabled:opacity-60 transition-colors"
                    >
                      {isCreatingPlaylistUpload ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : pendingPlaylistAssets.length > 0 ? (
                        <RotateCcw className="w-3.5 h-3.5" />
                      ) : (
                        <ListVideo className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isCreatingPlaylistUpload
                          ? 'Uploading Playlist...'
                          : pendingPlaylistAssets.length > 0
                          ? 'Retry Playlist Creation'
                          : 'Create & Upload Playlist'}
                      </span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Delete Screen Confirmation Modal */}
      <Modal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        disableClose={isDeletingScreen}
        title="Delete Screen?"
        maxWidth="md"
      >
        <p className="text-sm text-[#222222] dark:text-gray-200 leading-relaxed mb-6">
          {DELETE_SCREEN_MESSAGE}
        </p>
        <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E5E7EB] dark:border-gray-700">
          <button
            type="button"
            disabled={isDeletingScreen}
            onClick={() => setIsDeleteModalOpen(false)}
            className="px-4 py-2 text-xs font-medium text-[#222222] dark:text-gray-200 bg-white dark:bg-gray-800 border border-[#E5E7EB] dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeletingScreen}
            onClick={() => void handleConfirmDeleteScreen()}
            className="px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-red-700 rounded-lg disabled:opacity-60"
          >
            {isDeletingScreen ? 'Deleting...' : 'Delete Screen'}
          </button>
        </div>
      </Modal>

      {/* Screen Settings Modal */}
      <Modal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        disableClose={isSavingSettings}
        title="Screen Settings"
        maxWidth="md"
      >
        <form onSubmit={handleSaveSettings} className="space-y-3.5 text-xs">
          <div>
            <label className="block font-semibold text-gray-700 mb-1">Screen Name</label>
            <input
              type="text"
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 mb-1">Description</label>
            <input
              type="text"
              value={editDesc}
              onChange={(e) => setEditDesc(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block font-semibold text-gray-700 mb-1">Orientation</label>
            <select
              value={editOrientation}
              onChange={(e) => setEditOrientation(e.target.value as ScreenOrientation)}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 focus:outline-none bg-white"
            >
              <option value="landscape">Landscape (Horizontal 16:9)</option>
              <option value="portrait">Portrait (Vertical 9:16)</option>
            </select>
          </div>

          <div>
            <label className="block font-semibold text-gray-700 mb-1">Assigned Playlist</label>
            <select
              value={editAssignedPlaylistId}
              onChange={(e) => setEditAssignedPlaylistId(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-[#F36B32] focus:outline-none bg-white"
            >
              <option value="">None (Unassigned)</option>
              {playlists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name} ({pl.items.length} items)
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-gray-700 mb-1">Default Image Duration (seconds)</label>
            <input
              type="number"
              min={1}
              max={300}
              value={editDefaultDuration}
              onChange={(e) => setEditDefaultDuration(Math.min(300, Math.max(1, parseInt(e.target.value, 10) || 10)))}
              className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-[#F36B32] focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              disabled={isSavingSettings}
              onClick={() => setIsSettingsModalOpen(false)}
              className="px-3 py-1.5 text-gray-600 hover:bg-gray-100 rounded disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingSettings}
              className="px-4 py-1.5 font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded shadow-xs disabled:opacity-60"
            >
              {isSavingSettings ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Operating Hours Modal */}
      <Modal
        isOpen={isHoursModalOpen}
        onClose={() => setIsHoursModalOpen(false)}
        disableClose={isSavingHours}
        title="Operating Hours"
        maxWidth="md"
      >
        <form onSubmit={handleSaveHours} className="space-y-4 text-xs">
          <p className="text-gray-500">
            Set when this display player turns on and turns off to conserve power and schedule broadcasts.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-gray-700 mb-1">Start Time (Turn On)</label>
              <input
                type="time"
                value={hoursStart}
                onChange={(e) => setHoursStart(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-semibold text-gray-700 mb-1">End Time (Turn Off)</label>
              <input
                type="time"
                value={hoursEnd}
                onChange={(e) => setHoursEnd(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded focus:ring-1 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold text-gray-700 mb-1.5">Active Days</label>
            <div className="flex flex-wrap gap-1.5">
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => {
                const isSelected = hoursDays.includes(day);
                return (
                  <button
                    type="button"
                    key={day}
                    onClick={() => {
                      if (isSelected) {
                        setHoursDays(hoursDays.filter((d) => d !== day));
                      } else {
                        setHoursDays([...hoursDays, day]);
                      }
                    }}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition-colors ${isSelected
                        ? 'bg-blue-50 border-blue-300 text-blue-700 font-semibold'
                        : 'bg-gray-50 border-gray-200 text-gray-500 hover:bg-gray-100'
                      }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              disabled={isSavingHours}
              onClick={() => setIsHoursModalOpen(false)}
              className="px-3 py-1.5 text-gray-600 hover:bg-gray-100 rounded disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingHours}
              className="px-4 py-1.5 font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded shadow-xs disabled:opacity-60"
            >
              {isSavingHours ? 'Saving...' : 'Save Schedule'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Playlist Loop Player Modal Preview */}
      {isPreviewModalOpen && playlistItems.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-black text-white rounded-lg overflow-hidden max-w-4xl w-full max-h-[94dvh] flex flex-col border border-gray-800 shadow-2xl">
            {/* Player Bar */}
            <div className="flex items-start sm:items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 bg-gray-900 border-b border-gray-800">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <Play className="w-4 h-4 text-emerald-400 fill-current shrink-0" />
                <span className="text-xs font-semibold text-gray-200 truncate">
                  Live Player Simulation — {screen.name}
                </span>
                <span className="text-[11px] text-gray-400 truncate max-w-full">
                  (Item {previewActiveIndex + 1} of {playlistItems.length}: {playlistItems[previewActiveIndex]?.filename})
                </span>
              </div>
              <button
                onClick={() => setIsPreviewModalOpen(false)}
                className="text-gray-400 hover:text-white p-1 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Display Canvas */}
            <div className="relative w-full aspect-video bg-black flex items-center justify-center overflow-hidden">
              {playlistItems[previewActiveIndex]?.type === 'video' ? (
                <video
                  key={playlistItems[previewActiveIndex]?.id}
                  src={playlistItems[previewActiveIndex]?.url}
                  autoPlay
                  muted
                  loop={playlistItems.length === 1}
                  onEnded={() => {
                    if (playlistItems.length > 1) {
                      setPreviewActiveIndex((prev) => (prev + 1) % playlistItems.length);
                    }
                  }}
                  playsInline
                  className="w-full h-full object-contain"
                />
              ) : (
                <img
                  key={playlistItems[previewActiveIndex]?.id}
                  src={playlistItems[previewActiveIndex]?.url}
                  alt={playlistItems[previewActiveIndex]?.filename}
                  className="w-full h-full object-contain animate-in fade-in duration-500"
                />
              )}

              {/* Player Overlay Tag */}
              <div className="absolute bottom-2.5 left-2.5 sm:bottom-4 sm:left-4 max-w-[calc(100%-1.25rem)] bg-black/60 backdrop-blur-md px-2.5 sm:px-3 py-1.5 rounded text-[11px] sm:text-xs text-white flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0" />
                <span className="truncate">Now Playing: {playlistItems[previewActiveIndex]?.filename}</span>
                <span className="text-gray-400 shrink-0">
                  •{' '}
                  {playlistItems[previewActiveIndex]?.durationSeconds &&
                  playlistItems[previewActiveIndex].durationSeconds! > 0
                    ? `${playlistItems[previewActiveIndex].durationSeconds}s`
                    : 'full video'}
                </span>
              </div>
            </div>

            {/* Timeline thumbnails */}
            <div className="p-3 bg-gray-900 flex items-center gap-2 overflow-x-auto border-t border-gray-800">
              {playlistItems.map((item, idx) => (
                <button
                  key={item.id}
                  onClick={() => setPreviewActiveIndex(idx)}
                  className={`w-16 h-10 rounded overflow-hidden shrink-0 border-2 bg-slate-800 flex items-center justify-center transition-all ${previewActiveIndex === idx
                      ? 'border-emerald-400 ring-2 ring-emerald-400/30'
                      : 'border-transparent opacity-50 hover:opacity-100'
                    }`}
                >
                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.filename}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                    />
                  ) : (
                    <Film className="w-4 h-4 text-slate-400" />
                  )}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Revoke Device Confirmation Dialog */}
      <ConfirmDialog
        isOpen={isRevokeDialogOpen}
        onClose={() => setIsRevokeDialogOpen(false)}
        onConfirm={() => {
          void revokeScreenDevice(screen.id).catch(() => {});
        }}
        title="Revoke Screen Device"
        message={`Are you sure you want to revoke "${screen.name}"? The paired player will immediately stop playing advertisements and must be re-verified with a new 6-digit code.`}
        confirmLabel="Revoke Device"
        variant="danger"
      />

      {/* Generate New Code Confirmation Dialog (for already paired screens) */}
      <ConfirmDialog
        isOpen={isRegenConfirmOpen}
        onClose={() => setIsRegenConfirmOpen(false)}
        onConfirm={() => {
          void generateVerificationCode(screen.id).catch(() => {});
        }}
        title="Generate New Verification Code"
        message={`Generating a new 6-digit code will unpair the current device for "${screen.name}" and place the screen into Pending Verification until the new code is entered on the player.`}
        confirmLabel="Generate New Code"
        variant="primary"
      />
    </div>
  );
};
