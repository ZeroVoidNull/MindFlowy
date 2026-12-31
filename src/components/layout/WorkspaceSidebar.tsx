import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Edit3,
  ExternalLink,
  FilePlus2,
  FileText,
  Folder,
  FolderCog,
  FolderOpen,
  FolderPlus,
  GitBranch,
  HardDrive,
  History,
  LayoutGrid,
  LayoutTemplate,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Users,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { createEmptyWorkbook } from '../../core/model/factory';
import type { GitChangeKind } from '../../core/sync/gitSyncTypes';
import { clampPanelWidth } from '../../core/ui/panelLayout';
import { getModPrefix, isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import type { WorkspaceEntry } from '../../platform/adapter';
import { getEffectiveGitChanges, useGitStore } from '../../store/useGitStore';
import { useRemoteServerStore, type WorkspaceScope } from '../../store/useRemoteServerStore';
import { useUIStore, type SidebarTab } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ResizeHandle } from '../common/ResizeHandle';
import { SelectControl } from '../common/SelectControl';
import { GitSidebarPanel } from './GitSidebarPanel';

interface TreeNode {
  entry: WorkspaceEntry;
  children: TreeNode[];
}

function formatWorkspacePathLabel(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/^\/Users\/[^/]+(?=\/|$)/, '~')
    .replace(/^\/home\/[^/]+(?=\/|$)/, '~')
    .replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~');
}

function formatFileMeta(entry: WorkspaceEntry, dateLocale: string): string {
  const parts: string[] = [];
  if (entry.updatedAt) {
    const d = new Date(entry.updatedAt);
    if (!Number.isNaN(d.getTime())) {
      parts.push(d.toLocaleDateString(dateLocale, { month: 'short', day: 'numeric' }));
    }
  }
  if (entry.size > 0) {
    parts.push(
      entry.size >= 1024
        ? `${(entry.size / 1024).toFixed(1)} KB`
        : `${entry.size} B`
    );
  }
  return parts.join(' · ');
}

function buildWorkspaceTree(
  entries: WorkspaceEntry[],
  sortBy: 'updatedAt' | 'name' | 'size',
  dateLocale: string
): TreeNode[] {
  const dirMap = new Map<string, TreeNode>();
  const roots: TreeNode[] = [];

  // Sort directories first, then by chosen criterion
  const sorted = [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    if (sortBy === 'name') return a.name.localeCompare(b.name, dateLocale);
    if (sortBy === 'size') return b.size - a.size;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  // Ensure all directory nodes exist first
  for (const ent of sorted) {
    if (ent.kind === 'directory') {
      dirMap.set(ent.relPath, { entry: ent, children: [] });
    }
  }

  for (const ent of sorted) {
    const node: TreeNode =
      ent.kind === 'directory'
        ? dirMap.get(ent.relPath)!
        : { entry: ent, children: [] };

    const parts = ent.relPath.split('/');
    if (parts.length > 1) {
      const parentRel = parts.slice(0, -1).join('/');
      const parentNode = dirMap.get(parentRel);
      if (parentNode) {
        parentNode.children.push(node);
        continue;
      }
    }
    roots.push(node);
  }

  return roots;
}

export const WorkspaceSidebar: React.FC = () => {
  const { t, localeMeta, formatDate } = useI18n();
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const sidebarTab = useUIStore((s) => s.sidebarTab);
  const setWorkspaceSidebarOpen = useUIStore((s) => s.setWorkspaceSidebarOpen);
  const setSidebarTab = useUIStore((s) => s.setSidebarTab);
  const setPanelWidth = useUIStore((s) => s.setPanelWidth);
  const resetPanelWidth = useUIStore((s) => s.resetPanelWidth);
  const windowWidth = useWindowWidth();
  const openModal = useUIStore((s) => s.openModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);
  const showToast = useUIStore((s) => s.showToast);
  const platformKind = useUIStore((s) => s.platformKind);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const accountFeaturesEnabled = useUIStore((s) => s.accountFeaturesEnabled);

  const gitStatus = useGitStore((s) => s.status);
  const refreshGitStatusOnly = useGitStore((s) => s.refreshStatusOnly);

  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const serverHealth = useRemoteServerStore((s) => s.serverHealth);
  const activeWorkspaceScope = useRemoteServerStore((s) => s.activeWorkspaceScope);
  const setActiveWorkspaceScope = useRemoteServerStore((s) => s.setActiveWorkspaceScope);
  const activeRemoteSpaceId = useRemoteServerStore((s) => s.activeRemoteSpaceId);
  const setActiveRemoteSpaceId = useRemoteServerStore((s) => s.setActiveRemoteSpaceId);
  const teamSpaces = useRemoteServerStore((s) => s.teamSpaces);
  const storageConfig = useRemoteServerStore((s) => s.storageConfig);
  const mindmapSyncing = useRemoteServerStore((s) => s.mindmapSyncing);
  const runMindmapsBidirectionalSync = useRemoteServerStore((s) => s.runMindmapsBidirectionalSync);
  const desktopCloudAllowed = platformKind === 'electron' && accountFeaturesEnabled;
  const isRemoteConnected =
    connectionStatus === 'connected' && (platformKind !== 'electron' || accountFeaturesEnabled);
  const isDesktopRemoteScope = desktopCloudAllowed && isRemoteConnected && activeWorkspaceScope === 'remote';
  const isViewingRemote = platformKind === 'server' || isDesktopRemoteScope;
  const activeTeamSpace = activeRemoteSpaceId
    ? teamSpaces.find((sp) => sp.id === activeRemoteSpaceId) || null
    : null;
  const isReadOnlySpace = Boolean(isViewingRemote && activeTeamSpace && !activeTeamSpace.canWrite);
  const showTeamSpaceSwitcher =
    isViewingRemote && isRemoteConnected && serverHealth?.authMode === 'multi-user';
  const isMindmapsAutoSync =
    desktopCloudAllowed &&
    isRemoteConnected &&
    !activeRemoteSpaceId &&
    storageConfig.rules.mindmaps.policy === 'sync';

  const workbook = useWorkbookStore((s) => s.workbook);
  const openTabFromWorkbook = useWorkbookStore((s) => s.openTabFromWorkbook);
  const saveWorkbook = useWorkbookStore((s) => s.saveWorkbook);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);
  const syncRenamedDocumentPath = useWorkbookStore((s) => s.syncRenamedDocumentPath);

  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const entries = useWorkspaceStore((s) => s.entries);
  const trashEntries = useWorkspaceStore((s) => s.trashEntries);
  const recentFiles = useWorkspaceStore((s) => s.recentFiles);
  const favoritePaths = useWorkspaceStore((s) => s.favoritePaths);
  const loading = useWorkspaceStore((s) => s.loading);
  const searchQuery = useWorkspaceStore((s) => s.searchQuery);
  const sortBy = useWorkspaceStore((s) => s.sortBy);
  const expandedFolders = useWorkspaceStore((s) => s.expandedFolders);
  const activeFolderRelPath = useWorkspaceStore((s) => s.activeFolderRelPath);

  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const refreshTrash = useWorkspaceStore((s) => s.refreshTrash);
  const chooseWorkspaceDirectory = useWorkspaceStore((s) => s.chooseWorkspaceDirectory);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const renameEntry = useWorkspaceStore((s) => s.renameEntry);
  const duplicateFile = useWorkspaceStore((s) => s.duplicateFile);
  const deleteEntry = useWorkspaceStore((s) => s.deleteEntry);
  const restoreFromTrash = useWorkspaceStore((s) => s.restoreFromTrash);
  const permanentlyDeleteFromTrash = useWorkspaceStore((s) => s.permanentlyDeleteFromTrash);
  const emptyTrash = useWorkspaceStore((s) => s.emptyTrash);
  const revealEntry = useWorkspaceStore((s) => s.revealEntry);
  const pushLocalFileToRemote = useWorkspaceStore((s) => s.pushLocalFileToRemote);
  const pullRemoteFileToLocal = useWorkspaceStore((s) => s.pullRemoteFileToLocal);
  const toggleFavorite = useWorkspaceStore((s) => s.toggleFavorite);
  const removeRecent = useWorkspaceStore((s) => s.removeRecent);
  const clearRecents = useWorkspaceStore((s) => s.clearRecents);
  const setSearchQuery = useWorkspaceStore((s) => s.setSearchQuery);
  const setSortBy = useWorkspaceStore((s) => s.setSortBy);
  const toggleFolderExpanded = useWorkspaceStore((s) => s.toggleFolderExpanded);
  const setActiveFolderRelPath = useWorkspaceStore((s) => s.setActiveFolderRelPath);

  const [creatingFolderIn, setCreatingFolderIn] = useState<string | null>(null);
  const [newFolderName, setNewFolderName] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const folderEditSettledRef = useRef(false);
  const renameEditSettledRef = useRef(false);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [trashOpen, setTrashOpen] = useState(false);
  const [confirmEmptyTrash, setConfirmEmptyTrash] = useState(false);
  const [confirmPermanentTrashId, setConfirmPermanentTrashId] = useState<string | null>(null);
  const [draggingEntry, setDraggingEntry] = useState<WorkspaceEntry | null>(null);
  const [dropFolderRelPath, setDropFolderRelPath] = useState<string | null>(null);

  const q = searchQuery.trim().toLowerCase();

  const filteredEntries = useMemo(() => {
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.name.toLowerCase().includes(q) ||
        e.relPath.toLowerCase().includes(q)
    );
  }, [entries, q]);

  const treeRoots = useMemo(
    () => buildWorkspaceTree(filteredEntries, sortBy, localeMeta.dateLocale),
    [filteredEntries, sortBy, localeMeta.dateLocale]
  );

  const showGitMode = platformKind === 'electron';
  const effectiveSidebarTab: SidebarTab = showGitMode ? sidebarTab : 'files';

  const gitChanges = useMemo(() => getEffectiveGitChanges(gitStatus), [gitStatus]);
  const gitChangeByRelPath = useMemo(() => {
    const map = new Map<string, GitChangeKind>();
    for (const ch of gitChanges) {
      map.set(ch.path.replace(/\\/g, '/'), ch.kind);
    }
    return map;
  }, [gitChanges]);

  useEffect(() => {
    if (showGitMode && workspaceSidebarOpen && !isViewingRemote) {
      void refreshGitStatusOnly();
    }
  }, [showGitMode, workspaceSidebarOpen, isViewingRemote, entries, workspaceInfo.rootPath, refreshGitStatusOnly]);

  if (!workspaceSidebarOpen) {
    return null;
  }

  const modSymbol = getModPrefix(osPlatform);
  const currentFilePath = workbook.filePath || '';

  const handleOpenFile = (targetPath: string) => {
    void openWorkspaceFile(targetPath);
  };

  const handleCreateNewFileInFolder = (folderRel: string) => {
    setActiveFolderRelPath(folderRel);
    const baseTitle = t('defaults.untitledMap');
    const wb = createEmptyWorkbook(t('defaults.centralTopic'));
    openTabFromWorkbook(wb, baseTitle, undefined, { forceNew: true });
    void saveWorkbook(false, {
      silent: false,
      targetFolderRelPath: folderRel
    });
  };

  const handleCommitCreateFolder = async () => {
    if (folderEditSettledRef.current) return;
    folderEditSettledRef.current = true;
    const clean = newFolderName.trim().replace(/[/\\:*?"<>|]/g, '_');
    if (!clean) {
      setCreatingFolderIn(null);
      return;
    }
    const fullRel = creatingFolderIn ? `${creatingFolderIn}/${clean}` : clean;
    const ok = await createFolder(fullRel);
    if (ok) {
      showToast(t('toasts.folderCreated', { name: clean }));
    }
    setCreatingFolderIn(null);
    setNewFolderName('');
  };

  const handleCommitRename = async (entry: WorkspaceEntry) => {
    if (renameEditSettledRef.current) return;
    renameEditSettledRef.current = true;
    const clean = renameDraft.trim();
    setRenamingPath(null);
    if (!clean || clean === entry.name || clean === entry.name.replace(/\.[^.]+$/, '')) {
      return;
    }
    const res = await renameEntry(entry.path, clean);
    if (res) {
      showToast(t('toasts.renamedTo', { name: res.newName }));
      const nextTitle = entry.kind === 'file' ? res.newName.replace(/\.[^.]+$/, '') : undefined;
      syncRenamedDocumentPath(entry.path, res.newPath, nextTitle);
      if (entry.relPath && entry.relPath !== entry.path) {
        syncRenamedDocumentPath(entry.relPath, res.newPath, nextTitle);
      }
    }
  };

  const canDropEntryIntoFolder = (
    source: WorkspaceEntry | null,
    targetFolderRelPath: string
  ): boolean => {
    if (!source || isReadOnlySpace) return false;
    const normSrcRel = source.relPath.replace(/\\/g, '/');
    const normTarget = targetFolderRelPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const srcParent = normSrcRel.includes('/')
      ? normSrcRel.split('/').slice(0, -1).join('/')
      : '';
    if (srcParent === normTarget) return false;
    if (source.kind === 'directory') {
      if (normTarget === normSrcRel || normTarget.startsWith(`${normSrcRel}/`)) {
        return false;
      }
    }
    return true;
  };

  const clearFileDragState = () => {
    setDraggingEntry(null);
    setDropFolderRelPath(null);
  };

  const handleMoveEntryToFolder = async (
    source: WorkspaceEntry,
    targetFolderRelPath: string
  ) => {
    clearFileDragState();
    if (!canDropEntryIntoFolder(source, targetFolderRelPath)) return;
    const normTarget = targetFolderRelPath.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    const targetArg = normTarget ? `${normTarget}/${source.name}` : `/${source.name}`;
    const res = await renameEntry(source.path, targetArg);
    if (!res) return;

    showToast(
      t('toasts.movedEntry', {
        name: source.name,
        dest: normTarget || t('sidebar.workspaceRoot')
      })
    );

    if (normTarget && !expandedFolders[normTarget]) {
      toggleFolderExpanded(normTarget);
    }

    // Keep open document tab paths in sync when an open file or its ancestor folder moved
    syncRenamedDocumentPath(source.path, res.newPath);
    if (source.relPath && source.relPath !== source.path) {
      syncRenamedDocumentPath(source.relPath, res.newPath);
    }
  };

  const renderTreeNode = (node: TreeNode, depth: number): React.ReactNode => {
    const { entry, children } = node;
    const isDir = entry.kind === 'directory';
    const isExpanded = q ? true : Boolean(expandedFolders[entry.relPath]);
    const isActiveFile =
      !isDir &&
      (currentFilePath === entry.path || currentFilePath === entry.relPath);
    const isActiveFolder = isDir && activeFolderRelPath === entry.relPath;
    const isFav = favoritePaths.includes(entry.path) || favoritePaths.includes(entry.relPath);
    const isRenaming = renamingPath === entry.path;
    const isConfirmingDelete = confirmDeletePath === entry.path;
    const fileMeta = !isDir ? formatFileMeta(entry, localeMeta.dateLocale) : '';
    const canDragEntry = !isReadOnlySpace && !isRenaming && !isConfirmingDelete;
    const isDraggingThis = draggingEntry?.path === entry.path;
    const isDropTargetDir = isDir && dropFolderRelPath === entry.relPath;

    return (
      <div key={entry.path} className="select-none">
        <div
          draggable={canDragEntry}
          onDragStart={(e) => {
            if (!canDragEntry) return;
            e.stopPropagation();
            setDraggingEntry(entry);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/mindflowy-workspace-entry', entry.path);
            e.dataTransfer.setData('text/plain', entry.relPath);
          }}
          onDragEnd={clearFileDragState}
          onDragOver={(e) => {
            if (!isDir) return;
            if (!canDropEntryIntoFolder(draggingEntry, entry.relPath)) {
              e.stopPropagation();
              if (dropFolderRelPath !== null) {
                setDropFolderRelPath(null);
              }
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            if (dropFolderRelPath !== entry.relPath) {
              setDropFolderRelPath(entry.relPath);
            }
          }}
          onDragLeave={(e) => {
            if (!isDir) return;
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDropFolderRelPath((cur) => (cur === entry.relPath ? null : cur));
            }
          }}
          onDrop={(e) => {
            if (!isDir || !draggingEntry) return;
            e.preventDefault();
            e.stopPropagation();
            void handleMoveEntryToFolder(draggingEntry, entry.relPath);
          }}
          className={`group wb-row flex items-center justify-between gap-2 px-2.5 rounded-ctl text-[13.5px] cursor-pointer ${
            isDir ? 'py-2' : 'py-2.5'
          }`}
          style={{
            paddingLeft: `${10 + depth * 14}px`,
            background:
              isDropTargetDir || isActiveFile || isActiveFolder
                ? 'var(--wb-accent-soft)'
                : 'transparent',
            color:
              isDropTargetDir || isActiveFile || isActiveFolder
                ? 'var(--wb-accent)'
                : 'var(--wb-text)',
            outline: isDropTargetDir ? '1.5px dashed var(--wb-accent)' : undefined,
            outlineOffset: isDropTargetDir ? '-1.5px' : undefined,
            opacity: isDraggingThis ? 0.45 : 1
          }}
          onClick={() => {
            if (isRenaming || isConfirmingDelete) return;
            if (isDir) {
              setActiveFolderRelPath(
                activeFolderRelPath === entry.relPath ? '' : entry.relPath
              );
              toggleFolderExpanded(entry.relPath);
            } else {
              handleOpenFile(entry.path);
            }
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            {isDir ? (
              <>
                <span className="opacity-65 shrink-0">
                  {isExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                </span>
                {isExpanded ? (
                  <FolderOpen size={17} className="shrink-0" style={{ color: '#f59e0b' }} />
                ) : (
                  <Folder size={17} className="shrink-0" style={{ color: '#f59e0b' }} />
                )}
              </>
            ) : (
              <FileText
                size={17}
                className="shrink-0 ml-0.5"
                style={{ color: isActiveFile ? 'var(--wb-accent)' : 'var(--wb-text-secondary)' }}
              />
            )}

            {isRenaming ? (
              <input
                autoFocus
                value={renameDraft}
                onFocus={() => {
                  renameEditSettledRef.current = false;
                }}
                onChange={(e) => setRenameDraft(e.target.value)}
                onClick={(e) => e.stopPropagation()}
                onBlur={() => void handleCommitRename(entry)}
                onKeyDown={(e) => {
                  if (isImeComposingKeyEvent(e)) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleCommitRename(entry);
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    renameEditSettledRef.current = true;
                    setRenamingPath(null);
                  }
                }}
                className="wb-input flex-1 min-w-0 px-2 py-1 text-[13px]"
              />
            ) : isDir ? (
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="truncate font-semibold" title={entry.relPath}>
                  {entry.name}
                </span>
                <span
                  className="wb-num text-[11px] px-1.5 py-[1px] rounded-chip shrink-0 font-medium"
                  style={{
                    background: 'var(--wb-surface-muted)',
                    color: 'var(--wb-text-muted)'
                  }}
                >
                  {children.length}
                </span>
              </div>
            ) : (
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className={`truncate leading-snug ${isActiveFile ? 'font-semibold' : 'font-medium'}`}
                    title={entry.relPath}
                  >
                    {entry.name.replace(/\.[^.]+$/, '')}
                  </span>
                  {(() => {
                    if (isViewingRemote || !gitStatus?.isRepo) return null;
                    const changeKind = gitChangeByRelPath.get(entry.relPath.replace(/\\/g, '/'));
                    if (!changeKind) return null;
                    const code =
                      changeKind === 'untracked'
                        ? '?'
                        : changeKind === 'added'
                          ? 'A'
                          : changeKind === 'deleted'
                            ? 'D'
                            : changeKind === 'renamed'
                              ? 'R'
                              : changeKind === 'conflicted'
                                ? 'U'
                                : 'M';
                    const color =
                      changeKind === 'untracked'
                        ? '#d97706'
                        : changeKind === 'added'
                          ? '#10b981'
                          : changeKind === 'deleted' || changeKind === 'conflicted'
                            ? '#ef4444'
                            : changeKind === 'renamed'
                              ? '#8b5cf6'
                              : '#3b82f6';
                    return (
                      <span
                        className="text-[10px] font-mono font-bold px-1 py-[0.5px] rounded-[4px] shrink-0"
                        style={{
                          background: `${color}22`,
                          color
                        }}
                      >
                        {code}
                      </span>
                    );
                  })()}
                  {entry.ext && (
                    <span
                      className="text-[11px] font-mono px-1.5 py-[1px] rounded-chip shrink-0"
                      style={{
                        background: 'var(--wb-surface-muted)',
                        color: 'var(--wb-text-muted)'
                      }}
                    >
                      {entry.ext}
                    </span>
                  )}
                </div>
                {fileMeta && (
                  <div
                    className="wb-num text-[11.5px] mt-0.5 truncate"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {fileMeta}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action buttons */}
          {!isRenaming && !isConfirmingDelete && (
            <div
              className="hidden group-hover:flex items-center gap-0.5 shrink-0"
              onClick={(e) => e.stopPropagation()}
            >
              {isDir ? (
                !isReadOnlySpace ? (
                  <>
                    <button
                      onClick={() => handleCreateNewFileInFolder(entry.relPath)}
                      className="wb-btn p-1 rounded-chip"
                      title={t('sidebar.newMapInFolder', { folder: entry.relPath })}
                    >
                      <FilePlus2 size={13} />
                    </button>
                    <button
                      onClick={() => {
                        setCreatingFolderIn(entry.relPath);
                        setNewFolderName('');
                      }}
                      className="wb-btn p-1 rounded-chip"
                      title={t('sidebar.newSubfolder')}
                    >
                      <FolderPlus size={13} />
                    </button>
                  </>
                ) : null
              ) : (
                <>
                  <button
                    onClick={() => toggleFavorite(entry.path)}
                    className="wb-btn p-1 rounded-chip"
                    title={isFav ? t('sidebar.unfavorite') : t('sidebar.addFavorite')}
                    style={{ color: isFav ? '#f59e0b' : 'var(--wb-text-muted)' }}
                  >
                    <Star size={13} fill={isFav ? '#f59e0b' : 'none'} />
                  </button>
                  {!isReadOnlySpace && (
                    <button
                      onClick={async () => {
                        const res = await duplicateFile(entry.path);
                        if (res) showToast(t('toasts.duplicatedFile', { name: res.newName }));
                      }}
                      className="wb-btn p-1 rounded-chip"
                      title={t('common.duplicate')}
                    >
                      <Copy size={13} />
                    </button>
                  )}
                  {platformKind === 'electron' && isRemoteConnected && !isDesktopRemoteScope && (
                    <button
                      onClick={async () => {
                        try {
                          const pushed = await pushLocalFileToRemote(entry.path);
                          if (pushed) {
                            showToast(t('remote.pushedToCloud', { name: entry.name }));
                          }
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
                        }
                      }}
                      className="wb-btn p-1 rounded-chip"
                      style={{ color: 'var(--wb-accent)' }}
                      title={t('remote.pushToCloud')}
                    >
                      <CloudUpload size={13} />
                    </button>
                  )}
                  {platformKind === 'electron' && isDesktopRemoteScope && (
                    <button
                      onClick={async () => {
                        try {
                          const pulled = await pullRemoteFileToLocal(entry.path);
                          if (pulled) {
                            showToast(t('remote.pulledToLocal', { name: entry.name }));
                          }
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
                        }
                      }}
                      className="wb-btn p-1 rounded-chip"
                      style={{ color: 'var(--wb-accent)' }}
                      title={t('remote.pullToLocal')}
                    >
                      <CloudDownload size={13} />
                    </button>
                  )}
                </>
              )}
              {!isReadOnlySpace && (
                <button
                  onClick={() => {
                    setRenamingPath(entry.path);
                    setRenameDraft(isDir ? entry.name : entry.name.replace(/\.[^.]+$/, ''));
                  }}
                  className="wb-btn p-1 rounded-chip"
                  title={t('common.rename')}
                >
                  <Edit3 size={13} />
                </button>
              )}
              {platformKind === 'electron' && !isDesktopRemoteScope && (
                <button
                  onClick={() => void revealEntry(entry.path)}
                  className="wb-btn p-1 rounded-chip"
                  title={t('titlebar.menuReveal')}
                >
                  <ExternalLink size={13} />
                </button>
              )}
              {!isReadOnlySpace && (
                <button
                  onClick={() => setConfirmDeletePath(entry.path)}
                  className="wb-btn p-1 rounded-chip"
                  style={{ color: 'var(--wb-danger)' }}
                  title={t('common.delete')}
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Inline Delete Confirmation */}
        {isConfirmingDelete && (
          <div
            className="mx-1.5 my-1 px-2.5 py-2 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
            style={{
              background: 'var(--wb-danger-soft)',
              borderColor: 'var(--wb-danger-border)'
            }}
          >
            <span className="font-medium truncate" style={{ color: 'var(--wb-danger)' }}>
              {t('sidebar.confirmTrash')}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setConfirmDeletePath(null)}
                className="wb-btn px-2 py-0.5 rounded-chip border text-[11.5px]"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                {t('common.cancel')}
              </button>
              <button
                onClick={async () => {
                  setConfirmDeletePath(null);
                  const ok = await deleteEntry(entry.path);
                  if (ok) showToast(t('toasts.deletedEntry', { name: entry.name }));
                }}
                className="px-2 py-0.5 rounded-chip text-white font-semibold text-[11.5px]"
                style={{ background: 'var(--wb-danger)' }}
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        )}

        {/* Inline New Subfolder Input */}
        {isDir && creatingFolderIn === entry.relPath && (
          <div
            className="flex items-center gap-1.5 pr-2 py-1"
            style={{ paddingLeft: `${22 + depth * 14}px` }}
          >
            <Folder size={14} style={{ color: '#f59e0b' }} />
            <input
              autoFocus
              value={newFolderName}
              onFocus={() => {
                folderEditSettledRef.current = false;
              }}
              onChange={(e) => setNewFolderName(e.target.value)}
              onBlur={() => void handleCommitCreateFolder()}
              onKeyDown={(e) => {
                if (isImeComposingKeyEvent(e)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleCommitCreateFolder();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  folderEditSettledRef.current = true;
                  setCreatingFolderIn(null);
                }
              }}
              placeholder={t('sidebar.newSubfolderPlaceholder')}
              className="wb-input flex-1 min-w-0 px-2 py-1 text-[12.5px]"
            />
          </div>
        )}

        {isDir && isExpanded && children.length > 0 && (
          <div>{children.map((child) => renderTreeNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const favoriteEntries = entries.filter(
    (e) =>
      e.kind === 'file' &&
      (favoritePaths.includes(e.path) || favoritePaths.includes(e.relPath))
  );

  const effectiveWidth = clampPanelWidth('workspaceSidebar', workspaceSidebarWidth, windowWidth);

  return (
    <aside
      id="workspace-sidebar"
      className="absolute left-[8px] bottom-[8px] z-20 wb-glass-drawer rounded-panel flex flex-col overflow-hidden mf-animate-in transition-[top] duration-150"
      style={{
        width: `${effectiveWidth}px`,
        top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))'
      }}
    >
      <ResizeHandle
        panel="workspaceSidebar"
        side="right"
        width={effectiveWidth}
        onResize={(nextW) => setPanelWidth('workspaceSidebar', nextW, windowWidth)}
        onReset={() => resetPanelWidth('workspaceSidebar')}
        ariaLabel={t('sidebar.title')}
      />
      {/* Header */}
      <div
        className="px-3.5 pt-3 pb-2.5 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-center gap-1.5">
            <span className="text-[14px] font-semibold whitespace-nowrap truncate">
              {effectiveSidebarTab === 'git' ? t('gitPanel.title') : t('sidebar.title')}
            </span>
            {effectiveSidebarTab === 'files' ? (
              <span
                className="wb-num text-[11.5px] px-1.5 py-[1px] rounded-chip font-medium shrink-0"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                {entries.filter((e) => e.kind === 'file').length}
              </span>
            ) : gitStatus?.isRepo && gitChanges.length > 0 ? (
              <span
                className="wb-num text-[11.5px] px-1.5 py-[1px] rounded-chip font-medium shrink-0"
                style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
              >
                {gitChanges.length}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {effectiveSidebarTab === 'files' && !isReadOnlySpace && (
              <>
                <button
                  onClick={() => handleCreateNewFileInFolder(activeFolderRelPath)}
                  className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                  style={{ color: 'var(--wb-text-secondary)' }}
                  title={
                    activeFolderRelPath
                      ? t('sidebar.newMapInFolder', { folder: activeFolderRelPath })
                      : t('sidebar.newMap')
                  }
                >
                  <FilePlus2 size={15} />
                </button>
                <button
                  onClick={() => {
                    setCreatingFolderIn(activeFolderRelPath || '');
                    setNewFolderName('');
                  }}
                  className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                  style={{ color: 'var(--wb-text-secondary)' }}
                  title={t('sidebar.newFolder')}
                >
                  <FolderPlus size={15} />
                </button>
              </>
            )}
            {effectiveSidebarTab === 'files' && (
              <button
                onClick={() => void refreshWorkspace()}
                className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                style={{ color: 'var(--wb-text-secondary)' }}
                title={t('sidebar.refreshList')}
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              </button>
            )}
            {effectiveSidebarTab === 'files' && isMindmapsAutoSync && (
              <button
                disabled={mindmapSyncing}
                onClick={async () => {
                  const sum = await runMindmapsBidirectionalSync();
                  await refreshWorkspace();
                  if (sum && !sum.skipped) {
                    showToast(
                      t('liveSync.syncSummaryToast', {
                        up: sum.uploaded.length,
                        down: sum.downloaded.length,
                        conflicts: sum.conflicts.length
                      })
                    );
                  }
                }}
                className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-50"
                style={{ color: 'var(--wb-accent)' }}
                title={t('liveSync.syncMindmapsTooltip')}
              >
                <Cloud size={14} className={mindmapSyncing ? 'animate-pulse' : ''} />
              </button>
            )}
            <button
              onClick={() => setWorkspaceSidebarOpen(false)}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('sidebar.collapse', { mod: modSymbol })}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Primary Sidebar Mode Switcher: Files / Git (Desktop) */}
        {showGitMode && (
          <FluidSegmentedControl
            variant="rounded"
            size="sm"
            fullWidth
            accentActive
            value={effectiveSidebarTab}
            onChange={(next) => setSidebarTab(next as SidebarTab)}
            ariaLabel={t('sidebar.title')}
            options={[
              {
                id: 'files',
                label: t('sidebar.tabFiles'),
                icon: <Folder size={13} />
              },
              {
                id: 'git',
                label:
                  gitStatus?.isRepo && gitChanges.length > 0
                    ? `${t('sidebar.tabGit')} (${gitChanges.length})`
                    : t('sidebar.tabGit'),
                icon: <GitBranch size={13} />
              }
            ]}
          />
        )}

        {/* Dual Workspace Scope Switcher on Desktop (only when account/cloud features enabled) */}
        {effectiveSidebarTab === 'files' && desktopCloudAllowed && isRemoteConnected && (
          <FluidSegmentedControl
            variant="rounded"
            size="sm"
            accentActive
            className="w-full"
            value={activeWorkspaceScope}
            onChange={(next) => {
              setActiveWorkspaceScope(next as WorkspaceScope);
              setActiveFolderRelPath('');
              void refreshWorkspace();
            }}
            ariaLabel={t('sidebar.title')}
            options={[
              { id: 'local', label: t('remote.scopeLocal'), icon: <HardDrive size={12} /> },
              { id: 'remote', label: t('remote.scopeCloud'), icon: <Cloud size={12} /> }
            ]}
          />
        )}

        {effectiveSidebarTab === 'files' && desktopCloudAllowed && !isRemoteConnected && (
          <button
            type="button"
            onClick={() => openSettingsSection('account')}
            className="wb-btn w-full h-7 px-2 rounded-ctl border flex items-center justify-center gap-1.5 text-[11.5px] font-medium"
            style={{
              borderColor: 'var(--wb-border)',
              background: 'var(--wb-well)',
              color: 'var(--wb-accent)'
            }}
          >
            <Cloud size={13} />
            <span>{t('remote.connectHintBtn')}</span>
          </button>
        )}

        {/* Team Shared Space Switcher (Multi-user Remote Workspace) */}
        {effectiveSidebarTab === 'files' && showTeamSpaceSwitcher && (
          <div className="flex items-center gap-1.5">
            <SelectControl
              value={activeRemoteSpaceId || ''}
              onChange={(val) => {
                const nextId = val || null;
                setActiveRemoteSpaceId(nextId);
                setActiveFolderRelPath('');
                void refreshWorkspace();
              }}
              className="flex-1 min-w-0 h-7 text-[12px]"
              ariaLabel={t('teamSpaces.switcherLabel')}
              options={[
                { value: '', label: t('teamSpaces.personalSpace') },
                ...teamSpaces.map((sp) => ({
                  value: sp.id,
                  label: `${sp.name}${!sp.canWrite ? ` (${t('teamSpaces.readOnlyBadge')})` : ''}`
                }))
              ]}
            />
            <button
              type="button"
              onClick={() => openModal('teamSpaces')}
              className="wb-btn w-7 h-7 rounded-ctl border flex items-center justify-center shrink-0"
              style={{
                borderColor: 'var(--wb-border)',
                color: 'var(--wb-text-secondary)'
              }}
              title={t('teamSpaces.manageBtn')}
            >
              <Users size={13} />
            </button>
          </div>
        )}

        {effectiveSidebarTab === 'files' && isReadOnlySpace && (
          <div
            className="px-2 py-1 rounded-ctl text-[11px] font-medium flex items-center gap-1.5"
            style={{ background: 'rgba(245, 158, 11, 0.12)', color: '#d97706' }}
          >
            <Users size={12} className="shrink-0" />
            <span className="truncate">{t('teamSpaces.readOnlySidebarHint')}</span>
          </div>
        )}

        {workspaceInfo.canChangeRoot ? (
          <button
            onClick={async () => {
              const ok = await chooseWorkspaceDirectory();
              if (ok) showToast(t('toasts.workspaceSwitched'));
            }}
            className="wb-btn group w-full h-7 px-2 rounded-ctl flex items-center justify-between gap-1.5 text-left border"
            style={{
              background: 'var(--wb-well)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-text-secondary)'
            }}
            title={`${workspaceInfo.label}\n${t('sidebar.chooseDir')}`}
          >
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              <FolderOpen size={13} className="shrink-0" style={{ color: '#f59e0b' }} />
              <span className="text-[12px] truncate">
                {formatWorkspacePathLabel(workspaceInfo.label)}
              </span>
            </span>
            <FolderCog
              size={13}
              className="shrink-0 opacity-60 group-hover:opacity-100 transition-opacity"
            />
          </button>
        ) : (
          <div
            className="flex items-center gap-1.5 text-[12px] truncate"
            style={{ color: 'var(--wb-text-muted)' }}
            title={workspaceInfo.label}
          >
            <FolderOpen size={13} className="shrink-0 opacity-70" />
            <span className="truncate">{workspaceInfo.label}</span>
          </div>
        )}
      </div>

      {/* Git Tool Window Mode */}
      {effectiveSidebarTab === 'git' ? (
        <GitSidebarPanel />
      ) : (
        <>
      {/* Search & Sort Bar */}
      <div
        className="px-3 py-2.5 border-b flex items-center gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="wb-input flex-1 h-9 flex items-center gap-1.5 px-2.5">
          <Search size={14} className="shrink-0" style={{ color: 'var(--wb-text-muted)' }} />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('sidebar.filterPlaceholder')}
            className="wb-input-bare bg-transparent outline-none text-[13px] w-full"
            style={{ color: 'var(--wb-text)' }}
          />
          {searchQuery && (
            <button onClick={() => setSearchQuery('')} className="opacity-60 hover:opacity-100">
              <X size={14} />
            </button>
          )}
        </div>

        <SelectControl
          value={sortBy}
          onChange={(val) => setSortBy(val as typeof sortBy)}
          className="h-9 text-[13px] shrink-0"
          style={{ color: 'var(--wb-text-secondary)' }}
          title={t('sidebar.sortLabel')}
          ariaLabel={t('sidebar.sortLabel')}
          align="right"
          menuMinWidth={128}
          options={[
            { value: 'updatedAt', label: t('sidebar.sortTime') },
            { value: 'name', label: t('sidebar.sortName') },
            { value: 'size', label: t('sidebar.sortSize') }
          ]}
        />
      </div>

      {/* Main Scrollable File Tree */}
      <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-4">
        {/* Favorites Section */}
        {favoriteEntries.length > 0 && !q && (
          <div className="space-y-1">
            <div
              className="px-2 py-1 text-[12px] font-semibold flex items-center gap-1.5"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              <Star size={13} fill="#f59e0b" color="#f59e0b" />
              <span>{t('sidebar.favorites')}</span>
            </div>
            {favoriteEntries.map((fav) => {
              const active =
                currentFilePath === fav.path || currentFilePath === fav.relPath;
              return (
                <div
                  key={`fav-${fav.path}`}
                  onClick={() => handleOpenFile(fav.path)}
                  className="group wb-row flex items-center justify-between gap-2 px-2.5 py-2 rounded-ctl text-[13.5px] cursor-pointer"
                  style={{
                    background: active ? 'var(--wb-accent-soft)' : undefined,
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text)'
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Star size={15} fill="#f59e0b" color="#f59e0b" className="shrink-0" />
                    <span className="truncate font-medium">
                      {fav.name.replace(/\.[^.]+$/, '')}
                    </span>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(fav.path);
                    }}
                    className="wb-btn hidden group-hover:flex p-1 rounded-chip"
                    style={{ color: 'var(--wb-text-muted)' }}
                    title={t('sidebar.removeFavorite')}
                  >
                    <X size={13} />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Workspace Files & Folders */}
        <div
          className="space-y-1 rounded-ctl transition-colors"
          onDragOver={(e) => {
            if (!canDropEntryIntoFolder(draggingEntry, '')) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            if (dropFolderRelPath !== '') {
              setDropFolderRelPath('');
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDropFolderRelPath((cur) => (cur === '' ? null : cur));
            }
          }}
          onDrop={(e) => {
            if (!draggingEntry || !canDropEntryIntoFolder(draggingEntry, '')) return;
            e.preventDefault();
            void handleMoveEntryToFolder(draggingEntry, '');
          }}
          style={
            dropFolderRelPath === ''
              ? {
                  background: 'var(--wb-accent-soft)',
                  outline: '1.5px dashed var(--wb-accent)',
                  outlineOffset: '2px'
                }
              : undefined
          }
        >
          <div
            className="px-2 py-1 text-[12px] font-semibold flex items-center justify-between"
            style={{ color: dropFolderRelPath === '' ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
          >
            <span className="flex items-center gap-1.5 truncate">
              <Folder size={13} className="shrink-0" />
              <span className="truncate">
                {dropFolderRelPath === ''
                  ? t('sidebar.dropToRootHint')
                  : `${t('sidebar.directory')}${activeFolderRelPath ? ` · ${activeFolderRelPath}` : ''}`}
              </span>
            </span>
            {activeFolderRelPath && (
              <button
                onClick={() => setActiveFolderRelPath('')}
                className="text-[12px] hover:underline shrink-0"
                style={{ color: 'var(--wb-accent)' }}
              >
                {t('sidebar.backToRoot')}
              </button>
            )}
          </div>

          {creatingFolderIn === '' && (
            <div className="flex items-center gap-2 px-2.5 py-1.5">
              <Folder size={16} style={{ color: '#f59e0b' }} />
              <input
                autoFocus
                value={newFolderName}
                onFocus={() => {
                  folderEditSettledRef.current = false;
                }}
                onChange={(e) => setNewFolderName(e.target.value)}
                onBlur={() => void handleCommitCreateFolder()}
                onKeyDown={(e) => {
                  if (isImeComposingKeyEvent(e)) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void handleCommitCreateFolder();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    folderEditSettledRef.current = true;
                    setCreatingFolderIn(null);
                  }
                }}
                placeholder={t('sidebar.newFolderPlaceholder')}
                className="wb-input flex-1 min-w-0 px-2.5 py-1.5 text-[13px]"
              />
            </div>
          )}

          {treeRoots.map((node) => renderTreeNode(node, 0))}

          {treeRoots.length === 0 && !loading && (
            <div
              className="text-center py-6 px-3 rounded-card border border-dashed text-[13px] space-y-2.5"
              style={{
                borderColor: 'var(--wb-border)',
                color: 'var(--wb-text-muted)'
              }}
            >
              <div>{q ? t('sidebar.noMatches') : t('sidebar.emptyWorkspace')}</div>
              {!q && (
                <button
                  onClick={() => void saveWorkbook(false)}
                  className="wb-primary-btn h-9 px-3.5 rounded-ctl text-[13px] font-medium"
                >
                  {t('sidebar.saveCurrentToWorkspace')}
                </button>
              )}
            </div>
          )}
        </div>

        {/* Recent Files Section */}
        {recentFiles.length > 0 && !q && (
          <div className="pt-3 border-t space-y-1" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="px-2 py-1 flex items-center justify-between">
              <button
                onClick={() => setRecentsOpen((v) => !v)}
                className="text-[12px] font-semibold flex items-center gap-1.5"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                <Clock size={13} />
                <span>{t('sidebar.recentCount', { count: recentFiles.length })}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await clearRecents();
                  showToast(t('toasts.recentsCleared'));
                }}
                className="text-[12px] hover:underline cursor-pointer"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {t('common.clear')}
              </button>
            </div>
            {recentsOpen &&
              recentFiles.slice(0, 8).map((rf) => {
                const fileName = rf.split(/[/\\]/).pop() || rf;
                const active = currentFilePath === rf;
                return (
                  <div
                    key={`rec-${rf}`}
                    onClick={() => handleOpenFile(rf)}
                    className="wb-btn group w-full px-2.5 py-2 rounded-ctl text-left text-[13.5px] flex items-center justify-between gap-2 cursor-pointer"
                    style={{
                      color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                    }}
                    title={rf}
                  >
                    <span className="flex items-center gap-2.5 min-w-0 flex-1">
                      <Clock size={15} className="shrink-0 opacity-60" />
                      <span className="truncate">{fileName.replace(/\.[^.]+$/, '')}</span>
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeRecent(rf);
                      }}
                      className="wb-btn w-5 h-5 rounded-chip flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 shrink-0 transition-opacity"
                      style={{ color: 'var(--wb-text-muted)' }}
                      title={t('home.removeRecentTooltip')}
                      aria-label={t('home.removeRecentTooltip')}
                    >
                      <X size={12} />
                    </button>
                  </div>
                );
              })}
          </div>
        )}

        {/* Collapsible Workspace Trash Section */}
        {!q && (
          <div className="pt-3 border-t space-y-1.5" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="px-2 py-1 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const nextOpen = !trashOpen;
                  setTrashOpen(nextOpen);
                  if (nextOpen) {
                    void refreshTrash();
                  } else {
                    setConfirmEmptyTrash(false);
                    setConfirmPermanentTrashId(null);
                  }
                }}
                className="text-[12px] font-semibold flex items-center gap-1.5 min-w-0"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                <span className="opacity-70 shrink-0">
                  {trashOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </span>
                <Trash2 size={13} className="shrink-0" />
                <span className="truncate">{t('sidebar.trashTitle')}</span>
                <span
                  className="wb-num text-[10.5px] px-1.5 py-[1px] rounded-chip shrink-0 font-medium"
                  style={{
                    background:
                      trashEntries.length > 0 ? 'var(--wb-danger-soft)' : 'var(--wb-surface-muted)',
                    color: trashEntries.length > 0 ? 'var(--wb-danger)' : 'var(--wb-text-muted)'
                  }}
                >
                  {trashEntries.length}
                </span>
              </button>

              {trashOpen && trashEntries.length > 0 && !isReadOnlySpace && !confirmEmptyTrash && (
                <button
                  type="button"
                  onClick={() => setConfirmEmptyTrash(true)}
                  className="text-[11.5px] font-medium hover:underline shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-danger)' }}
                >
                  {t('sidebar.trashEmptyAll')}
                </button>
              )}
            </div>

            {trashOpen && confirmEmptyTrash && (
              <div
                className="mx-1 px-2.5 py-2 rounded-ctl border space-y-1.5 text-[11.5px]"
                style={{
                  background: 'var(--wb-danger-soft)',
                  borderColor: 'var(--wb-danger-border)'
                }}
              >
                <div className="font-medium leading-snug" style={{ color: 'var(--wb-danger)' }}>
                  {t('sidebar.trashConfirmEmpty')}
                </div>
                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmEmptyTrash(false)}
                    className="wb-btn px-2 py-0.5 rounded-chip border text-[11px]"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setConfirmEmptyTrash(false);
                      setConfirmPermanentTrashId(null);
                      try {
                        const count = await emptyTrash();
                        showToast(t('toasts.trashEmptied', { count }));
                      } catch (err) {
                        showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
                      }
                    }}
                    className="px-2 py-0.5 rounded-chip text-white font-semibold text-[11px]"
                    style={{ background: 'var(--wb-danger)' }}
                  >
                    {t('common.confirm')}
                  </button>
                </div>
              </div>
            )}

            {trashOpen && trashEntries.length === 0 && (
              <div
                className="px-3 py-2 text-[12px] text-center rounded-ctl"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {t('sidebar.trashEmpty')}
              </div>
            )}

            {trashOpen &&
              trashEntries.map((item) => {
                const isConfirmingPerm = confirmPermanentTrashId === item.id;
                return (
                  <div key={item.id} className="space-y-1">
                    <div
                      className="group wb-row flex items-center justify-between gap-2 px-2.5 py-2 rounded-ctl text-[12.5px]"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {item.kind === 'directory' ? (
                          <Folder size={15} className="shrink-0 opacity-75" style={{ color: '#f59e0b' }} />
                        ) : (
                          <FileText size={15} className="shrink-0 opacity-65" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium" title={item.originalRelPath}>
                            {item.name}
                          </div>
                          <div
                            className="text-[11px] truncate"
                            style={{ color: 'var(--wb-text-muted)' }}
                            title={`${item.originalRelPath} · ${formatDate(item.deletedAt, true)}`}
                          >
                            {item.originalRelPath} · {formatDate(item.deletedAt)}
                          </div>
                        </div>
                      </div>

                      {!isReadOnlySpace && !isConfirmingPerm && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await restoreFromTrash(item.id);
                                if (res) {
                                  const displayName = res.restoredPath.split(/[/\\]/).pop() || item.name;
                                  showToast(
                                    res.renamed
                                      ? t('toasts.trashRestoredRenamed', { name: displayName })
                                      : t('toasts.trashRestored', { name: displayName })
                                  );
                                }
                              } catch (err) {
                                showToast(
                                  err instanceof Error ? err.message : t('toasts.serverLoadFailed')
                                );
                              }
                            }}
                            className="wb-btn p-1 rounded-chip"
                            style={{ color: 'var(--wb-accent)' }}
                            title={t('sidebar.trashRestore')}
                          >
                            <RotateCcw size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmPermanentTrashId(item.id)}
                            className="wb-btn p-1 rounded-chip"
                            style={{ color: 'var(--wb-danger)' }}
                            title={t('sidebar.trashDeletePermanent')}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      )}
                    </div>

                    {isConfirmingPerm && (
                      <div
                        className="mx-1 px-2.5 py-1.5 rounded-ctl border flex items-center justify-between gap-2 text-[11.5px]"
                        style={{
                          background: 'var(--wb-danger-soft)',
                          borderColor: 'var(--wb-danger-border)'
                        }}
                      >
                        <span className="font-medium truncate" style={{ color: 'var(--wb-danger)' }}>
                          {t('sidebar.trashConfirmPermanentDelete')}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmPermanentTrashId(null)}
                            className="wb-btn px-2 py-0.5 rounded-chip border text-[11px]"
                            style={{ borderColor: 'var(--wb-border)' }}
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              setConfirmPermanentTrashId(null);
                              try {
                                const ok = await permanentlyDeleteFromTrash(item.id);
                                if (ok) {
                                  showToast(t('toasts.trashDeletedPermanent', { name: item.name }));
                                }
                              } catch (err) {
                                showToast(
                                  err instanceof Error ? err.message : t('toasts.serverLoadFailed')
                                );
                              }
                            }}
                            className="px-2 py-0.5 rounded-chip text-white font-semibold text-[11px]"
                            style={{ background: 'var(--wb-danger)' }}
                          >
                            {t('common.confirm')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        )}

        {/* Quick Create Card (anchors cleanly near bottom when file list is short) */}
        {!q && (
          <div className="mt-auto pt-2">
            <div className="wb-card rounded-card p-3 space-y-1.5">
              <div
                className="px-1 pb-1 text-[12px] font-semibold"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {t('home.quickCreate')}
              </div>
              <button
                onClick={() => handleCreateNewFileInFolder(activeFolderRelPath)}
                className="wb-btn w-full h-9 px-2.5 rounded-ctl text-[13px] font-medium flex items-center gap-2.5 text-left"
                style={{ color: 'var(--wb-text)' }}
              >
                <FilePlus2 size={16} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
                <span className="truncate">{t('titlebar.menuNewBlank')}</span>
              </button>
              <button
                onClick={() => openModal('templates')}
                className="wb-btn w-full h-9 px-2.5 rounded-ctl text-[13px] font-medium flex items-center gap-2.5 text-left"
                style={{ color: 'var(--wb-text)' }}
              >
                <LayoutTemplate size={16} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
                <span className="truncate">{t('titlebar.menuNewTemplate')}</span>
              </button>
              <button
                onClick={() => openModal('aiGenerate')}
                className="wb-btn w-full h-9 px-2.5 rounded-ctl text-[13px] font-medium flex items-center gap-2.5 text-left"
                style={{ color: 'var(--wb-accent)' }}
              >
                <Sparkles size={16} className="shrink-0" />
                <span className="truncate">{t('titlebar.menuAiGenerate')}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Footer Actions */}
      <div
        className="wb-well p-2.5 border-t grid grid-cols-2 gap-2 shrink-0"
        style={{
          borderColor: 'var(--wb-border)'
        }}
      >
        <button
          onClick={() => openModal('home')}
          className="wb-secondary-btn h-9 px-3 rounded-ctl text-[13px] font-medium flex items-center justify-center gap-1.5"
        >
          <LayoutGrid size={15} />
          <span>{t('sidebar.homeBtn')}</span>
        </button>
        <button
          onClick={() => openModal('versionHistory')}
          className="wb-secondary-btn h-9 px-3 rounded-ctl text-[13px] font-medium flex items-center justify-center gap-1.5"
        >
          <History size={15} />
          <span>{t('sidebar.historyBtn')}</span>
        </button>
      </div>
        </>
      )}
    </aside>
  );
};
