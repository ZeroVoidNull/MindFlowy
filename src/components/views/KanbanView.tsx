import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Circle,
  ExternalLink,
  Kanban,
  Plus,
  User
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  KANBAN_UNASSIGNED_COL,
  KANBAN_UNSET_PRIORITY_COL,
  KANBAN_UNTAGGED_COL,
  buildKanbanColumns,
  collectKanbanCards,
  computeKanbanDropMutation,
  type KanbanGroupBy
} from '../../core/model/kanbanGrouping';
import { computeTaskRollupMap } from '../../core/model/taskRollup';
import { findTopicWithParent } from '../../core/model/treeUtils';
import type { TaskStatus } from '../../core/model/types';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

interface DraggingCardState {
  topicId: string;
  sourceColId: string;
}

export const KanbanView: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectTopic = useWorkbookStore((s) => s.selectTopic);
  const setTopicTask = useWorkbookStore((s) => s.setTopicTask);
  const setTopicLabels = useWorkbookStore((s) => s.setTopicLabels);
  const addChildTopic = useWorkbookStore((s) => s.addChildTopic);
  const updateTopicTitle = useWorkbookStore((s) => s.updateTopicTitle);

  const setViewMode = useUIStore((s) => s.setViewMode);
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const [groupBy, setGroupBy] = useState<KanbanGroupBy>('status');
  const [draggingCard, setDraggingCard] = useState<DraggingCardState | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [addingInCol, setAddingInCol] = useState<string | null>(null);
  const [newCardTitle, setNewCardTitle] = useState('');

  const sheet = getActiveSheetFromWorkbook(workbook);
  const rollupMap = useMemo(() => computeTaskRollupMap(sheet.rootTopic), [sheet.rootTopic]);

  const cards = useMemo(
    () => collectKanbanCards(sheet.rootTopic, rollupMap),
    [sheet.rootTopic, rollupMap]
  );

  const columns = useMemo(
    () =>
      buildKanbanColumns(cards, groupBy, {
        statusTodo: t('task.statusTodo'),
        statusInProgress: t('task.statusInProgress'),
        statusBlocked: t('task.statusBlocked'),
        statusDone: t('task.statusDone'),
        unassigned: t('kanban.unassigned'),
        untagged: t('kanban.untagged'),
        priorityUnset: t('kanban.priorityUnset')
      }),
    [cards, groupBy, t]
  );

  const handleDropOnColumn = (targetColId: string) => {
    setDragOverCol(null);
    if (!draggingCard) return;
    const { topicId, sourceColId } = draggingCard;
    setDraggingCard(null);
    if (sourceColId === targetColId) return;

    const found = findTopicWithParent(sheet.rootTopic, topicId);
    if (!found) return;

    const mutation = computeKanbanDropMutation(groupBy, found.topic, targetColId, sourceColId);
    if (mutation.kind === 'task') {
      setTopicTask(topicId, mutation.patch);
    } else {
      setTopicLabels(topicId, mutation.nextLabels);
    }
  };

  const handleQuickCreateCard = (colId: string) => {
    const clean = newCardTitle.trim();
    if (!clean) {
      setAddingInCol(null);
      return;
    }
    const primaryBranches = sheet.rootTopic.children?.attached || [];
    const parentId = primaryBranches[0]?.id || sheet.rootTopic.id;

    const newId = addChildTopic(parentId, false);
    if (newId) {
      updateTopicTitle(newId, clean);
      if (groupBy === 'status') {
        setTopicTask(newId, { status: colId as TaskStatus });
      } else if (groupBy === 'assignee') {
        setTopicTask(newId, {
          status: 'todo',
          assignee: colId === KANBAN_UNASSIGNED_COL ? undefined : colId
        });
      } else if (groupBy === 'priority') {
        setTopicTask(newId, {
          status: 'todo',
          priority:
            colId === KANBAN_UNSET_PRIORITY_COL
              ? undefined
              : (Number(colId) as 1 | 2 | 3 | 4)
        });
      } else if (groupBy === 'label') {
        setTopicTask(newId, { status: 'todo' });
        if (colId !== KANBAN_UNTAGGED_COL) {
          setTopicLabels(newId, [colId]);
        }
      }
      showToast(t('toasts.kanbanCardCreated'));
    }
    setNewCardTitle('');
    setAddingInCol(null);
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

  return (
    <section
      id="kanban-view"
      className="absolute inset-0 pb-4 flex flex-col overflow-hidden transition-[padding] duration-200"
      style={{
        backgroundColor: 'var(--wb-canvas)',
        paddingTop: 'calc(60px + var(--wb-doc-tabs-offset, 0px))',
        paddingLeft: `${Math.max(12, insets.outlinePaddingLeft - 8)}px`,
        paddingRight: `${Math.max(12, insets.outlinePaddingRight - 8)}px`
      }}
    >
      <div className="flex-1 wb-glass-strong rounded-panel flex flex-col overflow-hidden">
        {/* Kanban Header */}
        <div
          className="px-4 py-2.5 border-b flex items-center justify-between gap-3 flex-wrap shrink-0"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Kanban size={16} style={{ color: 'var(--wb-accent)' }} />
            <h2 className="text-[14.5px] font-semibold">
              {sheet.title} · {t('kanban.title')}
            </h2>
            <span
              className="text-[11.5px] px-2 py-0.5 rounded-chip font-mono"
              style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-secondary)' }}
            >
              {t('kanban.cardCount', { count: cards.length })}
            </span>
          </div>

          <div
            className="flex items-center p-0.5 rounded-ctl border text-[12px]"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            {(
              [
                { id: 'status', label: t('kanban.groupStatus') },
                { id: 'assignee', label: t('kanban.groupAssignee') },
                { id: 'label', label: t('kanban.groupLabel') },
                { id: 'priority', label: t('kanban.groupPriority') }
              ] as Array<{ id: KanbanGroupBy; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGroupBy(opt.id)}
                className="px-2.5 py-1 rounded-chip font-medium cursor-pointer"
                style={{
                  background: groupBy === opt.id ? 'var(--wb-accent-soft)' : 'transparent',
                  color: groupBy === opt.id ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Columns Scroller */}
        <div className="flex-1 overflow-x-auto overflow-y-hidden p-4 flex gap-3.5 items-stretch">
          {columns.map((col) => {
            const isOver = dragOverCol === col.id;
            return (
              <div
                key={col.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== col.id) setDragOverCol(col.id);
                }}
                onDragLeave={() => {
                  if (dragOverCol === col.id) setDragOverCol(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleDropOnColumn(col.id);
                }}
                className="w-[286px] shrink-0 rounded-card border flex flex-col overflow-hidden transition-colors"
                style={{
                  borderColor: isOver ? col.color : 'var(--wb-border)',
                  background: isOver ? `${col.color}12` : 'var(--wb-well)'
                }}
              >
                {/* Column Header */}
                <div
                  className="px-3 py-2.5 border-b flex items-center justify-between gap-2 shrink-0"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: col.color }} />
                    <span className="text-[13px] font-semibold truncate">{col.title}</span>
                  </div>
                  <span
                    className="text-[11px] font-mono px-1.5 py-0.5 rounded-chip shrink-0"
                    style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                  >
                    {col.cards.length}
                  </span>
                </div>

                {/* Cards List */}
                <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
                  {col.cards.map((card) => {
                    const ti = card.taskInfo;
                    const isDone = ti?.status === 'done' || (ti?.progress ?? 0) >= 100;
                    const isBeingDragged =
                      draggingCard?.topicId === card.topic.id && draggingCard?.sourceColId === col.id;
                    return (
                      <div
                        key={`${col.id}-${card.topic.id}`}
                        draggable
                        onDragStart={() =>
                          setDraggingCard({ topicId: card.topic.id, sourceColId: col.id })
                        }
                        onDragEnd={() => {
                          setDraggingCard(null);
                          setDragOverCol(null);
                        }}
                        className="p-3 rounded-card border space-y-2 cursor-grab active:cursor-grabbing transition-shadow hover:shadow-md"
                        style={{
                          background: 'var(--wb-surface)',
                          borderColor: 'var(--wb-border)',
                          opacity: isBeingDragged ? 0.45 : 1
                        }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() =>
                                setTopicTask(card.topic.id, {
                                  status: isDone ? 'todo' : 'done'
                                })
                              }
                              className="mt-0.5 shrink-0 cursor-pointer"
                              style={{ color: isDone ? '#10b981' : 'var(--wb-text-muted)' }}
                              title={t('kanban.toggleDone')}
                            >
                              {isDone ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                            </button>
                            <div className="min-w-0">
                              <div className="text-[11px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
                                {card.parentTitle}
                              </div>
                              <div
                                className={`text-[13px] font-semibold leading-snug ${
                                  isDone ? 'line-through opacity-60' : ''
                                }`}
                              >
                                {ti?.isMilestone && (
                                  <span className="mr-1" style={{ color: 'var(--wb-accent)' }}>
                                    ◆
                                  </span>
                                )}
                                {card.topic.title}
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              selectTopic(card.topic.id);
                              setViewMode('mindmap');
                              setInspectorTab('task');
                              requestFocusNode(card.topic.id);
                            }}
                            className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center shrink-0 opacity-60 hover:opacity-100"
                            title={t('gantt.locateInMap')}
                          >
                            <ExternalLink size={12} />
                          </button>
                        </div>

                        {/* Labels */}
                        {(card.topic.labels || []).length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {(card.topic.labels || []).map((lb, idx) => (
                              <span
                                key={idx}
                                className="px-1.5 py-0.5 rounded-chip text-[10.5px] font-medium"
                                style={{
                                  background: 'var(--wb-accent-soft)',
                                  color: 'var(--wb-accent)'
                                }}
                              >
                                {lb}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Progress + Meta Footer */}
                        {ti && (
                          <div className="space-y-1.5 pt-1">
                            <div
                              className="h-1.5 w-full rounded-full overflow-hidden"
                              style={{ background: 'var(--wb-surface-muted)' }}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${ti.progress}%`,
                                  background: isDone ? '#10b981' : ti.isOverdue ? '#ef4444' : col.color
                                }}
                              />
                            </div>
                            <div
                              className="flex items-center justify-between gap-1.5 text-[11px] flex-wrap"
                              style={{ color: 'var(--wb-text-muted)' }}
                            >
                              <div className="flex items-center gap-1.5">
                                {ti.priority && (
                                  <span className="font-bold" style={{ color: col.color }}>
                                    P{ti.priority}
                                  </span>
                                )}
                                {ti.dueDate && (
                                  <span
                                    className="flex items-center gap-0.5 font-mono"
                                    style={ti.isOverdue ? { color: '#ef4444', fontWeight: 600 } : undefined}
                                  >
                                    {ti.isOverdue ? <AlertTriangle size={11} /> : <Calendar size={11} />}
                                    <span>{ti.dueDate.slice(5)}</span>
                                  </span>
                                )}
                              </div>
                              {ti.assignee && (
                                <span className="flex items-center gap-0.5 truncate max-w-[90px]">
                                  <User size={11} />
                                  <span className="truncate">{ti.assignee}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add Card Footer */}
                <div className="p-2 border-t shrink-0" style={{ borderColor: 'var(--wb-border)' }}>
                  {addingInCol === col.id ? (
                    <div className="space-y-1.5">
                      <input
                        autoFocus
                        value={newCardTitle}
                        onChange={(e) => setNewCardTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (isImeComposingKeyEvent(e)) return;
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            handleQuickCreateCard(col.id);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            e.stopPropagation();
                            setAddingInCol(null);
                            setNewCardTitle('');
                          }
                        }}
                        placeholder={t('kanban.newCardPlaceholder')}
                        className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAddingInCol(null);
                            setNewCardTitle('');
                          }}
                          className="wb-btn h-7 px-2 rounded-ctl text-[11.5px]"
                        >
                          {t('common.cancel')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickCreateCard(col.id)}
                          className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium"
                        >
                          {t('common.add')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setAddingInCol(col.id);
                        setNewCardTitle('');
                      }}
                      className="wb-btn w-full h-8 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      <Plus size={13} />
                      <span>{t('kanban.addCard')}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
};
