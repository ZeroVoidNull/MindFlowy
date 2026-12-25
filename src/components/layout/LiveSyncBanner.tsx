import React from 'react';
import { CloudDownload, Radio, RefreshCw, X } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';

export const LiveSyncBanner: React.FC = () => {
  const { t } = useI18n();
  const zenMode = useUIStore((s) => s.zenMode);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const dirty = useWorkbookStore((s) => s.dirty);
  const docOrigin = useWorkbookStore((s) => s.docOrigin);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);

  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const presenceByPath = useRemoteServerStore((s) => s.presenceByPath);
  const remoteDocUpdateNotice = useRemoteServerStore((s) => s.remoteDocUpdateNotice);
  const dismissRemoteDocUpdateNotice = useRemoteServerStore(
    (s) => s.dismissRemoteDocUpdateNotice
  );
  const getConnectedClient = useRemoteServerStore((s) => s.getConnectedClient);

  if (zenMode || connectionStatus !== 'connected' || docOrigin.scope !== 'remote') {
    return null;
  }

  const currentPath = workbook.filePath || '';
  const client = getConnectedClient();
  const myClientId = client?.clientId;

  const otherEditors = currentPath
    ? (presenceByPath[currentPath] || []).filter((p) => p.clientId !== myClientId)
    : [];

  const showUpdateNotice =
    remoteDocUpdateNotice && remoteDocUpdateNotice.filePath === currentPath;

  if (!showUpdateNotice && otherEditors.length === 0) {
    return null;
  }

  return (
    <div
      className="fixed left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 pointer-events-none max-w-[92vw] transition-[top] duration-150"
      style={{ top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))' }}
    >
      {showUpdateNotice && (
        <div
          className="wb-island pointer-events-auto px-3 py-1.5 rounded-full border flex items-center gap-2.5 text-[12px] shadow-md mf-island-in"
          style={{
            borderColor: 'var(--wb-accent)',
            background: 'var(--wb-surface)'
          }}
        >
          <RefreshCw size={13} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
          <span className="font-medium truncate">{t('liveSync.remoteUpdatedBanner')}</span>
          <button
            type="button"
            onClick={() => {
              requestWithDirtyGuard(
                dirty,
                t('unsaved.actionOpenFile', { name: docTitle }),
                async () => {
                  dismissRemoteDocUpdateNotice();
                  await openWorkspaceFile(currentPath, remoteDocUpdateNotice.spaceId, {
                    reload: true
                  });
                  showToast(t('liveSync.reloadedLatest'));
                }
              );
            }}
            className="wb-primary-btn h-6 px-2.5 rounded-full text-[11.5px] font-medium flex items-center gap-1 shrink-0"
          >
            <CloudDownload size={12} />
            <span>{t('liveSync.reloadLatestBtn')}</span>
          </button>
          <button
            type="button"
            onClick={dismissRemoteDocUpdateNotice}
            className="wb-btn w-5 h-5 rounded-full flex items-center justify-center shrink-0"
            title={t('common.close')}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {!showUpdateNotice && otherEditors.length > 0 && (
        <div
          className="wb-island pointer-events-auto px-3 py-1 rounded-full border flex items-center gap-2 text-[11.5px] mf-island-in"
          style={{
            borderColor: 'rgba(245, 158, 11, 0.45)',
            background: 'var(--wb-surface)',
            color: 'var(--wb-text-secondary)'
          }}
        >
          <Radio size={12} style={{ color: '#f59e0b' }} className="shrink-0 animate-pulse" />
          <span className="truncate">
            {t('liveSync.otherDeviceEditing', {
              device: otherEditors
                .map((e) => (e.username ? `${e.username} (${e.deviceName})` : e.deviceName))
                .join(', ')
            })}
          </span>
        </div>
      )}
    </div>
  );
};
