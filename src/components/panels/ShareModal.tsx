import React, { useEffect, useState } from 'react';
import { Code2, Copy, Download, ExternalLink, Globe, Lock, Share2, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { exportToInteractiveHTML } from '../../core/io/htmlExporter';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { triggerBrowserDownload } from '../../platform/browserLocalAdapter';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

interface ServerShareItem {
  id: string;
  title: string;
  createdAt: string;
  expiresAt?: string;
  hasPassword: boolean;
}

export const ShareModal: React.FC = () => {
  const { t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const platformKind = useUIStore((s) => s.platformKind);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);

  const [password, setPassword] = useState('');
  const [expiresDays, setExpiresDays] = useState<number>(7);
  const [shares, setShares] = useState<ServerShareItem[]>([]);
  const [creating, setCreating] = useState(false);
  const [latestUrl, setLatestUrl] = useState('');

  const isServer = platformKind === 'server';

  const getServerAuthHeaders = (): Record<string, string> => {
    try {
      const token = localStorage.getItem('mf_server_token');
      return token ? { Authorization: `Bearer ${token}` } : {};
    } catch {
      return {};
    }
  };

  useEffect(() => {
    if (activeModal !== 'shareModal') return;
    setLatestUrl('');
    if (!isServer) return;
    void fetch('/api/shares', { headers: getServerAuthHeaders() })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { shares?: ServerShareItem[] } | null) => {
        if (data?.shares) setShares(data.shares);
      })
      .catch(() => {});
  }, [activeModal, isServer]);

  if (activeModal !== 'shareModal') return null;

  const sheet = getActiveSheetFromWorkbook(workbook);
  const customMarkers = mergeMarkerGroups(
    workbook.embeddedCustomMarkers || [],
    userGroups,
    pluginGroups
  ).flatMap((g) => g.markers);

  const buildShareHtml = () => exportToInteractiveHTML(workbook, customMarkers, sheet);

  const handleCreateServerShare = async () => {
    setCreating(true);
    try {
      const res = await fetch('/api/shares', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getServerAuthHeaders()
        },
        body: JSON.stringify({
          title: docTitle || sheet.title,
          htmlContent: buildShareHtml(),
          password: password.trim() || undefined,
          expiresInDays: expiresDays > 0 ? expiresDays : undefined
        })
      });
      if (!res.ok) throw new Error('Failed to create share link');
      const data = (await res.json()) as { share: ServerShareItem; url: string };
      const fullUrl =
        typeof window !== 'undefined' ? `${window.location.origin}${data.url}` : data.url;
      setLatestUrl(fullUrl);
      setShares((prev) => [data.share, ...prev]);
      setPassword('');
      void navigator.clipboard?.writeText(fullUrl);
      showToast(t('toasts.shareLinkCreated'));
    } catch {
      showToast(t('toasts.shareLinkFailed'));
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteShare = async (id: string) => {
    try {
      const res = await fetch(`/api/shares/${id}`, {
        method: 'DELETE',
        headers: getServerAuthHeaders()
      });
      if (res.ok) {
        setShares((prev) => prev.filter((s) => s.id !== id));
        showToast(t('toasts.shareLinkDeleted'));
      }
    } catch {
      // ignore
    }
  };

  const embedUrl = latestUrl || 'https://your-mindflowy-host/s/SHARE_ID';
  const iframeSnippet = `<iframe src="${embedUrl}" width="100%" height="600" style="border:1px solid #e2e8f0;border-radius:12px;" allowfullscreen></iframe>`;

  return (
    <ModalShell
      modalId="shareModal"
      ariaLabel={t('share.title')}
      onClose={closeModal}
      draggable
      resizable
      minSize={{ width: 520, height: 420 }}
      maxWidthClass="max-w-xl"
      heightClass="max-h-[84vh]"
    >
      <ModalHeader
        icon={<Share2 size={16} />}
        title={t('share.title')}
        subtitle={t('share.subtitle')}
        onClose={closeModal}
      />

      <div className="p-5 overflow-y-auto flex-1 space-y-4 text-[13px]">
        {isServer ? (
          <div
            className="p-3.5 rounded-card border space-y-3"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="flex items-center gap-2 font-semibold">
              <Globe size={15} style={{ color: 'var(--wb-accent)' }} />
              <span>{t('share.createServerLink')}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('share.optionalPassword')}
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('share.passwordPlaceholder')}
                  className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                />
              </div>
              <div>
                <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('share.expiryLabel')}
                </label>
                <select
                  value={expiresDays}
                  onChange={(e) => setExpiresDays(Number(e.target.value))}
                  className="wb-select w-full h-8 px-2.5 text-[12.5px]"
                >
                  <option value={1}>{t('share.expiry1d')}</option>
                  <option value={7}>{t('share.expiry7d')}</option>
                  <option value={30}>{t('share.expiry30d')}</option>
                  <option value={0}>{t('share.expiryNever')}</option>
                </select>
              </div>
            </div>
            <button
              type="button"
              disabled={creating}
              onClick={() => void handleCreateServerShare()}
              className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-45"
            >
              {creating ? t('share.creating') : t('share.createBtn')}
            </button>

            {latestUrl && (
              <div
                className="p-2.5 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
                style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-accent-soft)' }}
              >
                <span className="font-mono truncate" style={{ color: 'var(--wb-accent)' }}>
                  {latestUrl}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(latestUrl);
                    showToast(t('toasts.copiedShareLink'));
                  }}
                  className="wb-primary-btn h-6 px-2 rounded-chip text-[11px] flex items-center gap-1 shrink-0"
                >
                  <Copy size={11} />
                  <span>{t('common.copy')}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            className="p-3.5 rounded-card border space-y-2.5"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="font-semibold">{t('share.offlineTitle')}</div>
            <p className="text-[12px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('share.offlineDesc')}
            </p>
            <button
              type="button"
              onClick={() => {
                triggerBrowserDownload(
                  `${docTitle || 'mindmap'}-share.html`,
                  buildShareHtml(),
                  'text/html;charset=utf-8'
                );
                showToast(t('toasts.shareHtmlDownloaded'));
              }}
              className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <Download size={14} />
              <span>{t('share.downloadHtmlBtn')}</span>
            </button>
          </div>
        )}

        {/* iframe Embed Snippet */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-semibold flex items-center gap-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
              <Code2 size={14} />
              <span>{t('share.embedTitle')}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(iframeSnippet);
                showToast(t('toasts.copiedEmbedCode'));
              }}
              className="wb-btn h-7 px-2 rounded-ctl text-[11.5px] flex items-center gap-1"
              style={{ color: 'var(--wb-accent)' }}
            >
              <Copy size={12} />
              <span>{t('share.copyEmbed')}</span>
            </button>
          </div>
          <pre
            className="p-2.5 rounded-ctl border font-mono text-[11.5px] overflow-x-auto select-all"
            style={{
              borderColor: 'var(--wb-border)',
              background: 'var(--wb-well)',
              color: 'var(--wb-text-secondary)'
            }}
          >
            {iframeSnippet}
          </pre>
        </div>

        {/* Active Server Shares List */}
        {isServer && shares.length > 0 && (
          <div className="space-y-2 pt-2 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="text-[12px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('share.activeLinks', { count: shares.length })}
            </div>
            <div className="space-y-1.5">
              {shares.map((s) => {
                const url =
                  typeof window !== 'undefined'
                    ? `${window.location.origin}/s/${s.id}`
                    : `/s/${s.id}`;
                return (
                  <div
                    key={s.id}
                    className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
                    style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate flex items-center gap-1.5">
                        {s.hasPassword && <Lock size={12} style={{ color: 'var(--wb-accent)' }} />}
                        <span className="truncate">{s.title}</span>
                      </div>
                      <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                        {formatDate(s.createdAt, true)}
                        {s.expiresAt ? ` · ${formatDate(s.expiresAt)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setLatestUrl(url);
                          void navigator.clipboard?.writeText(url);
                          showToast(t('toasts.copiedShareLink'));
                        }}
                        className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                        title={t('common.copy')}
                      >
                        <Copy size={13} />
                      </button>
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                      >
                        <ExternalLink size={13} />
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeleteShare(s.id)}
                        className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                        style={{ color: 'var(--wb-danger)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ModalFooter>
        <button
          type="button"
          onClick={closeModal}
          className="wb-secondary-btn h-8 px-4 rounded-ctl text-[12.5px]"
        >
          {t('common.close')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
