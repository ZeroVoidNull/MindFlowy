import React from 'react';
import { Radio, WifiOff } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import type { CollabPeerPresence } from '../../core/collab/collabProtocol';
import { useCollabStore } from '../../store/useCollabStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';

function getPeerInitials(name: string): string {
  const clean = (name || '?').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export const CollabPresenceBar: React.FC = () => {
  const { t } = useI18n();
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const docOrigin = useWorkbookStore((s) => s.docOrigin);
  const filePath = useWorkbookStore((s) => s.workbook.filePath);

  const status = useCollabStore((s) => s.status);
  const enabled = useCollabStore((s) => s.enabled);
  const canWrite = useCollabStore((s) => s.canWrite);
  const peers = useCollabStore((s) => s.peers);
  const localClientId = useCollabStore((s) => s.localClientId);
  const setEnabled = useCollabStore((s) => s.setEnabled);

  if (!hasOpenDocument || docOrigin.scope !== 'remote' || !filePath) {
    return null;
  }

  const remotePeers: CollabPeerPresence[] = peers.filter((p) => p.clientId !== localClientId);
  const visiblePeers = remotePeers.slice(0, 4);
  const overflowCount = Math.max(0, remotePeers.length - visiblePeers.length);

  const dotColor =
    status === 'connected'
      ? '#10b981'
      : status === 'connecting' || status === 'reconnecting'
        ? '#f59e0b'
        : 'var(--wb-text-muted)';

  const statusLabel =
    status === 'connected'
      ? t('collab.statusConnected', { count: peers.length || 1 })
      : status === 'connecting'
        ? t('collab.statusConnecting')
        : status === 'reconnecting'
          ? t('collab.statusReconnecting')
          : t('collab.statusOffline');

  const toggleTooltip = enabled
    ? t('collab.toggleDisableTooltip')
    : t('collab.toggleEnableTooltip');

  return (
    <div className="no-drag flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => setEnabled(!enabled)}
        className="wb-btn h-7 px-2 rounded-ctl flex items-center gap-1.5 text-[11.5px] font-medium border transition-colors cursor-pointer"
        style={{
          borderColor:
            status === 'connected' ? 'rgba(16, 185, 129, 0.35)' : 'var(--wb-border)',
          background:
            status === 'connected' ? 'rgba(16, 185, 129, 0.10)' : 'var(--wb-well)',
          color: status === 'connected' ? '#059669' : 'var(--wb-text-secondary)'
        }}
        title={toggleTooltip}
        aria-label={toggleTooltip}
      >
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            status === 'connecting' || status === 'reconnecting' ? 'animate-pulse' : ''
          }`}
          style={{ background: dotColor }}
        />
        {status === 'offline' ? <WifiOff size={12.5} /> : <Radio size={12.5} />}
        <span className="hidden xl:inline whitespace-nowrap">{statusLabel}</span>
      </button>

      {status === 'connected' && !canWrite && (
        <span
          className="px-1.5 py-0.5 rounded-chip text-[10.5px] font-medium hidden 2xl:inline"
          style={{ background: 'var(--wb-well)', color: 'var(--wb-text-muted)' }}
        >
          {t('collab.readOnlyBadge')}
        </span>
      )}

      {status === 'connected' && visiblePeers.length > 0 && (
        <div className="flex items-center -space-x-1.5 pl-0.5">
          {visiblePeers.map((peer) => {
            const peerTitle = peer.editingTopicId
              ? t('collab.peerEditing', { name: peer.displayName })
              : t('collab.peerViewing', { name: peer.displayName });
            return (
              <div
                key={peer.clientId}
                className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white ring-2 select-none"
                style={{
                  backgroundColor: peer.color,
                  boxShadow: '0 1px 2px rgba(0,0,0,0.18)',
                  '--tw-ring-color': 'var(--wb-surface)'
                } as React.CSSProperties}
                title={peerTitle}
              >
                {getPeerInitials(peer.displayName)}
              </div>
            );
          })}
          {overflowCount > 0 && (
            <div
              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-semibold ring-2 select-none"
              style={{
                background: 'var(--wb-well)',
                color: 'var(--wb-text-secondary)',
                '--tw-ring-color': 'var(--wb-surface)'
              } as React.CSSProperties}
              title={t('collab.morePeersTooltip', { count: overflowCount })}
            >
              +{overflowCount}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
