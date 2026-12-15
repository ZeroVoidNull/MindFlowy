import React, { useState } from 'react';
import { AlertTriangle, CloudDownload, CopyPlus, GitCompare, UploadCloud } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

export const SyncConflictModal: React.FC = () => {
  const { t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const pendingConflict = useWorkbookStore((s) => s.pendingConflict);
  const resolveConflictOverwriteRemote = useWorkbookStore(
    (s) => s.resolveConflictOverwriteRemote
  );
  const resolveConflictLoadRemote = useWorkbookStore((s) => s.resolveConflictLoadRemote);
  const resolveConflictSaveCopy = useWorkbookStore((s) => s.resolveConflictSaveCopy);
  const dismissConflict = useWorkbookStore((s) => s.dismissConflict);

  const [busy, setBusy] = useState<'overwrite' | 'load' | 'copy' | null>(null);

  if (activeModal !== 'syncConflict' || !pendingConflict) return null;

  const { diff } = pendingConflict;

  return (
    <ModalShell
      modalId="syncConflict"
      ariaLabel={t('conflict.title')}
      onClose={dismissConflict}
      closeOnBackdrop={false}
      draggable
      resizable
      minSize={{ width: 520, height: 400 }}
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[84vh]"
    >
      <ModalHeader
        icon={<AlertTriangle size={16} style={{ color: '#f59e0b' }} />}
        title={t('conflict.title')}
        subtitle={t('conflict.subtitle')}
        onClose={dismissConflict}
      />

      <div className="p-5 overflow-y-auto flex-1 space-y-4 text-[13px]">
        <div
          className="p-3.5 rounded-card border flex flex-wrap items-center justify-between gap-2"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          <div className="min-w-0">
            <div className="font-semibold truncate">{pendingConflict.filePath}</div>
            {pendingConflict.remoteUpdatedAt && (
              <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                {t('conflict.remoteTime', {
                  time: formatDate(pendingConflict.remoteUpdatedAt, true)
                })}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2 text-[12px] font-mono shrink-0">
            <span style={{ color: '#10b981' }}>+{diff.addedCount}</span>
            <span style={{ color: '#f59e0b' }}>~{diff.modifiedCount}</span>
            <span style={{ color: '#ef4444' }}>-{diff.removedCount}</span>
          </div>
        </div>

        <div className="space-y-2">
          <div
            className="text-[12px] font-semibold flex items-center gap-1.5"
            style={{ color: 'var(--wb-text-secondary)' }}
          >
            <GitCompare size={14} style={{ color: 'var(--wb-accent)' }} />
            <span>{t('conflict.diffHeading')}</span>
          </div>

          {diff.entries.length === 0 ? (
            <div
              className="p-3 rounded-ctl border text-[12px]"
              style={{
                borderColor: 'var(--wb-border)',
                background: 'var(--wb-well)',
                color: 'var(--wb-text-muted)'
              }}
            >
              {t('conflict.noDiff')}
            </div>
          ) : (
            <div
              className="max-h-56 overflow-y-auto rounded-card border p-2 space-y-1 text-[12px]"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              {diff.entries.slice(0, 60).map((e, idx) => (
                <div
                  key={`${e.topicId}-${idx}`}
                  className="px-2.5 py-1.5 rounded-ctl flex items-center justify-between gap-2"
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
                    <span className="text-[11px] opacity-80 truncate max-w-[220px] shrink-0">
                      {e.changes.join(', ')}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <ModalFooter className="flex-wrap gap-2 justify-between">
        <button
          type="button"
          disabled={busy !== null}
          onClick={async () => {
            setBusy('load');
            try {
              await resolveConflictLoadRemote();
            } finally {
              setBusy(null);
            }
          }}
          className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
        >
          <CloudDownload size={14} />
          <span>{t('conflict.loadRemoteBtn')}</span>
        </button>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('copy');
              try {
                await resolveConflictSaveCopy();
              } finally {
                setBusy(null);
              }
            }}
            className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <CopyPlus size={14} />
            <span>{t('conflict.saveCopyBtn')}</span>
          </button>

          <button
            type="button"
            disabled={busy !== null}
            onClick={async () => {
              setBusy('overwrite');
              try {
                await resolveConflictOverwriteRemote();
              } finally {
                setBusy(null);
              }
            }}
            className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
          >
            <UploadCloud size={14} />
            <span>{t('conflict.overwriteBtn')}</span>
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
