import { create } from 'zustand';
import type {
  GitBranchInfo,
  GitCommitDetail,
  GitCommitEntry,
  GitDiffResult,
  GitFileChange,
  GitStashEntry,
  GitSyncResult,
  GitSyncStatus
} from '../core/sync/gitSyncTypes';
import { getPlatformAdapter } from '../platform';
import { useWorkspaceStore } from './useWorkspaceStore';

export type GitSidebarSubTab = 'changes' | 'log' | 'stash';

export interface ActiveGitDiffState {
  title: string;
  subtitle?: string;
  filePath?: string;
  commitHash?: string;
  stashRef?: string;
  diff: GitDiffResult | null;
  loading: boolean;
}

/**
 * JetBrains-style changelist checkbox reconciliation:
 * - Preserves existing user choices for files still present in `changes`.
 * - Auto-checks newly appearing tracked changes (`kind !== 'untracked'`).
 * - Leaves newly appearing untracked files unchecked by default so users opt them in.
 */
export function reconcileSelectedGitFiles(
  prevSelected: Record<string, boolean>,
  prevKnown: Record<string, boolean>,
  changes: GitFileChange[]
): { selected: Record<string, boolean>; known: Record<string, boolean> } {
  const nextSelected: Record<string, boolean> = {};
  const nextKnown: Record<string, boolean> = {};

  for (const ch of changes) {
    nextKnown[ch.path] = true;
    if (prevKnown[ch.path] && prevSelected[ch.path] !== undefined) {
      nextSelected[ch.path] = prevSelected[ch.path];
    } else {
      nextSelected[ch.path] = ch.kind !== 'untracked';
    }
  }

  return { selected: nextSelected, known: nextKnown };
}

export function getEffectiveGitChanges(status: GitSyncStatus | null): GitFileChange[] {
  if (!status || !status.isRepo) return [];
  if (Array.isArray(status.changes)) return status.changes;

  // Fallback synthesis if a mock/older status omits `changes`
  const byPath = new Map<string, GitFileChange>();
  for (const p of status.staged) {
    byPath.set(p, {
      path: p,
      indexStatus: 'M',
      worktreeStatus: ' ',
      kind: 'modified',
      staged: true,
      unstaged: false
    });
  }
  for (const p of status.modified) {
    const existing = byPath.get(p);
    if (existing) {
      existing.worktreeStatus = 'M';
      existing.unstaged = true;
    } else {
      byPath.set(p, {
        path: p,
        indexStatus: ' ',
        worktreeStatus: 'M',
        kind: 'modified',
        staged: false,
        unstaged: true
      });
    }
  }
  for (const p of status.untracked) {
    byPath.set(p, {
      path: p,
      indexStatus: '?',
      worktreeStatus: '?',
      kind: 'untracked',
      staged: false,
      unstaged: true
    });
  }
  return Array.from(byPath.values());
}

export interface GitStoreState {
  status: GitSyncStatus | null;
  branches: GitBranchInfo[];
  commits: GitCommitEntry[];
  stashes: GitStashEntry[];
  selectedFiles: Record<string, boolean>;
  knownFiles: Record<string, boolean>;
  commitMessage: string;
  amendMode: boolean;
  activeTab: GitSidebarSubTab;
  logSearchQuery: string;
  loading: boolean;
  busyAction: string | null;
  feedback: { ok: boolean; text: string } | null;
  expandedCommitHash: string | null;
  commitDetailCache: Record<string, GitCommitDetail>;
  commitDetailLoading: boolean;
  activeDiff: ActiveGitDiffState | null;

  refreshAll: (opts?: { silent?: boolean }) => Promise<void>;
  refreshStatusOnly: () => Promise<void>;
  refreshLog: (search?: string) => Promise<void>;
  setActiveTab: (tab: GitSidebarSubTab) => void;
  setCommitMessage: (msg: string) => void;
  setAmendMode: (enabled: boolean) => void;
  setLogSearchQuery: (q: string) => void;
  toggleFileSelected: (filePath: string) => void;
  setGroupSelected: (filePaths: string[], selected: boolean) => void;
  selectAllChanged: (selected: boolean) => void;
  clearFeedback: () => void;

  initRepo: () => Promise<GitSyncResult>;
  fetchRemote: () => Promise<GitSyncResult>;
  pullRemote: () => Promise<GitSyncResult>;
  pushRemote: () => Promise<GitSyncResult>;
  commitSelected: (opts: { push: boolean; messageOverride?: string }) => Promise<GitSyncResult>;
  discardFiles: (files: string[]) => Promise<GitSyncResult>;
  checkoutBranch: (opts: {
    branch: string;
    create?: boolean;
    isRemote?: boolean;
    startPoint?: string;
  }) => Promise<GitSyncResult>;
  deleteBranch: (branch: string, force?: boolean) => Promise<GitSyncResult>;
  mergeBranch: (branch: string) => Promise<GitSyncResult>;
  setRemoteUrl: (url: string, name?: string) => Promise<GitSyncResult>;
  createStash: (message?: string) => Promise<GitSyncResult>;
  applyStash: (stashRef: string, pop?: boolean) => Promise<GitSyncResult>;
  dropStash: (stashRef: string) => Promise<GitSyncResult>;

  toggleCommitDetail: (hash: string) => Promise<void>;
  openDiff: (opts: {
    title: string;
    subtitle?: string;
    filePath?: string;
    commitHash?: string;
    stashRef?: string;
  }) => Promise<void>;
  closeDiff: () => void;
}

export const useGitStore = create<GitStoreState>((set, get) => ({
  status: null,
  branches: [],
  commits: [],
  stashes: [],
  selectedFiles: {},
  knownFiles: {},
  commitMessage: '',
  amendMode: false,
  activeTab: 'changes',
  logSearchQuery: '',
  loading: false,
  busyAction: null,
  feedback: null,
  expandedCommitHash: null,
  commitDetailCache: {},
  commitDetailLoading: false,
  activeDiff: null,

  refreshStatusOnly: async () => {
    const adapter = getPlatformAdapter();
    if (adapter.kind !== 'electron' || !adapter.gitStatus) return;
    try {
      const status = await adapter.gitStatus();
      const changes = getEffectiveGitChanges(status);
      set((s) => {
        const reconciled = reconcileSelectedGitFiles(s.selectedFiles, s.knownFiles, changes);
        return {
          status,
          selectedFiles: reconciled.selected,
          knownFiles: reconciled.known
        };
      });
    } catch {
      // ignore background status polling failures
    }
  },

  refreshAll: async (opts) => {
    const adapter = getPlatformAdapter();
    if (adapter.kind !== 'electron' || !adapter.gitStatus) return;
    if (!opts?.silent) set({ loading: true });
    try {
      const status = await adapter.gitStatus();
      const changes = getEffectiveGitChanges(status);

      if (!status.isRepo) {
        set({
          status,
          branches: [],
          commits: [],
          stashes: [],
          selectedFiles: {},
          knownFiles: {},
          expandedCommitHash: null,
          commitDetailCache: {}
        });
        return;
      }

      const search = get().logSearchQuery.trim() || undefined;
      const [branches, commits, stashes] = await Promise.all([
        adapter.gitBranches ? adapter.gitBranches().catch(() => []) : Promise.resolve([]),
        adapter.gitLog ? adapter.gitLog(30, search ? { search } : undefined).catch(() => []) : Promise.resolve([]),
        adapter.gitStashList ? adapter.gitStashList().catch(() => []) : Promise.resolve([])
      ]);

      set((s) => {
        const reconciled = reconcileSelectedGitFiles(s.selectedFiles, s.knownFiles, changes);
        return {
          status,
          branches,
          commits,
          stashes,
          selectedFiles: reconciled.selected,
          knownFiles: reconciled.known
        };
      });
    } catch (err) {
      set({
        feedback: {
          ok: false,
          text: err instanceof Error ? err.message : String(err)
        }
      });
    } finally {
      if (!opts?.silent) set({ loading: false });
    }
  },

  refreshLog: async (search) => {
    const adapter = getPlatformAdapter();
    if (adapter.kind !== 'electron' || !adapter.gitLog) return;
    const query = search !== undefined ? search : get().logSearchQuery;
    const commits = await adapter
      .gitLog(30, query.trim() ? { search: query.trim() } : undefined)
      .catch(() => []);
    set({ commits });
  },

  setActiveTab: (activeTab) => set({ activeTab }),
  setCommitMessage: (commitMessage) => set({ commitMessage }),
  setAmendMode: (amendMode) => {
    set((s) => {
      if (amendMode && !s.commitMessage.trim() && s.commits.length > 0) {
        return { amendMode, commitMessage: s.commits[0].message };
      }
      return { amendMode };
    });
  },
  setLogSearchQuery: (logSearchQuery) => set({ logSearchQuery }),

  toggleFileSelected: (filePath) =>
    set((s) => ({
      selectedFiles: {
        ...s.selectedFiles,
        [filePath]: !s.selectedFiles[filePath]
      },
      knownFiles: {
        ...s.knownFiles,
        [filePath]: true
      }
    })),

  setGroupSelected: (filePaths, selected) =>
    set((s) => {
      const nextSelected = { ...s.selectedFiles };
      const nextKnown = { ...s.knownFiles };
      for (const p of filePaths) {
        nextSelected[p] = selected;
        nextKnown[p] = true;
      }
      return { selectedFiles: nextSelected, knownFiles: nextKnown };
    }),

  selectAllChanged: (selected) => {
    const changes = getEffectiveGitChanges(get().status);
    get().setGroupSelected(
      changes.map((c) => c.path),
      selected
    );
  },

  clearFeedback: () => set({ feedback: null }),

  initRepo: async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitInit) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'init', feedback: null });
    try {
      const res = await adapter.gitInit();
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  fetchRemote: async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitFetch) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'fetch', feedback: null });
    try {
      const res = await adapter.gitFetch();
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  pullRemote: async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitPull) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'pull', feedback: null });
    try {
      const res = await adapter.gitPull();
      if (res.ok) {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  pushRemote: async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitPush) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'push', feedback: null });
    try {
      const res = await adapter.gitPush();
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  commitSelected: async ({ push, messageOverride }) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitCommitAndPush) {
      return { ok: false, message: '', error: 'Git bridge unavailable' };
    }
    const state = get();
    const message = (messageOverride ?? state.commitMessage).trim();
    const changes = getEffectiveGitChanges(state.status);
    const files = changes.filter((c) => state.selectedFiles[c.path]).map((c) => c.path);

    set({ busyAction: push ? 'commitPush' : 'commit', feedback: null });
    try {
      const res = await adapter.gitCommitAndPush({
        message,
        push,
        files,
        amend: state.amendMode
      });
      if (res.ok) {
        set({
          commitMessage: '',
          amendMode: false,
          commitDetailCache: {}
        });
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  discardFiles: async (files) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitDiscard) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'discard', feedback: null });
    try {
      const res = await adapter.gitDiscard(files);
      if (res.ok) {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  checkoutBranch: async (opts) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitCheckout) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'checkout', feedback: null });
    try {
      const res = await adapter.gitCheckout(opts);
      if (res.ok) {
        set({ commitDetailCache: {}, expandedCommitHash: null });
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  deleteBranch: async (branch, force) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitDeleteBranch) {
      return { ok: false, message: '', error: 'Git bridge unavailable' };
    }
    set({ busyAction: 'deleteBranch', feedback: null });
    try {
      const res = await adapter.gitDeleteBranch({ branch, force });
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  mergeBranch: async (branch) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitMergeBranch) {
      return { ok: false, message: '', error: 'Git bridge unavailable' };
    }
    set({ busyAction: 'merge', feedback: null });
    try {
      const res = await adapter.gitMergeBranch({ branch });
      if (res.ok) {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  setRemoteUrl: async (url, name = 'origin') => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitSetRemote) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'setRemote', feedback: null });
    try {
      const res = await adapter.gitSetRemote({ name, url });
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  createStash: async (message) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitStashCreate) {
      return { ok: false, message: '', error: 'Git bridge unavailable' };
    }
    set({ busyAction: 'stashCreate', feedback: null });
    try {
      const res = await adapter.gitStashCreate(message);
      if (res.ok) {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  applyStash: async (stashRef, pop = false) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitStashApply) {
      return { ok: false, message: '', error: 'Git bridge unavailable' };
    }
    set({ busyAction: pop ? 'stashPop' : 'stashApply', feedback: null });
    try {
      const res = await adapter.gitStashApply(stashRef, pop);
      if (res.ok) {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  dropStash: async (stashRef) => {
    const adapter = getPlatformAdapter();
    if (!adapter.gitStashDrop) return { ok: false, message: '', error: 'Git bridge unavailable' };
    set({ busyAction: 'stashDrop', feedback: null });
    try {
      const res = await adapter.gitStashDrop(stashRef);
      await get().refreshAll({ silent: true });
      return res;
    } finally {
      set({ busyAction: null });
    }
  },

  toggleCommitDetail: async (hash) => {
    if (get().expandedCommitHash === hash) {
      set({ expandedCommitHash: null });
      return;
    }
    set({ expandedCommitHash: hash });
    if (get().commitDetailCache[hash]) return;
    const adapter = getPlatformAdapter();
    if (!adapter.gitCommitDetail) return;
    set({ commitDetailLoading: true });
    try {
      const detail = await adapter.gitCommitDetail(hash);
      if (detail) {
        set((s) => ({
          commitDetailCache: { ...s.commitDetailCache, [hash]: detail }
        }));
      }
    } finally {
      set({ commitDetailLoading: false });
    }
  },

  openDiff: async (opts) => {
    const adapter = getPlatformAdapter();
    set({
      activeDiff: {
        title: opts.title,
        subtitle: opts.subtitle,
        filePath: opts.filePath,
        commitHash: opts.commitHash,
        stashRef: opts.stashRef,
        diff: null,
        loading: true
      }
    });
    if (!adapter.gitDiff) {
      set((s) => (s.activeDiff ? { activeDiff: { ...s.activeDiff, loading: false } } : s));
      return;
    }
    try {
      const diff = await adapter.gitDiff({
        filePath: opts.filePath,
        commitHash: opts.commitHash,
        stashRef: opts.stashRef
      });
      set((s) =>
        s.activeDiff ? { activeDiff: { ...s.activeDiff, diff, loading: false } } : s
      );
    } catch {
      set((s) => (s.activeDiff ? { activeDiff: { ...s.activeDiff, loading: false } } : s));
    }
  },

  closeDiff: () => set({ activeDiff: null })
}));
