import React, { useState } from 'react';
import { AlertTriangle, Save } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

export const UnsavedGuardModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const pendingDirtyAction = useUIStore((s) => s.pendingDirtyAction);
  const clearPendingDirtyAction = useUIStore((s) => s.clearPendingDirtyAction);

  const docTitle = useWorkbookStore((s) => s.docTitle);
  const saveWorkbook = useWorkbookStore((s) => s.saveWorkbook);

  const [saving, setSaving] = useState(false);

  if (activeModal !== 'unsavedGuard' || !pendingDirtyAction) return null;

  const isCloseVariant = pendingDirtyAction.variant === 'close';
  const effectiveTitle = pendingDirtyAction.docTitle || docTitle;
  const dirtyCount = pendingDirtyAction.dirtyCount ?? 1;
  const isMultiTabDirty = dirtyCount > 1;

  const handleSaveAndProceed = async () => {
    setSaving(true);
    try {
      const action = pendingDirtyAction.onProceed;
      const saved = pendingDirtyAction.onSave
        ? await pendingDirtyAction.onSave()
        : await saveWorkbook(false);
      if (saved) {
        clearPendingDirtyAction({ skipCancel: true });
        await action();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardAndProceed = async () => {
    const action = pendingDirtyAction.onProceed;
    clearPendingDirtyAction({ skipCancel: true });
    await action();
  };

  return (
    <ModalShell
      modalId="unsavedGuard"
      ariaLabel={t('unsaved.title')}
      onClose={() => clearPendingDirtyAction()}
      closeOnBackdrop={false}
      draggable
      resizable={false}
      maxWidthClass="max-w-md"
    >
      <ModalHeader
        icon={<AlertTriangle size={16} style={{ color: 'var(--wb-warning)' }} />}
        title={t('unsaved.title')}
        onClose={() => clearPendingDirtyAction()}
      />

      <div className="p-5 space-y-2">
        <p className="font-semibold text-[13.5px]">
          {isMultiTabDirty
            ? t('unsaved.multiTabsHeading', { count: dirtyCount })
            : t('unsaved.heading', { title: effectiveTitle })}
        </p>
        <p className="text-[13px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
          {isMultiTabDirty
            ? t('unsaved.multiTabsCloseBody', { count: dirtyCount })
            : isCloseVariant && pendingDirtyAction.title === t('unsaved.actionCloseApp')
              ? t('unsaved.closeBody')
              : t('unsaved.body', { action: pendingDirtyAction.title })}
        </p>
      </div>

      <ModalFooter className="justify-end">
        <button
          onClick={() => clearPendingDirtyAction()}
          className="wb-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium"
          style={{ color: 'var(--wb-text-secondary)' }}
        >
          {t('common.cancel')}
        </button>
        <button
          onClick={() => void handleDiscardAndProceed()}
          className="wb-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium border"
          style={{ color: 'var(--wb-danger)', borderColor: 'var(--wb-danger-border)' }}
        >
          {isCloseVariant ? t('unsaved.discardAndClose') : t('unsaved.discard')}
        </button>
        <button
          disabled={saving}
          onClick={() => void handleSaveAndProceed()}
          className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50"
        >
          <Save size={14} />
          <span>
            {saving
              ? t('unsaved.saving')
              : isMultiTabDirty
                ? t('unsaved.saveAllAndClose')
                : isCloseVariant
                  ? t('unsaved.saveAndClose')
                  : t('unsaved.saveAndContinue')}
          </span>
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
