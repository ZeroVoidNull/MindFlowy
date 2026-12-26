import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  CornerDownRight,
  MessageSquare,
  MessagesSquare,
  Send,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { groupTopicComments } from '../../core/model/comments';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { formatShortcutLabel } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import {
  CommentContentText,
  MentionTextarea,
  readStoredCommentAuthor,
  useMentionCandidates,
  writeStoredCommentAuthor
} from './MentionComposer';

export const CommentPopover: React.FC = () => {
  const { t, formatDate } = useI18n();
  const topicId = useUIStore((s) => s.commentPopoverTopicId);
  const setTopicId = useUIStore((s) => s.setCommentPopoverTopicId);
  const setCommentCenterOpen = useUIStore((s) => s.setCommentCenterOpen);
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
  const currentUser = useRemoteServerStore((s) => s.currentUser);

  const [author, setAuthor] = useState(() =>
    readStoredCommentAuthor(currentUser?.displayName || currentUser?.username)
  );
  const [draft, setDraft] = useState('');
  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  const mentionCandidates = useMentionCandidates(workbook, author);
  const sheet = getActiveSheetFromWorkbook(workbook);
  const found = topicId ? findTopicWithParent(sheet.rootTopic, topicId) : null;
  const threads = useMemo(
    () => groupTopicComments(found?.topic.comments),
    [found?.topic.comments]
  );

  if (!topicId || !found) return null;

  const totalComments = found.topic.comments?.length || 0;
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
    writeStoredCommentAuthor(author);
    addTopicComment(found.topic.id, draft, author, { sheetId: sheet.id });
    setDraft('');
  };

  const handleReplySubmit = (parentId: string) => {
    if (!replyDraft.trim()) return;
    writeStoredCommentAuthor(author);
    addTopicComment(found.topic.id, replyDraft, author, {
      parentId,
      sheetId: sheet.id
    });
    setReplyDraft('');
    setReplyingToId(null);
  };

  return (
    <div
      id="comment-popover"
      className="absolute z-30 wb-glass-strong rounded-panel p-3.5 w-[376px] max-h-[70vh] flex flex-col overflow-hidden mf-animate-in"
      style={{
        top: '134px',
        right: `${insets.popoverRight}px`
      }}
    >
      <div className="flex items-center justify-between gap-2 mb-1 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare size={15} style={{ color: 'var(--wb-accent)' }} />
          <span className="text-[13.5px] font-semibold truncate">
            {t('comments.title')} ({totalComments})
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setCommentCenterOpen(true)}
            className="wb-btn h-7 px-2 rounded-ctl flex items-center gap-1 text-[11.5px] font-medium"
            style={{ color: 'var(--wb-accent)' }}
            title={t('commentCenter.openButton')}
          >
            <MessagesSquare size={13} />
            <span>{t('commentCenter.title')}</span>
          </button>
          <button
            type="button"
            onClick={() => setTopicId(null)}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="text-[11.5px] mb-2.5 truncate shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
        {found.topic.title}
      </div>

      <div className="flex-1 overflow-y-auto space-y-2.5 pr-0.5 min-h-[80px]">
        {threads.length === 0 ? (
          <div className="py-8 text-center text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('comments.empty')}
          </div>
        ) : (
          threads.map(({ comment: c, replies }) => {
            const isReplying = replyingToId === c.id;
            return (
              <div
                key={c.id}
                className="p-2.5 rounded-ctl border space-y-1.5 text-[12.5px]"
                style={{
                  borderColor: 'var(--wb-border)',
                  background: 'var(--wb-well)',
                  opacity: c.resolved ? 0.65 : 1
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
                      onClick={() => {
                        if (isReplying) {
                          setReplyingToId(null);
                          setReplyDraft('');
                        } else {
                          setReplyingToId(c.id);
                          setReplyDraft('');
                        }
                      }}
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                      style={{
                        color: isReplying ? 'var(--wb-accent)' : 'var(--wb-text-muted)'
                      }}
                      title={t('commentCenter.reply')}
                    >
                      <CornerDownRight size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleResolveComment(found.topic.id, c.id, sheet.id)}
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                      style={{ color: c.resolved ? '#10b981' : 'var(--wb-text-muted)' }}
                      title={c.resolved ? t('comments.reopen') : t('comments.resolve')}
                    >
                      {c.resolved ? <CheckCircle2 size={13} /> : <Circle size={13} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteTopicComment(found.topic.id, c.id, sheet.id)}
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                      style={{ color: 'var(--wb-danger)' }}
                      title={t('common.delete')}
                    >
                      <Trash2 size={12.5} />
                    </button>
                  </div>
                </div>

                <CommentContentText content={c.content} resolved={Boolean(c.resolved)} />

                {/* 1-level nested replies */}
                {replies.length > 0 && (
                  <div
                    className="mt-2 ml-1.5 pl-2.5 border-l-2 space-y-2"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    {replies.map((reply) => (
                      <div key={reply.id} className="space-y-0.5 text-[12px]">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-semibold truncate">{reply.author}</span>
                            <span
                              className="text-[10px] shrink-0"
                              style={{ color: 'var(--wb-text-muted)' }}
                            >
                              {formatDate(reply.createdAt, true)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              deleteTopicComment(found.topic.id, reply.id, sheet.id)
                            }
                            className="wb-btn w-5 h-5 rounded-chip flex items-center justify-center shrink-0"
                            style={{ color: 'var(--wb-danger)' }}
                            title={t('common.delete')}
                          >
                            <Trash2 size={11.5} />
                          </button>
                        </div>
                        <CommentContentText content={reply.content} />
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline reply composer */}
                {isReplying && (
                  <div className="pt-1.5 flex items-end gap-1.5">
                    <MentionTextarea
                      autoFocus
                      value={replyDraft}
                      onChange={setReplyDraft}
                      onSubmit={() => handleReplySubmit(c.id)}
                      candidates={mentionCandidates}
                      rows={2}
                      placeholder={t('commentCenter.replyPlaceholder', { author: c.author })}
                    />
                    <button
                      type="button"
                      disabled={!replyDraft.trim()}
                      onClick={() => handleReplySubmit(c.id)}
                      className="wb-primary-btn h-8 px-2.5 rounded-ctl flex items-center justify-center disabled:opacity-40 shrink-0"
                      title={t('commentCenter.reply')}
                    >
                      <Send size={13} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Main Composer */}
      <div className="pt-2.5 mt-2.5 border-t space-y-2 shrink-0" style={{ borderColor: 'var(--wb-border)' }}>
        <div className="flex items-center justify-between gap-2">
          <input
            value={author}
            onChange={(e) => {
              setAuthor(e.target.value);
              writeStoredCommentAuthor(e.target.value);
            }}
            placeholder={t('comments.authorPlaceholder')}
            className="wb-input w-28 h-7 px-2 text-[12px]"
          />
          <span className="text-[11px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
            {t('commentCenter.mentionHint')} · {t('comments.sendHint', { shortcut: formatShortcutLabel('Mod+Enter', osPlatform) })}
          </span>
        </div>
        <div className="flex items-end gap-1.5">
          <MentionTextarea
            value={draft}
            onChange={setDraft}
            onSubmit={handleSubmit}
            candidates={mentionCandidates}
            rows={2}
            placeholder={t('comments.inputPlaceholder')}
          />
          <button
            type="button"
            disabled={!draft.trim()}
            onClick={handleSubmit}
            className="wb-primary-btn h-9 px-3 rounded-ctl flex items-center justify-center disabled:opacity-40 shrink-0"
            title={t('comments.send')}
          >
            <Send size={14} />
          </button>
        </div>
      </div>
    </div>
  );
};
