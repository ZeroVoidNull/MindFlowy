import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Eye,
  FileText,
  Filter,
  Focus,
  Link2,
  RotateCcw,
  Sigma,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  collectFilterFacets,
  evaluateTopicFilter,
  isFilterActive
} from '../../core/model/topicFilter';
import type { TaskStatus } from '../../core/model/types';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { SelectControl } from '../common/SelectControl';

const STATUS_PILLS: Array<{ id: TaskStatus; color: string }> = [
  { id: 'todo', color: '#64748b' },
  { id: 'in-progress', color: '#3b82f6' },
  { id: 'blocked', color: '#ef4444' },
  { id: 'done', color: '#10b981' }
];

export const FilterBar: React.FC = () => {
  const { t } = useI18n();
  const filterOpen = useUIStore((s) => s.filterOpen);
  const filterCriteria = useUIStore((s) => s.filterCriteria);
  const setFilterOpen = useUIStore((s) => s.setFilterOpen);
  const setFilterCriteria = useUIStore((s) => s.setFilterCriteria);
  const resetFilterCriteria = useUIStore((s) => s.resetFilterCriteria);

  const workbook = useWorkbookStore((s) => s.workbook);
  const sheet = getActiveSheetFromWorkbook(workbook);

  const facets = useMemo(() => collectFilterFacets(sheet.rootTopic), [sheet.rootTopic]);
  const evaluation = useMemo(
    () => evaluateTopicFilter(sheet.rootTopic, filterCriteria),
    [sheet.rootTopic, filterCriteria]
  );

  if (!filterOpen) return null;

  const active = isFilterActive(filterCriteria);

  const toggleStatus = (st: TaskStatus) => {
    const cur = filterCriteria.taskStatuses || [];
    const next = cur.includes(st) ? cur.filter((x) => x !== st) : [...cur, st];
    setFilterCriteria({ taskStatuses: next.length > 0 ? next : undefined });
  };

  const toggleLabel = (lb: string) => {
    const cur = filterCriteria.labels || [];
    const next = cur.includes(lb) ? cur.filter((x) => x !== lb) : [...cur, lb];
    setFilterCriteria({ labels: next.length > 0 ? next : undefined });
  };

  const togglePriority = (p: 1 | 2 | 3 | 4) => {
    const cur = filterCriteria.priorities || [];
    const next = cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p];
    setFilterCriteria({ priorities: next.length > 0 ? next : undefined });
  };

  const statusText = (st: TaskStatus) => {
    if (st === 'todo') return t('task.statusTodo');
    if (st === 'in-progress') return t('task.statusInProgress');
    if (st === 'blocked') return t('task.statusBlocked');
    return t('task.statusDone');
  };

  return (
    <div
      id="filter-bar"
      className="absolute left-1/2 -translate-x-1/2 z-30 wb-glass-strong rounded-panel p-3 w-[640px] max-w-[92vw] mf-animate-in space-y-2.5 text-[12px] transition-[top] duration-150"
      style={{ top: 'calc(134px + var(--wb-doc-tabs-offset, 0px))' }}
    >
      {/* Top Row: Query, Match Count, Mode Switch, Clear, Close */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
          <Filter size={14} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
          <input
            value={filterCriteria.query || ''}
            onChange={(e) => setFilterCriteria({ query: e.target.value || undefined })}
            placeholder={t('filter.queryPlaceholder')}
            className="wb-input flex-1 h-7 px-2.5 text-[12.5px]"
          />
        </div>

        <span
          className="wb-num font-mono text-[11.5px] px-2 py-0.5 rounded-chip shrink-0"
          style={{
            background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
            color: active ? 'var(--wb-accent)' : 'var(--wb-text-muted)'
          }}
        >
          {t('filter.matchCount', {
            matched: evaluation.matchedIds.size,
            total: evaluation.totalCount
          })}
        </span>

        {/* Spotlight vs Isolate Toggle */}
        <div
          className="flex items-center p-0.5 rounded-ctl border shrink-0"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          <button
            type="button"
            onClick={() => setFilterCriteria({ mode: 'spotlight' })}
            className="px-2 py-0.5 rounded-chip text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            style={{
              background: filterCriteria.mode === 'spotlight' ? 'var(--wb-accent-soft)' : 'transparent',
              color: filterCriteria.mode === 'spotlight' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            <Eye size={11.5} />
            <span>{t('filter.modeSpotlight')}</span>
          </button>
          <button
            type="button"
            onClick={() => setFilterCriteria({ mode: 'isolate' })}
            className="px-2 py-0.5 rounded-chip text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            style={{
              background: filterCriteria.mode === 'isolate' ? 'var(--wb-accent-soft)' : 'transparent',
              color: filterCriteria.mode === 'isolate' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            <Focus size={11.5} />
            <span>{t('filter.modeIsolate')}</span>
          </button>
        </div>

        {active && (
          <button
            type="button"
            onClick={resetFilterCriteria}
            className="wb-btn h-7 px-2 rounded-ctl flex items-center gap-1 text-[11.5px]"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('filter.reset')}
          >
            <RotateCcw size={12} />
            <span>{t('filter.reset')}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setFilterOpen(false)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      {/* Facets Row: Task Status, Priorities, Content Flags */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {STATUS_PILLS.map((st) => {
          const isOn = Boolean(filterCriteria.taskStatuses?.includes(st.id));
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => toggleStatus(st.id)}
              className="px-2 py-1 rounded-chip border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
              style={{
                borderColor: isOn ? st.color : 'var(--wb-border)',
                background: isOn ? `${st.color}1e` : 'transparent',
                color: isOn ? st.color : 'var(--wb-text-secondary)'
              }}
            >
              <span className="w-1.5 h-1.5 rounded-full" style={{ background: st.color }} />
              <span>{statusText(st.id)}</span>
            </button>
          );
        })}

        <div className="w-px h-4 mx-0.5" style={{ background: 'var(--wb-border)' }} />

        {([1, 2, 3, 4] as const).map((p) => {
          const isOn = Boolean(filterCriteria.priorities?.includes(p));
          return (
            <button
              key={p}
              type="button"
              onClick={() => togglePriority(p)}
              className="px-2 py-1 rounded-chip border text-[11px] font-bold cursor-pointer"
              style={{
                borderColor: isOn ? 'var(--wb-accent)' : 'var(--wb-border)',
                background: isOn ? 'var(--wb-accent-soft)' : 'transparent',
                color: isOn ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
              }}
            >
              P{p}
            </button>
          );
        })}

        <div className="w-px h-4 mx-0.5" style={{ background: 'var(--wb-border)' }} />

        <button
          type="button"
          onClick={() => setFilterCriteria({ onlyOverdue: !filterCriteria.onlyOverdue })}
          className="px-2 py-1 rounded-chip border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
          style={{
            borderColor: filterCriteria.onlyOverdue ? '#ef4444' : 'var(--wb-border)',
            background: filterCriteria.onlyOverdue ? 'rgba(239,68,68,0.12)' : 'transparent',
            color: filterCriteria.onlyOverdue ? '#ef4444' : 'var(--wb-text-secondary)'
          }}
        >
          <AlertTriangle size={11.5} />
          <span>{t('filter.overdue')}</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterCriteria({ onlyWithNotes: !filterCriteria.onlyWithNotes })}
          className="px-2 py-1 rounded-chip border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
          style={{
            borderColor: filterCriteria.onlyWithNotes ? 'var(--wb-accent)' : 'var(--wb-border)',
            background: filterCriteria.onlyWithNotes ? 'var(--wb-accent-soft)' : 'transparent',
            color: filterCriteria.onlyWithNotes ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
          }}
        >
          <FileText size={11.5} />
          <span>{t('filter.hasNotes')}</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterCriteria({ onlyWithLinks: !filterCriteria.onlyWithLinks })}
          className="px-2 py-1 rounded-chip border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
          style={{
            borderColor: filterCriteria.onlyWithLinks ? 'var(--wb-accent)' : 'var(--wb-border)',
            background: filterCriteria.onlyWithLinks ? 'var(--wb-accent-soft)' : 'transparent',
            color: filterCriteria.onlyWithLinks ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
          }}
        >
          <Link2 size={11.5} />
          <span>{t('filter.hasLinks')}</span>
        </button>

        <button
          type="button"
          onClick={() => setFilterCriteria({ onlyWithEquations: !filterCriteria.onlyWithEquations })}
          className="px-2 py-1 rounded-chip border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
          style={{
            borderColor: filterCriteria.onlyWithEquations ? 'var(--wb-accent)' : 'var(--wb-border)',
            background: filterCriteria.onlyWithEquations ? 'var(--wb-accent-soft)' : 'transparent',
            color: filterCriteria.onlyWithEquations ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
          }}
        >
          <Sigma size={11.5} />
          <span>{t('filter.hasEquations')}</span>
        </button>
      </div>

      {/* Dynamic Labels & Assignees Row (when present in sheet) */}
      {(facets.labels.length > 0 || facets.assignees.length > 0) && (
        <div
          className="pt-2 border-t flex items-center gap-1.5 flex-wrap"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          {facets.assignees.length > 0 && (
            <SelectControl
              value={filterCriteria.assignee || ''}
              onChange={(val) => setFilterCriteria({ assignee: val || undefined })}
              className="h-6 px-2 text-[11.5px] max-w-[140px]"
              ariaLabel={t('filter.allAssignees')}
              menuMinWidth={140}
              options={[
                { value: '', label: t('filter.allAssignees') },
                ...facets.assignees.map((a) => ({ value: a, label: a }))
              ]}
            />
          )}
          {facets.labels.map((lb) => {
            const isOn = Boolean(filterCriteria.labels?.includes(lb));
            return (
              <button
                key={lb}
                type="button"
                onClick={() => toggleLabel(lb)}
                className="px-2 py-0.5 rounded-chip border text-[11px] font-medium cursor-pointer"
                style={{
                  borderColor: isOn ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: isOn ? 'var(--wb-accent-soft)' : 'transparent',
                  color: isOn ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                }}
              >
                #{lb}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
