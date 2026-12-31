import React, { useEffect, useMemo, useState } from 'react';
import {
  AtSign,
  CheckCircle2,
  ChevronRight,
  Circle,
  CornerDownRight,
  Crosshair,
  MessagesSquare,
  Search,
  Send,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  collectWorkbookComments,
  extractMentions,
  filterWorkbookComments,
  type WorkbookCommentEntry
} from '../../core/model/comments';
import { isEditableKeyboardEvent } from '../../hooks/useKeyboardShortcuts';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import {
  CommentContentText,
  MentionTextarea,
  readStoredCommentAuthor,
  useMentionCandidates,
  writeStoredCommentAuthor
} from './MentionComposer';

type StatusTab = 'all' | 'open' | 'resolved';

export const CommentCenterDrawer: React.FC = () => {
  const { t, formatDate } = useI18n();
  const commentCenterOpen = useUIStore((s) => s.commentCenterOpen);
  const setCommentCenterOpen = useUIStore((s) => s.setCommentCenterOpen);
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const viewMode = useUIStore((s) => s.viewMode);
  const setViewMode = useUIStore((s) => s.setViewMode);

  const workbook = useWorkbookStore((s) => s.workbook);
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const switchSheet = useWorkbookStore((s) => s.switchSheet);
  const revealAndSelectTopic = useWorkbookStore((s) => s.revealAndSelectTopic);
  const addTopicComment = useWorkbookStore((s) => s.addTopicComment);
  const toggleResolveComment = useWorkbookStore((s) => s.toggleResolveComment);
  const deleteTopicComment = useWorkbookStore((s) => s.deleteTopicComment);
  const currentUser = useRemoteServerStore((s) => s.currentUser);

  const [statusFilter, setStatusFilter] = useState<StatusTab>('all');
  const [mentionFilter, setMentionFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');
  const [author, setAuthor] = useState(() =>
    readStoredCommentAuthor(currentUser?.displayName || currentUser?.username)
  );
  const [replyingToKey, setReplyingToKey] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  useEffect(() => {
    if (!commentCenterOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (isEditableKeyboardEvent(e)) {
          return;
        }
        e.preventDefault();
        e.stopImmediatePropagation?.();
        setCommentCenterOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commentCenterOpen, setCommentCenterOpen]);

  const allEntries = useMemo(() => collectWorkbookComments(workbook), [workbook]);
  const mentionCandidates = useMentionCandidates(workbook, author);

  const counts = useMemo(() => {
    let open = 0;
    let resolved = 0;
    for (const entry of allEntries) {
      if (entry.comment.resolved) resolved += 1;
      else open += 1;
    }
    return { total: allEntries.length, open, resolved };
  }, [allEntries]);

  const activeMentionHandles = useMemo(() => {
    const seen = new Set<string>();
    const handles: string[] = [];
    const add = (raw: string) => {
      const clean = raw.trim().replace(/^@+/, '');
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      handles.push(clean);
    };
    for (const entry of allEntries) {
      for (const m of entry.comment.mentions || []) add(m);
      for (const m of extractMentions(entry.comment.content)) add(m);
      for (const r of entry.replies) {
        for (const m of r.mentions || []) add(m);
        for (const m of extractMentions(r.content)) add(m);
      }
    }
    return handles.sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  }, [allEntries]);

  const filteredEntries = useMemo(
    () =>
      filterWorkbookComments(allEntries, {
        status: statusFilter,
        mention: mentionFilter || undefined,
        query: searchQuery || undefined
      }),
    [allEntries, statusFilter, mentionFilter, searchQuery]
  );

  if (!commentCenterOpen || !hasOpenDocument) return null;

  const hasActiveFilters =
    statusFilter !== 'all' || Boolean(mentionFilter.trim()) || Boolean(searchQuery.trim());

  const handleJumpToEntry = (entry: WorkbookCommentEntry) => {
    if (workbook.activeSheetId !== entry.sheetId) {
      switchSheet(entry.sheetId);
    }
    if (viewMode === 'gantt' || viewMode === 'kanban') {
      setViewMode('mindmap');
    }
    revealAndSelectTopic(entry.topicId);
    requestFocusNode(entry.topicId);
  };

  const handleReplySubmit = (entry: WorkbookCommentEntry) => {
    if (!replyDraft.trim()) return;
    writeStoredCommentAuthor(author);
    addTopicComment(entry.topicId, replyDraft, author, {
      parentId: entry.comment.id,
      sheetId: entry.sheetId
    });
    setReplyDraft('');
    setReplyingToKey(null);
  };

  const toggleMentionFilter = (handle: string) => {
    setMentionFilter((prev) =>
      prev.toLowerCase() === handle.toLowerCase() ? '' : handle
    );
  };

  const currentAuthorTrimmed = author.trim();

  return (
    <aside
      id="comment-center-drawer"
      aria-label={t('commentCenter.title')}
      className="fixed right-[8px] bottom-[8px] z-30 w-[416px] max-w-[calc(100vw-16px)] wb-glass-drawer rounded-panel flex flex-col overflow-hidden mf-animate-in transition-[top] duration-150"
      style={{
        top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))'
      }}
    >
      {/* Header */}
      <div
        className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
            style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
          >
            <MessagesSquare size={15} />
          </div>
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-semibold truncate">{t('commentCenter.title')}</h2>
            <p className="text-[11px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
              {t('commentCenter.subtitle', { total: counts.total, open: counts.open })}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <input
            value={author}
            onChange={(e) => {
              setAuthor(e.target.value);
              writeStoredCommentAuthor(e.target.value);
            }}
            placeholder={t('comments.authorPlaceholder')}
            aria-label={t('comments.authorPlaceholder')}
            className="wb-input w-24 h-7 px-2 text-[11.5px]"
          />
          <button
            type="button"
            onClick={() => setCommentCenterOpen(false)}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
            aria-label={t('common.close')}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div
        className="px-3.5 py-2.5 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        {/* Status Tabs */}
        <div className="wb-segmented grid grid-cols-3 gap-0.5 p-0.5 rounded-ctl">
          {(
            [
              { id: 'all', label: `${t('commentCenter.filterAll')} (${counts.total})` },
              { id: 'open', label: `${t('commentCenter.filterOpen')} (${counts.open})` },
              { id: 'resolved', label: `${t('commentCenter.filterResolved')} (${counts.resolved})` }
            ] as Array<{ id: StatusTab; label: string }>
          ).map((tab) => {
            const active = statusFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`h-7 px-2 rounded-[6px] text-[11.5px] font-medium truncate transition-all cursor-pointer ${
                  active ? 'wb-segmented-pill-active' : 'hover:opacity-90'
                }`}
                style={active ? undefined : { color: 'var(--wb-text-secondary)' }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Search Input */}
        <div className="relative flex items-center">
          <Search
            size={13.5}
            className="absolute left-2.5 pointer-events-none opacity-60"
            style={{ color: 'var(--wb-text-muted)' }}
          />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('commentCenter.searchPlaceholder')}
            className="wb-input w-full h-8 pl-8 pr-7 text-[12px]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 wb-btn w-5 h-5 rounded-chip flex items-center justify-center"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* @Mentions Filter Pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          <button
            type="button"
            onClick={() => setMentionFilter('')}
            className="px-2 py-0.5 rounded-chip text-[11px] font-medium whitespace-nowrap flex items-center gap-1 transition-colors cursor-pointer shrink-0 border"
            style={{
              background: !mentionFilter ? 'var(--wb-accent-soft)' : 'var(--wb-well)',
              color: !mentionFilter ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
              borderColor: !mentionFilter ? 'var(--wb-accent)' : 'var(--wb-border)'
            }}
          >
            <AtSign size={11} />
            <span>{t('commentCenter.mentionAll')}</span>
          </button>

          {currentAuthorTrimmed && (
            <button
              type="button"
              onClick={() => toggleMentionFilter(currentAuthorTrimmed)}
              className="px-2 py-0.5 rounded-chip text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 border"
              style={{
                background:
                  mentionFilter.toLowerCase() === currentAuthorTrimmed.toLowerCase()
                    ? 'var(--wb-accent-soft)'
                    : 'var(--wb-well)',
                color:
                  mentionFilter.toLowerCase() === currentAuthorTrimmed.toLowerCase()
                    ? 'var(--wb-accent)'
                    : 'var(--wb-text-secondary)',
                borderColor:
                  mentionFilter.toLowerCase() === currentAuthorTrimmed.toLowerCase()
                    ? 'var(--wb-accent)'
                    : 'var(--wb-border)'
              }}
            >
              {t('commentCenter.mentionMine', { name: currentAuthorTrimmed })}
            </button>
          )}

          {activeMentionHandles
            .filter((h) => h.toLowerCase() !== currentAuthorTrimmed.toLowerCase())
            .map((handle) => {
              const active = mentionFilter.toLowerCase() === handle.toLowerCase();
              return (
                <button
                  key={handle}
                  type="button"
                  onClick={() => toggleMentionFilter(handle)}
                  className="px-2 py-0.5 rounded-chip text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer shrink-0 border"
                  style={{
                    background: active ? 'var(--wb-accent-soft)' : 'var(--wb-well)',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)'
                  }}
                >
                  @{handle}
                </button>
              );
            })}
        </div>
      </div>

      {/* Thread List */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {filteredEntries.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <MessagesSquare
              size={28}
              className="mx-auto opacity-35"
              style={{ color: 'var(--wb-text-muted)' }}
            />
            <div className="text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
              {hasActiveFilters
                ? t('commentCenter.emptyFiltered')
                : t('commentCenter.empty')}
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('all');
                  setMentionFilter('');
                  setSearchQuery('');
                }}
                className="wb-secondary-btn h-7 px-3 rounded-ctl text-[11.5px] font-medium"
              >
                {t('commentCenter.clearFilters')}
              </button>
            )}
          </div>
        ) : (
          filteredEntries.map((entry) => {
            const cardKey = `${entry.sheetId}:${entry.topicId}:${entry.comment.id}`;
            const isReplying = replyingToKey === cardKey;
            const c = entry.comment;
            const breadcrumbTail = entry.breadcrumb.slice(-2);

            return (
              <div
                key={cardKey}
                className="p-3 rounded-card border space-y-2 text-[12.5px]"
                style={{
                  borderColor: 'var(--wb-border)',
                  background: 'var(--wb-well)',
                  opacity: c.resolved ? 0.72 : 1
                }}
              >
                {/* Sheet + Topic Breadcrumb Jump Button */}
                <button
                  type="button"
                  onClick={() => handleJumpToEntry(entry)}
                  className="wb-btn w-full -mx-1 px-1.5 py-1 rounded-chip flex items-center justify-between gap-2 text-left group"
                  title={t('commentCenter.jumpToTopic')}
                >
                  <div className="flex items-center gap-1 min-w-0 text-[11px] flex-wrap">
                    <span
                      className="px-1.5 py-0.5 rounded-chip font-semibold shrink-0"
                      style={{
                        background: 'var(--wb-surface-muted)',
                        color: 'var(--wb-text-secondary)'
                      }}
                    >
                      {entry.sheetTitle}
                    </span>
                    {breadcrumbTail.map((seg, i) => (
                      <React.Fragment key={`${seg}-${i}`}>
                        <ChevronRight
                          size={11}
                          className="shrink-0 opacity-50"
                          style={{ color: 'var(--wb-text-muted)' }}
                        />
                        <span
                          className="truncate max-w-[90px]"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          {seg}
                        </span>
                      </React.Fragment>
                    ))}
                    <ChevronRight
                      size={11}
                      className="shrink-0 opacity-50"
                      style={{ color: 'var(--wb-text-muted)' }}
                    />
                    <span
                      className="font-semibold truncate max-w-[140px]"
                      style={{ color: 'var(--wb-accent)' }}
                    >
                      {entry.topicTitle || entry.topicId}
                    </span>
                  </div>
                  <Crosshair
                    size={12.5}
                    className="shrink-0 opacity-50 group-hover:opacity-100"
                    style={{ color: 'var(--wb-accent)' }}
                  />
                </button>

                {/* Comment Header + Actions */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-semibold truncate">{c.author}</span>
                    <span
                      className="text-[10.5px] shrink-0"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {formatDate(c.createdAt, true)}
                    </span>
                    {c.resolved && (
                      <span
                        className="px-1.5 py-0.5 rounded-chip text-[10px] font-semibold shrink-0"
                        style={{
                          background: 'rgba(16, 185, 129, 0.14)',
                          color: '#10b981'
                        }}
                      >
                        {t('commentCenter.resolvedBadge')}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (isReplying) {
                          setReplyingToKey(null);
                          setReplyDraft('');
                        } else {
                          setReplyingToKey(cardKey);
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
                      onClick={() =>
                        toggleResolveComment(entry.topicId, c.id, entry.sheetId)
                      }
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                      style={{ color: c.resolved ? '#10b981' : 'var(--wb-text-muted)' }}
                      title={c.resolved ? t('comments.reopen') : t('comments.resolve')}
                    >
                      {c.resolved ? <CheckCircle2 size={13.5} /> : <Circle size={13.5} />}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        deleteTopicComment(entry.topicId, c.id, entry.sheetId)
                      }
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center"
                      style={{ color: 'var(--wb-danger)' }}
                      title={t('common.delete')}
                    >
                      <Trash2 size={12.5} />
                    </button>
                  </div>
                </div>

                {/* Comment Body */}
                <CommentContentText
                  content={c.content}
                  resolved={Boolean(c.resolved)}
                  onMentionClick={toggleMentionFilter}
                />

                {/* Nested Replies */}
                {entry.replies.length > 0 && (
                  <div
                    className="pt-1 ml-1.5 pl-2.5 border-l-2 space-y-2"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    <div
                      className="text-[10.5px] font-medium"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {t('commentCenter.replyCount', { count: entry.replies.length })}
                    </div>
                    {entry.replies.map((reply) => (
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
                              deleteTopicComment(entry.topicId, reply.id, entry.sheetId)
                            }
                            className="wb-btn w-5 h-5 rounded-chip flex items-center justify-center shrink-0"
                            style={{ color: 'var(--wb-danger)' }}
                            title={t('common.delete')}
                          >
                            <Trash2 size={11.5} />
                          </button>
                        </div>
                        <CommentContentText
                          content={reply.content}
                          onMentionClick={toggleMentionFilter}
                        />
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline Reply Composer */}
                {isReplying && (
                  <div className="pt-1.5 flex items-end gap-1.5">
                    <MentionTextarea
                      autoFocus
                      value={replyDraft}
                      onChange={setReplyDraft}
                      onSubmit={() => handleReplySubmit(entry)}
                      candidates={mentionCandidates}
                      rows={2}
                      placeholder={t('commentCenter.replyPlaceholder', {
                        author: c.author
                      })}
                    />
                    <button
                      type="button"
                      disabled={!replyDraft.trim()}
                      onClick={() => handleReplySubmit(entry)}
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
    </aside>
  );
};
