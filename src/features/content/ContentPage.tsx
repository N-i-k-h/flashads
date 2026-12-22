import React, { useState, useRef, useEffect } from 'react';
import { 
  Upload, 
  Search, 
  Filter, 
  ArrowUpDown, 
  MoreVertical, 
  Trash2, 
  Edit3, 
  Eye, 
  CheckSquare, 
  Square, 
  Film, 
  Image as ImageIcon, 
  AlertCircle,
  Maximize2,
  RefreshCw
} from 'lucide-react';
import { useApp } from '../../hooks/useApp';
import { MediaAsset } from '../../types';
import { extractApiError } from '../../services/api';
import { Modal } from '../../components/ui/Modal';
import { FlashAdsLoader } from '../../components/ui/FlashAdsLoader';
import { formatDurationMMSS } from '../../utils/formatDuration';

export const ContentPage: React.FC = () => {
  const {
    mediaAssets,
    contentPagination,
    loadContentPage,
    uploadMediaFile,
    renameMediaAsset,
    deleteMediaAsset,
    deleteMediaAssets,
    isLoadingData,
    dataError,
    refreshAllData,
  } = useApp();

  const [isRenaming, setIsRenaming] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Search & Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'image' | 'video'>('all');
  const [sortBy, setSortBy] = useState<'date-desc' | 'name-asc' | 'name-desc' | 'size-desc'>('date-desc');

  // Multi-selection for bulk actions
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Dropdowns
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isSortOpen, setIsSortOpen] = useState(false);
  const [activeMenuId, setActiveMenuId] = useState<string | null>(null);

  // Modals
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [previewAsset, setPreviewAsset] = useState<MediaAsset | null>(null);
  const [renamingAsset, setRenamingAsset] = useState<MediaAsset | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deletingAsset, setDeletingAsset] = useState<MediaAsset | null>(null);
  const [deleteConflictMessage, setDeleteConflictMessage] = useState<string | null>(null);
  const [isBulkDeleteModalOpen, setIsBulkDeleteModalOpen] = useState(false);
  const [bulkDeleteConflictMessage, setBulkDeleteConflictMessage] = useState<string | null>(null);

  // Upload modal state
  const [dragOverUpload, setDragOverUpload] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const mapSortParam = (val: typeof sortBy): 'newest' | 'name-asc' | 'name-desc' | 'size-desc' =>
    val === 'date-desc' ? 'newest' : val;

  // Skip the initial default fetch when AppContext already loaded page 1 (prevents duplicate GET /content)
  const skippedInitialFetchRef = useRef(false);
  useEffect(() => {
    if (
      !skippedInitialFetchRef.current &&
      searchQuery === '' &&
      typeFilter === 'all' &&
      sortBy === 'date-desc'
    ) {
      skippedInitialFetchRef.current = true;
      return undefined;
    }
    skippedInitialFetchRef.current = true;
    const timer = window.setTimeout(() => {
      void loadContentPage({
        page: 1,
        q: searchQuery.trim() || undefined,
        fileType: typeFilter,
        sort: mapSortParam(sortBy),
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery, typeFilter, sortBy, loadContentPage]);

  const filterRef = useRef<HTMLDivElement>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  // Close menus on outside click
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (filterRef.current && !filterRef.current.contains(e.target as Node)) {
        setIsFilterOpen(false);
      }
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setIsSortOpen(false);
      }
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setActiveMenuId(null);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Server-authoritative filtered & sorted page
  const filteredAssets = mediaAssets;

  // Bulk Selection Handlers
  const handleToggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAll = () => {
    if (selectedIds.length === filteredAssets.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filteredAssets.map((a) => a.id));
    }
  };

  const handleBulkDelete = async (force = false) => {
    if (isDeleting || selectedIds.length === 0) return;
    setIsDeleting(true);
    try {
      const result = await deleteMediaAssets(selectedIds, force);
      setSelectedIds((prev) => prev.filter((id) => !result.deletedIds.includes(id)));
      if (result.conflictMessage) {
        setBulkDeleteConflictMessage(result.conflictMessage);
      } else {
        setBulkDeleteConflictMessage(null);
        setIsBulkDeleteModalOpen(false);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  // Real Backend Upload
  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadProgress !== null) return;
    const file = files[0];

    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');

    if (!isImage && !isVideo) {
      setUploadError('Unsupported format. Please upload an image (PNG, JPG, WebP, GIF) or video (MP4, WebM, MOV).');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 100 * 1024 * 1024) {
      setUploadError('File exceeds the 100 MB maximum upload size.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setUploadError(null);
    setUploadProgress(5);

    try {
      await uploadMediaFile(
        file,
        {
          orientation: 'landscape',
          // Omit duration for videos so backend extracts actual video container duration
          ...(isImage ? { duration: 10 } : {}),
        },
        (percent) => setUploadProgress(percent),
        controller.signal
      );
      setUploadProgress(null);
      setIsUploadModalOpen(false);
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Upload failed.');
      setUploadProgress(null);
    } finally {
      uploadAbortRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Rename Handler
  const handleSaveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renamingAsset || isRenaming) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('File name cannot be empty.');
      return;
    }
    setIsRenaming(true);
    setRenameError(null);
    try {
      await renameMediaAsset(renamingAsset.id, trimmed);
      setRenamingAsset(null);
    } catch (error) {
      setRenameError(extractApiError(error, 'Failed to rename file.').message);
    } finally {
      setIsRenaming(false);
    }
  };

  // Single Delete Handler
  const handleConfirmSingleDelete = async (force = false) => {
    if (!deletingAsset || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteMediaAsset(deletingAsset.id, force);
      setSelectedIds((prev) => prev.filter((id) => id !== deletingAsset.id));
      setDeleteConflictMessage(null);
      setDeletingAsset(null);
    } catch (error) {
      const parsed = extractApiError(error, 'Failed to delete media.');
      if (parsed.code === 'CONTENT_IN_USE') {
        setDeleteConflictMessage(parsed.message);
      }
    } finally {
      setIsDeleting(false);
    }
  };

  const formatFileSize = (bytes: number) => {
    if (!bytes || bytes <= 0) return 'Unknown size';
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${bytes} B`;
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-gray-200">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-gray-900">Content Library</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            Store and manage images and video media for all digital signage screens
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search Box */}
          <div className="relative w-full sm:w-60 sm:flex-none">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search filenames..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-white border border-gray-200 rounded-md focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 text-gray-800 placeholder-gray-400"
            />
          </div>

          {/* Filter Dropdown */}
          <div className="relative" ref={filterRef}>
            <button
              onClick={() => setIsFilterOpen(!isFilterOpen)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors ${
                typeFilter !== 'all'
                  ? 'bg-blue-50 border-blue-200 text-blue-700 font-semibold'
                  : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50'
              }`}
            >
              <Filter className="w-3.5 h-3.5" />
              <span>Filter{typeFilter !== 'all' ? `: ${typeFilter}` : ''}</span>
            </button>

            {isFilterOpen && (
              <div className="absolute left-0 sm:left-auto sm:right-0 mt-1.5 w-36 bg-white border border-gray-200 rounded-md shadow-md py-1 z-30 text-xs">
                <button
                  onClick={() => { setTypeFilter('all'); setIsFilterOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${typeFilter === 'all' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  All Types
                </button>
                <button
                  onClick={() => { setTypeFilter('image'); setIsFilterOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${typeFilter === 'image' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  Images only
                </button>
                <button
                  onClick={() => { setTypeFilter('video'); setIsFilterOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${typeFilter === 'video' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  Videos only
                </button>
              </div>
            )}
          </div>

          {/* Sort Dropdown */}
          <div className="relative" ref={sortRef}>
            <button
              onClick={() => setIsSortOpen(!isSortOpen)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition-colors"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Sort</span>
            </button>

            {isSortOpen && (
              <div className="absolute right-0 mt-1.5 w-44 bg-white border border-gray-200 rounded-md shadow-md py-1 z-30 text-xs">
                <button
                  onClick={() => { setSortBy('date-desc'); setIsSortOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${sortBy === 'date-desc' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  Newest Uploads
                </button>
                <button
                  onClick={() => { setSortBy('name-asc'); setIsSortOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${sortBy === 'name-asc' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  Name: A to Z
                </button>
                <button
                  onClick={() => { setSortBy('name-desc'); setIsSortOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${sortBy === 'name-desc' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  Name: Z to A
                </button>
                <button
                  onClick={() => { setSortBy('size-desc'); setIsSortOpen(false); }}
                  className={`w-full text-left px-3 py-1.5 hover:bg-gray-50 ${sortBy === 'size-desc' ? 'text-blue-600 font-semibold' : 'text-gray-700'}`}
                >
                  File Size (Largest)
                </button>
              </div>
            )}
          </div>

          {/* Upload Button */}
          <button
            onClick={() => setIsUploadModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md shadow-xs transition-colors flex-1 sm:flex-none"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Files</span>
          </button>
        </div>
      </div>

      {/* Multi-Select Toolbar if items are selected */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-blue-50 border border-blue-200 rounded-md text-xs text-blue-900 animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <span className="font-semibold">{selectedIds.length}</span>
            <span>files selected</span>
            <button
              onClick={() => setSelectedIds([])}
              className="text-blue-700 underline ml-2 hover:text-blue-900"
            >
              Clear selection
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                setBulkDeleteConflictMessage(null);
                setIsBulkDeleteModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-red-600 hover:bg-red-700 text-white rounded font-medium transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Selected</span>
            </button>
          </div>
        </div>
      )}

      {/* Backend Error Banner */}
      {dataError && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{dataError}</span>
          </div>
          <button
            type="button"
            onClick={() => void refreshAllData()}
            className="inline-flex items-center gap-1.5 font-semibold text-rose-700 hover:text-rose-900 underline shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Media Cards Grid */}
      {isLoadingData && mediaAssets.length === 0 ? (
        <FlashAdsLoader variant="section" message="Loading media library..." />
      ) : filteredAssets.length === 0 ? (
        <div className="text-center py-16 px-4 bg-white rounded-lg border border-dashed border-gray-300">
          <div className="w-12 h-12 rounded-full bg-blue-50 text-blue-600 flex items-center justify-center mx-auto mb-3">
            <Upload className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-semibold text-gray-900">No media found</h3>
          <p className="text-xs text-gray-500 max-w-sm mx-auto mt-1 mb-5">
            {searchQuery || typeFilter !== 'all'
              ? 'Try adjusting your search filters to find content.'
              : 'Upload your posters, promos, menu items, or video loops to start building playlists.'}
          </p>
          <button
            onClick={() => setIsUploadModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>Upload Files</span>
          </button>
        </div>
      ) : (
        <div>
          {/* Select all toggle indicator */}
          <div className="flex items-center justify-between mb-3 text-xs text-gray-500">
            <button
              onClick={handleSelectAll}
              className="inline-flex items-center gap-1.5 hover:text-gray-800"
            >
              {selectedIds.length === filteredAssets.length ? (
                <CheckSquare className="w-4 h-4 text-blue-600" />
              ) : (
                <Square className="w-4 h-4 text-gray-400" />
              )}
              <span>Select all ({filteredAssets.length})</span>
            </button>
            <span>Showing {filteredAssets.length} assets</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
            {filteredAssets.map((asset) => {
              const isSelected = selectedIds.includes(asset.id);

              return (
                <div
                  key={asset.id}
                  onClick={() => setPreviewAsset(asset)}
                  className={`group relative bg-white border rounded-lg overflow-hidden shadow-xs hover:shadow-sm transition-all cursor-pointer flex flex-col ${
                    isSelected ? 'border-blue-500 ring-2 ring-blue-500/20' : 'border-gray-200 hover:border-gray-300'
                  }`}
                >
                  {/* Thumbnail area */}
                  <div className="relative w-full aspect-video bg-slate-900 overflow-hidden border-b border-gray-100 flex items-center justify-center">
                    {asset.thumbnailUrl ? (
                      <img
                        src={asset.thumbnailUrl}
                        alt={asset.filename}
                        className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-800 to-slate-950 text-slate-400">
                        <Film className="w-8 h-8 text-amber-400 mb-1" />
                        <span className="text-[10px] font-medium text-slate-400 uppercase">Video Asset</span>
                      </div>
                    )}

                    {/* Checkbox button top-left */}
                    <button
                      onClick={(e) => handleToggleSelect(asset.id, e)}
                      className="absolute top-2 left-2 p-1 rounded bg-white/90 backdrop-blur-xs text-gray-600 hover:text-blue-600 transition-colors shadow-xs"
                      aria-label="Select file"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-blue-600" />
                      ) : (
                        <Square className="w-4 h-4 text-gray-400 group-hover:text-gray-600" />
                      )}
                    </button>

                    {/* Media Type & Duration badge top-right */}
                    <div className="absolute top-2 right-2 bg-black/60 backdrop-blur-xs text-white text-[10px] font-semibold px-2 py-0.5 rounded flex items-center gap-1">
                      {asset.type === 'video' ? (
                        <>
                          <Film className="w-3 h-3 text-amber-400" />
                          <span>
                            {asset.durationSeconds && asset.durationSeconds > 0
                              ? formatDurationMMSS(asset.durationSeconds)
                              : 'Auto'}
                          </span>
                        </>
                      ) : (
                        <>
                          <ImageIcon className="w-3 h-3 text-blue-400" />
                          <span>IMAGE</span>
                        </>
                      )}
                    </div>

                    {/* Hover preview trigger overlay */}
                    <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                      <span className="bg-white/90 text-gray-900 text-xs font-medium px-2.5 py-1 rounded shadow-sm flex items-center gap-1">
                        <Maximize2 className="w-3 h-3" /> Preview
                      </span>
                    </div>
                  </div>

                  {/* Card Info Area */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <h3 className="text-xs font-semibold text-gray-900 truncate" title={asset.filename}>
                          {asset.filename}
                        </h3>
                        <p className="text-[11px] text-gray-400 mt-0.5 truncate">
                          {asset.resolution || '1920 x 1080'} • {formatFileSize(asset.sizeBytes)}
                        </p>
                      </div>

                      {/* Three-dot dropdown menu */}
                      <div
                        className="relative shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        ref={activeMenuId === asset.id ? menuRef : undefined}
                      >
                        <button
                          onClick={() => setActiveMenuId(activeMenuId === asset.id ? null : asset.id)}
                          className="p-1 text-gray-400 hover:text-gray-600 rounded-md hover:bg-gray-100 transition-colors"
                          aria-label="Media options"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>

                        {activeMenuId === asset.id && (
                          <div className="absolute right-0 mt-1 w-32 bg-white border border-gray-200 rounded-md shadow-lg py-1 z-20 text-xs">
                            <button
                              onClick={() => {
                                setActiveMenuId(null);
                                setPreviewAsset(asset);
                              }}
                              className="w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <Eye className="w-3.5 h-3.5 text-gray-400" />
                              <span>Preview</span>
                            </button>
                            <button
                              onClick={() => {
                                setActiveMenuId(null);
                                setRenamingAsset(asset);
                                setRenameValue(asset.filename);
                              }}
                              className="w-full text-left px-3 py-1.5 text-gray-700 hover:bg-gray-50 flex items-center gap-2"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-gray-400" />
                              <span>Rename</span>
                            </button>
                            <div className="border-t border-gray-100 my-0.5" />
                            <button
                              onClick={() => {
                                setActiveMenuId(null);
                                setDeleteConflictMessage(null);
                                setDeletingAsset(asset);
                              }}
                              className="w-full text-left px-3 py-1.5 text-red-600 hover:bg-red-50 flex items-center gap-2"
                            >
                              <Trash2 className="w-3.5 h-3.5 text-red-500" />
                              <span>Delete</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Upload date */}
                    <div className="mt-2.5 pt-2 border-t border-gray-100 flex items-center justify-between text-[11px] text-gray-400">
                      <span>Uploaded {asset.uploadDate}</span>
                      <span className="text-gray-500 font-medium capitalize">{asset.orientation}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {contentPagination.totalPages > 1 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-gray-200 text-xs text-gray-600">
              <span>
                Page {contentPagination.page} of {contentPagination.totalPages} ({contentPagination.total} total items)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={contentPagination.page <= 1}
                  onClick={() =>
                    void loadContentPage({
                      page: contentPagination.page - 1,
                      q: searchQuery.trim() || undefined,
                      fileType: typeFilter,
                      sort: mapSortParam(sortBy),
                    })
                  }
                  className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white font-medium hover:bg-gray-50 disabled:opacity-50"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={contentPagination.page >= contentPagination.totalPages}
                  onClick={() =>
                    void loadContentPage({
                      page: contentPagination.page + 1,
                      q: searchQuery.trim() || undefined,
                      fileType: typeFilter,
                      sort: mapSortParam(sortBy),
                    })
                  }
                  className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white font-medium hover:bg-gray-50 disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Upload Modal (Drag-and-Drop & File Picker) */}
      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => {
          uploadAbortRef.current?.abort();
          uploadAbortRef.current = null;
          setIsUploadModalOpen(false);
          setUploadError(null);
          setUploadProgress(null);
        }}
        title="Upload Media Content"
        maxWidth="md"
      >
        <div>
          {/* Drop area */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverUpload(true);
            }}
            onDragLeave={() => setDragOverUpload(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOverUpload(false);
              void handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-lg p-5 sm:p-8 text-center cursor-pointer transition-colors ${
              dragOverUpload
                ? 'border-blue-500 bg-blue-50/50'
                : 'border-gray-300 hover:border-gray-400 bg-gray-50/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime"
              className="hidden"
              onChange={(e) => void handleFiles(e.target.files)}
            />
            <Upload className="w-8 h-8 text-gray-400 mx-auto mb-2" />
            <p className="text-xs font-semibold text-gray-800">
              Click to browse or drop your files here
            </p>
            <p className="text-[11px] text-gray-500 mt-1">
              Supports PNG, JPG, GIF, WebP, MP4, WebM, and MOV (up to 100MB)
            </p>
          </div>

          {/* Upload progress indicator */}
          {uploadProgress !== null && (
            <div className="mt-4">
              <FlashAdsLoader
                variant="upload"
                message="Uploading media..."
                progress={uploadProgress}
              />
            </div>
          )}

          {/* Validation error */}
          {uploadError && (
            <div className="flex items-center gap-2 mt-3 text-xs text-red-600 bg-red-50 p-2.5 rounded border border-red-200">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-4 mt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={() => {
                uploadAbortRef.current?.abort();
                uploadAbortRef.current = null;
                setIsUploadModalOpen(false);
                setUploadError(null);
                setUploadProgress(null);
              }}
              className="px-3.5 py-1.5 text-xs text-gray-600 hover:bg-gray-100 rounded"
            >
              Cancel
            </button>
          </div>
        </div>
      </Modal>

      {/* Media Fullscreen Preview Modal */}
      <Modal
        isOpen={Boolean(previewAsset)}
        onClose={() => setPreviewAsset(null)}
        title={previewAsset?.filename || 'Media Preview'}
        description={
          previewAsset
            ? `${previewAsset.type.toUpperCase()} • ${previewAsset.resolution || '1920 x 1080'} • ${previewAsset.uploadDate}`
            : undefined
        }
        maxWidth="4xl"
      >
        {previewAsset && (
          <div className="relative w-full aspect-video bg-black rounded-lg flex items-center justify-center overflow-hidden">
            {previewAsset.type === 'video' ? (
              <video
                src={previewAsset.url}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain"
              />
            ) : (
              <img
                src={previewAsset.url}
                alt={previewAsset.filename}
                className="w-full h-full object-contain"
              />
            )}
          </div>
        )}
      </Modal>

      {/* Rename File Modal */}
      <Modal
        isOpen={Boolean(renamingAsset)}
        onClose={() => {
          setRenamingAsset(null);
          setRenameError(null);
        }}
        disableClose={isRenaming}
        title="Rename Media File"
        description="Enter a new filename for this asset."
        maxWidth="sm"
      >
        <form onSubmit={handleSaveRename} className="space-y-4">
          <input
            type="text"
            required
            value={renameValue}
            onChange={(e) => {
              setRenameValue(e.target.value);
              setRenameError(null);
            }}
            className="w-full px-3 py-2 text-xs border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-[#F36B32] focus:border-[#F36B32]"
            autoFocus
          />
          {renameError && <p className="text-xs text-[#DC2626] font-medium">{renameError}</p>}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={isRenaming}
              onClick={() => {
                setRenamingAsset(null);
                setRenameError(null);
              }}
              className="px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100 rounded-md disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isRenaming}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#F36B32] hover:bg-[#d95a26] rounded-md disabled:opacity-60"
            >
              {isRenaming ? 'Saving...' : 'Save Name'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Single Item Modal */}
      <Modal
        isOpen={Boolean(deletingAsset)}
        onClose={() => {
          setDeleteConflictMessage(null);
          setDeletingAsset(null);
        }}
        disableClose={isDeleting}
        title="Delete Media File"
        maxWidth="sm"
      >
        <p className="text-xs text-gray-600 mb-4">
          {deleteConflictMessage ? (
            <span className="text-amber-800">{deleteConflictMessage}</span>
          ) : (
            <>
              Are you sure you want to delete <strong>"{deletingAsset?.filename}"</strong>?
            </>
          )}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => {
              setDeleteConflictMessage(null);
              setDeletingAsset(null);
            }}
            className="px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100 rounded-md disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => void handleConfirmSingleDelete(Boolean(deleteConflictMessage))}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md disabled:opacity-50"
          >
            {isDeleting ? 'Deleting...' : deleteConflictMessage ? 'Detach & Delete' : 'Delete File'}
          </button>
        </div>
      </Modal>

      {/* Bulk Delete Modal */}
      <Modal
        isOpen={isBulkDeleteModalOpen}
        onClose={() => {
          setBulkDeleteConflictMessage(null);
          setIsBulkDeleteModalOpen(false);
        }}
        disableClose={isDeleting}
        title="Delete Selected Files"
        maxWidth="sm"
      >
        <p className="text-xs text-gray-600 mb-4">
          {bulkDeleteConflictMessage ? (
            <span className="text-amber-800">{bulkDeleteConflictMessage}</span>
          ) : (
            <>
              Are you sure you want to delete <strong>{selectedIds.length}</strong> selected media files? This action cannot be undone.
            </>
          )}
        </p>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => {
              setBulkDeleteConflictMessage(null);
              setIsBulkDeleteModalOpen(false);
            }}
            className="px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100 rounded-md disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isDeleting}
            onClick={() => void handleBulkDelete(Boolean(bulkDeleteConflictMessage))}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-md disabled:opacity-50"
          >
            {isDeleting ? 'Deleting...' : bulkDeleteConflictMessage ? 'Detach & Delete All' : `Delete ${selectedIds.length} Files`}
          </button>
        </div>
      </Modal>
    </div>
  );
};
