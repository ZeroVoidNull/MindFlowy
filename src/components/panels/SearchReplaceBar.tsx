import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronDown,
  ChevronUp,
  FileText,
  Layers,
  Replace,
  Search,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  replaceAllInWorkbook,
  replaceSingleMatchInWorkbook,
  searchWorkbookTopics,
  type TopicSearchMatch,
  type TopicSearchOptions,
  type TopicSearchScope
} from '../../core/model/topicSearch';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';

export const SearchReplaceBar: React.FC = () => {
  const { t } = useI18n();
  const searchOpen = useUIStore((s) => s.searchOpen);
  const searchQuery = useUIStore((s) => s.searchQuery);
  const searchMatches = useUIStore((s) => s.searchMatches);
  const searchIndex = useUIStore((s) => s.searchIndex);
  const searchScope = useUIStore((s) => s.searchScope);
  const searchCaseSensitive = useUIStore((s) => s.searchCaseSensitive);
  const searchUseRegex = useUIStore((s) => s.searchUseRegex);
  const searchReplaceInNotes = useUIStore((s) => s.searchReplaceInNotes);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const setSearchQuery = useUIStore((s) => s.setSearchQuery);
  const setSearchOptions = useUIStore((s) => s.setSearchOptions);
  const stepSearch = useUIStore((s) => s.stepSearch);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const switchSheet = useWorkbookStore((s) => s.switchSheet);
  const revealAndSelectTopic = useWorkbookStore((s) => s.revealAndSelectTopic);
  const mutate = useWorkbookStore((s) => s.mutate);

  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const searchOptions = useMemo<TopicSearchOptions>(
    () => ({
      scope: searchScope,
      caseSensitive: searchCaseSensitive,
      useRegex: searchUseRegex,
      includeNotes: showReplace ? searchReplaceInNotes : true,
      includeLabels: true,
      includeCallouts: true
    }),
    [searchScope, searchCaseSensitive, searchUseRegex, showReplace, searchReplaceInNotes]
  );

  const liveResult = useMemo(() => {
    if (!searchOpen) return { matches: [] as TopicSearchMatch[] };
    return searchWorkbookTopics(workbook, searchQuery, searchOptions);
  }, [searchOpen, workbook, searchQuery, searchOptions]);

  const invalidRegex = liveResult.invalidRegex;

  const navigateToMatch = useCallback(
    (match: TopicSearchMatch | null | undefined) => {
      if (!match) return;
      const activeSheetId = useWorkbookStore.getState().workbook.activeSheetId;
      if (match.sheetId !== activeSheetId) {
        switchSheet(match.sheetId);
      }
      revealAndSelectTopic(match.topicId);
    },
    [switchSheet, revealAndSelectTopic]
  );

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [searchOpen]);

  // Keep store matches synchronized whenever workbook changes passively (e.g., undo/redo or edit)
  useEffect(() => {
    if (!searchOpen) return;
    const prev = useUIStore.getState().searchMatches;
    const next = liveResult.matches;
    const same =
      prev.length === next.length &&
      prev.every((m, idx) => m.sheetId === next[idx].sheetId && m.topicId === next[idx].topicId);
    if (!same) {
      const clampedIdx =
        next.length > 0 ? Math.min(useUIStore.getState().searchIndex, next.length - 1) : 0;
      setSearchQuery(searchQuery, next, clampedIdx);
    }
  }, [searchOpen, liveResult.matches, searchQuery, setSearchQuery]);

  if (!searchOpen) return null;

  const runSearchAndFocus = (
    q: string,
    optsOverride?: Partial<{
      scope: TopicSearchScope;
      caseSensitive: boolean;
      useRegex: boolean;
      includeNotes: boolean;
    }>
  ) => {
    const nextOpts: TopicSearchOptions = {
      ...searchOptions,
      ...optsOverride
    };
    const res = searchWorkbookTopics(useWorkbookStore.getState().workbook, q, nextOpts);
    setSearchQuery(q, res.matches, 0);
    if (res.matches.length > 0) {
      navigateToMatch(res.matches[0]);
    }
  };

  const handleQueryChange = (q: string) => {
    runSearchAndFocus(q);
  };

  const handleToggleCase = () => {
    const next = !searchCaseSensitive;
    setSearchOptions({ searchCaseSensitive: next });
    if (searchQuery) {
      runSearchAndFocus(searchQuery, { caseSensitive: next });
    }
  };

  const handleToggleRegex = () => {
    const next = !searchUseRegex;
    setSearchOptions({ searchUseRegex: next });
    if (searchQuery) {
      runSearchAndFocus(searchQuery, { useRegex: next });
    }
  };

  const handleToggleScope = () => {
    const next: TopicSearchScope = searchScope === 'sheet' ? 'workbook' : 'sheet';
    setSearchOptions({ searchScope: next });
    if (searchQuery) {
      runSearchAndFocus(searchQuery, { scope: next });
    }
  };

  const handleStep = (delta: number) => {
    const match = stepSearch(delta);
    navigateToMatch(match);
  };

  const handleReplaceSingle = () => {
    if (!searchQuery || invalidRegex) return;
    const currentMatch = searchMatches[searchIndex];
    if (!currentMatch) return;

    let replacedTopics = 0;
    mutate(t('mutations.replaceOne'), (draft) => {
      const res = replaceSingleMatchInWorkbook(draft, currentMatch, searchQuery, replaceText, {
        caseSensitive: searchCaseSensitive,
        useRegex: searchUseRegex,
        includeNotes: searchReplaceInNotes,
        includeLabels: true,
        includeCallouts: true
      });
      replacedTopics = res.replacedTopics;
    });

    const updated = searchWorkbookTopics(
      useWorkbookStore.getState().workbook,
      searchQuery,
      searchOptions
    );

    if (updated.matches.length === 0) {
      setSearchQuery(searchQuery, [], 0);
    } else {
      const stillPresentIdx = updated.matches.findIndex(
        (m) => m.sheetId === currentMatch.sheetId && m.topicId === currentMatch.topicId
      );
      const nextIdx =
        stillPresentIdx >= 0
          ? (stillPresentIdx + 1) % updated.matches.length
          : searchIndex % updated.matches.length;
      setSearchQuery(searchQuery, updated.matches, nextIdx);
      navigateToMatch(updated.matches[nextIdx]);
    }

    if (replacedTopics === 0) {
      showToast(t('toasts.replacedNone'));
    }
  };

  const handleReplaceAll = () => {
    if (!searchQuery || (!searchUseRegex && !searchQuery.trim()) || invalidRegex) return;
    let count = 0;
    mutate(t('mutations.replaceAll'), (draft) => {
      const res = replaceAllInWorkbook(draft, searchQuery, replaceText, {
        scope: searchScope,
        caseSensitive: searchCaseSensitive,
        useRegex: searchUseRegex,
        includeNotes: searchReplaceInNotes,
        includeLabels: true,
        includeCallouts: true
      });
      count = res.replacedTopics;
    });
    showToast(t('toasts.replacedCount', { count }));
    const updated = searchWorkbookTopics(
      useWorkbookStore.getState().workbook,
      searchQuery,
      searchOptions
    );
    setSearchQuery(searchQuery, updated.matches, 0);
    if (updated.matches.length > 0) {
      navigateToMatch(updated.matches[0]);
    }
  };

  const currentMatch = searchMatches[searchIndex];
  const hasMatches = searchMatches.length > 0;
  const canReplace =
    Boolean(searchQuery) &&
    (searchUseRegex || Boolean(searchQuery.trim())) &&
    !invalidRegex &&
    hasMatches;

  return (
    <div
      id="search-bar"
      className="absolute left-1/2 -translate-x-1/2 z-30 wb-glass-strong rounded-panel px-3 py-2 min-w-[420px] max-w-[94vw] mf-animate-in space-y-2 overflow-hidden transition-[top] duration-150"
      style={{ top: 'calc(134px + var(--wb-doc-tabs-offset, 0px))' }}
    >
      <div className="flex items-center gap-1.5">
        <Search size={15} className="shrink-0" style={{ color: 'var(--wb-text-muted)' }} />
        <input
          ref={inputRef}
          value={searchQuery}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposingKeyEvent(e)) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              e.stopPropagation();
              handleStep(e.shiftKey ? -1 : 1);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              setSearchOpen(false);
            }
          }}
          placeholder={t('search.placeholder')}
          className="wb-input-bare bg-transparent outline-none text-[13px] flex-1 min-w-[140px]"
          style={{ color: 'var(--wb-text)' }}
        />

        {/* Compact Option Toggles: Aa, .*, Scope */}
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={handleToggleCase}
            aria-pressed={searchCaseSensitive}
            title={t('search.matchCase')}
            className="wb-btn h-6 px-1.5 rounded-chip text-[11.5px] font-mono font-semibold flex items-center justify-center"
            style={{
              color: searchCaseSensitive ? 'var(--wb-accent)' : 'var(--wb-text-muted)',
              background: searchCaseSensitive ? 'var(--wb-accent-soft)' : undefined
            }}
          >
            Aa
          </button>
          <button
            type="button"
            onClick={handleToggleRegex}
            aria-pressed={searchUseRegex}
            title={t('search.useRegex')}
            className="wb-btn h-6 px-1.5 rounded-chip text-[11.5px] font-mono font-semibold flex items-center justify-center"
            style={{
              color: searchUseRegex ? 'var(--wb-accent)' : 'var(--wb-text-muted)',
              background: searchUseRegex ? 'var(--wb-accent-soft)' : undefined
            }}
          >
            .*
          </button>
          <button
            type="button"
            onClick={handleToggleScope}
            aria-pressed={searchScope === 'workbook'}
            title={
              searchScope === 'workbook' ? t('search.scopeWorkbook') : t('search.scopeSheet')
            }
            className="wb-btn h-6 px-1.5 rounded-chip text-[11px] font-medium flex items-center gap-1 whitespace-nowrap"
            style={{
              color: searchScope === 'workbook' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
              background: searchScope === 'workbook' ? 'var(--wb-accent-soft)' : undefined
            }}
          >
            <Layers size={12} />
            <span>
              {searchScope === 'workbook' ? t('search.scopeWorkbook') : t('search.scopeSheet')}
            </span>
          </button>
        </div>

        {searchQuery && !invalidRegex && (
          <span
            className="wb-num text-[11.5px] font-mono whitespace-nowrap flex items-center gap-1"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            <span>
              {hasMatches ? `${searchIndex + 1}/${searchMatches.length}` : t('search.zeroMatches')}
            </span>
            {searchScope === 'workbook' &&
              workbook.sheets.length > 1 &&
              currentMatch?.sheetTitle && (
                <span
                  className="max-w-[90px] truncate px-1.5 py-[1px] rounded-chip text-[10.5px] font-sans"
                  style={{
                    background: 'var(--wb-surface-muted)',
                    color: 'var(--wb-text-secondary)'
                  }}
                  title={currentMatch.sheetTitle}
                >
                  {currentMatch.sheetTitle}
                </span>
              )}
          </span>
        )}

        <button
          type="button"
          onClick={() => handleStep(-1)}
          disabled={!hasMatches}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0 disabled:opacity-40"
          title={t('search.prev')}
        >
          <ChevronUp size={14} />
        </button>
        <button
          type="button"
          onClick={() => handleStep(1)}
          disabled={!hasMatches}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0 disabled:opacity-40"
          title={t('search.next')}
        >
          <ChevronDown size={14} />
        </button>
        <button
          type="button"
          onClick={() => setShowReplace((v) => !v)}
          className="wb-btn h-7 px-2 rounded-ctl text-[12px] font-medium flex items-center gap-1 shrink-0"
          style={{
            color: showReplace ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
            background: showReplace ? 'var(--wb-accent-soft)' : undefined
          }}
        >
          <Replace size={13} />
          <span>{t('search.replaceToggle')}</span>
        </button>
        <button
          type="button"
          onClick={() => setSearchOpen(false)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      {invalidRegex && (
        <div
          role="alert"
          className="flex items-center gap-1.5 text-[11.5px] px-1"
          style={{ color: 'var(--wb-danger, #dc2626)' }}
        >
          <AlertCircle size={13} className="shrink-0" />
          <span className="truncate">{t('search.invalidRegex', { err: invalidRegex })}</span>
        </div>
      )}

      {showReplace && (
        <div
          className="flex flex-wrap items-center gap-1.5 pt-2 border-t"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (e.metaKey || e.ctrlKey) {
                  handleReplaceAll();
                } else {
                  handleReplaceSingle();
                }
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setSearchOpen(false);
              }
            }}
            placeholder={t('search.replacePlaceholder')}
            className="wb-input flex-1 min-w-[150px] h-8 px-2.5 text-[12.5px]"
          />
          <button
            type="button"
            onClick={() => {
              const next = !searchReplaceInNotes;
              setSearchOptions({ searchReplaceInNotes: next });
              if (searchQuery) {
                runSearchAndFocus(searchQuery, { includeNotes: next });
              }
            }}
            aria-pressed={searchReplaceInNotes}
            title={t('search.replaceInNotes')}
            className="wb-btn h-8 px-2 rounded-ctl text-[11.5px] font-medium flex items-center gap-1 shrink-0 whitespace-nowrap"
            style={{
              color: searchReplaceInNotes ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
              background: searchReplaceInNotes ? 'var(--wb-accent-soft)' : undefined
            }}
          >
            <FileText size={13} />
            <span>{t('search.replaceInNotes')}</span>
          </button>
          <button
            type="button"
            disabled={!canReplace}
            onClick={handleReplaceSingle}
            className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium shrink-0 disabled:opacity-45"
          >
            {t('search.replaceOne')}
          </button>
          <button
            type="button"
            disabled={!canReplace}
            onClick={handleReplaceAll}
            className="wb-primary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium shrink-0 disabled:opacity-45"
          >
            {t('search.replaceAll')}
          </button>
        </div>
      )}
    </div>
  );
};
