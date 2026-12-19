import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  Layers,
  Trash2,
  User
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  collectSheetAssignees,
  computeTaskRollupMap,
  getTodayIsoDate,
  shiftIsoDate
} from '../../core/model/taskRollup';
import { findTopicWithParent } from '../../core/model/treeUtils';
import type { TaskStatus } from '../../core/model/types';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { CollapsibleSection } from '../common/CollapsibleSection';

const STATUS_OPTIONS: Array<{ id: TaskStatus; color: string }> = [
  { id: 'todo', color: '#64748b' },
  { id: 'in-progress', color: '#3b82f6' },
  { id: 'blocked', color: '#ef4444' },
  { id: 'done', color: '#10b981' }
];

const PRIORITY_OPTIONS: Array<{ id: 1 | 2 | 3 | 4; label: string; color: string }> = [
  { id: 1, label: 'P1', color: '#ef4444' },
  { id: 2, label: 'P2', color: '#f59e0b' },
  { id: 3, label: 'P3', color: '#3b82f6' },
  { id: 4, label: 'P4', color: '#64748b' }
];

export const TaskTab: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const setTopicTask = useWorkbookStore((s) => s.setTopicTask);
  const showToast = useUIStore((s) => s.showToast);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const primaryId = selectedTopicIds[0] || sheet.rootTopic.id;
  const found = findTopicWithParent(sheet.rootTopic, primaryId);

  const rollupMap = useMemo(() => computeTaskRollupMap(sheet.rootTopic), [sheet.rootTopic]);
  const existingAssignees = useMemo(() => collectSheetAssignees(sheet.rootTopic), [sheet.rootTopic]);

  if (!found) return null;

  const topic = found.topic;
  const explicit = topic.task;
  const resolved = rollupMap.get(topic.id);
  const hasAnyTask = Boolean(explicit || resolved);

  const statusLabel = (st: TaskStatus): string => {
    if (st === 'todo') return t('task.statusTodo');
    if (st === 'in-progress') return t('task.statusInProgress');
    if (st === 'blocked') return t('task.statusBlocked');
    return t('task.statusDone');
  };

  const quickEnableTask = () => {
    const today = getTodayIsoDate();
    setTopicTask(topic.id, {
      status: 'todo',
      progress: 0,
      startDate: today,
      dueDate: shiftIsoDate(today, 3)
    });
    showToast(t('toasts.taskEnabled'));
  };

  return (
    <div className="min-h-full flex flex-col gap-4 text-[13px]">
      {/* Header Banner */}
      <div
        className="p-3 rounded-card border space-y-2"
        style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
              {t('styleTab.selectedTopic')}
            </div>
            <div className="text-[14px] font-semibold truncate">{topic.title}</div>
          </div>
          {explicit && (
            <button
              type="button"
              onClick={() => {
                setTopicTask(topic.id, null);
                showToast(t('toasts.taskCleared'));
              }}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
              style={{ color: 'var(--wb-danger)' }}
              title={t('task.clearTask')}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>

        {/* Roll-up Summary Banner for parent topics */}
        {resolved?.isRolledUp && (
          <div
            className="pt-2 border-t space-y-1.5"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <div className="flex items-center justify-between text-[11.5px]">
              <span className="flex items-center gap-1 font-medium" style={{ color: 'var(--wb-accent)' }}>
                <Layers size={12.5} />
                <span>{t('task.rollupBadge')}</span>
              </span>
              <span className="font-mono font-semibold">
                {resolved.completedSubtasks}/{resolved.totalSubtasks} ({resolved.progress}%)
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full overflow-hidden" style={{ background: 'var(--wb-surface-muted)' }}>
              <div
                className="h-full rounded-full transition-[width] duration-200"
                style={{
                  width: `${resolved.progress}%`,
                  background: resolved.progress >= 100 ? '#10b981' : 'var(--wb-accent)'
                }}
              />
            </div>
            {(resolved.startDate || resolved.dueDate) && (
              <div className="text-[11px] font-mono" style={{ color: 'var(--wb-text-muted)' }}>
                {resolved.startDate || '—'} → {resolved.dueDate || '—'}
              </div>
            )}
          </div>
        )}
      </div>

      {!hasAnyTask && (
        <div
          className="p-4 rounded-card border text-center space-y-3"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          <CheckCircle2 size={24} className="mx-auto opacity-45" style={{ color: 'var(--wb-accent)' }} />
          <p className="text-[12.5px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('task.emptyHint')}
          </p>
          <button
            type="button"
            onClick={quickEnableTask}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
          >
            {t('task.enableBtn')}
          </button>
        </div>
      )}

      {hasAnyTask && (
        <>
          {/* Overdue Warning */}
          {resolved?.isOverdue && (
            <div
              className="px-3 py-2 rounded-ctl border flex items-center gap-2 text-[12px] font-medium"
              style={{
                borderColor: 'rgba(239,68,68,0.35)',
                background: 'rgba(239,68,68,0.1)',
                color: '#ef4444'
              }}
            >
              <AlertTriangle size={14} className="shrink-0" />
              <span>{t('task.overdueBanner')}</span>
            </div>
          )}

          {/* Status Selector */}
          <CollapsibleSection
            sectionId="task.status"
            title={t('task.statusLabel')}
            defaultCollapsed={false}
            noDivider
            summary={statusLabel(explicit?.status || resolved?.status || 'todo')}
          >
            <div className="grid grid-cols-2 gap-1.5">
              {STATUS_OPTIONS.map((opt) => {
                const active = (explicit?.status || resolved?.status || 'todo') === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setTopicTask(topic.id, { status: opt.id })}
                    className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: active ? opt.color : 'var(--wb-border)',
                      background: active ? `${opt.color}18` : 'transparent',
                      color: active ? opt.color : 'var(--wb-text-secondary)'
                    }}
                  >
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ background: opt.color }} />
                    <span className="truncate">{statusLabel(opt.id)}</span>
                  </button>
                );
              })}
            </div>
          </CollapsibleSection>

          {/* Progress Slider */}
          <CollapsibleSection
            sectionId="task.progress"
            title={t('task.progressLabel')}
            defaultCollapsed={false}
            summary={`${explicit?.progress ?? resolved?.progress ?? 0}%`}
            headerExtra={
              <span className="font-mono text-[12px] font-semibold" style={{ color: 'var(--wb-accent)' }}>
                {explicit?.progress ?? resolved?.progress ?? 0}%
              </span>
            }
          >
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={explicit?.progress ?? resolved?.progress ?? 0}
              onChange={(e) => setTopicTask(topic.id, { progress: Number(e.target.value) })}
              className="w-full accent-[var(--wb-accent)] cursor-pointer"
            />
            <div className="grid grid-cols-5 gap-1 mt-1.5">
              {[0, 25, 50, 75, 100].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setTopicTask(topic.id, { progress: pct })}
                  className="wb-btn h-6 rounded-chip border text-[11px] font-mono cursor-pointer"
                  style={{
                    borderColor:
                      (explicit?.progress ?? resolved?.progress) === pct
                        ? 'var(--wb-accent)'
                        : 'var(--wb-border)',
                    color:
                      (explicit?.progress ?? resolved?.progress) === pct
                        ? 'var(--wb-accent)'
                        : 'var(--wb-text-muted)'
                  }}
                >
                  {pct}%
                </button>
              ))}
            </div>
          </CollapsibleSection>

          {/* Dates */}
          <CollapsibleSection
            sectionId="task.schedule"
            title={t('task.scheduleSection')}
            defaultCollapsed={false}
            summary={
              explicit?.dueDate || explicit?.startDate
                ? `${explicit?.startDate || '—'} → ${explicit?.dueDate || '—'}`
                : undefined
            }
          >
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[12px] font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  <Calendar size={12} />
                  <span>{t('task.startDate')}</span>
                </label>
                <input
                  type="date"
                  value={explicit?.startDate || ''}
                  onChange={(e) => setTopicTask(topic.id, { startDate: e.target.value || undefined })}
                  className="wb-input w-full h-8 px-2 text-[12px] font-mono"
                />
              </div>
              <div>
                <label className="text-[12px] font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  <Calendar size={12} />
                  <span>{t('task.dueDate')}</span>
                </label>
                <input
                  type="date"
                  value={explicit?.dueDate || ''}
                  onChange={(e) => setTopicTask(topic.id, { dueDate: e.target.value || undefined })}
                  className="wb-input w-full h-8 px-2 text-[12px] font-mono"
                />
              </div>
            </div>
          </CollapsibleSection>

          {/* Assignee, Priority & Effort */}
          <CollapsibleSection
            sectionId="task.assignment"
            title={t('task.assignmentSection')}
            defaultCollapsed={true}
            summary={
              [explicit?.assignee, explicit?.priority ? `P${explicit.priority}` : null]
                .filter(Boolean)
                .join(' · ') || undefined
            }
            bodyClassName="pt-2.5 space-y-3"
          >
            <div>
              <label className="text-[12px] font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                <User size={12} />
                <span>{t('task.assignee')}</span>
              </label>
              <input
                list="mf-task-assignees"
                value={explicit?.assignee || ''}
                onChange={(e) => setTopicTask(topic.id, { assignee: e.target.value || undefined })}
                placeholder={t('task.assigneePlaceholder')}
                className="wb-input w-full h-8 px-2.5 text-[12.5px]"
              />
              {existingAssignees.length > 0 && (
                <datalist id="mf-task-assignees">
                  {existingAssignees.map((a) => (
                    <option key={a} value={a} />
                  ))}
                </datalist>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <div className="text-[12px] font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  <Flag size={12} />
                  <span>{t('task.priority')}</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {PRIORITY_OPTIONS.map((p) => {
                    const active = explicit?.priority === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          setTopicTask(topic.id, { priority: active ? undefined : p.id })
                        }
                        className="wb-btn h-8 rounded-ctl border text-[11.5px] font-bold cursor-pointer"
                        style={{
                          borderColor: active ? p.color : 'var(--wb-border)',
                          background: active ? `${p.color}18` : 'transparent',
                          color: active ? p.color : 'var(--wb-text-secondary)'
                        }}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="text-[12px] font-medium flex items-center gap-1 mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
                  <Clock size={12} />
                  <span>{t('task.effortHours')}</span>
                </label>
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={explicit?.effortHours ?? ''}
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    setTopicTask(topic.id, {
                      effortHours: val !== undefined && Number.isFinite(val) ? Math.max(0, val) : undefined
                    });
                  }}
                  placeholder="h"
                  className="wb-input w-full h-8 px-2.5 text-[12.5px] font-mono"
                />
              </div>
            </div>
          </CollapsibleSection>
        </>
      )}
    </div>
  );
};
