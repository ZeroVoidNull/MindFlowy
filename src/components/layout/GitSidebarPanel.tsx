import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpFromLine,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CloudDownload,
  Copy,
  FileCode2,
  FileDiff,
  FolderGit2,
  GitBranch,
  GitCommitHorizontal,
  GitMerge,
  Globe,
  HardDrive,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import type {
  GitBranchInfo,
  GitChangeKind,
  GitCommitFileStat,
  GitFileChange
} from '../../core/sync/gitSyncTypes';
import { getModPrefix, isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useGitStore, getEffectiveGitChanges, type GitSidebarSubTab } from '../../store/useGitStore';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';

const OPEN_IN_EDITOR_EXTS = new Set([
  '.mm',
  '.xmind',
  '.md',
  '.opml',
  '.canvas',
  '.mmap',
  '.mmd',
  '.mermaid',
  '.mfenc'
]);

function canOpenPathInEditor(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return false;
  return OPEN_IN_EDITOR_EXTS.has(lower.slice(dot));
}

function splitFilePath(relPath: string): { fileName: string; dirPath: string } {
  const norm = relPath.replace(/\\/g, '/');
  const idx = norm.lastIndexOf('/');
  if (idx < 0) return { fileName: norm, dirPath: '' };
  return { fileName: norm.slice(idx + 1), dirPath: norm.slice(0, idx) };
}

function getChangeBadgeMeta(
  kind: GitChangeKind,
  t: ReturnType<typeof useI18n>['t']
): { code: string; label: string; color: string; bg: string } {
  switch (kind) {
    case 'added':
      return {
        code: 'A',
        label: t('gitPanel.statusAdded'),
        color: '#10b981',
        bg: 'rgba(16, 185, 129, 0.14)'
      };
    case 'deleted':
      return {
        code: 'D',
        label: t('gitPanel.statusDeleted'),
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.13)'
      };
    case 'renamed':
      return {
        code: 'R',
        label: t('gitPanel.statusRenamed'),
        color: '#8b5cf6',
        bg: 'rgba(139, 92, 246, 0.14)'
      };
    case 'copied':
      return {
        code: 'C',
        label: t('gitPanel.statusCopied'),
        color: '#06b6d4',
        bg: 'rgba(6, 182, 212, 0.14)'
      };
    case 'untracked':
      return {
        code: '?',
        label: t('gitPanel.statusUntracked'),
        color: '#d97706',
        bg: 'rgba(245, 158, 11, 0.14)'
      };
    case 'conflicted':
      return {
        code: 'U',
        label: t('gitPanel.statusConflicted'),
        color: '#ef4444',
        bg: 'rgba(239, 68, 68, 0.16)'
      };
    default:
      return {
        code: 'M',
        label: t('gitPanel.statusModified'),
        color: '#3b82f6',
        bg: 'rgba(59, 130, 246, 0.14)'
      };
  }
}

function getCommitFileBadgeMeta(status: GitCommitFileStat['status']): {
  code: string;
  color: string;
  bg: string;
} {
  switch (status) {
    case 'A':
      return { code: 'A', color: '#10b981', bg: 'rgba(16, 185, 129, 0.14)' };
    case 'D':
      return { code: 'D', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.13)' };
    case 'R':
      return { code: 'R', color: '#8b5cf6', bg: 'rgba(139, 92, 246, 0.14)' };
    case 'C':
      return { code: 'C', color: '#06b6d4', bg: 'rgba(6, 182, 212, 0.14)' };
    case 'U':
      return { code: 'U', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.16)' };
    default:
      return { code: status || 'M', color: '#3b82f6', bg: 'rgba(59, 130, 246, 0.14)' };
  }
}

interface TriCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  ariaLabel: string;
}

const TriCheckbox: React.FC<TriCheckboxProps> = ({
  checked,
  indeterminate = false,
  onChange,
  ariaLabel
}) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={indeterminate ? 'mixed' : checked}
    aria-label={ariaLabel}
    onClick={(e) => {
      e.stopPropagation();
      onChange();
    }}
    className="w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors cursor-pointer"
    style={{
      borderColor: checked || indeterminate ? 'var(--wb-accent)' : 'var(--wb-border-strong)',
      background: checked || indeterminate ? 'var(--wb-accent)' : 'transparent',
      color: '#ffffff'
    }}
  >
    {indeterminate ? <Minus size={11} strokeWidth={2.5} /> : checked ? <Check size={11} strokeWidth={2.5} /> : null}
  </button>
);

export const GitSidebarPanel: React.FC = () => {
  const { t, formatDate } = useI18n();
  const osPlatform = useUIStore((s) => s.osPlatform);
  const platformKind = useUIStore((s) => s.platformKind);
  const accountFeaturesEnabled = useUIStore((s) => s.accountFeaturesEnabled);
  const showToast = useUIStore((s) => s.showToast);

  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const activeWorkspaceScope = useRemoteServerStore((s) => s.activeWorkspaceScope);
  const setActiveWorkspaceScope = useRemoteServerStore((s) => s.setActiveWorkspaceScope);

  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);

  const status = useGitStore((s) => s.status);
  const branches = useGitStore((s) => s.branches);
  const commits = useGitStore((s) => s.commits);
  const stashes = useGitStore((s) => s.stashes);
  const selectedFiles = useGitStore((s) => s.selectedFiles);
  const commitMessage = useGitStore((s) => s.commitMessage);
  const amendMode = useGitStore((s) => s.amendMode);
  const activeTab = useGitStore((s) => s.activeTab);
  const logSearchQuery = useGitStore((s) => s.logSearchQuery);
  const loading = useGitStore((s) => s.loading);
  const busyAction = useGitStore((s) => s.busyAction);
  const expandedCommitHash = useGitStore((s) => s.expandedCommitHash);
  const commitDetailCache = useGitStore((s) => s.commitDetailCache);
  const commitDetailLoading = useGitStore((s) => s.commitDetailLoading);

  const refreshAll = useGitStore((s) => s.refreshAll);
  const refreshLog = useGitStore((s) => s.refreshLog);
  const setActiveTab = useGitStore((s) => s.setActiveTab);
  const setCommitMessage = useGitStore((s) => s.setCommitMessage);
  const setAmendMode = useGitStore((s) => s.setAmendMode);
  const setLogSearchQuery = useGitStore((s) => s.setLogSearchQuery);
  const toggleFileSelected = useGitStore((s) => s.toggleFileSelected);
  const setGroupSelected = useGitStore((s) => s.setGroupSelected);
  const selectAllChanged = useGitStore((s) => s.selectAllChanged);
  const initRepo = useGitStore((s) => s.initRepo);
  const fetchRemote = useGitStore((s) => s.fetchRemote);
  const pullRemote = useGitStore((s) => s.pullRemote);
  const pushRemote = useGitStore((s) => s.pushRemote);
  const commitSelected = useGitStore((s) => s.commitSelected);
  const discardFiles = useGitStore((s) => s.discardFiles);
  const checkoutBranch = useGitStore((s) => s.checkoutBranch);
  const deleteBranch = useGitStore((s) => s.deleteBranch);
  const mergeBranch = useGitStore((s) => s.mergeBranch);
  const setRemoteUrl = useGitStore((s) => s.setRemoteUrl);
  const createStash = useGitStore((s) => s.createStash);
  const applyStash = useGitStore((s) => s.applyStash);
  const dropStash = useGitStore((s) => s.dropStash);
  const toggleCommitDetail = useGitStore((s) => s.toggleCommitDetail);
  const openDiff = useGitStore((s) => s.openDiff);

  const [branchMenuOpen, setBranchMenuOpen] = useState(false);
  const [branchFilter, setBranchFilter] = useState('');
  const [creatingBranch, setCreatingBranch] = useState(false);
  const [newBranchName, setNewBranchName] = useState('');
  const [confirmDeleteBranchName, setConfirmDeleteBranchName] = useState<string | null>(null);

  const [remoteEditorOpen, setRemoteEditorOpen] = useState(false);
  const [remoteUrlDraft, setRemoteUrlDraft] = useState('');

  const [trackedExpanded, setTrackedExpanded] = useState(true);
  const [untrackedExpanded, setUntrackedExpanded] = useState(true);
  const [confirmRollbackPath, setConfirmRollbackPath] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const [branchFromCommitHash, setBranchFromCommitHash] = useState<string | null>(null);
  const [commitBranchDraft, setCommitBranchDraft] = useState('');

  const [stashMessageDraft, setStashMessageDraft] = useState('');
  const [confirmDropStashRef, setConfirmDropStashRef] = useState<string | null>(null);

  const branchPopoverRef = useRef<HTMLDivElement | null>(null);

  const isDesktopRemoteScope =
    platformKind === 'electron' &&
    accountFeaturesEnabled &&
    connectionStatus === 'connected' &&
    activeWorkspaceScope === 'remote';

  useEffect(() => {
    if (!isDesktopRemoteScope) {
      void refreshAll();
    }
  }, [isDesktopRemoteScope, workspaceInfo.rootPath, refreshAll]);

  useEffect(() => {
    if (!branchMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (branchPopoverRef.current && !branchPopoverRef.current.contains(e.target as Node)) {
        setBranchMenuOpen(false);
        setCreatingBranch(false);
        setConfirmDeleteBranchName(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBranchMenuOpen(false);
        setCreatingBranch(false);
        setConfirmDeleteBranchName(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [branchMenuOpen]);

  const allChanges = useMemo(() => getEffectiveGitChanges(status), [status]);
  const trackedChanges = useMemo(
    () => allChanges.filter((c) => c.kind !== 'untracked'),
    [allChanges]
  );
  const untrackedChanges = useMemo(
    () => allChanges.filter((c) => c.kind === 'untracked'),
    [allChanges]
  );

  const selectedCount = useMemo(
    () => allChanges.filter((c) => selectedFiles[c.path]).length,
    [allChanges, selectedFiles]
  );

  const trackedSelectedCount = useMemo(
    () => trackedChanges.filter((c) => selectedFiles[c.path]).length,
    [trackedChanges, selectedFiles]
  );

  const untrackedSelectedCount = useMemo(
    () => untrackedChanges.filter((c) => selectedFiles[c.path]).length,
    [untrackedChanges, selectedFiles]
  );

  const localBranches = useMemo(() => {
    const q = branchFilter.trim().toLowerCase();
    return branches.filter((b) => !b.isRemote && (!q || b.name.toLowerCase().includes(q)));
  }, [branches, branchFilter]);

  const remoteBranches = useMemo(() => {
    const q = branchFilter.trim().toLowerCase();
    return branches.filter((b) => b.isRemote && (!q || b.name.toLowerCase().includes(q)));
  }, [branches, branchFilter]);

  const modSymbol = getModPrefix(osPlatform);
  const isBusy = busyAction !== null;

  const resolveAbsFilePath = (relPath: string): string => {
    const root = workspaceInfo.rootPath;
    if (!root) return relPath;
    const sep = osPlatform === 'win32' ? '\\' : '/';
    const cleanRoot = root.replace(/[/\\]+$/, '');
    const cleanRel = relPath.replace(/^[/\\]+/, '').replace(/[/\\]/g, sep);
    return `${cleanRoot}${sep}${cleanRel}`;
  };

  const handleOpenChangedFile = (relPath: string) => {
    void openWorkspaceFile(resolveAbsFilePath(relPath));
  };

  const handleInitRepo = async () => {
    setLocalError(null);
    const res = await initRepo();
    if (res.ok) {
      showToast(t('cloudSync.gitInitSuccess'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleFetch = async () => {
    setLocalError(null);
    const res = await fetchRemote();
    if (res.ok) {
      showToast(t('gitPanel.fetchedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handlePull = async () => {
    setLocalError(null);
    const res = await pullRemote();
    if (res.ok) {
      showToast(t('cloudSync.gitPullSuccess'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handlePush = async () => {
    setLocalError(null);
    const res = await pushRemote();
    if (res.ok) {
      showToast(t('gitPanel.pushedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleCommit = async (push: boolean) => {
    setLocalError(null);
    if (!commitMessage.trim()) {
      setLocalError(t('gitPanel.commitEmptyToast'));
      return;
    }
    if (selectedCount === 0 && !amendMode) {
      setLocalError(t('gitPanel.noFilesSelectedToast'));
      return;
    }
    const res = await commitSelected({ push });
    if (res.ok) {
      showToast(
        push && status?.remoteUrl
          ? t('gitPanel.committedAndPushedToast')
          : t('gitPanel.committedToast')
      );
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleRollbackFile = async (relPath: string) => {
    setConfirmRollbackPath(null);
    setLocalError(null);
    const res = await discardFiles([relPath]);
    if (res.ok) {
      showToast(t('gitPanel.rollbackDoneToast', { count: 1 }));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleSwitchBranch = async (branch: GitBranchInfo) => {
    if (branch.current) {
      setBranchMenuOpen(false);
      return;
    }
    setLocalError(null);
    const res = await checkoutBranch({ branch: branch.name, isRemote: branch.isRemote });
    if (res.ok) {
      setBranchMenuOpen(false);
      showToast(t('gitPanel.branchSwitchedToast', { branch: res.status?.branch || branch.name }));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleCreateBranch = async (startPoint?: string) => {
    const clean = (startPoint ? commitBranchDraft : newBranchName).trim();
    if (!clean) return;
    setLocalError(null);
    const res = await checkoutBranch({ branch: clean, create: true, startPoint });
    if (res.ok) {
      setCreatingBranch(false);
      setNewBranchName('');
      setBranchMenuOpen(false);
      setBranchFromCommitHash(null);
      setCommitBranchDraft('');
      showToast(t('gitPanel.branchCreatedToast', { branch: clean }));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleMergeBranch = async (branchName: string) => {
    setLocalError(null);
    const res = await mergeBranch(branchName);
    if (res.ok) {
      setBranchMenuOpen(false);
      showToast(t('gitPanel.branchMergedToast', { branch: branchName }));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleDeleteBranch = async (branchName: string, force = false) => {
    setConfirmDeleteBranchName(null);
    setLocalError(null);
    const res = await deleteBranch(branchName, force);
    if (res.ok) {
      showToast(t('gitPanel.branchDeletedToast', { branch: branchName }));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleSaveRemote = async () => {
    const clean = remoteUrlDraft.trim();
    if (!clean) return;
    setLocalError(null);
    const res = await setRemoteUrl(clean, 'origin');
    if (res.ok) {
      setRemoteEditorOpen(false);
      showToast(t('gitPanel.remoteSavedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleCreateStash = async (customMsg?: string) => {
    setLocalError(null);
    const res = await createStash(customMsg);
    if (res.ok) {
      setStashMessageDraft('');
      showToast(t('gitPanel.stashSavedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleApplyStash = async (stashRef: string, pop: boolean) => {
    setLocalError(null);
    const res = await applyStash(stashRef, pop);
    if (res.ok) {
      showToast(pop ? t('gitPanel.stashPoppedToast') : t('gitPanel.stashAppliedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleDropStash = async (stashRef: string) => {
    setConfirmDropStashRef(null);
    setLocalError(null);
    const res = await dropStash(stashRef);
    if (res.ok) {
      showToast(t('gitPanel.stashDroppedToast'));
    } else {
      setLocalError(res.error || res.message);
    }
  };

  const handleCopyHash = async (hash: string, shortHash: string) => {
    try {
      await navigator.clipboard.writeText(hash);
      showToast(t('gitPanel.hashCopiedToast', { hash: shortHash }));
    } catch {
      // clipboard unavailable
    }
  };

  if (isDesktopRemoteScope) {
    return (
      <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center gap-3">
        <div
          className="w-10 h-10 rounded-card flex items-center justify-center"
          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
        >
          <HardDrive size={20} />
        </div>
        <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
          {t('gitPanel.remoteScopeHint')}
        </p>
        <button
          type="button"
          onClick={() => {
            setActiveWorkspaceScope('local');
            void refreshWorkspace();
          }}
          className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
        >
          {t('gitPanel.switchToLocalBtn')}
        </button>
      </div>
    );
  }

  if (loading && !status) {
    return (
      <div
        className="flex-1 flex items-center justify-center gap-2 text-[12.5px]"
        style={{ color: 'var(--wb-text-muted)' }}
      >
        <Loader2 size={15} className="animate-spin" />
        <span>{t('common.loading')}</span>
      </div>
    );
  }

  if (status && !status.gitAvailable) {
    return (
      <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center gap-3">
        <div
          className="w-10 h-10 rounded-card flex items-center justify-center"
          style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
        >
          <AlertCircle size={20} />
        </div>
        <div className="space-y-1">
          <div className="text-[13.5px] font-semibold">{t('gitPanel.gitUnavailableTitle')}</div>
          <p className="text-[12px] leading-relaxed" style={{ color: 'var(--wb-text-muted)' }}>
            {t('gitPanel.gitUnavailableDesc')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          <span>{t('gitPanel.refreshBtn')}</span>
        </button>
      </div>
    );
  }

  if (status && !status.isRepo) {
    return (
      <div className="flex-1 overflow-y-auto p-4 flex flex-col items-center justify-center text-center gap-3.5">
        <div
          className="w-11 h-11 rounded-card flex items-center justify-center"
          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
        >
          <FolderGit2 size={22} />
        </div>
        <div className="space-y-1.5">
          <div className="text-[14px] font-semibold">{t('gitPanel.notRepoTitle')}</div>
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--wb-text-muted)' }}>
            {t('gitPanel.notRepoDesc')}
          </p>
        </div>
        {localError && (
          <div
            className="w-full px-2.5 py-2 rounded-ctl text-[11.5px] text-left break-all"
            style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
          >
            {localError}
          </div>
        )}
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleInitRepo()}
          className="wb-primary-btn h-9 px-4 rounded-ctl text-[13px] font-medium flex items-center gap-2 disabled:opacity-50"
        >
          {busyAction === 'init' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <FolderGit2 size={15} />
          )}
          <span>{t('gitPanel.initRepoBtn')}</span>
        </button>
      </div>
    );
  }

  const renderFileChangeRow = (change: GitFileChange) => {
    const badge = getChangeBadgeMeta(change.kind, t);
    const { fileName, dirPath } = splitFilePath(change.path);
    const checked = Boolean(selectedFiles[change.path]);
    const isConfirmingRollback = confirmRollbackPath === change.path;
    const canOpen = change.kind !== 'deleted' && canOpenPathInEditor(change.path);

    return (
      <div key={change.path} className="space-y-1">
        <div
          onClick={() =>
            void openDiff({
              title: fileName,
              subtitle: `${change.path} · ${t('gitPanel.diffWorkingTree')}`,
              filePath: change.path
            })
          }
          className="group wb-row flex items-center gap-2 px-2 py-1.5 rounded-ctl cursor-pointer text-[12.5px]"
        >
          <TriCheckbox
            checked={checked}
            onChange={() => toggleFileSelected(change.path)}
            ariaLabel={change.path}
          />
          <span
            className="w-4 h-4 rounded-[4px] text-[10.5px] font-mono font-bold flex items-center justify-center shrink-0"
            style={{ background: badge.bg, color: badge.color }}
            title={badge.label}
          >
            {badge.code}
          </span>
          <div className="min-w-0 flex-1">
            <div
              className={`truncate font-medium leading-tight ${
                change.kind === 'deleted' ? 'line-through opacity-75' : ''
              }`}
              style={{ color: badge.color }}
              title={change.origPath ? `${change.origPath} → ${change.path}` : change.path}
            >
              {fileName}
            </div>
            {(dirPath || change.origPath) && (
              <div
                className="text-[11px] truncate leading-tight mt-0.5"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {change.origPath ? `${change.origPath} → ${change.path}` : dirPath}
              </div>
            )}
          </div>

          <div
            className="hidden group-hover:flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() =>
                void openDiff({
                  title: fileName,
                  subtitle: `${change.path} · ${t('gitPanel.diffWorkingTree')}`,
                  filePath: change.path
                })
              }
              className="wb-btn p-1 rounded-chip"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('gitPanel.viewDiff')}
            >
              <FileDiff size={13} />
            </button>
            {canOpen && (
              <button
                type="button"
                onClick={() => handleOpenChangedFile(change.path)}
                className="wb-btn p-1 rounded-chip"
                style={{ color: 'var(--wb-text-secondary)' }}
                title={t('gitPanel.openInEditor')}
              >
                <FileCode2 size={13} />
              </button>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setConfirmRollbackPath(change.path)}
              className="wb-btn p-1 rounded-chip disabled:opacity-40"
              style={{ color: 'var(--wb-danger)' }}
              title={
                change.kind === 'untracked'
                  ? t('gitPanel.rollbackUntracked')
                  : t('gitPanel.rollbackFile')
              }
            >
              <Undo2 size={13} />
            </button>
          </div>
        </div>

        {isConfirmingRollback && (
          <div
            className="mx-1 px-2.5 py-2 rounded-ctl border space-y-1.5 text-[11.5px]"
            style={{
              background: 'var(--wb-danger-soft)',
              borderColor: 'var(--wb-danger-border)'
            }}
          >
            <div className="leading-snug font-medium" style={{ color: 'var(--wb-danger)' }}>
              {change.kind === 'untracked'
                ? t('gitPanel.confirmRollbackUntracked', { name: fileName })
                : t('gitPanel.confirmRollbackTracked', { name: fileName })}
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmRollbackPath(null)}
                className="wb-btn px-2 py-0.5 rounded-chip border text-[11px]"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => void handleRollbackFile(change.path)}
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
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      {/* JetBrains-Style Branch Bar + VCS Action Toolbar */}
      <div
        className="px-3 py-2 border-b space-y-2 shrink-0 relative"
        style={{ borderColor: 'var(--wb-border)' }}
        ref={branchPopoverRef}
      >
        <div className="flex items-center justify-between gap-1.5">
          {/* Branch Widget Pill */}
          <button
            type="button"
            onClick={() => {
              setBranchMenuOpen((v) => !v);
              setCreatingBranch(false);
              setConfirmDeleteBranchName(null);
            }}
            className="wb-btn flex-1 min-w-0 h-7 px-2 rounded-ctl border flex items-center justify-between gap-1.5 text-left"
            style={{
              background: 'var(--wb-well)',
              borderColor: branchMenuOpen ? 'var(--wb-accent-border)' : 'var(--wb-border)',
              color: 'var(--wb-text)'
            }}
            title={status?.upstream ? `${status.branch} → ${status.upstream}` : status?.branch}
          >
            <span className="flex items-center gap-1.5 min-w-0 flex-1">
              <GitBranch size={13} className="shrink-0" style={{ color: 'var(--wb-accent)' }} />
              <span className="text-[12px] font-semibold font-mono truncate">
                {status?.detached ? t('gitPanel.detachedHead') : status?.branch || 'HEAD'}
              </span>
              {((status?.ahead ?? 0) > 0 || (status?.behind ?? 0) > 0) && (
                <span className="flex items-center gap-1 text-[10.5px] font-mono shrink-0">
                  {(status?.ahead ?? 0) > 0 && (
                    <span className="flex items-center" style={{ color: '#10b981' }}>
                      <ArrowUp size={10} />
                      {status?.ahead}
                    </span>
                  )}
                  {(status?.behind ?? 0) > 0 && (
                    <span className="flex items-center" style={{ color: '#f59e0b' }}>
                      <ArrowDown size={10} />
                      {status?.behind}
                    </span>
                  )}
                </span>
              )}
            </span>
            <ChevronDown size={12} className="shrink-0 opacity-65" />
          </button>

          {/* VCS Quick Action Icons (Fetch / Pull / Push / Remote / Refresh) */}
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              disabled={isBusy || !status?.remoteUrl}
              onClick={() => void handleFetch()}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-40"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('gitPanel.fetchBtn')}
            >
              {busyAction === 'fetch' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <CloudDownload size={14} />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy || !status?.remoteUrl}
              onClick={() => void handlePull()}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-40"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('gitPanel.pullBtn')}
            >
              {busyAction === 'pull' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ArrowDownToLine size={14} />
              )}
            </button>
            <button
              type="button"
              disabled={isBusy || !status?.remoteUrl}
              onClick={() => void handlePush()}
              className="wb-btn relative w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-40"
              style={{
                color: (status?.ahead ?? 0) > 0 ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
              }}
              title={t('gitPanel.pushBtn')}
            >
              {busyAction === 'push' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <ArrowUpFromLine size={14} />
              )}
              {(status?.ahead ?? 0) > 0 && (
                <span
                  className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
                  style={{ background: '#10b981' }}
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setRemoteUrlDraft(status?.remoteUrl || '');
                setRemoteEditorOpen((v) => !v);
              }}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              style={{
                color: remoteEditorOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
                background: remoteEditorOpen ? 'var(--wb-accent-soft)' : undefined
              }}
              title={t('gitPanel.remoteConfigBtn')}
            >
              <Globe size={13} />
            </button>
            <button
              type="button"
              disabled={loading || isBusy}
              onClick={() => void refreshAll()}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-40"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('gitPanel.refreshBtn')}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Remote Status Line or Inline Remote Editor */}
        {remoteEditorOpen ? (
          <div className="flex items-center gap-1.5 pt-0.5">
            <input
              type="text"
              value={remoteUrlDraft}
              onChange={(e) => setRemoteUrlDraft(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposingKeyEvent(e)) return;
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleSaveRemote();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setRemoteEditorOpen(false);
                }
              }}
              placeholder={t('gitPanel.remoteUrlPlaceholder')}
              className="wb-input flex-1 min-w-0 h-7 px-2 rounded-ctl text-[11.5px] font-mono"
            />
            <button
              type="button"
              disabled={isBusy || !remoteUrlDraft.trim()}
              onClick={() => void handleSaveRemote()}
              className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium shrink-0 disabled:opacity-40"
            >
              {t('gitPanel.saveRemoteBtn')}
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
            <span
              className="font-mono truncate"
              style={{ color: 'var(--wb-text-muted)' }}
              title={status?.remoteUrl || undefined}
            >
              {status?.remoteUrl || t('gitPanel.noRemoteShort')}
            </span>
            {!status?.remoteUrl && (
              <button
                type="button"
                onClick={() => {
                  setRemoteUrlDraft('');
                  setRemoteEditorOpen(true);
                }}
                className="shrink-0 font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--wb-accent)' }}
              >
                {t('gitPanel.addRemoteLink')}
              </button>
            )}
          </div>
        )}

        {/* Branch Switcher Popover (JetBrains Style) */}
        {branchMenuOpen && (
          <div
            className="absolute left-2.5 right-2.5 top-[40px] z-30 wb-acrylic-menu rounded-panel border shadow-xl p-2 space-y-2 mf-animate-in max-h-[340px] flex flex-col overflow-hidden"
            style={{ borderColor: 'var(--wb-border-strong)' }}
          >
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="wb-input flex-1 h-7 px-2 flex items-center gap-1.5">
                <Search size={12} style={{ color: 'var(--wb-text-muted)' }} />
                <input
                  autoFocus
                  value={branchFilter}
                  onChange={(e) => setBranchFilter(e.target.value)}
                  placeholder={t('gitPanel.branchSearchPlaceholder')}
                  className="wb-input-bare bg-transparent outline-none text-[12px] w-full"
                  style={{ color: 'var(--wb-text)' }}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setCreatingBranch((v) => !v);
                  setNewBranchName('');
                }}
                className="wb-secondary-btn h-7 px-2 rounded-ctl text-[11.5px] font-medium flex items-center gap-1 shrink-0"
              >
                <Plus size={12} />
                <span>{t('gitPanel.newBranchBtn')}</span>
              </button>
            </div>

            {creatingBranch && (
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  autoFocus
                  value={newBranchName}
                  onChange={(e) => setNewBranchName(e.target.value)}
                  onKeyDown={(e) => {
                    if (isImeComposingKeyEvent(e)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      void handleCreateBranch();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      setCreatingBranch(false);
                    }
                  }}
                  placeholder={t('gitPanel.newBranchPlaceholder')}
                  className="wb-input flex-1 min-w-0 h-7 px-2 rounded-ctl text-[11.5px] font-mono"
                />
                <button
                  type="button"
                  disabled={isBusy || !newBranchName.trim()}
                  onClick={() => void handleCreateBranch()}
                  className="wb-primary-btn h-7 px-2 rounded-ctl text-[11.5px] font-medium shrink-0 disabled:opacity-40"
                >
                  {t('gitPanel.createBranchConfirm')}
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
              {/* Local Branches */}
              {localBranches.length > 0 && (
                <div className="space-y-0.5">
                  <div
                    className="px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {t('gitPanel.localBranches')}
                  </div>
                  {localBranches.map((br) => {
                    const isConfirmDel = confirmDeleteBranchName === br.name;
                    return (
                      <div key={`local-${br.name}`} className="space-y-1">
                        <div
                          onClick={() => void handleSwitchBranch(br)}
                          className="group wb-row px-2 py-1.5 rounded-ctl flex items-center justify-between gap-1.5 cursor-pointer text-[12px]"
                          style={{
                            background: br.current ? 'var(--wb-accent-soft)' : undefined,
                            color: br.current ? 'var(--wb-accent)' : 'var(--wb-text)'
                          }}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            <GitBranch size={12} className="shrink-0 opacity-75" />
                            <span className="font-mono truncate font-medium">{br.name}</span>
                            {br.current && (
                              <span
                                className="text-[10px] px-1.5 py-[1px] rounded-chip shrink-0 font-semibold"
                                style={{
                                  background: 'var(--wb-accent)',
                                  color: '#ffffff'
                                }}
                              >
                                {t('gitPanel.currentBranchBadge')}
                              </span>
                            )}
                          </div>
                          {!br.current && (
                            <div
                              className="hidden group-hover:flex items-center gap-0.5 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleMergeBranch(br.name)}
                                className="wb-btn p-1 rounded-chip"
                                title={t('gitPanel.mergeIntoCurrent')}
                              >
                                <GitMerge size={12} />
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteBranchName(br.name)}
                                className="wb-btn p-1 rounded-chip"
                                style={{ color: 'var(--wb-danger)' }}
                                title={t('gitPanel.deleteBranch')}
                              >
                                <Trash2 size={12} />
                              </button>
                            </div>
                          )}
                        </div>

                        {isConfirmDel && (
                          <div
                            className="mx-1 px-2 py-1.5 rounded-ctl border space-y-1.5 text-[11px]"
                            style={{
                              background: 'var(--wb-danger-soft)',
                              borderColor: 'var(--wb-danger-border)'
                            }}
                          >
                            <div style={{ color: 'var(--wb-danger)' }}>
                              {t('gitPanel.confirmDeleteBranch', { branch: br.name })}
                            </div>
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBranchName(null)}
                                className="wb-btn px-2 py-0.5 rounded-chip border"
                                style={{ borderColor: 'var(--wb-border)' }}
                              >
                                {t('common.cancel')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteBranch(br.name, false)}
                                className="px-2 py-0.5 rounded-chip text-white font-semibold"
                                style={{ background: 'var(--wb-danger)' }}
                              >
                                {t('common.confirm')}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteBranch(br.name, true)}
                                className="px-2 py-0.5 rounded-chip border font-medium"
                                style={{
                                  borderColor: 'var(--wb-danger-border)',
                                  color: 'var(--wb-danger)'
                                }}
                              >
                                {t('gitPanel.forceDeleteBranch')}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Remote Branches */}
              {remoteBranches.length > 0 && (
                <div className="space-y-0.5 pt-1 border-t" style={{ borderColor: 'var(--wb-border)' }}>
                  <div
                    className="px-1.5 py-0.5 text-[11px] font-semibold"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {t('gitPanel.remoteBranches')}
                  </div>
                  {remoteBranches.map((br) => (
                    <div
                      key={`remote-${br.name}`}
                      onClick={() => void handleSwitchBranch(br)}
                      className="wb-row px-2 py-1.5 rounded-ctl flex items-center gap-1.5 cursor-pointer text-[12px]"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      <Globe size={12} className="shrink-0 opacity-65" />
                      <span className="font-mono truncate">{br.name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sub-view Switcher: Changes / Log / Stash */}
        <FluidSegmentedControl
          variant="rounded"
          size="xs"
          fullWidth
          accentActive
          value={activeTab}
          onChange={(next) => setActiveTab(next as GitSidebarSubTab)}
          ariaLabel={t('gitPanel.title')}
          options={[
            {
              id: 'changes',
              label:
                allChanges.length > 0
                  ? `${t('gitPanel.subtabChanges')} (${allChanges.length})`
                  : t('gitPanel.subtabChanges')
            },
            {
              id: 'log',
              label: t('gitPanel.subtabLog')
            },
            {
              id: 'stash',
              label:
                stashes.length > 0
                  ? `${t('gitPanel.subtabStash')} (${stashes.length})`
                  : t('gitPanel.subtabStash')
            }
          ]}
        />
      </div>

      {/* Inline Error Banner */}
      {localError && (
        <div
          className="mx-2.5 mt-2 px-2.5 py-2 rounded-ctl border flex items-start justify-between gap-2 text-[11.5px] shrink-0"
          style={{
            background: 'var(--wb-danger-soft)',
            borderColor: 'var(--wb-danger-border)',
            color: 'var(--wb-danger)'
          }}
        >
          <div className="flex items-start gap-1.5 min-w-0">
            <AlertCircle size={13} className="shrink-0 mt-0.5" />
            <span className="break-all leading-snug">{localError}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalError(null)}
            className="shrink-0 opacity-75 hover:opacity-100"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {/* SUB-TAB 1: CHANGES (JetBrains Commit Tool Window) */}
      {activeTab === 'changes' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
            {allChanges.length === 0 ? (
              <div
                className="py-8 px-3 rounded-card border border-dashed text-center space-y-2"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <CheckCircle2
                  size={22}
                  className="mx-auto"
                  style={{ color: '#10b981' }}
                />
                <div className="text-[13px] font-semibold">
                  {t('gitPanel.workingTreeCleanTitle')}
                </div>
                <p
                  className="text-[12px] leading-relaxed"
                  style={{ color: 'var(--wb-text-muted)' }}
                >
                  {t('gitPanel.workingTreeCleanDesc')}
                </p>
              </div>
            ) : (
              <>
                {/* Selection & Quick Stash Utility Row */}
                <div className="px-1 flex items-center justify-between gap-2 text-[11.5px]">
                  <span style={{ color: 'var(--wb-text-muted)' }}>
                    {t('gitPanel.selectedCount', {
                      selected: selectedCount,
                      total: allChanges.length
                    })}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => selectAllChanged(selectedCount < allChanges.length)}
                      className="font-medium hover:underline cursor-pointer"
                      style={{ color: 'var(--wb-accent)' }}
                    >
                      {selectedCount < allChanges.length
                        ? t('gitPanel.selectAll')
                        : t('gitPanel.unselectAll')}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleCreateStash()}
                      className="wb-btn p-1 rounded-chip disabled:opacity-40"
                      style={{ color: 'var(--wb-text-secondary)' }}
                      title={t('gitPanel.stashQuickTooltip')}
                    >
                      <Archive size={13} />
                    </button>
                  </div>
                </div>

                {/* Tracked Changes Group */}
                {trackedChanges.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1.5 py-1 flex items-center gap-1.5 text-[12px] font-semibold">
                      <TriCheckbox
                        checked={
                          trackedSelectedCount > 0 &&
                          trackedSelectedCount === trackedChanges.length
                        }
                        indeterminate={
                          trackedSelectedCount > 0 &&
                          trackedSelectedCount < trackedChanges.length
                        }
                        onChange={() =>
                          setGroupSelected(
                            trackedChanges.map((c) => c.path),
                            trackedSelectedCount < trackedChanges.length
                          )
                        }
                        ariaLabel={t('gitPanel.changesGroupTitle')}
                      />
                      <button
                        type="button"
                        onClick={() => setTrackedExpanded((v) => !v)}
                        className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                        style={{ color: 'var(--wb-text-secondary)' }}
                      >
                        {trackedExpanded ? (
                          <ChevronDown size={13} className="opacity-70" />
                        ) : (
                          <ChevronRight size={13} className="opacity-70" />
                        )}
                        <span className="truncate">{t('gitPanel.changesGroupTitle')}</span>
                        <span
                          className="wb-num text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                          style={{
                            background: 'var(--wb-surface-muted)',
                            color: 'var(--wb-text-muted)'
                          }}
                        >
                          {trackedChanges.length}
                        </span>
                      </button>
                    </div>
                    {trackedExpanded && (
                      <div className="space-y-0.5 pl-1">
                        {trackedChanges.map(renderFileChangeRow)}
                      </div>
                    )}
                  </div>
                )}

                {/* Unversioned / Untracked Files Group */}
                {untrackedChanges.length > 0 && (
                  <div className="space-y-1">
                    <div className="px-1.5 py-1 flex items-center gap-1.5 text-[12px] font-semibold">
                      <TriCheckbox
                        checked={
                          untrackedSelectedCount > 0 &&
                          untrackedSelectedCount === untrackedChanges.length
                        }
                        indeterminate={
                          untrackedSelectedCount > 0 &&
                          untrackedSelectedCount < untrackedChanges.length
                        }
                        onChange={() =>
                          setGroupSelected(
                            untrackedChanges.map((c) => c.path),
                            untrackedSelectedCount < untrackedChanges.length
                          )
                        }
                        ariaLabel={t('gitPanel.unversionedGroupTitle')}
                      />
                      <button
                        type="button"
                        onClick={() => setUntrackedExpanded((v) => !v)}
                        className="flex items-center gap-1 min-w-0 flex-1 text-left cursor-pointer"
                        style={{ color: 'var(--wb-text-secondary)' }}
                      >
                        {untrackedExpanded ? (
                          <ChevronDown size={13} className="opacity-70" />
                        ) : (
                          <ChevronRight size={13} className="opacity-70" />
                        )}
                        <span className="truncate">{t('gitPanel.unversionedGroupTitle')}</span>
                        <span
                          className="wb-num text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium"
                          style={{
                            background: 'rgba(245, 158, 11, 0.14)',
                            color: '#d97706'
                          }}
                        >
                          {untrackedChanges.length}
                        </span>
                      </button>
                    </div>
                    {untrackedExpanded && (
                      <div className="space-y-0.5 pl-1">
                        {untrackedChanges.map(renderFileChangeRow)}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Pinned JetBrains Commit Composer */}
          <div
            className="p-2.5 border-t wb-well space-y-2 shrink-0"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <textarea
              rows={3}
              value={commitMessage}
              onChange={(e) => setCommitMessage(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposingKeyEvent(e)) return;
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !isBusy) {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleCommit(false);
                }
              }}
              placeholder={t('gitPanel.commitPlaceholder', { mod: modSymbol })}
              className="wb-input w-full px-2.5 py-2 rounded-ctl text-[12.5px] resize-none leading-snug"
            />

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 text-[12px] cursor-pointer select-none">
                <TriCheckbox
                  checked={amendMode}
                  onChange={() => setAmendMode(!amendMode)}
                  ariaLabel={t('gitPanel.amendLabel')}
                />
                <span style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('gitPanel.amendLabel')}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={isBusy || (!amendMode && selectedCount === 0) || !commitMessage.trim()}
                onClick={() => void handleCommit(false)}
                className="wb-primary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-45"
              >
                {busyAction === 'commit' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Check size={13} />
                )}
                <span className="truncate">{t('gitPanel.commitBtn')}</span>
              </button>
              <button
                type="button"
                disabled={
                  isBusy ||
                  !status?.remoteUrl ||
                  (!amendMode && selectedCount === 0) ||
                  !commitMessage.trim()
                }
                onClick={() => void handleCommit(true)}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-45"
                title={!status?.remoteUrl ? t('gitPanel.noRemoteShort') : undefined}
              >
                {busyAction === 'commitPush' ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <ArrowUpFromLine size={13} />
                )}
                <span className="truncate">{t('gitPanel.commitAndPushBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: LOG (JetBrains Git Log) */}
      {activeTab === 'log' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-2.5 py-2 border-b shrink-0" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="wb-input h-8 px-2 flex items-center gap-1.5">
              <Search size={13} className="shrink-0" style={{ color: 'var(--wb-text-muted)' }} />
              <input
                value={logSearchQuery}
                onChange={(e) => setLogSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (isImeComposingKeyEvent(e)) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void refreshLog(logSearchQuery);
                  }
                }}
                placeholder={t('gitPanel.logSearchPlaceholder')}
                className="wb-input-bare bg-transparent outline-none text-[12.5px] w-full"
                style={{ color: 'var(--wb-text)' }}
              />
              {logSearchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setLogSearchQuery('');
                    void refreshLog('');
                  }}
                  className="opacity-60 hover:opacity-100"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            {commits.length === 0 ? (
              <div
                className="py-8 px-3 text-center text-[12.5px]"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {logSearchQuery.trim() ? t('gitPanel.logNoMatches') : t('gitPanel.logEmpty')}
              </div>
            ) : (
              commits.map((commit, idx) => {
                const isExpanded = expandedCommitHash === commit.hash;
                const detail = commitDetailCache[commit.hash];
                const isCreatingBranchHere = branchFromCommitHash === commit.hash;

                return (
                  <div
                    key={commit.hash}
                    className="rounded-ctl border overflow-hidden transition-colors"
                    style={{
                      borderColor: isExpanded ? 'var(--wb-accent-border)' : 'transparent',
                      background: isExpanded ? 'var(--wb-well)' : 'transparent'
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => void toggleCommitDetail(commit.hash)}
                      className="wb-row w-full px-2 py-2 text-left flex items-start gap-2 cursor-pointer"
                    >
                      {/* Visual Timeline Dot + Rail */}
                      <div className="flex flex-col items-center pt-1 shrink-0 self-stretch">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            background:
                              idx === 0 && !logSearchQuery.trim()
                                ? 'var(--wb-accent)'
                                : 'var(--wb-text-muted)'
                          }}
                        />
                        {idx < commits.length - 1 && (
                          <span
                            className="w-px flex-1 mt-1 min-h-[14px]"
                            style={{ background: 'var(--wb-border-strong)' }}
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1 space-y-1">
                        {commit.refs && commit.refs.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            {commit.refs.slice(0, 3).map((refLabel) => {
                              const isHead = refLabel.includes('HEAD');
                              const isTag = refLabel.startsWith('tag:');
                              return (
                                <span
                                  key={refLabel}
                                  className="text-[10px] font-mono font-semibold px-1.5 py-[1px] rounded-chip truncate max-w-[160px]"
                                  style={{
                                    background: isHead
                                      ? 'var(--wb-accent-soft)'
                                      : isTag
                                        ? 'rgba(245, 158, 11, 0.14)'
                                        : 'var(--wb-surface-muted)',
                                    color: isHead
                                      ? 'var(--wb-accent)'
                                      : isTag
                                        ? '#d97706'
                                        : 'var(--wb-text-secondary)'
                                  }}
                                >
                                  {refLabel}
                                </span>
                              );
                            })}
                          </div>
                        )}
                        <div className="text-[12.5px] font-medium leading-snug line-clamp-2">
                          {commit.message}
                        </div>
                        <div
                          className="flex items-center gap-1.5 text-[11px] truncate"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          <span className="font-mono">{commit.shortHash}</span>
                          <span>·</span>
                          <span className="truncate">{commit.author}</span>
                          <span>·</span>
                          <span className="shrink-0">{formatDate(commit.date)}</span>
                        </div>
                      </div>
                    </button>

                    {isExpanded && (
                      <div
                        className="px-2.5 pb-2.5 pt-2 border-t space-y-2 text-[12px]"
                        style={{ borderColor: 'var(--wb-border)' }}
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleCopyHash(commit.hash, commit.shortHash)}
                            className="wb-secondary-btn h-6 px-2 rounded-chip text-[11px] font-medium flex items-center gap-1"
                          >
                            <Copy size={11} />
                            <span>{t('gitPanel.copyHash')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBranchFromCommitHash(
                                isCreatingBranchHere ? null : commit.hash
                              );
                              setCommitBranchDraft('');
                            }}
                            className="wb-secondary-btn h-6 px-2 rounded-chip text-[11px] font-medium flex items-center gap-1"
                          >
                            <GitBranch size={11} />
                            <span>{t('gitPanel.branchFromCommit')}</span>
                          </button>
                        </div>

                        {isCreatingBranchHere && (
                          <div className="flex items-center gap-1.5">
                            <input
                              autoFocus
                              value={commitBranchDraft}
                              onChange={(e) => setCommitBranchDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (isImeComposingKeyEvent(e)) return;
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  void handleCreateBranch(commit.hash);
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  setBranchFromCommitHash(null);
                                }
                              }}
                              placeholder={t('gitPanel.newBranchPlaceholder')}
                              className="wb-input flex-1 min-w-0 h-7 px-2 rounded-ctl text-[11.5px] font-mono"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !commitBranchDraft.trim()}
                              onClick={() => void handleCreateBranch(commit.hash)}
                              className="wb-primary-btn h-7 px-2 rounded-ctl text-[11px] font-medium shrink-0 disabled:opacity-40"
                            >
                              {t('common.confirm')}
                            </button>
                          </div>
                        )}

                        {commitDetailLoading && !detail ? (
                          <div
                            className="flex items-center gap-1.5 text-[11.5px] py-1"
                            style={{ color: 'var(--wb-text-muted)' }}
                          >
                            <Loader2 size={12} className="animate-spin" />
                            <span>{t('common.loading')}</span>
                          </div>
                        ) : detail ? (
                          <div className="space-y-1.5">
                            {detail.body && (
                              <p
                                className="text-[11.5px] whitespace-pre-wrap leading-relaxed"
                                style={{ color: 'var(--wb-text-secondary)' }}
                              >
                                {detail.body}
                              </p>
                            )}
                            <div
                              className="text-[11px] font-semibold"
                              style={{ color: 'var(--wb-text-muted)' }}
                            >
                              {t('gitPanel.commitFilesCount', { count: detail.files.length })}
                            </div>
                            <div className="space-y-0.5">
                              {detail.files.map((file) => {
                                const badge = getCommitFileBadgeMeta(file.status);
                                const { fileName } = splitFilePath(file.path);
                                return (
                                  <button
                                    key={`${commit.hash}-${file.path}`}
                                    type="button"
                                    onClick={() =>
                                      void openDiff({
                                        title: fileName,
                                        subtitle: `${file.path} · ${t('gitPanel.diffCommitContext', { hash: commit.shortHash })}`,
                                        filePath: file.path,
                                        commitHash: commit.hash
                                      })
                                    }
                                    className="wb-row w-full px-1.5 py-1 rounded-chip flex items-center justify-between gap-1.5 text-left text-[11.5px] cursor-pointer"
                                  >
                                    <span className="flex items-center gap-1.5 min-w-0 flex-1">
                                      <span
                                        className="w-4 h-4 rounded-[4px] text-[10px] font-mono font-bold flex items-center justify-center shrink-0"
                                        style={{ background: badge.bg, color: badge.color }}
                                      >
                                        {badge.code}
                                      </span>
                                      <span className="truncate font-mono" title={file.path}>
                                        {file.path}
                                      </span>
                                    </span>
                                    {(file.additions !== undefined || file.deletions !== undefined) && (
                                      <span className="font-mono text-[10.5px] shrink-0 flex items-center gap-1">
                                        {file.additions !== undefined && file.additions > 0 && (
                                          <span style={{ color: '#10b981' }}>+{file.additions}</span>
                                        )}
                                        {file.deletions !== undefined && file.deletions > 0 && (
                                          <span style={{ color: '#ef4444' }}>-{file.deletions}</span>
                                        )}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 3: STASH (JetBrains Shelf / Stash) */}
      {activeTab === 'stash' && (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            className="p-2.5 border-b space-y-2 shrink-0"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <input
              type="text"
              value={stashMessageDraft}
              onChange={(e) => setStashMessageDraft(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposingKeyEvent(e)) return;
                if (e.key === 'Enter' && !isBusy && allChanges.length > 0) {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleCreateStash(stashMessageDraft);
                }
              }}
              placeholder={t('gitPanel.stashInputPlaceholder')}
              className="wb-input w-full h-8 px-2.5 rounded-ctl text-[12px]"
            />
            <button
              type="button"
              disabled={isBusy || allChanges.length === 0}
              onClick={() => void handleCreateStash(stashMessageDraft)}
              className="wb-primary-btn w-full h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-45"
            >
              {busyAction === 'stashCreate' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Archive size={13} />
              )}
              <span>{t('gitPanel.stashSaveBtn')}</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
            {stashes.length === 0 ? (
              <div
                className="py-8 px-3 rounded-card border border-dashed text-center space-y-2"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <Archive
                  size={20}
                  className="mx-auto opacity-60"
                  style={{ color: 'var(--wb-text-muted)' }}
                />
                <div className="text-[13px] font-semibold">{t('gitPanel.stashEmptyTitle')}</div>
                <p
                  className="text-[12px] leading-relaxed"
                  style={{ color: 'var(--wb-text-muted)' }}
                >
                  {t('gitPanel.stashEmptyDesc')}
                </p>
              </div>
            ) : (
              stashes.map((item) => {
                const isConfirmDrop = confirmDropStashRef === item.ref;
                return (
                  <div
                    key={item.ref}
                    className="wb-card rounded-card p-2.5 space-y-2 text-[12px]"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="font-mono text-[11px] font-semibold px-1.5 py-[1px] rounded-chip"
                          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                        >
                          {item.ref}
                        </span>
                        <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                          {item.date ? formatDate(item.date) : ''}
                        </span>
                      </div>
                      <div className="font-medium leading-snug pt-0.5">{item.message}</div>
                      {item.branch && (
                        <div
                          className="text-[11px] font-mono flex items-center gap-1"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          <GitCommitHorizontal size={11} />
                          <span>{item.branch}</span>
                        </div>
                      )}
                    </div>

                    {isConfirmDrop ? (
                      <div
                        className="px-2 py-1.5 rounded-ctl border space-y-1.5 text-[11px]"
                        style={{
                          background: 'var(--wb-danger-soft)',
                          borderColor: 'var(--wb-danger-border)'
                        }}
                      >
                        <div style={{ color: 'var(--wb-danger)' }}>
                          {t('gitPanel.stashConfirmDrop')}
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDropStashRef(null)}
                            className="wb-btn px-2 py-0.5 rounded-chip border"
                            style={{ borderColor: 'var(--wb-border)' }}
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDropStash(item.ref)}
                            className="px-2 py-0.5 rounded-chip text-white font-semibold"
                            style={{ background: 'var(--wb-danger)' }}
                          >
                            {t('common.confirm')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() =>
                            void openDiff({
                              title: item.ref,
                              subtitle: item.message,
                              stashRef: item.ref
                            })
                          }
                          className="wb-secondary-btn h-6 px-2 rounded-chip text-[11px] font-medium flex items-center gap-1"
                        >
                          <FileDiff size={11} />
                          <span>{t('gitPanel.viewDiff')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApplyStash(item.ref, false)}
                          className="wb-secondary-btn h-6 px-2 rounded-chip text-[11px] font-medium flex items-center gap-1 disabled:opacity-40"
                        >
                          <RotateCcw size={11} />
                          <span>{t('gitPanel.stashApply')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleApplyStash(item.ref, true)}
                          className="wb-secondary-btn h-6 px-2 rounded-chip text-[11px] font-medium disabled:opacity-40"
                        >
                          {t('gitPanel.stashPop')}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDropStashRef(item.ref)}
                          className="wb-btn ml-auto p-1 rounded-chip disabled:opacity-40"
                          style={{ color: 'var(--wb-danger)' }}
                          title={t('gitPanel.stashDrop')}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
