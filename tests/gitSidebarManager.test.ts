import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyGitStashInDir,
  checkoutGitBranchInDir,
  commitAndPushGitRepoInDir,
  createGitStashInDir,
  deleteGitBranchInDir,
  discardGitFilesInDir,
  dropGitStashInDir,
  fetchGitRepoInDir,
  getGitCommitDetailInDir,
  getGitDiffInDir,
  getGitLogInDir,
  getGitStatusInDir,
  initGitRepoInDir,
  listGitBranchesInDir,
  listGitStashesInDir,
  mergeGitBranchInDir,
  pullGitRepoInDir,
  pushGitRepoInDir,
  setGitRemoteInDir
} from '../electron/ipc/gitRunner';
import {
  parseGitBranchesOutput,
  parseGitCommitDetail,
  parseGitLogOutput,
  parseGitPorcelainStatus,
  parseGitStashListOutput,
  parseUnifiedDiff,
  unquoteGitPath,
  validateGitCommitHash,
  validateGitRelativeFilePath,
  validateGitRemoteUrl,
  validateGitStashRef
} from '../src/core/sync/gitSyncTypes';
import { reconcileSelectedGitFiles } from '../src/store/useGitStore';
import { useUIStore } from '../src/store/useUIStore';

const execFileAsync = promisify(execFile);

describe('Git Sidebar Core Parsers & Validators', () => {
  it('parses porcelain status with renames, conflicts, detached HEAD, and CJK quoted paths', () => {
    const quotedCjk = '"\\344\\272\\247\\345\\223\\201.mm"';
    expect(unquoteGitPath(quotedCjk)).toBe('产品.mm');

    const status = parseGitPorcelainStatus(
      [
        '## feat/git-ui...origin/feat/git-ui [ahead 3, behind 1]',
        'R  old-map.mm -> new-map.mm',
        'UU conflict.mm',
        `?? ${quotedCjk}`,
        ' M edited.mm'
      ].join('\n')
    );

    expect(status.branch).toBe('feat/git-ui');
    expect(status.upstream).toBe('origin/feat/git-ui');
    expect(status.detached).toBe(false);
    expect(status.ahead).toBe(3);
    expect(status.behind).toBe(1);
    expect(status.changes).toHaveLength(4);
    expect(status.changes?.[0]).toMatchObject({
      path: 'new-map.mm',
      origPath: 'old-map.mm',
      kind: 'renamed',
      staged: true
    });
    expect(status.changes?.[1]).toMatchObject({
      path: 'conflict.mm',
      kind: 'conflicted'
    });
    expect(status.changes?.[2]).toMatchObject({
      path: '产品.mm',
      kind: 'untracked'
    });
    expect(status.changes?.[3]).toMatchObject({
      path: 'edited.mm',
      kind: 'modified',
      unstaged: true
    });

    const detachedStatus = parseGitPorcelainStatus('## HEAD (no branch)\n');
    expect(detachedStatus.detached).toBe(true);
    expect(detachedStatus.branch).toBe('HEAD');
    expect(detachedStatus.clean).toBe(true);
  });

  it('parses branches, decorated logs, commit details, stashes, and unified diffs', () => {
    const branches = parseGitBranchesOutput(
      [
        ' \x1frefs/heads/feat/ui\x1ffeat/ui\x1f\x1fabc1234\x1fWIP UI',
        '*\x1frefs/heads/main\x1fmain\x1forigin/main\x1fdef5678\x1fRelease v2',
        ' \x1frefs/remotes/origin/HEAD\x1forigin/HEAD\x1f\x1fdef5678\x1fRelease v2',
        ' \x1frefs/remotes/origin/main\x1forigin/main\x1f\x1fdef5678\x1fRelease v2'
      ].join('\n')
    );
    expect(branches.map((b) => `${b.current ? '*' : ''}${b.name}:${b.isRemote ? 'R' : 'L'}`)).toEqual([
      '*main:L',
      'feat/ui:L',
      'origin/main:R'
    ]);

    const logs = parseGitLogOutput(
      '1111111111abcdef\x1f1111111\x1fAlice\x1f2026-06-01T10:00:00Z\x1fHEAD -> main, tag: v2.0.0\x1fAdd JetBrains Git panel\x1e'
    );
    expect(logs).toEqual([
      {
        hash: '1111111111abcdef',
        shortHash: '1111111',
        author: 'Alice',
        date: '2026-06-01T10:00:00Z',
        message: 'Add JetBrains Git panel',
        refs: ['HEAD -> main', 'tag: v2.0.0']
      }
    ]);

    const detail = parseGitCommitDetail(
      '1111111111abcdef\x1f1111111\x1fAlice\x1falice@example.com\x1f2026-06-01T10:00:00Z\x1fHEAD -> main\x1fUpdate maps\x1fDetailed body line',
      'A\troadmap.mm\nM\tnotes.md\nR100\told.mm\tnew.mm\n',
      '12\t0\troadmap.mm\n3\t1\tnotes.md\n'
    );
    expect(detail).toMatchObject({
      shortHash: '1111111',
      author: 'Alice',
      email: 'alice@example.com',
      message: 'Update maps',
      body: 'Detailed body line',
      refs: ['HEAD -> main']
    });
    expect(detail?.files).toEqual([
      { path: 'roadmap.mm', status: 'A', additions: 12, deletions: 0 },
      { path: 'notes.md', status: 'M', additions: 3, deletions: 1 },
      { path: 'new.mm', origPath: 'old.mm', status: 'R' }
    ]);

    const stashes = parseGitStashListOutput(
      'stash@{0}\x1f2026-06-01T12:00:00Z\x1fOn main: save roadmap draft\x1e'
    );
    expect(stashes).toEqual([
      {
        ref: 'stash@{0}',
        index: 0,
        branch: 'main',
        message: 'save roadmap draft',
        date: '2026-06-01T12:00:00Z'
      }
    ]);

    const diff = parseUnifiedDiff(
      'roadmap.mm',
      [
        'diff --git a/roadmap.mm b/roadmap.mm',
        '--- a/roadmap.mm',
        '+++ b/roadmap.mm',
        '@@ -1,3 +1,4 @@',
        ' <map>',
        '-  <node TEXT="Old"/>',
        '+  <node TEXT="New"/>',
        '+  <node TEXT="Added"/>',
        ' </map>'
      ].join('\n')
    );
    expect(diff.additions).toBe(2);
    expect(diff.deletions).toBe(1);
    expect(diff.isBinary).toBe(false);
    expect(diff.lines.find((l) => l.type === 'del')).toMatchObject({ oldLine: 2, content: '  <node TEXT="Old"/>' });
    expect(diff.lines.filter((l) => l.type === 'add').map((l) => l.newLine)).toEqual([2, 3]);
  });

  it('validates remote URLs, commit hashes, stash refs, and relative file paths safely', () => {
    expect(validateGitRemoteUrl('https://github.com/org/repo.git')).toBe('https://github.com/org/repo.git');
    expect(validateGitRemoteUrl('git@github.com:org/repo.git')).toBe('git@github.com:org/repo.git');
    expect(() => validateGitRemoteUrl('--upload-pack=evil')).toThrow();
    expect(() => validateGitRemoteUrl('https://example.com/a\n--flag')).toThrow();

    expect(validateGitCommitHash('a1b2c3d')).toBe('a1b2c3d');
    expect(() => validateGitCommitHash('--all')).toThrow();

    expect(validateGitStashRef('stash@{0}')).toBe('stash@{0}');
    expect(() => validateGitStashRef('stash@{0};rm')).toThrow();

    expect(validateGitRelativeFilePath('docs/计划.mm')).toBe('docs/计划.mm');
    expect(() => validateGitRelativeFilePath('../escape.mm')).toThrow();
    expect(() => validateGitRelativeFilePath('.git/config')).toThrow();
  });
});

describe('Git Store Selection & Sidebar Tab State', () => {
  afterEach(() => {
    useUIStore.getState().setPlatformInfo('browser-local', 'web');
    useUIStore.getState().setWorkspaceSidebarOpen(false);
    useUIStore.getState().setSidebarTab('files');
  });

  it('reconciles JetBrains-style changelist checkboxes while preserving user choices', () => {
    const first = reconcileSelectedGitFiles({}, {}, [
      { path: 'a.mm', indexStatus: ' ', worktreeStatus: 'M', kind: 'modified', staged: false, unstaged: true },
      { path: 'b.mm', indexStatus: '?', worktreeStatus: '?', kind: 'untracked', staged: false, unstaged: true }
    ]);
    // Modified tracked file checked by default; untracked unchecked by default
    expect(first.selected).toEqual({ 'a.mm': true, 'b.mm': false });

    // User unchecks a.mm and checks b.mm, then c.mm appears modified
    const second = reconcileSelectedGitFiles(
      { 'a.mm': false, 'b.mm': true },
      first.known,
      [
        { path: 'a.mm', indexStatus: ' ', worktreeStatus: 'M', kind: 'modified', staged: false, unstaged: true },
        { path: 'b.mm', indexStatus: '?', worktreeStatus: '?', kind: 'untracked', staged: false, unstaged: true },
        { path: 'c.mm', indexStatus: ' ', worktreeStatus: 'M', kind: 'modified', staged: false, unstaged: true }
      ]
    );
    expect(second.selected).toEqual({ 'a.mm': false, 'b.mm': true, 'c.mm': true });
  });

  it('manages desktop left sidebar Git tab toggles and falls back on non-Electron platforms', () => {
    const ui = useUIStore.getState();
    ui.setPlatformInfo('electron', 'darwin');

    ui.openGitSidebar();
    expect(useUIStore.getState().workspaceSidebarOpen).toBe(true);
    expect(useUIStore.getState().sidebarTab).toBe('git');

    // Toggling Git sidebar while already open on git closes it
    ui.toggleGitSidebar();
    expect(useUIStore.getState().workspaceSidebarOpen).toBe(false);

    // Toggling again re-opens directly to git tab
    ui.toggleGitSidebar();
    expect(useUIStore.getState().workspaceSidebarOpen).toBe(true);
    expect(useUIStore.getState().sidebarTab).toBe('git');

    // Switching platform to non-electron resets sidebarTab to files
    ui.setPlatformInfo('browser-local', 'web');
    expect(useUIStore.getState().sidebarTab).toBe('files');
  });
});

describe('Real Temp Git Repo JetBrains Workflow Integration', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  it('supports selective file commit, amend, diff, rollback, branch lifecycle, stash, and remote sync', async () => {
    const repoDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-jb-git-repo-'));
    const bareRemoteDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-jb-git-remote-'));
    tempDirs.push(repoDir, bareRemoteDir);

    await execFileAsync('git', ['init', '--bare'], { cwd: bareRemoteDir });

    const initRes = await initGitRepoInDir(repoDir);
    expect(initRes.ok).toBe(true);

    await execFileAsync('git', ['config', 'user.name', 'MindFlowy Tester'], { cwd: repoDir });
    await execFileAsync('git', ['config', 'user.email', 'tester@mindflowy.local'], { cwd: repoDir });

    // 1. Create two untracked files (including a CJK filename) and inspect synthesized untracked diff
    await writeFile(path.join(repoDir, '计划.mm'), '<map>\n  <node TEXT="V1"/>\n</map>\n', 'utf8');
    await writeFile(path.join(repoDir, 'draft.mm'), '<map><node TEXT="Draft"/></map>\n', 'utf8');

    const untrackedDiff = await getGitDiffInDir(repoDir, { filePath: '计划.mm' });
    expect(untrackedDiff.additions).toBe(3);
    expect(untrackedDiff.deletions).toBe(0);

    // 2. Selective initial commit: commit ONLY 计划.mm and .gitignore, leave draft.mm untracked
    const c1 = await commitAndPushGitRepoInDir(repoDir, {
      message: 'Initial roadmap',
      files: ['计划.mm', '.gitignore'],
      push: false
    });
    expect(c1.ok).toBe(true);
    expect(c1.status?.untracked).toContain('draft.mm');
    expect(c1.status?.untracked).not.toContain('计划.mm');

    // 3. Amend commit message cleanly
    const amended = await commitAndPushGitRepoInDir(repoDir, {
      message: 'Initial roadmap (amended)',
      files: [],
      amend: true,
      push: false
    });
    expect(amended.ok).toBe(true);
    const logsAfterAmend = await getGitLogInDir(repoDir, 5);
    expect(logsAfterAmend).toHaveLength(1);
    expect(logsAfterAmend[0].message).toBe('Initial roadmap (amended)');

    // 4. Inspect commit detail and commit file diff
    const detail = await getGitCommitDetailInDir(repoDir, logsAfterAmend[0].hash);
    expect(detail?.files.some((f) => f.path === '计划.mm' && f.status === 'A')).toBe(true);
    const commitFileDiff = await getGitDiffInDir(repoDir, {
      commitHash: logsAfterAmend[0].hash,
      filePath: '计划.mm'
    });
    expect(commitFileDiff.additions).toBeGreaterThanOrEqual(3);

    // 5. Rollback untracked file draft.mm
    const discardUntracked = await discardGitFilesInDir(repoDir, ['draft.mm']);
    expect(discardUntracked.ok).toBe(true);
    expect(existsSync(path.join(repoDir, 'draft.mm'))).toBe(false);
    expect(discardUntracked.status?.clean).toBe(true);

    // 6. Modify tracked file, view diff, then rollback tracked file
    await writeFile(path.join(repoDir, '计划.mm'), '<map>\n  <node TEXT="Modified"/>\n</map>\n', 'utf8');
    const modDiff = await getGitDiffInDir(repoDir, { filePath: '计划.mm' });
    expect(modDiff.additions).toBe(1);
    expect(modDiff.deletions).toBe(1);

    const discardTracked = await discardGitFilesInDir(repoDir, ['计划.mm']);
    expect(discardTracked.ok).toBe(true);
    expect(await readFile(path.join(repoDir, '计划.mm'), 'utf8')).toContain('V1');

    // 7. Stash workflow: create stash, list, inspect diff, pop, and drop
    await writeFile(path.join(repoDir, '计划.mm'), '<map>\n  <node TEXT="Stashed"/>\n</map>\n', 'utf8');
    const stashCreated = await createGitStashInDir(repoDir, 'WIP experiment');
    expect(stashCreated.ok).toBe(true);
    expect(stashCreated.status?.clean).toBe(true);

    const stashes = await listGitStashesInDir(repoDir);
    expect(stashes).toHaveLength(1);
    expect(stashes[0].message).toContain('WIP experiment');

    const stashDiff = await getGitDiffInDir(repoDir, { stashRef: 'stash@{0}' });
    expect(stashDiff.additions).toBeGreaterThanOrEqual(1);

    const applied = await applyGitStashInDir(repoDir, 'stash@{0}', false);
    expect(applied.ok).toBe(true);
    expect(await readFile(path.join(repoDir, '计划.mm'), 'utf8')).toContain('Stashed');

    const dropped = await dropGitStashInDir(repoDir, 'stash@{0}');
    expect(dropped.ok).toBe(true);
    expect(await listGitStashesInDir(repoDir)).toHaveLength(0);

    // Clean working tree before branch tests
    await discardGitFilesInDir(repoDir, ['计划.mm']);

    // 8. Branch lifecycle: create feature branch, commit on feature, switch back, merge, delete
    const baseBranch = (await getGitStatusInDir(repoDir)).branch;
    const createBr = await checkoutGitBranchInDir(repoDir, { branch: 'feat/q4-plan', create: true });
    expect(createBr.ok).toBe(true);
    expect(createBr.status?.branch).toBe('feat/q4-plan');

    await writeFile(path.join(repoDir, 'q4.mm'), '<map><node TEXT="Q4"/></map>\n', 'utf8');
    const c2 = await commitAndPushGitRepoInDir(repoDir, {
      message: 'Add Q4 mindmap',
      files: ['q4.mm'],
      push: false
    });
    expect(c2.ok).toBe(true);

    const branchList = await listGitBranchesInDir(repoDir);
    expect(branchList.map((b) => b.name)).toContain(baseBranch);
    expect(branchList.map((b) => b.name)).toContain('feat/q4-plan');

    const swBack = await checkoutGitBranchInDir(repoDir, { branch: baseBranch });
    expect(swBack.ok).toBe(true);
    expect(existsSync(path.join(repoDir, 'q4.mm'))).toBe(false);

    const merged = await mergeGitBranchInDir(repoDir, { branch: 'feat/q4-plan' });
    expect(merged.ok).toBe(true);
    expect(existsSync(path.join(repoDir, 'q4.mm'))).toBe(true);

    const delBr = await deleteGitBranchInDir(repoDir, { branch: 'feat/q4-plan' });
    expect(delBr.ok).toBe(true);
    expect((await listGitBranchesInDir(repoDir)).map((b) => b.name)).not.toContain('feat/q4-plan');

    // 9. Remote configuration + push (auto upstream) + fetch + pull
    const remoteRes = await setGitRemoteInDir(repoDir, { url: bareRemoteDir });
    expect(remoteRes.ok).toBe(true);
    expect(remoteRes.status?.remoteUrl).toBe(bareRemoteDir);

    const pushRes = await pushGitRepoInDir(repoDir);
    expect(pushRes.ok).toBe(true);
    expect(pushRes.status?.upstream).toBe(`origin/${baseBranch}`);

    const fetchRes = await fetchGitRepoInDir(repoDir);
    expect(fetchRes.ok).toBe(true);

    const pullRes = await pullGitRepoInDir(repoDir);
    expect(pullRes.ok).toBe(true);
  }, 30_000);
});
