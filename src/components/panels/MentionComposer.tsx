import React, { useMemo, useRef, useState } from 'react';
import { AtSign } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  collectMentionCandidates,
  getActiveMentionQuery,
  insertMentionAtCursor,
  tokenizeCommentContent
} from '../../core/model/comments';
import type { Workbook } from '../../core/model/types';
import { isImeComposingKeyEvent, isPrimaryModKey } from '../../hooks/useKeyboardShortcuts';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';

export const COMMENT_AUTHOR_STORAGE_KEY = 'mf_comment_author';

export function readStoredCommentAuthor(fallback?: string): string {
  try {
    const stored = localStorage.getItem(COMMENT_AUTHOR_STORAGE_KEY);
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // ignore storage errors
  }
  return fallback?.trim() || 'Me';
}

export function writeStoredCommentAuthor(author: string): void {
  try {
    const clean = author.trim() || 'Me';
    localStorage.setItem(COMMENT_AUTHOR_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
}

export function useMentionCandidates(workbook: Workbook, localAuthor?: string): string[] {
  const currentUser = useRemoteServerStore((s) => s.currentUser);
  const presenceByPath = useRemoteServerStore((s) => s.presenceByPath);

  return useMemo(() => {
    const extra: string[] = [];
    if (localAuthor && localAuthor.trim()) extra.push(localAuthor.trim());
    if (currentUser?.displayName) extra.push(currentUser.displayName);
    if (currentUser?.username) extra.push(currentUser.username);
    for (const list of Object.values(presenceByPath || {})) {
      for (const item of list || []) {
        if (item?.username) extra.push(item.username);
      }
    }
    return collectMentionCandidates(workbook, extra);
  }, [workbook, localAuthor, currentUser, presenceByPath]);
}

interface CommentContentTextProps {
  content: string;
  resolved?: boolean;
  onMentionClick?: (handle: string) => void;
}

export const CommentContentText: React.FC<CommentContentTextProps> = ({
  content,
  resolved = false,
  onMentionClick
}) => {
  const tokens = useMemo(() => tokenizeCommentContent(content), [content]);

  return (
    <p
      className={`leading-relaxed whitespace-pre-wrap break-words select-text ${
        resolved ? 'line-through' : ''
      }`}
    >
      {tokens.map((tok, idx) => {
        if (tok.type === 'mention' && tok.handle) {
          if (onMentionClick) {
            return (
              <button
                key={`${idx}-${tok.handle}`}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onMentionClick(tok.handle!);
                }}
                className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-chip text-[11.5px] font-semibold align-baseline transition-opacity hover:opacity-85 cursor-pointer"
                style={{
                  background: 'var(--wb-accent-soft)',
                  color: 'var(--wb-accent)'
                }}
                title={`@${tok.handle}`}
              >
                {tok.text}
              </button>
            );
          }
          return (
            <span
              key={`${idx}-${tok.handle}`}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-chip text-[11.5px] font-semibold align-baseline"
              style={{
                background: 'var(--wb-accent-soft)',
                color: 'var(--wb-accent)'
              }}
            >
              {tok.text}
            </span>
          );
        }
        return <React.Fragment key={idx}>{tok.text}</React.Fragment>;
      })}
    </p>
  );
};

interface MentionTextareaProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  candidates: string[];
  placeholder?: string;
  rows?: number;
  autoFocus?: boolean;
  className?: string;
  popupPosition?: 'above' | 'below';
}

export const MentionTextarea: React.FC<MentionTextareaProps> = ({
  value,
  onChange,
  onSubmit,
  candidates,
  placeholder,
  rows = 2,
  autoFocus = false,
  className = '',
  popupPosition = 'above'
}) => {
  const { t } = useI18n();
  const osPlatform = useUIStore((s) => s.osPlatform);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [cursorPos, setCursorPos] = useState(value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedStart, setDismissedStart] = useState<number | null>(null);

  const activeQuery = useMemo(
    () => getActiveMentionQuery(value, cursorPos),
    [value, cursorPos]
  );

  const suggestions = useMemo(() => {
    if (!activeQuery) return [];
    if (dismissedStart !== null && dismissedStart === activeQuery.startIndex) return [];
    const q = activeQuery.query.trim().toLowerCase();
    const matched = q
      ? candidates.filter((c) => c.toLowerCase().includes(q))
      : candidates;
    const sorted = matched.slice().sort((a, b) => {
      if (!q) return a.localeCompare(b, undefined, { sensitivity: 'base' });
      const aPrefix = a.toLowerCase().startsWith(q) ? 0 : 1;
      const bPrefix = b.toLowerCase().startsWith(q) ? 0 : 1;
      if (aPrefix !== bPrefix) return aPrefix - bPrefix;
      return a.localeCompare(b, undefined, { sensitivity: 'base' });
    });
    return sorted.slice(0, 6);
  }, [activeQuery, candidates, dismissedStart]);

  const clampedActiveIndex =
    suggestions.length > 0 ? Math.min(activeIndex, suggestions.length - 1) : 0;

  const selectCandidate = (handle: string) => {
    const el = textareaRef.current;
    const caret = el ? (el.selectionStart ?? value.length) : cursorPos;
    const result = insertMentionAtCursor(value, caret, handle);
    onChange(result.text);
    setCursorPos(result.cursorPos);
    setDismissedStart(null);
    setActiveIndex(0);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(result.cursorPos, result.cursorPos);
      }
    });
  };

  const syncCursor = (target: HTMLTextAreaElement) => {
    const nextPos = target.selectionStart ?? target.value.length;
    setCursorPos(nextPos);
    const q = getActiveMentionQuery(target.value, nextPos);
    if (!q || q.startIndex !== dismissedStart) {
      setDismissedStart(null);
    }
  };

  return (
    <div className="relative flex-1 min-w-0">
      {suggestions.length > 0 && (
        <div
          role="listbox"
          aria-label={t('commentCenter.mentionSuggestions')}
          className={`absolute left-0 right-0 z-50 wb-acrylic-menu rounded-ctl p-1 shadow-lg border max-h-[180px] overflow-y-auto mf-animate-in ${
            popupPosition === 'above' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
          }`}
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div
            className="px-2 py-1 text-[10.5px] font-semibold flex items-center gap-1"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            <AtSign size={11} />
            <span>{t('commentCenter.mentionSuggestions')}</span>
          </div>
          {suggestions.map((name, idx) => {
            const isActive = idx === clampedActiveIndex;
            return (
              <button
                key={name}
                type="button"
                role="option"
                aria-selected={isActive}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectCandidate(name);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                className="w-full px-2 py-1.5 rounded-chip text-[12px] text-left flex items-center gap-1.5 transition-colors cursor-pointer"
                style={{
                  background: isActive ? 'var(--wb-accent-soft)' : 'transparent',
                  color: isActive ? 'var(--wb-accent)' : 'var(--wb-text)'
                }}
              >
                <span className="opacity-65">@</span>
                <span className="font-medium truncate">{name}</span>
              </button>
            );
          })}
        </div>
      )}

      <textarea
        ref={textareaRef}
        autoFocus={autoFocus}
        value={value}
        rows={rows}
        placeholder={placeholder}
        onChange={(e) => {
          onChange(e.target.value);
          setActiveIndex(0);
          syncCursor(e.target);
        }}
        onClick={(e) => syncCursor(e.currentTarget)}
        onKeyUp={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' && e.key !== 'Enter' && e.key !== 'Tab') {
            syncCursor(e.currentTarget);
          }
        }}
        onKeyDown={(e) => {
          if (isImeComposingKeyEvent(e)) return;
          if (suggestions.length > 0) {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              setActiveIndex((prev) => (prev + 1) % suggestions.length);
              return;
            }
            if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if ((e.key === 'Enter' && !isPrimaryModKey(e, osPlatform)) || e.key === 'Tab') {
              e.preventDefault();
              e.stopPropagation();
              selectCandidate(suggestions[clampedActiveIndex]);
              return;
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              if (activeQuery) setDismissedStart(activeQuery.startIndex);
              return;
            }
          }
          if (isPrimaryModKey(e, osPlatform) && e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            onSubmit();
          }
        }}
        className={`wb-input w-full p-2 text-[12.5px] resize-none ${className}`}
      />
    </div>
  );
};
