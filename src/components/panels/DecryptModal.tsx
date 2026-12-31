import React, { useEffect, useState } from 'react';
import { KeyRound, Lock } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { decryptMindFlowyEnvelope } from '../../core/io/cryptoIO';
import { importFromFreeMindMM } from '../../core/io/freemindIO';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

export const DecryptModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const pending = useUIStore((s) => s.pendingEncryptedFile);
  const closeModal = useUIStore((s) => s.closeModal);
  const clearPendingEncryptedFile = useUIStore((s) => s.clearPendingEncryptedFile);
  const showToast = useUIStore((s) => s.showToast);

  const openTabFromWorkbook = useWorkbookStore((s) => s.openTabFromWorkbook);

  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    if (activeModal === 'decryptModal') {
      setPassword('');
      setError('');
      setUnlocking(false);
    }
  }, [activeModal]);

  if (activeModal !== 'decryptModal' || !pending) return null;

  const handleClose = () => {
    clearPendingEncryptedFile();
    closeModal();
  };

  const handleUnlock = async () => {
    if (!password || unlocking) return;
    setUnlocking(true);
    setError('');
    try {
      const xml = await decryptMindFlowyEnvelope(pending.raw, password);
      const wb = importFromFreeMindMM(xml, pending.filePath || pending.fileName);
      wb.filePath = pending.filePath || pending.fileName;
      openTabFromWorkbook(wb, pending.fileName.replace(/\.[^.]+$/, ''));
      clearPendingEncryptedFile();
      closeModal();
      showToast(t('toasts.decryptedOpened', { name: pending.fileName }));
    } catch (err) {
      setError(err instanceof Error ? err.message : t('crypto.wrongPassword'));
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <ModalShell
      modalId="decryptModal"
      ariaLabel={t('crypto.unlockTitle')}
      onClose={handleClose}
      maxWidthClass="max-w-md"
    >
      <ModalHeader
        icon={<Lock size={16} />}
        title={t('crypto.unlockTitle')}
        subtitle={pending.fileName}
        onClose={handleClose}
      />

      <div className="p-5 space-y-3.5 text-[13px]">
        <p style={{ color: 'var(--wb-text-secondary)' }}>{t('crypto.unlockDesc')}</p>

        {pending.hint && (
          <div
            className="px-3 py-2 rounded-ctl border text-[12px]"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            {t('crypto.hintLabel', { hint: pending.hint })}
          </div>
        )}

        <div>
          <label className="text-[12px] font-semibold block mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('crypto.passwordLabel')}
          </label>
          <input
            autoFocus
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                void handleUnlock();
              }
            }}
            placeholder={t('crypto.passwordPlaceholder')}
            className="wb-input w-full h-9 px-3 text-[13px]"
          />
        </div>

        {error && (
          <div className="text-[12px] font-medium" style={{ color: 'var(--wb-danger)' }}>
            {error}
          </div>
        )}
      </div>

      <ModalFooter>
        <button
          type="button"
          onClick={handleClose}
          className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px]"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          disabled={!password || unlocking}
          onClick={() => void handleUnlock()}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-45"
        >
          <KeyRound size={13.5} />
          <span>{unlocking ? t('crypto.unlocking') : t('crypto.unlockBtn')}</span>
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
