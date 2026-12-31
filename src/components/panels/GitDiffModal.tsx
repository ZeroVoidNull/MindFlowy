import React from 'react';
import { Copy, FileCode2, FileDiff, Loader2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { useGitStore } from '../../store/useGitStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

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

function canOpenPathInEditor(relPath?: string): boolean {
  if (!relPath) return false;
  const lower = relPath.toLowerCase();
  const dot = lower.lastIndexOf('.');
  return dot >= 0 && OPEN_IN_EDITOR_EXTS.has(lower.slice(dot));
}

export const GitDiffModal: React.FC = () => {
  const { t } = useI18n();
  const activeDiff = useGitStore((s) => s.activeDiff);
  const closeDiff = useGitStore((s) => s.closeDiff);
  const showToast = useUIStore((s) => s.showToast);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);

  if (!activeDiff) return null;

  const diff = activeDiff.diff;
  const showOpenBtn =
    !activeDiff.commitHash &&
    !activeDiff.stashRef &&
    canOpenPathInEditor(activeDiff.filePath);

  const handleCopyDiff = async () => {
    if (!diff?.raw) return;
    try {
      await navigator.clipboard.writeText(diff.raw);
      showToast(t('gitPanel.diffCopiedToast'));
    } catch {
      // clipboard unavailable
    }
  };

  const handleOpenInEditor = () => {
    if (!activeDiff.filePath) return;
    const root = workspaceInfo.rootPath;
    const sep = osPlatform === 'win32' ? '\\' : '/';
    const target = root
      ? `${root.replace(/[/\\]+$/, '')}${sep}${activeDiff.filePath.replace(/^[/\\]+/, '').replace(/[/\\]/g, sep)}`
      : activeDiff.filePath;
    closeDiff();
    void openWorkspaceFile(target);
  };

  return (
    <ModalShell
      ariaLabel={t('gitPanel.diffTitle')}
      onClose={closeDiff}
      draggable
      resizable
      defaultSize={{ width: 820, height: 580 }}
      minSize={{ width: 520, height: 340 }}
      maxWidthClass="max-w-4xl"
      heightClass="h-[74vh]"
    >
      <ModalHeader
        icon={<FileDiff size={17} style={{ color: 'var(--wb-accent)' }} />}
        title={activeDiff.title}
        subtitle={activeDiff.subtitle}
        onClose={closeDiff}
        closeAriaLabel={t('common.close')}
        actions={
          diff && !diff.isBinary ? (
            <div className="flex items-center gap-1.5 mr-1 text-[11.5px] font-mono">
              <span
                className="px-1.5 py-0.5 rounded-chip font-semibold"
                style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}
              >
                +{diff.additions}
              </span>
              <span
                className="px-1.5 py-0.5 rounded-chip font-semibold"
                style={{ background: 'rgba(239, 68, 68, 0.13)', color: '#ef4444' }}
              >
                -{diff.deletions}
              </span>
            </div>
          ) : undefined
        }
      />

      <div
        className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.55]"
        style={{ background: 'var(--wb-surface)' }}
      >
        {activeDiff.loading ? (
          <div
            className="h-full flex items-center justify-center gap-2 text-[13px] font-sans"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            <Loader2 size={16} className="animate-spin" />
            <span>{t('common.loading')}</span>
          </div>
        ) : !diff || diff.lines.length === 0 ? (
          <div
            className="h-full flex items-center justify-center p-6 text-[13px] font-sans"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('gitPanel.diffEmpty')}
          </div>
        ) : diff.isBinary ? (
          <div
            className="h-full flex items-center justify-center p-6 text-[13px] font-sans"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('gitPanel.diffBinary')}
          </div>
        ) : (
          <div className="min-w-max py-2">
            {diff.lines.map((line, index) => {
              if (line.type === 'hunk') {
                return (
                  <div
                    key={index}
                    className="px-3 py-1 text-[11.5px] font-semibold select-text"
                    style={{
                      background: 'var(--wb-accent-soft)',
                      color: 'var(--wb-accent)'
                    }}
                  >
                    {line.content}
                  </div>
                );
              }
              if (line.type === 'meta') {
                return (
                  <div
                    key={index}
                    className="px-3 py-0.5 text-[11px] select-text"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {line.content}
                  </div>
                );
              }

              const isAdd = line.type === 'add';
              const isDel = line.type === 'del';
              const rowBg = isAdd
                ? 'rgba(16, 185, 129, 0.12)'
                : isDel
                  ? 'rgba(239, 68, 68, 0.11)'
                  : 'transparent';
              const sign = isAdd ? '+' : isDel ? '-' : ' ';
              const signColor = isAdd
                ? '#10b981'
                : isDel
                  ? '#ef4444'
                  : 'var(--wb-text-muted)';

              return (
                <div
                  key={index}
                  className="flex items-start px-2 select-text"
                  style={{ background: rowBg }}
                >
                  <span
                    className="w-10 pr-2 text-right select-none shrink-0 text-[11px] opacity-60"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {line.oldLine ?? ''}
                  </span>
                  <span
                    className="w-10 pr-2 text-right select-none shrink-0 text-[11px] opacity-60"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {line.newLine ?? ''}
                  </span>
                  <span
                    className="w-4 text-center select-none shrink-0 font-bold"
                    style={{ color: signColor }}
                  >
                    {sign}
                  </span>
                  <span className="whitespace-pre pr-4 flex-1" style={{ color: 'var(--wb-text)' }}>
                    {line.content}
                  </span>
                </div>
              );
            })}
            {diff.truncated && (
              <div
                className="px-4 py-2 text-[12px] font-sans border-t mt-2"
                style={{
                  borderColor: 'var(--wb-border)',
                  color: 'var(--wb-text-muted)'
                }}
              >
                {t('gitPanel.diffTruncated')}
              </div>
            )}
          </div>
        )}
      </div>

      <ModalFooter>
        <div className="flex items-center gap-2">
          {diff?.raw && !diff.isBinary && (
            <button
              type="button"
              onClick={() => void handleCopyDiff()}
              className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <Copy size={13} />
              <span>{t('gitPanel.diffCopyBtn')}</span>
            </button>
          )}
          {showOpenBtn && (
            <button
              type="button"
              onClick={handleOpenInEditor}
              className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <FileCode2 size={13} />
              <span>{t('gitPanel.openInEditor')}</span>
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={closeDiff}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
        >
          {t('common.close')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
