import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
  GitFork,
  Link2,
  Paperclip,
  Search,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { makeId } from '../../core/model/factory';
import { collectTopicBacklinks, parseTopicLinkRef } from '../../core/model/backlinks';
import { findTopicWithParent, walkTopics } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

type LinkTab = 'url' | 'topic' | 'attachment';

const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const LinkPopover: React.FC = () => {
  const { t } = useI18n();
  const topicId = useUIStore((s) => s.linkPopoverTopicId);
  const setTopicId = useUIStore((s) => s.setLinkPopoverTopicId);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const workbook = useWorkbookStore((s) => s.workbook);
  const setHref = useWorkbookStore((s) => s.setHref);
  const setTopicLink = useWorkbookStore((s) => s.setTopicLink);
  const navigateToTopicLink = useWorkbookStore((s) => s.navigateToTopicLink);
  const addAttachment = useWorkbookStore((s) => s.addAttachment);
  const removeAttachment = useWorkbookStore((s) => s.removeAttachment);

  const [tab, setTab] = useState<LinkTab>('url');
  const [url, setUrl] = useState('');
  const [topicQuery, setTopicQuery] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const found = topicId ? findTopicWithParent(sheet.rootTopic, topicId) : null;

  useEffect(() => {
    setUrl(found?.topic.href || 'https://');
    setTopicQuery('');
  }, [topicId, found?.topic.href]);

  const allTopics = useMemo(() => {
    const list: Array<{ sheetId: string; sheetTitle: string; topicId: string; title: string }> = [];
    for (const s of workbook.sheets) {
      walkTopics(s.rootTopic, (tpc) => {
        if (tpc.id === topicId) return;
        list.push({
          sheetId: s.id,
          sheetTitle: s.title,
          topicId: tpc.id,
          title: tpc.title
        });
      });
    }
    const q = topicQuery.trim().toLowerCase();
    return q
      ? list.filter(
          (item) =>
            item.title.toLowerCase().includes(q) || item.sheetTitle.toLowerCase().includes(q)
        )
      : list.slice(0, 40);
  }, [workbook.sheets, topicId, topicQuery]);

  const backlinks = useMemo(
    () => (topicId ? collectTopicBacklinks(workbook, topicId, sheet.id) : []),
    [workbook, topicId, sheet.id]
  );

  if (!topicId || !found) return null;

  const handleSaveUrl = () => {
    const clean = url.trim();
    if (!clean || clean === 'https://' || clean === 'http://') {
      setHref(found.topic.id, '');
      setTopicId(null);
      showToast(t('toasts.linkRemoved'));
      return;
    }
    const finalUrl = /^https?:\/\/|^mailto:/i.test(clean) ? clean : `https://${clean}`;
    setHref(found.topic.id, finalUrl);
    setTopicId(null);
    showToast(t('toasts.linkSaved'));
  };

  const handleUploadAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      showToast(t('toasts.attachmentTooLarge'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const attId = makeId('att');
      const resId = `resources/attachments/${attId}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      addAttachment(
        found.topic.id,
        {
          id: attId,
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          size: file.size,
          resourceId: resId
        },
        {
          mimeType: file.type || 'application/octet-stream',
          dataUrl
        }
      );
      showToast(t('toasts.attachmentAdded', { name: file.name }));
    };
    reader.readAsDataURL(file);
  };

  const insets = computeLayoutInsets(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      inspectorOpen,
      inspectorWidth,
      aiPanelOpen,
      aiPanelWidth
    },
    windowWidth
  );

  const attachments = found.topic.attachments || [];
  const parsedTopicLink = parseTopicLinkRef(found.topic.topicLinkId);
  const currentLinkedTopic = parsedTopicLink
    ? allTopics.find(
        (x) =>
          (parsedTopicLink.sheetId
            ? x.sheetId === parsedTopicLink.sheetId && x.topicId === parsedTopicLink.topicId
            : false) || x.topicId === parsedTopicLink.topicId
      )
    : null;

  return (
    <div
      id="link-popover"
      className="absolute z-30 wb-glass-strong rounded-panel p-3.5 w-[368px] mf-animate-in overflow-hidden space-y-2.5"
      style={{
        top: '134px',
        right: `${insets.popoverRight}px`
      }}
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <Link2 size={15} style={{ color: 'var(--wb-accent)' }} />
          <span className="text-[13.5px] font-semibold truncate">{t('linkPopover.title')}</span>
        </div>
        <button
          onClick={() => setTopicId(null)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      <div className="text-[11.5px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
        {t('linkPopover.topicLabel', { title: found.topic.title })}
      </div>

      {/* 3-Tab Switcher: Web URL | Topic Link | Attachments */}
      <div
        className="grid grid-cols-3 gap-1 p-0.5 rounded-ctl border text-[12px]"
        style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
      >
        {(
          [
            { id: 'url', icon: <ExternalLink size={12.5} />, label: t('linkPopover.tabUrl') },
            {
              id: 'topic',
              icon: <GitFork size={12.5} />,
              label:
                backlinks.length > 0
                  ? `${t('linkPopover.tabTopic')} (${backlinks.length})`
                  : t('linkPopover.tabTopic')
            },
            {
              id: 'attachment',
              icon: <Paperclip size={12.5} />,
              label:
                attachments.length > 0
                  ? `${t('linkPopover.tabAttachment')} (${attachments.length})`
                  : t('linkPopover.tabAttachment')
            }
          ] as Array<{ id: LinkTab; icon: React.ReactNode; label: string }>
        ).map((tb) => (
          <button
            key={tb.id}
            type="button"
            onClick={() => setTab(tb.id)}
            className="h-7 px-1.5 rounded-chip font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer truncate"
            style={{
              background: tab === tb.id ? 'var(--wb-accent-soft)' : 'transparent',
              color: tab === tb.id ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            {tb.icon}
            <span className="truncate">{tb.label}</span>
          </button>
        ))}
      </div>

      {/* Tab 1: External URL */}
      {tab === 'url' && (
        <div className="space-y-2.5">
          <input
            autoFocus
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                handleSaveUrl();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setTopicId(null);
              }
            }}
            placeholder="https://example.com"
            className="wb-input w-full h-9 px-3 text-[13px]"
          />
          <div className="flex items-center justify-between gap-2">
            {found.topic.href ? (
              <a
                href={found.topic.href}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] flex items-center gap-1 hover:underline truncate"
                style={{ color: 'var(--wb-accent)' }}
              >
                <ExternalLink size={12} />
                <span>{t('linkPopover.openLink')}</span>
              </a>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-1.5">
              {found.topic.href && (
                <button
                  type="button"
                  onClick={() => {
                    setHref(found.topic.id, '');
                    setTopicId(null);
                    showToast(t('toasts.linkRemoved'));
                  }}
                  className="wb-btn h-8 px-2.5 rounded-ctl text-[12px] flex items-center gap-1"
                  style={{ color: 'var(--wb-danger)' }}
                >
                  <Trash2 size={13} />
                  <span>{t('common.remove')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveUrl}
                className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
              >
                {t('common.save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Bidirectional Topic Link & Backlinks */}
      {tab === 'topic' && (
        <div className="space-y-2.5">
          {found.topic.topicLinkId && (
            <div
              className="p-2 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
              style={{ borderColor: 'var(--wb-accent)', background: 'var(--wb-accent-soft)' }}
            >
              <span className="truncate font-medium" style={{ color: 'var(--wb-accent)' }}>
                {currentLinkedTopic
                  ? `${currentLinkedTopic.sheetTitle} › ${currentLinkedTopic.title}`
                  : found.topic.topicLinkId}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    if (navigateToTopicLink(found.topic.topicLinkId!)) {
                      setTopicId(null);
                    }
                  }}
                  className="wb-primary-btn h-6 px-2 rounded-chip text-[11px] flex items-center gap-1"
                >
                  <ArrowRight size={11} />
                  <span>{t('linkPopover.jump')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTopicLink(found.topic.id, null);
                    showToast(t('toasts.topicLinkRemoved'));
                  }}
                  className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                  style={{ color: 'var(--wb-danger)' }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          )}

          <div className="relative">
            <Search
              size={13}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 opacity-50"
            />
            <input
              value={topicQuery}
              onChange={(e) => setTopicQuery(e.target.value)}
              placeholder={t('linkPopover.searchTopicPlaceholder')}
              className="wb-input w-full h-8 pl-8 pr-2.5 text-[12.5px]"
            />
          </div>

          <div className="max-h-36 overflow-y-auto space-y-0.5 pr-0.5">
            {allTopics.map((item) => {
              const ref = `${item.sheetId}#${item.topicId}`;
              const active = found.topic.topicLinkId === ref;
              return (
                <button
                  key={ref}
                  type="button"
                  onClick={() => {
                    setTopicLink(found.topic.id, ref);
                    showToast(t('toasts.topicLinkSaved', { title: item.title }));
                  }}
                  className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-left flex items-center justify-between gap-2 text-[12px]"
                  style={
                    active
                      ? { background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }
                      : undefined
                  }
                >
                  <span className="truncate font-medium">{item.title}</span>
                  <span
                    className="text-[10.5px] truncate max-w-[90px] shrink-0"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {item.sheetTitle}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Backlinks section */}
          {backlinks.length > 0 && (
            <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--wb-border)' }}>
              <div className="text-[11px] font-semibold" style={{ color: 'var(--wb-text-muted)' }}>
                {t('linkPopover.backlinks', { count: backlinks.length })}
              </div>
              <div className="max-h-24 overflow-y-auto space-y-0.5">
                {backlinks.map((bl) => {
                  const pathInfo =
                    bl.breadcrumb.length > 0
                      ? `${bl.sourceSheetTitle} › ${bl.breadcrumb.join(' › ')}`
                      : bl.sourceSheetTitle;
                  return (
                    <button
                      key={`${bl.sourceSheetId}-${bl.sourceTopicId}`}
                      type="button"
                      onClick={() => {
                        navigateToTopicLink(`${bl.sourceSheetId}#${bl.sourceTopicId}`);
                        setTopicId(null);
                      }}
                      className="wb-btn w-full px-2 py-1 rounded-ctl text-left text-[11.5px] flex items-center justify-between gap-2"
                    >
                      <span className="truncate">← {bl.sourceTitle}</span>
                      <span className="text-[10px] opacity-60 truncate max-w-[130px] shrink-0">
                        {pathInfo}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tab 3: Local File Attachments */}
      {tab === 'attachment' && (
        <div className="space-y-2.5">
          <input
            ref={fileInputRef}
            type="file"
            onChange={handleUploadAttachment}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="wb-secondary-btn w-full h-9 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5"
          >
            <Upload size={14} />
            <span>{t('linkPopover.uploadAttachment')}</span>
          </button>

          {attachments.length > 0 ? (
            <div className="max-h-40 overflow-y-auto space-y-1">
              {attachments.map((att) => {
                const res = workbook.resources[att.resourceId];
                return (
                  <div
                    key={att.id}
                    className="px-2.5 py-1.5 rounded-ctl border flex items-center justify-between gap-2 text-[12px]"
                    style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-medium truncate">{att.name}</div>
                      <div className="text-[10.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                        {formatBytes(att.size)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {res?.dataUrl && (
                        <a
                          href={res.dataUrl}
                          download={att.name}
                          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
                          title={t('linkPopover.downloadAttachment')}
                        >
                          <Download size={13} />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          removeAttachment(found.topic.id, att.id);
                          showToast(t('toasts.attachmentRemoved'));
                        }}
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
          ) : (
            <div
              className="py-5 text-center text-[12px]"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {t('linkPopover.noAttachments')}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
