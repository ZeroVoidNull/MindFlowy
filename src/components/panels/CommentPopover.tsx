import React, { useState } from 'react';
import { CheckCircle2, Circle, MessageSquare, Send, Trash2, X } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { formatShortcutLabel, isPrimaryModKey } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

export const CommentPopover: React.FC = () => {
  const { t, formatDate } = useI18n();
  const topicId = useUIStore((s) => s.commentPopoverTopicId);
  const setTopicId = useUIStore((s) => s.setCommentPopoverTopicId);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const windowWidth = useWindowWidth();

  const workbook = useWorkbookStore((s) => s.workbook);
  const addTopicComment = useWorkbookStore((s) => s.addTopicComment);
  const toggleResolveComment = useWorkbookStore((s) => s.toggleResolveComment);
  const deleteTopicComment = useWorkbookStore((s) => s.deleteTopicComment);

  const [author, setAuthor] = useState(() => {
    try {
      return localStorage.getItem('mf_comment_author') || 'Me';
    } catch {
      return 'Me';
    }
  });
  const [draft, setDraft] = useState('');

  const sheet = getActiveSheetFromWorkbook(workbook);
  const found = topicId ? findTopicWithParent(sheet.rootTopic, topicId) : null;

  if (!topicId || !found) return null;

  const comments = found.topic.comments || [];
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

  const handleSubmit = () => {
    if (!draft.trim()) return;
    try {
      localStorage.setItem('mf_comment_author', author.trim() || 'Me');
    } catch {
      // ignore
    }
    addTopicComment(found.topic.id, draft, author);
    setDraft('');
  };

  return (
    <div
      id="comment-popover"
      className="absolute z-30 wb-glass-strong rounded-panel p-3.5 w-[360px] max-h-[68vh] flex flex-col overflow-hidden mf-animate-in"
      style={{
        top: '134px',
        right: `${insets.popoverRight}px`
      }}
    >
      <div className="flex items-center justify-between mb-1 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare size={15} style={{ color: 'var(--wb-accent)' }} />
          <span className="text-[13.5px] font-semibold truncate">
            {t('comments.title')} ({comments.length})
          </span>
        </div>
        <button
          type="button"
          onClick={() => setTopicId(null)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      <div className="text-[11.5px] mb-2.5 truncate shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
        {found.topic.title}
      </div>

      <div className="flex-1 overflow-y-auto space-y-2 pr-0.5 min-h-[80px]">
        {comments.length === 0 ? (
          <div className="py-8 text-center text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('comments.empty')}
          </div>
        ) : (
          comments.map((c) => (
            <div
              key={c.id}
              className="p-2.5 rounded-ctl border space-y-1 text-[12.5px]"
              style={{
                borderColor: 'var(--wb-border)',
                background: 'var(--wb-well)',
                opacity: c.resolved ? 0.6 : 1
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-semibold truncate">{c.author}</span>
                  <span className="text-[10.5px] shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
                    {formatDate(c.createdAt, true)}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => toggleResolveComment(found.topic.id, c.id)}
                    className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                    style={{ color: c.resolved ? '#10b981' : 'var(--wb-text-muted)' }}
                    title={c.resolved ? t('comments.reopen') : t('comments.resolve')}
                  >
                    {c.resolved ? <CheckCircle2 size={13} /> : <Circle size={13} />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteTopicComment(found.topic.id, c.id)}
                    className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                    style={{ color: 'var(--wb-danger)' }}
                    title={t('common.delete')}
                  >
                    <Trash2 size={12.5} />
                  </button>
                </div>
              </div>
              <p
                className={`leading-relaxed whitespace-pre-wrap select-text ${
                  c.resolved ? 'line-through' : ''
                }`}
              >
                {c.content}
              </p>
            </div>
          ))
        )}
      </div>

      {/* Composer */}
      <div className="pt-2.5 mt-2.5 border-t space-y-2 shrink-0" style={{ borderColor: 'var(--wb-border)' }}>
        <div className="flex items-center gap-2">
          <input
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            placeholder={t('comments.authorPlaceholder')}
            className="wb-input w-28 h-7 px-2 text-[12px]"
          />
          <span className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('comments.sendHint', { shortcut: formatShortcutLabel('Mod+Enter', osPlatform) })}
          </span>
        </div>
        <div className="flex items-end gap-1.5">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isPrimaryModKey(e, osPlatform) && e.key === 'Enter') {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={2}
            placeholder={t('comments.inputPlaceholder')}
            className="wb-input flex-1 p-2 text-[12.5px] resize-none"
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={handleSubmit}
            className="wb-primary-btn h-9 px-3 rounded-ctl flex items-center justify-center disabled:opacity-40"
            title={t('comments.send')}
          >
            <Send size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
