import React, { useMemo, useState } from 'react';
import { ArrowLeft, Download, GitCompare, History, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { importFromFreeMindMM } from '../../core/io/freemindIO';
import { diffWorkbooks, type WorkbookDiffSummary } from '../../core/model/workbookDiff';
import { triggerBrowserDownload } from '../../platform/browserLocalAdapter';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ModalHeader, ModalShell } from '../common/ModalShell';

export const VersionHistoryModal: React.FC = () => {
  const { t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const modalStack = useUIStore((s) => s.modalStack);
  const closeModal = useUIStore((s) => s.closeModal);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);

  const workbook = useWorkbookStore((s) => s.workbook);
  const dirty = useWorkbookStore((s) => s.dirty);
  const createManualSnapshot = useWorkbookStore((s) => s.createManualSnapshot);
  const restoreFromSnapshotXml = useWorkbookStore((s) => s.restoreFromSnapshotXml);

  const snapshots = useWorkspaceStore((s) => s.snapshots);
  const deleteSnapshot = useWorkspaceStore((s) => s.deleteSnapshot);
  const clearSnapshots = useWorkspaceStore((s) => s.clearSnapshots);

  const [diffSnapshotId, setDiffSnapshotId] = useState<string | null>(null);

  const activeDiff = useMemo<{ snapTitle: string; diff: WorkbookDiffSummary } | null>(() => {
    if (!diffSnapshotId) return null;
    const snap = snapshots.find((s) => s.id === diffSnapshotId);
    if (!snap) return null;
    try {
      const oldWb = importFromFreeMindMM(snap.xmlContent, snap.filePath);
      return {
        snapTitle: snap.docTitle,
        diff: diffWorkbooks(oldWb, workbook)
      };
    } catch {
      return null;
    }
  }, [diffSnapshotId, snapshots, workbook]);

  if (activeModal !== 'versionHistory') return null;

  const parentModal = modalStack[modalStack.length - 1];
  const backLabel =
    parentModal === 'settings'
      ? t('common.backToSettings')
      : parentModal === 'home'
        ? t('common.backToHome')
        : null;

  return (
    <ModalShell
      modalId="versionHistory"
      ariaLabel={t('history.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 520, height: 400 }}
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[84vh]"
    >
      <ModalHeader
        icon={<History size={16} />}
        title={t('history.title')}
        subtitle={t('history.subtitle')}
        onClose={closeModal}
        leading={
          backLabel ? (
            <button
              onClick={closeModal}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1 shrink-0"
            >
              <ArrowLeft size={13} />
              <span>{backLabel}</span>
            </button>
          ) : undefined
        }
      />

      <div
        className="px-5 py-2.5 border-b wb-well flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <button
          onClick={createManualSnapshot}
          className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
        >
          <Plus size={14} />
          <span>{t('history.createNow')}</span>
        </button>

        {snapshots.length > 0 && (
          <button
            onClick={clearSnapshots}
            className="wb-btn h-8 px-3 rounded-ctl text-[12.5px] flex items-center gap-1.5"
            style={{ color: 'var(--wb-danger)' }}
          >
            <Trash2 size={13} />
            <span>{t('history.clearAll')}</span>
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
        {activeDiff && (
          <div
            className="p-3.5 rounded-card border space-y-2.5 mb-2"
            style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-surface)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
                <GitCompare size={14} style={{ color: 'var(--wb-accent)' }} />
                <span>{t('history.diffTitle', { title: activeDiff.snapTitle })}</span>
              </div>
              <div className="flex items-center gap-2 text-[11.5px] font-mono">
                <span style={{ color: '#10b981' }}>+{activeDiff.diff.addedCount}</span>
                <span style={{ color: '#f59e0b' }}>~{activeDiff.diff.modifiedCount}</span>
                <span style={{ color: '#ef4444' }}>-{activeDiff.diff.removedCount}</span>
                <button
                  type="button"
                  onClick={() => setDiffSnapshotId(null)}
                  className="wb-btn px-2 py-0.5 rounded-chip text-[11px]"
                >
                  {t('common.close')}
                </button>
              </div>
            </div>
            {activeDiff.diff.entries.length === 0 ? (
              <div className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('history.diffNoChanges')}
              </div>
            ) : (
              <div className="max-h-44 overflow-y-auto space-y-1 text-[12px]">
                {activeDiff.diff.entries.slice(0, 40).map((e, idx) => (
                  <div
                    key={`${e.topicId}-${idx}`}
                    className="px-2.5 py-1 rounded-ctl flex items-center justify-between gap-2"
                    style={{
                      background:
                        e.kind === 'added'
                          ? 'rgba(16,185,129,0.12)'
                          : e.kind === 'removed'
                            ? 'rgba(239,68,68,0.12)'
                            : 'rgba(245,158,11,0.12)'
                    }}
                  >
                    <span className="truncate font-medium">
                      {e.kind === 'added' ? '+ ' : e.kind === 'removed' ? '− ' : '~ '}
                      {e.title}
                    </span>
                    {e.changes && e.changes.length > 0 && (
                      <span className="text-[10.5px] opacity-75 truncate max-w-[180px] shrink-0">
                        {e.changes.join(', ')}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {snapshots.map((snap) => (
          <div
            key={snap.id}
            className="p-3.5 rounded-card border flex items-center justify-between gap-3"
            style={{
              borderColor: 'var(--wb-border)',
              background: 'var(--wb-well)'
            }}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[13px] font-semibold truncate">{snap.docTitle}</span>
                <span
                  className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium shrink-0 border"
                  style={
                    snap.source === 'auto'
                      ? {
                          background: 'var(--wb-surface-muted)',
                          borderColor: 'var(--wb-border)',
                          color: 'var(--wb-text-secondary)'
                        }
                      : {
                          background: 'var(--wb-accent-soft)',
                          borderColor: 'var(--wb-accent-border)',
                          color: 'var(--wb-accent)'
                        }
                  }
                >
                  {snap.source === 'auto' ? t('history.badgeAuto') : t('history.badgeManual')}
                </span>
                <span
                  className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-mono shrink-0"
                  style={{
                    background: 'var(--wb-accent-soft)',
                    color: 'var(--wb-accent)'
                  }}
                >
                  {t('history.nodeCount', { count: snap.topicCount })}
                </span>
              </div>
              <div className="text-[11.5px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
                {formatDate(snap.createdAt, true)} · {(snap.size / 1024).toFixed(1)} KB ·{' '}
                {snap.filePath}
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={() =>
                  setDiffSnapshotId((prev) => (prev === snap.id ? null : snap.id))
                }
                className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                style={
                  diffSnapshotId === snap.id
                    ? { borderColor: 'var(--wb-accent)', color: 'var(--wb-accent)' }
                    : undefined
                }
              >
                <GitCompare size={13} />
                <span>{t('history.diffBtn')}</span>
              </button>
              <button
                onClick={() =>
                  triggerBrowserDownload(
                    t('defaults.snapshotFile', { title: snap.docTitle }),
                    snap.xmlContent,
                    'application/xml;charset=utf-8'
                  )
                }
                className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                title={t('history.downloadHint')}
              >
                <Download size={13} />
                <span>{t('history.download')}</span>
              </button>
              <button
                onClick={() => {
                  requestWithDirtyGuard(
                    dirty,
                    t('unsaved.actionRestoreSnapshot', { title: snap.docTitle }),
                    () => {
                      restoreFromSnapshotXml(snap.xmlContent, snap.docTitle, snap.filePath);
                    }
                  );
                }}
                className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1"
              >
                <RotateCcw size={13} />
                <span>{t('history.restore')}</span>
              </button>
              <button
                onClick={() => deleteSnapshot(snap.id)}
                className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                style={{ color: 'var(--wb-danger)' }}
                title={t('history.deleteSnapshot')}
              >
                <Trash2 size={13} />
              </button>
            </div>
          </div>
        ))}

        {snapshots.length === 0 && (
          <div
            className="py-12 text-center text-[12.5px]"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('history.empty')}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
