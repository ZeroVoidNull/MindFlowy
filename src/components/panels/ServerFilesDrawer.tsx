import React, { useEffect, useState } from 'react';
import { Cloud, FileText, Lock, RefreshCw, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { getPlatformAdapter } from '../../platform';
import type { ServerFileInfo } from '../../platform/adapter';
import { useAIStore } from '../../store/useAIStore';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

export const ServerFilesDrawer: React.FC = () => {
  const { t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const openWorkbookFromBytes = useWorkbookStore((s) => s.openWorkbookFromBytes);
  const loadFromPlatform = useMarkerStore((s) => s.loadFromPlatform);

  const [files, setFiles] = useState<ServerFileInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authError, setAuthError] = useState('');

  const refreshFiles = async () => {
    const adapter = getPlatformAdapter();
    if (!adapter.listServerFiles) return;
    setLoading(true);
    try {
      const list = await adapter.listServerFiles();
      setFiles(list);
    } catch (err) {
      if (adapter.isAuthRequired?.()) {
        openModal('authModal');
      } else {
        showToast(err instanceof Error ? err.message : t('toasts.serverLoadFailed'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeModal === 'serverFiles') {
      void refreshFiles();
    }
  }, [activeModal]);

  const handleUnlock = async () => {
    const ok = await getPlatformAdapter().verifyServerAuth?.(tokenInput);
    if (ok) {
      setAuthError('');
      closeModal();
      void loadFromPlatform();
      void useAIStore.getState().loadServerAIConfig();
      showToast(t('toasts.authSuccess'));
    } else {
      setAuthError(t('authModal.error'));
    }
  };

  if (activeModal === 'authModal') {
    return (
      <ModalShell
        modalId="authModal"
        ariaLabel={t('authModal.title')}
        closeOnBackdrop={false}
        draggable
        resizable={false}
        maxWidthClass="max-w-sm"
      >
        <ModalHeader
          icon={<Lock size={16} />}
          title={t('authModal.title')}
          subtitle={t('authModal.subtitle')}
        />
        <div className="p-5 space-y-3">
          <input
            type="password"
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                void handleUnlock();
              }
            }}
            placeholder={t('authModal.placeholder')}
            className="wb-input w-full h-8 px-2.5 text-[13px]"
          />
          {authError && (
            <div className="text-[12.5px]" style={{ color: 'var(--wb-danger)' }}>
              {authError}
            </div>
          )}
        </div>
        <ModalFooter className="justify-end">
          <button
            onClick={() => void handleUnlock()}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
          >
            {t('authModal.unlock')}
          </button>
        </ModalFooter>
      </ModalShell>
    );
  }

  if (activeModal !== 'serverFiles') return null;

  return (
    <ModalShell
      modalId="serverFiles"
      ariaLabel={t('serverFiles.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 420, height: 360 }}
      maxWidthClass="max-w-lg"
      heightClass="max-h-[82vh]"
    >
      <ModalHeader
        icon={<Cloud size={16} />}
        title={t('serverFiles.title')}
        subtitle={t('serverFiles.subtitle')}
        onClose={closeModal}
        actions={
          <button
            onClick={() => void refreshFiles()}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('common.refresh')}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        }
      />

      <div className="flex-1 overflow-y-auto p-5 space-y-2">
        {files.map((f) => (
          <div
            key={f.name}
            onClick={async () => {
              const bytes = await getPlatformAdapter().readServerFile?.(f.name);
              if (bytes) {
                await openWorkbookFromBytes(bytes, f.name, f.name);
                closeModal();
              }
            }}
            className="wb-btn p-3 rounded-card border flex items-center justify-between gap-3 cursor-pointer"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <FileText size={16} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
              <div className="min-w-0">
                <div className="text-[13px] font-semibold truncate">{f.name}</div>
                <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {(f.size / 1024).toFixed(1)} KB · {formatDate(f.updatedAt, true)}
                </div>
              </div>
            </div>
            <button
              onClick={async (e) => {
                e.stopPropagation();
                await getPlatformAdapter().deleteServerFile?.(f.name);
                void refreshFiles();
                showToast(t('toasts.deletedSimple', { name: f.name }));
              }}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-danger)' }}
              title={t('common.delete')}
            >
              <Trash2 size={14} />
            </button>
          </div>
        ))}
        {files.length === 0 && !loading && (
          <div className="text-center py-10 text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('serverFiles.empty')}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
