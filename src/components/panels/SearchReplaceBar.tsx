import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Replace, Search, X } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { walkTopics } from '../../core/model/treeUtils';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

export const SearchReplaceBar: React.FC = () => {
  const { t } = useI18n();
  const searchOpen = useUIStore((s) => s.searchOpen);
  const searchQuery = useUIStore((s) => s.searchQuery);
  const searchMatches = useUIStore((s) => s.searchMatches);
  const searchIndex = useUIStore((s) => s.searchIndex);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const setSearchQuery = useUIStore((s) => s.setSearchQuery);
  const stepSearch = useUIStore((s) => s.stepSearch);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const revealAndSelectTopic = useWorkbookStore((s) => s.revealAndSelectTopic);
  const mutate = useWorkbookStore((s) => s.mutate);

  const [replaceText, setReplaceText] = useState('');
  const [showReplace, setShowReplace] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [searchOpen]);

  if (!searchOpen) return null;

  const sheet = getActiveSheetFromWorkbook(workbook);

  const handleQueryChange = (q: string) => {
    const clean = q.trim().toLowerCase();
    const matches: string[] = [];
    if (clean) {
      walkTopics(sheet.rootTopic, (tpc) => {
        if (
          tpc.title.toLowerCase().includes(clean) ||
          (tpc.labels || []).some((l) => l.toLowerCase().includes(clean)) ||
          (tpc.notes?.plain || '').toLowerCase().includes(clean) ||
          (tpc.notes?.markdown || '').toLowerCase().includes(clean) ||
          (tpc.callout?.title || '').toLowerCase().includes(clean)
        ) {
          matches.push(tpc.id);
        }
      });
    }
    setSearchQuery(q, matches);
    if (matches.length > 0) {
      revealAndSelectTopic(matches[0]);
    }
  };

  const handleReplaceAll = () => {
    const q = searchQuery.trim();
    if (!q) return;
    let count = 0;
    mutate(t('mutations.replaceAll'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      walkTopics(ds.rootTopic, (tpc) => {
        if (tpc.title.includes(q)) {
          tpc.title = tpc.title.split(q).join(replaceText);
          count += 1;
        }
      });
    });
    showToast(t('toasts.replacedCount', { count }));
    handleQueryChange(searchQuery);
  };

  return (
    <div
      id="search-bar"
      className="absolute top-[134px] left-1/2 -translate-x-1/2 z-30 wb-glass-strong rounded-panel px-3 py-2 min-w-[372px] max-w-[92vw] mf-animate-in space-y-2 overflow-hidden"
    >
      <div className="flex items-center gap-1.5">
        <Search size={15} className="shrink-0" style={{ color: 'var(--wb-text-muted)' }} />
        <input
          ref={inputRef}
          value={searchQuery}
          onChange={(e) => handleQueryChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              const id = stepSearch(e.shiftKey ? -1 : 1);
              if (id) revealAndSelectTopic(id);
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              setSearchOpen(false);
            }
          }}
          placeholder={t('search.placeholder')}
          className="wb-input-bare bg-transparent outline-none text-[13px] flex-1 min-w-[160px]"
          style={{ color: 'var(--wb-text)' }}
        />
        {searchQuery && (
          <span className="wb-num text-[11.5px] font-mono whitespace-nowrap" style={{ color: 'var(--wb-text-muted)' }}>
            {searchMatches.length > 0 ? `${searchIndex + 1}/${searchMatches.length}` : t('search.zeroMatches')}
          </span>
        )}
        <button
          onClick={() => {
            const id = stepSearch(-1);
            if (id) revealAndSelectTopic(id);
          }}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
          title={t('search.prev')}
        >
          <ChevronUp size={14} />
        </button>
        <button
          onClick={() => {
            const id = stepSearch(1);
            if (id) revealAndSelectTopic(id);
          }}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
          title={t('search.next')}
        >
          <ChevronDown size={14} />
        </button>
        <button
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
          onClick={() => setSearchOpen(false)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      {showReplace && (
        <div className="flex items-center gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--wb-border)' }}>
          <input
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            placeholder={t('search.replacePlaceholder')}
            className="wb-input flex-1 h-8 px-2.5 text-[12.5px]"
          />
          <button
            onClick={handleReplaceAll}
            className="wb-primary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium shrink-0"
          >
            {t('search.replaceAll')}
          </button>
        </div>
      )}
    </div>
  );
};
