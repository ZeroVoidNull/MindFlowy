import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Download,
  ExternalLink,
  Flame,
  Sparkles
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { exportSheetToICS } from '../../core/io/icsExporter';
import { sanitizeExportFileName } from '../../core/io/scopedExport';
import {
  computeTaskDependencies,
  computeTaskRollupMap,
  dependencyEdgeKey,
  diffIsoDays,
  getTodayIsoDate,
  shiftIsoDate
} from '../../core/model/taskRollup';
import type { ResolvedTaskInfo, TaskStatus, Topic } from '../../core/model/types';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { getPlatformAdapter } from '../../platform';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

type GanttZoom = 'day' | 'week' | 'month';

const ROW_HEIGHT = 38;

const DAY_WIDTH_MAP: Record<GanttZoom, number> = {
  day: 34,
  week: 16,
  month: 7
};

interface FlatRow {
  topic: Topic;
  depth: number;
  hasChildren: boolean;
  taskInfo?: ResolvedTaskInfo;
}

interface BarDragState {
  topicId: string;
  mode: 'move' | 'resize-start' | 'resize-end';
  startClientX: number;
  origStart: string;
  origDue: string;
  deltaDays: number;
}

interface RowBarGeom {
  rowIdx: number;
  isMilestone: boolean;
  dispStart?: string;
  dispDue?: string;
  hasDates: boolean;
  barLeft: number;
  barW: number;
  milestoneCx: number;
  leftEdgeX: number;
  rightEdgeX: number;
  centerY: number;
}

function statusColor(status: TaskStatus, isOverdue: boolean): string {
  if (status === 'done') return '#10b981';
  if (status === 'blocked' || isOverdue) return '#ef4444';
  if (status === 'in-progress') return '#3b82f6';
  return '#64748b';
}

function buildDependencyPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number
): string {
  const dirY = y2 >= y1 ? 1 : -1;
  if (x2 >= x1 + 14) {
    const midX = Math.round(x1 + (x2 - x1) / 2);
    const r = Math.min(6, Math.abs(y2 - y1) / 2, Math.abs(midX - x1), Math.abs(x2 - midX));
    if (r < 1 || y1 === y2) {
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }
    return [
      `M ${x1} ${y1}`,
      `L ${midX - r} ${y1}`,
      `Q ${midX} ${y1} ${midX} ${y1 + dirY * r}`,
      `L ${midX} ${y2 - dirY * r}`,
      `Q ${midX} ${y2} ${midX + r} ${y2}`,
      `L ${x2} ${y2}`
    ].join(' ');
  }

  // S-elbow path when successor starts before or tightly after predecessor ends
  const stepOutX = x1 + 10;
  const entryX = Math.max(4, x2 - 12);
  const midY = y1 === y2 ? y1 - 15 : Math.round(y1 + dirY * (ROW_HEIGHT / 2));
  return [
    `M ${x1} ${y1}`,
    `L ${stepOutX} ${y1}`,
    `L ${stepOutX} ${midY}`,
    `L ${entryX} ${midY}`,
    `L ${entryX} ${y2}`,
    `L ${x2} ${y2}`
  ].join(' ');
}

export const GanttView: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const selectTopic = useWorkbookStore((s) => s.selectTopic);
  const toggleFold = useWorkbookStore((s) => s.toggleFold);
  const setTopicTask = useWorkbookStore((s) => s.setTopicTask);

  const setViewMode = useUIStore((s) => s.setViewMode);
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const [zoom, setZoom] = useState<GanttZoom>('day');
  const [showCriticalPath, setShowCriticalPath] = useState(false);
  const [dragState, setDragState] = useState<BarDragState | null>(null);
  const timelineScrollRef = useRef<HTMLDivElement | null>(null);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const rollupMap = useMemo(
    () => computeTaskRollupMap(sheet.rootTopic, todayIso),
    [sheet.rootTopic, todayIso]
  );

  const depGraph = useMemo(
    () => computeTaskDependencies(sheet.rootTopic, rollupMap),
    [sheet.rootTopic, rollupMap]
  );

  const rows = useMemo<FlatRow[]>(() => {
    const out: FlatRow[] = [];
    const walk = (topic: Topic, depth: number) => {
      const children = topic.children?.attached || [];
      out.push({
        topic,
        depth,
        hasChildren: children.length > 0,
        taskInfo: rollupMap.get(topic.id)
      });
      if (!topic.folded) {
        for (const c of children) walk(c, depth + 1);
      }
    };
    walk(sheet.rootTopic, 0);
    return out;
  }, [sheet.rootTopic, rollupMap]);

  // Compute timeline window spanning all scheduled tasks + milestones + buffer around today
  const { rangeStart, totalDays } = useMemo(() => {
    let minIso = shiftIsoDate(todayIso, -5);
    let maxIso = shiftIsoDate(todayIso, 28);
    for (const r of rows) {
      const s = r.taskInfo?.startDate || r.taskInfo?.dueDate;
      const e = r.taskInfo?.dueDate || r.taskInfo?.startDate;
      if (s && s < minIso) minIso = shiftIsoDate(s, -3);
      if (e && e > maxIso) maxIso = shiftIsoDate(e, 7);
    }
    const span = Math.max(30, Math.min(365, diffIsoDays(minIso, maxIso) + 1));
    return { rangeStart: minIso, totalDays: span };
  }, [rows, todayIso]);

  const dayWidth = DAY_WIDTH_MAP[zoom];
  const timelineWidth = totalDays * dayWidth;
  const todayOffsetPx = diffIsoDays(rangeStart, todayIso) * dayWidth;

  const days = useMemo(() => {
    const arr: Array<{ iso: string; dayNum: number; isWeekend: boolean; isMonthStart: boolean; monthLabel: string }> = [];
    for (let i = 0; i < totalDays; i++) {
      const iso = shiftIsoDate(rangeStart, i);
      const [y, m, d] = iso.split('-').map(Number);
      const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
      arr.push({
        iso,
        dayNum: d,
        isWeekend: dow === 0 || dow === 6,
        isMonthStart: d === 1 || i === 0,
        monthLabel: `${y}-${String(m).padStart(2, '0')}`
      });
    }
    return arr;
  }, [rangeStart, totalDays]);

  const scheduledCount = useMemo(
    () => rows.filter((r) => Boolean(r.taskInfo?.startDate || r.taskInfo?.dueDate)).length,
    [rows]
  );

  // Precompute bar/milestone geometry for both row rendering and SVG dependency overlay
  const rowGeoms = useMemo(() => {
    const map = new Map<string, RowBarGeom>();
    rows.forEach((r, rowIdx) => {
      const ti = r.taskInfo;
      const isMilestone = Boolean(ti?.isMilestone && !ti?.isRolledUp);
      const isDragging = dragState?.topicId === r.topic.id;

      let dispStart = ti?.startDate;
      let dispDue = ti?.dueDate;
      if (isMilestone && !dispStart && dispDue) dispStart = dispDue;
      if (isMilestone && !dispDue && dispStart) dispDue = dispStart;

      if (isDragging && dragState && dispStart && dispDue) {
        if (dragState.mode === 'move') {
          dispStart = shiftIsoDate(dragState.origStart, dragState.deltaDays);
          dispDue = shiftIsoDate(dragState.origDue, dragState.deltaDays);
        } else if (dragState.mode === 'resize-start') {
          const c = shiftIsoDate(dragState.origStart, dragState.deltaDays);
          dispStart = c <= dragState.origDue ? c : dragState.origDue;
        } else {
          const c = shiftIsoDate(dragState.origDue, dragState.deltaDays);
          dispDue = c >= dragState.origStart ? c : dragState.origStart;
        }
      }

      const hasDates = Boolean(dispStart && dispDue);
      const startIdx = hasDates ? diffIsoDays(rangeStart, dispStart!) : 0;
      const durDays = hasDates ? Math.max(1, diffIsoDays(dispStart!, dispDue!) + 1) : 1;
      const barLeft = startIdx * dayWidth + 2;
      const barW = Math.max(16, durDays * dayWidth - 4);
      const milestoneDate = dispDue || dispStart;
      const milestoneIdx = milestoneDate ? diffIsoDays(rangeStart, milestoneDate) : 0;
      const milestoneCx = milestoneIdx * dayWidth + dayWidth / 2;

      const leftEdgeX = isMilestone ? milestoneCx - 9 : barLeft;
      const rightEdgeX = isMilestone ? milestoneCx + 9 : barLeft + barW;
      const centerY = rowIdx * ROW_HEIGHT + ROW_HEIGHT / 2;

      map.set(r.topic.id, {
        rowIdx,
        isMilestone,
        dispStart,
        dispDue,
        hasDates,
        barLeft,
        barW,
        milestoneCx,
        leftEdgeX,
        rightEdgeX,
        centerY
      });
    });
    return map;
  }, [rows, dragState, rangeStart, dayWidth]);

  const autoScheduleLeafTopics = () => {
    let cursor = todayIso;
    let count = 0;
    for (const r of rows) {
      if (r.depth === 0 || r.hasChildren) continue;
      if (!r.topic.task?.startDate || !r.topic.task?.dueDate) {
        const due = shiftIsoDate(cursor, 2);
        setTopicTask(r.topic.id, {
          status: r.topic.task?.status || 'todo',
          progress: r.topic.task?.progress ?? 0,
          startDate: cursor,
          dueDate: due
        });
        cursor = shiftIsoDate(cursor, 2);
        count += 1;
      }
    }
    if (count > 0) {
      showToast(t('toasts.ganttAutoScheduled', { count }));
    }
  };

  const handleExportICS = async () => {
    const icsContent = exportSheetToICS(sheet, { calendarName: sheet.title });
    if (!icsContent.includes('BEGIN:VEVENT')) {
      showToast(t('toasts.icsNoTasks'));
      return;
    }
    const baseName = sanitizeExportFileName(sheet.title, 'schedule');
    try {
      const ok = await getPlatformAdapter().exportOtherFile(baseName, icsContent, {
        ext: '.ics',
        mimeType: 'text/calendar;charset=utf-8',
        filterName: 'iCalendar (.ics)'
      });
      if (ok) {
        showToast(t('toasts.icsExported', { name: `${baseName}.ics` }));
      }
    } catch (err) {
      showToast(
        t('toasts.exportFailed', {
          err: err instanceof Error ? err.message : String(err)
        })
      );
    }
  };

  const scrollToToday = () => {
    if (!timelineScrollRef.current) return;
    timelineScrollRef.current.scrollTo({
      left: Math.max(0, todayOffsetPx - 140),
      behavior: 'smooth'
    });
  };

  const startBarDrag = (
    e: React.PointerEvent,
    topicId: string,
    mode: BarDragState['mode'],
    origStart: string,
    origDue: string
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const init: BarDragState = {
      topicId,
      mode,
      startClientX: e.clientX,
      origStart,
      origDue,
      deltaDays: 0
    };
    setDragState(init);

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - init.startClientX;
      const deltaDays = Math.round(dx / dayWidth);
      setDragState((prev) => (prev ? { ...prev, deltaDays } : null));
    };

    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      const dx = ev.clientX - init.startClientX;
      const deltaDays = Math.round(dx / dayWidth);
      setDragState(null);
      if (deltaDays === 0) return;

      let nextStart = origStart;
      let nextDue = origDue;
      if (mode === 'move') {
        nextStart = shiftIsoDate(origStart, deltaDays);
        nextDue = shiftIsoDate(origDue, deltaDays);
      } else if (mode === 'resize-start') {
        const candidate = shiftIsoDate(origStart, deltaDays);
        nextStart = candidate <= origDue ? candidate : origDue;
      } else {
        const candidate = shiftIsoDate(origDue, deltaDays);
        nextDue = candidate >= origStart ? candidate : origStart;
      }
      setTopicTask(topicId, { startDate: nextStart, dueDate: nextDue });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const insets = computeLayoutInsets(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      inspectorOpen: false,
      inspectorWidth: 0,
      aiPanelOpen,
      aiPanelWidth
    },
    windowWidth
  );

  const hasCriticalHighlight = showCriticalPath && depGraph.criticalTopicIds.size > 0;
  const totalTimelineHeight = Math.max(ROW_HEIGHT, rows.length * ROW_HEIGHT);

  return (
    <section
      id="gantt-view"
      className="absolute inset-0 pb-4 flex flex-col overflow-hidden transition-[padding] duration-200"
      style={{
        backgroundColor: 'var(--wb-canvas)',
        paddingTop: 'calc(60px + var(--wb-doc-tabs-offset, 0px))',
        paddingLeft: `${Math.max(12, insets.outlinePaddingLeft - 8)}px`,
        paddingRight: `${Math.max(12, insets.outlinePaddingRight - 8)}px`
      }}
    >
      <div className="flex-1 wb-glass-strong rounded-panel flex flex-col overflow-hidden">
        {/* Gantt Header Toolbar */}
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-3 flex-wrap shrink-0"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Calendar size={16} style={{ color: 'var(--wb-accent)' }} />
            <h2 className="text-[14.5px] font-semibold">{sheet.title} · {t('gantt.title')}</h2>
            <span
              className="text-[11.5px] px-2 py-0.5 rounded-chip font-mono"
              style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-secondary)' }}
            >
              {t('gantt.scheduledBadge', { scheduled: scheduledCount, total: rows.length })}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setShowCriticalPath((prev) => !prev)}
              aria-pressed={showCriticalPath}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 border transition-colors"
              style={{
                borderColor: showCriticalPath ? '#f59e0b' : 'var(--wb-border)',
                background: showCriticalPath ? 'rgba(245, 158, 11, 0.14)' : undefined,
                color: showCriticalPath ? '#d97706' : 'var(--wb-text-secondary)'
              }}
            >
              <Flame size={13} />
              <span>
                {showCriticalPath && depGraph.criticalTopicIds.size > 0
                  ? t('gantt.criticalPathCount', { count: depGraph.criticalTopicIds.size })
                  : t('gantt.criticalPath')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportICS()}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
            >
              <Download size={13} />
              <span>{t('gantt.exportIcs')}</span>
            </button>

            <button
              type="button"
              onClick={autoScheduleLeafTopics}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
              style={{ color: 'var(--wb-accent)' }}
            >
              <Sparkles size={13} />
              <span>{t('gantt.autoSchedule')}</span>
            </button>

            <button
              type="button"
              onClick={scrollToToday}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
            >
              <Crosshair size={13} />
              <span>{t('gantt.today')}</span>
            </button>

            <div
              className="flex items-center p-0.5 rounded-ctl border text-[11.5px]"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              {(['day', 'week', 'month'] as GanttZoom[]).map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoom(z)}
                  className="px-2.5 py-0.5 rounded-chip font-medium cursor-pointer"
                  style={{
                    background: zoom === z ? 'var(--wb-accent-soft)' : 'transparent',
                    color: zoom === z ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {z === 'day'
                    ? t('gantt.zoomDay')
                    : z === 'week'
                      ? t('gantt.zoomWeek')
                      : t('gantt.zoomMonth')}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Split Tree + Timeline Body */}
        <div className="flex-1 flex overflow-hidden">
          {/* Left Hierarchy Table */}
          <div
            className="w-[330px] sm:w-[370px] shrink-0 border-r flex flex-col overflow-hidden"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-surface)' }}
          >
            <div
              className="h-[46px] px-3 border-b flex items-center justify-between text-[11.5px] font-semibold shrink-0"
              style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-muted)' }}
            >
              <span>{t('gantt.colTopic')}</span>
              <span className="pr-2">{t('gantt.colProgress')}</span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y" style={{ borderColor: 'var(--wb-border)' }}>
              {rows.map((r) => {
                const isSelected = selectedTopicIds.includes(r.topic.id);
                const ti = r.taskInfo;
                const isCritical = showCriticalPath && depGraph.criticalTopicIds.has(r.topic.id);
                return (
                  <div
                    key={r.topic.id}
                    onClick={() => selectTopic(r.topic.id)}
                    className="h-[38px] px-2.5 flex items-center justify-between gap-2 text-[12.5px] cursor-pointer transition-colors"
                    style={{
                      background: isSelected
                        ? 'var(--wb-accent-soft)'
                        : isCritical
                          ? 'rgba(245, 158, 11, 0.08)'
                          : 'transparent',
                      borderColor: 'var(--wb-border)'
                    }}
                  >
                    <div
                      className="flex items-center gap-1 min-w-0 flex-1"
                      style={{ paddingLeft: `${r.depth * 14}px` }}
                    >
                      {r.hasChildren ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFold(r.topic.id);
                          }}
                          className="w-4 h-4 flex items-center justify-center shrink-0 opacity-65 hover:opacity-100"
                        >
                          {r.topic.folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                        </button>
                      ) : (
                        <span className="w-4 shrink-0" />
                      )}
                      {ti?.isMilestone && !ti.isRolledUp ? (
                        <span
                          className="text-[11px] leading-none shrink-0"
                          style={{ color: isCritical ? '#f59e0b' : statusColor(ti.status, ti.isOverdue) }}
                          title={t('gantt.milestoneBadge')}
                        >
                          ◆
                        </span>
                      ) : ti ? (
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ background: isCritical ? '#f59e0b' : statusColor(ti.status, ti.isOverdue) }}
                        />
                      ) : null}
                      <span
                        className={`truncate ${r.depth === 0 ? 'font-bold' : r.hasChildren ? 'font-semibold' : ''}`}
                        title={r.topic.title}
                      >
                        {r.topic.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {ti ? (
                        <>
                          {ti.assignee && (
                            <span
                              className="text-[10.5px] px-1.5 py-0.5 rounded-chip truncate max-w-[58px]"
                              style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-secondary)' }}
                            >
                              {ti.assignee}
                            </span>
                          )}
                          <span className="font-mono text-[11px] w-8 text-right font-semibold">
                            {ti.progress}%
                          </span>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTopicTask(r.topic.id, {
                              status: 'todo',
                              progress: 0,
                              startDate: todayIso,
                              dueDate: shiftIsoDate(todayIso, 3)
                            });
                          }}
                          className="wb-btn px-1.5 py-0.5 rounded-chip border text-[10.5px]"
                          style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-muted)' }}
                        >
                          + {t('gantt.addSchedule')}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          selectTopic(r.topic.id);
                          setViewMode('mindmap');
                          setInspectorTab('task');
                          requestFocusNode(r.topic.id);
                        }}
                        className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center opacity-55 hover:opacity-100"
                        title={t('gantt.locateInMap')}
                      >
                        <ExternalLink size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Scrollable Timeline Canvas */}
          <div ref={timelineScrollRef} className="flex-1 overflow-auto relative">
            <div style={{ width: `${timelineWidth}px`, minWidth: '100%' }}>
              {/* Timeline Date Header */}
              <div
                className="h-[46px] sticky top-0 z-20 border-b flex select-none"
                style={{
                  borderColor: 'var(--wb-border)',
                  background: 'var(--wb-surface)'
                }}
              >
                {days.map((d) => (
                  <div
                    key={d.iso}
                    className="h-full border-r flex flex-col justify-end pb-1 text-center shrink-0 relative"
                    style={{
                      width: `${dayWidth}px`,
                      borderColor: 'var(--wb-border)',
                      background:
                        d.iso === todayIso
                          ? 'var(--wb-accent-soft)'
                          : d.isWeekend
                            ? 'var(--wb-well)'
                            : 'transparent'
                    }}
                  >
                    {d.isMonthStart && (
                      <span
                        className="absolute top-1 left-1 text-[10px] font-semibold whitespace-nowrap"
                        style={{ color: 'var(--wb-accent)' }}
                      >
                        {d.monthLabel}
                      </span>
                    )}
                    {(zoom === 'day' || (zoom === 'week' && d.dayNum % 2 === 1) || d.dayNum === 1 || d.dayNum === 15) && (
                      <span
                        className="text-[10.5px] font-mono"
                        style={{
                          color: d.iso === todayIso ? 'var(--wb-accent)' : 'var(--wb-text-muted)',
                          fontWeight: d.iso === todayIso ? 700 : 400
                        }}
                      >
                        {d.dayNum}
                      </span>
                    )}
                  </div>
                ))}
              </div>

              {/* Timeline Rows + Vertical Today Line + SVG Dependency Connectors */}
              <div className="relative">
                {/* Today Vertical Line */}
                {todayOffsetPx >= 0 && todayOffsetPx <= timelineWidth && (
                  <div
                    className="pointer-events-none absolute top-0 bottom-0 w-[1.5px] z-10"
                    style={{
                      left: `${todayOffsetPx + dayWidth / 2}px`,
                      background: '#ef4444'
                    }}
                  />
                )}

                {/* SVG Dependency Connector Overlay */}
                {depGraph.edges.length > 0 && (
                  <svg
                    width={timelineWidth}
                    height={totalTimelineHeight}
                    className="pointer-events-none absolute top-0 left-0 z-[15] overflow-visible"
                  >
                    <defs>
                      <marker
                        id="mf-gantt-arrow-normal"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto"
                      >
                        <path d="M 0 0.5 L 6.5 3.5 L 0 6.5 z" fill="var(--wb-accent)" fillOpacity="0.8" />
                      </marker>
                      <marker
                        id="mf-gantt-arrow-violated"
                        markerWidth="7"
                        markerHeight="7"
                        refX="6"
                        refY="3.5"
                        orient="auto"
                      >
                        <path d="M 0 0.5 L 6.5 3.5 L 0 6.5 z" fill="#ef4444" />
                      </marker>
                      <marker
                        id="mf-gantt-arrow-critical"
                        markerWidth="8"
                        markerHeight="8"
                        refX="6.5"
                        refY="4"
                        orient="auto"
                      >
                        <path d="M 0 0.5 L 7 4 L 0 7.5 z" fill="#f59e0b" />
                      </marker>
                    </defs>

                    {depGraph.edges.map((edge) => {
                      const fromGeom = rowGeoms.get(edge.fromId);
                      const toGeom = rowGeoms.get(edge.toId);
                      if (!fromGeom?.hasDates || !toGeom?.hasDates) return null;

                      const key = dependencyEdgeKey(edge.fromId, edge.toId);
                      const isCritical = showCriticalPath && depGraph.criticalEdgeKeys.has(key);
                      const d = buildDependencyPath(
                        fromGeom.rightEdgeX,
                        fromGeom.centerY,
                        toGeom.leftEdgeX,
                        toGeom.centerY
                      );

                      const stroke = edge.violated
                        ? '#ef4444'
                        : isCritical
                          ? '#f59e0b'
                          : 'var(--wb-accent)';
                      const strokeOpacity = edge.violated || isCritical ? 0.95 : hasCriticalHighlight ? 0.25 : 0.68;
                      const strokeWidth = isCritical ? 2.4 : edge.violated ? 1.85 : 1.5;
                      const markerEnd = edge.violated
                        ? 'url(#mf-gantt-arrow-violated)'
                        : isCritical
                          ? 'url(#mf-gantt-arrow-critical)'
                          : 'url(#mf-gantt-arrow-normal)';

                      return (
                        <path
                          key={key}
                          d={d}
                          fill="none"
                          stroke={stroke}
                          strokeOpacity={strokeOpacity}
                          strokeWidth={strokeWidth}
                          strokeDasharray={edge.violated ? '5 3' : undefined}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          markerEnd={markerEnd}
                          style={
                            isCritical
                              ? { filter: 'drop-shadow(0 0 3px rgba(245, 158, 11, 0.7))' }
                              : undefined
                          }
                        >
                          {edge.violated && <title>{t('gantt.dependencyViolated')}</title>}
                        </path>
                      );
                    })}
                  </svg>
                )}

                {rows.map((r) => {
                  const ti = r.taskInfo;
                  const geom = rowGeoms.get(r.topic.id);
                  const hasDates = Boolean(geom?.hasDates && ti);
                  const col = ti ? statusColor(ti.status, ti.isOverdue) : '#3b82f6';
                  const isSummary = Boolean(ti?.isRolledUp);
                  const isCritical = showCriticalPath && depGraph.criticalTopicIds.has(r.topic.id);
                  const dimmed = hasCriticalHighlight && !isCritical;

                  return (
                    <div
                      key={r.topic.id}
                      className="h-[38px] border-b relative flex items-center"
                      style={{ borderColor: 'var(--wb-border)' }}
                    >
                      {hasDates && ti && geom && geom.isMilestone ? (
                        <div
                          onPointerDown={(e) => {
                            const mDate = ti.dueDate || ti.startDate;
                            if (mDate) {
                              startBarDrag(e, r.topic.id, 'move', mDate, mDate);
                            }
                          }}
                          className="absolute flex items-center gap-1.5 select-none cursor-grab active:cursor-grabbing z-10"
                          style={{
                            left: `${geom.milestoneCx - 8}px`,
                            opacity: dimmed ? 0.45 : 1
                          }}
                          title={`◆ ${r.topic.title}: ${geom.dispDue || geom.dispStart} (${t('gantt.milestoneBadge')})`}
                        >
                          <div
                            className="w-4 h-4 rotate-45 rounded-[2px] shrink-0 transition-shadow"
                            style={{
                              background: isCritical ? '#f59e0b' : col,
                              border: `1.5px solid ${isCritical ? '#fef3c7' : '#ffffff'}`,
                              boxShadow: isCritical
                                ? '0 0 0 2px rgba(245, 158, 11, 0.85), 0 0 12px rgba(245, 158, 11, 0.55)'
                                : '0 1px 3px rgba(0,0,0,0.22)'
                            }}
                          />
                          <span
                            className="text-[11px] font-semibold whitespace-nowrap pl-0.5"
                            style={{ color: isCritical ? '#d97706' : 'var(--wb-text-secondary)' }}
                          >
                            ◆ {r.topic.title}
                          </span>
                        </div>
                      ) : hasDates && ti && geom ? (
                        <div
                          onPointerDown={(e) => {
                            if (!isSummary && ti.startDate && ti.dueDate) {
                              startBarDrag(e, r.topic.id, 'move', ti.startDate, ti.dueDate);
                            }
                          }}
                          className={`absolute rounded-ctl overflow-hidden select-none flex items-center transition-opacity ${
                            isSummary ? 'h-[16px] opacity-85' : 'h-[24px] cursor-grab active:cursor-grabbing shadow-sm'
                          }`}
                          style={{
                            left: `${geom.barLeft}px`,
                            width: `${geom.barW}px`,
                            background: isSummary ? `${col}30` : `${col}26`,
                            border: `1.5px solid ${isCritical ? '#f59e0b' : col}`,
                            boxShadow: isCritical
                              ? '0 0 0 2px rgba(245, 158, 11, 0.75), 0 0 12px rgba(245, 158, 11, 0.45)'
                              : undefined,
                            opacity: dimmed ? 0.5 : isSummary ? 0.85 : 1
                          }}
                          title={`${r.topic.title}: ${geom.dispStart} → ${geom.dispDue} (${ti.progress}%)`}
                        >
                          {/* Inner progress fill */}
                          <div
                            className="absolute inset-y-0 left-0 pointer-events-none"
                            style={{
                              width: `${ti.progress}%`,
                              background: col,
                              opacity: isSummary ? 0.7 : 0.85
                            }}
                          />
                          {!isSummary && geom.barW >= 46 && (
                            <span className="relative z-10 px-2 text-[11px] font-semibold truncate text-white drop-shadow-sm">
                              {r.topic.title}
                            </span>
                          )}

                          {/* Left & Right Resize Handles for explicit tasks */}
                          {!isSummary && ti.startDate && ti.dueDate && (
                            <>
                              <div
                                onPointerDown={(e) =>
                                  startBarDrag(e, r.topic.id, 'resize-start', ti.startDate!, ti.dueDate!)
                                }
                                className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize z-20"
                              />
                              <div
                                onPointerDown={(e) =>
                                  startBarDrag(e, r.topic.id, 'resize-end', ti.startDate!, ti.dueDate!)
                                }
                                className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize z-20"
                              />
                            </>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
