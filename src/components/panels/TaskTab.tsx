import React, { useMemo } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Flag,
  Layers,
  Link2,
  Trash2,
  User,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  collectSheetAssignees,
  computeTaskDependencies,
  computeTaskRollupMap,
  dependencyEdgeKey,
  getTodayIsoDate,
  shiftIsoDate,
  wouldCreateDependencyCycle
} from '../../core/model/taskRollup';
import { findTopicWithParent, walkTopics } from '../../core/model/treeUtils';
import type { TaskStatus, Topic, TopicTask } from '../../core/model/types';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { SwitchControl } from '../common/SwitchControl';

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
  const setTopicsTask = useWorkbookStore((s) => s.setTopicsTask);
  const showToast = useUIStore((s) => s.showToast);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const targetIds = useMemo(
    () => (selectedTopicIds.length > 0 ? selectedTopicIds : [sheet.rootTopic.id]),
    [selectedTopicIds, sheet.rootTopic.id]
  );
  const selectedTopics = useMemo(
    () =>
      targetIds
        .map((id) => findTopicWithParent(sheet.rootTopic, id)?.topic)
        .filter((tp): tp is Topic => Boolean(tp)),
    [sheet.rootTopic, targetIds]
  );

  const rollupMap = useMemo(() => computeTaskRollupMap(sheet.rootTopic), [sheet.rootTopic]);
  const depGraph = useMemo(
    () => computeTaskDependencies(sheet.rootTopic, rollupMap),
    [sheet.rootTopic, rollupMap]
  );
  const existingAssignees = useMemo(() => collectSheetAssignees(sheet.rootTopic), [sheet.rootTopic]);
  const allSheetTopics = useMemo(() => {
    const list: Topic[] = [];
    walkTopics(sheet.rootTopic, (tp) => {
      list.push(tp);
    });
    return list;
  }, [sheet.rootTopic]);
  const topicById = useMemo(() => {
    const map = new Map<string, Topic>();
    for (const tp of allSheetTopics) map.set(tp.id, tp);
    return map;
  }, [allSheetTopics]);
  const violatedEdgeKeys = useMemo(() => {
    const set = new Set<string>();
    for (const edge of depGraph.edges) {
      if (edge.violated) set.add(dependencyEdgeKey(edge.fromId, edge.toId));
    }
    return set;
  }, [depGraph.edges]);

  if (selectedTopics.length === 0) return null;

  const isMulti = selectedTopics.length > 1;
  const topic = selectedTopics[0];
  const explicit = topic.task;
  const resolved = rollupMap.get(topic.id);
  const anyExplicitTask = selectedTopics.some((tp) => Boolean(tp.task));
  const hasAnyTask = isMulti ? anyExplicitTask : Boolean(explicit || resolved);

  const applyTaskPatch = (patch: Partial<TopicTask> | null) => {
    if (isMulti) {
      setTopicsTask(
        selectedTopics.map((tp) => tp.id),
        patch
      );
    } else {
      setTopicTask(topic.id, patch);
    }
  };

  // Compute shared values across multi-selected topics (undefined when mixed)
  const getSharedValue = <T,>(getter: (tp: Topic) => T | undefined): { value: T | undefined; mixed: boolean } => {
    if (!isMulti) {
      return { value: getter(topic), mixed: false };
    }
    const first = getter(selectedTopics[0]);
    for (let i = 1; i < selectedTopics.length; i++) {
      if (getter(selectedTopics[i]) !== first) {
        return { value: undefined, mixed: true };
      }
    }
    return { value: first, mixed: false };
  };

  const sharedStatus = getSharedValue((tp) => tp.task?.status);
  const sharedProgress = getSharedValue((tp) => tp.task?.progress);
  const sharedStartDate = getSharedValue((tp) => tp.task?.startDate);
  const sharedDueDate = getSharedValue((tp) => tp.task?.dueDate);
  const sharedAssignee = getSharedValue((tp) => tp.task?.assignee);
  const sharedPriority = getSharedValue((tp) => tp.task?.priority);
  const sharedEffort = getSharedValue((tp) => tp.task?.effortHours);
  const sharedMilestone = getSharedValue((tp) => Boolean(tp.task?.isMilestone));

  const currentDependsOn = !isMulti ? explicit?.dependsOn || [] : [];
  const candidatePredecessors = !isMulti
    ? allSheetTopics.filter((cand) => {
        if (cand.id === topic.id) return false;
        if (currentDependsOn.includes(cand.id)) return false;
        if (wouldCreateDependencyCycle(sheet.rootTopic, topic.id, cand.id)) return false;
        return Boolean(cand.task || cand.id !== sheet.rootTopic.id);
      })
    : [];

  const effectiveStatus: TaskStatus | undefined = isMulti
    ? sharedStatus.mixed
      ? undefined
      : sharedStatus.value
    : explicit?.status || resolved?.status || 'todo';

  const effectiveProgress = isMulti
    ? sharedProgress.mixed
      ? Math.round(
          selectedTopics.reduce((sum, tp) => sum + (tp.task?.progress ?? 0), 0) /
            selectedTopics.length
        )
      : sharedProgress.value ?? 0
    : explicit?.progress ?? resolved?.progress ?? 0;

  const statusLabel = (st: TaskStatus): string => {
    if (st === 'todo') return t('task.statusTodo');
    if (st === 'in-progress') return t('task.statusInProgress');
    if (st === 'blocked') return t('task.statusBlocked');
    return t('task.statusDone');
  };

  const quickEnableTask = () => {
    const today = getTodayIsoDate();
    applyTaskPatch({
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
        style={{
          background: isMulti ? 'var(--wb-accent-soft)' : 'var(--wb-well)',
          borderColor: isMulti ? 'var(--wb-accent-border)' : 'var(--wb-border)'
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div
              className="text-[11.5px]"
              style={{ color: isMulti ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
            >
              {isMulti
                ? t('task.multiSelected', { count: selectedTopics.length })
                : t('styleTab.selectedTopic')}
            </div>
            <div className="text-[14px] font-semibold truncate">
              {isMulti ? t('task.multiEditHint') : topic.title}
            </div>
          </div>
          {anyExplicitTask && (
            <button
              type="button"
              onClick={() => {
                applyTaskPatch(null);
                showToast(t('toasts.taskCleared'));
              }}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
              style={{ color: 'var(--wb-danger)' }}
              title={isMulti ? t('task.clearAllTasks') : t('task.clearTask')}
            >
              <Trash2 size={14} />
            </button>
          )}
        </div>

        {/* Roll-up Summary Banner for single parent topic */}
        {!isMulti && resolved?.isRolledUp && (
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
          {!isMulti && resolved?.isOverdue && (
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
            summary={effectiveStatus ? statusLabel(effectiveStatus) : t('task.mixedValue')}
          >
            <div className="grid grid-cols-2 gap-1.5">
              {STATUS_OPTIONS.map((opt) => {
                const active = effectiveStatus === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => applyTaskPatch({ status: opt.id })}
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
            summary={isMulti && sharedProgress.mixed ? t('task.mixedValue') : `${effectiveProgress}%`}
            headerExtra={
              <span className="font-mono text-[12px] font-semibold" style={{ color: 'var(--wb-accent)' }}>
                {isMulti && sharedProgress.mixed ? `~${effectiveProgress}%` : `${effectiveProgress}%`}
              </span>
            }
          >
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={effectiveProgress}
              onChange={(e) => applyTaskPatch({ progress: Number(e.target.value) })}
              className="w-full accent-[var(--wb-accent)] cursor-pointer"
            />
            <div className="grid grid-cols-5 gap-1 mt-1.5">
              {[0, 25, 50, 75, 100].map((pct) => {
                const isSelectedPct = !(isMulti && sharedProgress.mixed) && effectiveProgress === pct;
                return (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => applyTaskPatch({ progress: pct })}
                    className="wb-btn h-6 rounded-chip border text-[11px] font-mono cursor-pointer"
                    style={{
                      borderColor: isSelectedPct ? 'var(--wb-accent)' : 'var(--wb-border)',
                      color: isSelectedPct ? 'var(--wb-accent)' : 'var(--wb-text-muted)'
                    }}
                  >
                    {pct}%
                  </button>
                );
              })}
            </div>
          </CollapsibleSection>

          {/* Dates */}
          <CollapsibleSection
            sectionId="task.schedule"
            title={t('task.scheduleSection')}
            defaultCollapsed={false}
            summary={
              isMulti && (sharedStartDate.mixed || sharedDueDate.mixed)
                ? t('task.mixedValue')
                : sharedDueDate.value || sharedStartDate.value
                  ? `${sharedStartDate.value || '—'} → ${sharedDueDate.value || '—'}`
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
                  value={sharedStartDate.mixed ? '' : sharedStartDate.value || ''}
                  onChange={(e) => applyTaskPatch({ startDate: e.target.value || undefined })}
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
                  value={sharedDueDate.mixed ? '' : sharedDueDate.value || ''}
                  onChange={(e) => applyTaskPatch({ dueDate: e.target.value || undefined })}
                  className="wb-input w-full h-8 px-2 text-[12px] font-mono"
                />
              </div>
            </div>

            {/* Milestone Toggle */}
            <div
              className="mt-2.5 pt-2.5 border-t flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--wb-border)' }}
            >
              <span className="text-[12px] font-medium flex items-center gap-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
                <span style={{ color: 'var(--wb-accent)' }}>◆</span>
                <span>{t('task.milestoneToggle')}</span>
              </span>
              <SwitchControl
                size="sm"
                checked={!sharedMilestone.mixed && Boolean(sharedMilestone.value)}
                onChange={(checked) => {
                  if (checked) {
                    const fallbackDate = !isMulti
                      ? explicit?.dueDate || explicit?.startDate || getTodayIsoDate()
                      : undefined;
                    applyTaskPatch({
                      isMilestone: true,
                      ...(!isMulti && !explicit?.dueDate && fallbackDate
                        ? { startDate: fallbackDate, dueDate: fallbackDate }
                        : {})
                    });
                  } else {
                    applyTaskPatch({ isMilestone: undefined });
                  }
                }}
                ariaLabel={t('task.milestoneToggle')}
              />
            </div>
          </CollapsibleSection>

          {/* Predecessor Dependencies */}
          {!isMulti && (
            <CollapsibleSection
              sectionId="task.dependencies"
              title={t('task.dependenciesSection')}
              defaultCollapsed={currentDependsOn.length === 0}
              summary={currentDependsOn.length > 0 ? String(currentDependsOn.length) : undefined}
              bodyClassName="pt-2 space-y-2"
            >
              {currentDependsOn.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {currentDependsOn.map((predId) => {
                    const predTopic = topicById.get(predId);
                    const isViolated = violatedEdgeKeys.has(dependencyEdgeKey(predId, topic.id));
                    return (
                      <span
                        key={predId}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-chip border text-[11.5px] max-w-full"
                        style={{
                          borderColor: isViolated ? 'rgba(239,68,68,0.45)' : 'var(--wb-border)',
                          background: isViolated ? 'rgba(239,68,68,0.1)' : 'var(--wb-well)',
                          color: isViolated ? '#ef4444' : 'var(--wb-text)'
                        }}
                      >
                        <Link2 size={11} className="shrink-0 opacity-75" />
                        <span className="truncate max-w-[140px]">
                          {predTopic?.title || predId}
                        </span>
                        {isViolated && (
                          <span className="text-[10px] font-semibold shrink-0">
                            ({t('task.dependencyConflictBadge')})
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const nextDeps = currentDependsOn.filter((id) => id !== predId);
                            setTopicTask(topic.id, {
                              dependsOn: nextDeps.length > 0 ? nextDeps : undefined
                            });
                          }}
                          className="opacity-65 hover:opacity-100 cursor-pointer shrink-0"
                          title={t('task.removeDependency')}
                          aria-label={t('task.removeDependency')}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}

              {candidatePredecessors.length > 0 ? (
                <select
                  value=""
                  onChange={(e) => {
                    const predId = e.target.value;
                    if (!predId) return;
                    if (wouldCreateDependencyCycle(sheet.rootTopic, topic.id, predId)) return;
                    setTopicTask(topic.id, {
                      dependsOn: [...currentDependsOn, predId]
                    });
                  }}
                  className="wb-input w-full h-8 px-2 text-[12px]"
                  aria-label={t('task.addDependencyPlaceholder')}
                >
                  <option value="">{t('task.addDependencyPlaceholder')}</option>
                  {candidatePredecessors.map((cand) => {
                    const cInfo = rollupMap.get(cand.id);
                    const dateSuffix = cInfo?.dueDate ? ` (${cInfo.dueDate})` : '';
                    return (
                      <option key={cand.id} value={cand.id}>
                        {cand.title}
                        {dateSuffix}
                      </option>
                    );
                  })}
                </select>
              ) : (
                <p className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('task.dependenciesEmpty')}
                </p>
              )}
            </CollapsibleSection>
          )}

          {/* Assignee, Priority & Effort */}
          <CollapsibleSection
            sectionId="task.assignment"
            title={t('task.assignmentSection')}
            defaultCollapsed={true}
            summary={
              [
                sharedAssignee.mixed ? t('task.mixedValue') : sharedAssignee.value,
                sharedPriority.mixed
                  ? t('task.mixedValue')
                  : sharedPriority.value
                    ? `P${sharedPriority.value}`
                    : null
              ]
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
                value={sharedAssignee.mixed ? '' : sharedAssignee.value || ''}
                onChange={(e) => applyTaskPatch({ assignee: e.target.value || undefined })}
                placeholder={sharedAssignee.mixed ? t('task.mixedValue') : t('task.assigneePlaceholder')}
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
                    const active = !sharedPriority.mixed && sharedPriority.value === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applyTaskPatch({ priority: active ? undefined : p.id })}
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
                  value={sharedEffort.mixed ? '' : sharedEffort.value ?? ''}
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    applyTaskPatch({
                      effortHours: val !== undefined && Number.isFinite(val) ? Math.max(0, val) : undefined
                    });
                  }}
                  placeholder={sharedEffort.mixed ? t('task.mixedValue') : 'h'}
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
