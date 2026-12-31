import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  CornerDownRight,
  ExternalLink,
  GripVertical,
  Plus,
  Redo2,
  Trash2,
  Undo2
} from 'lucide-react';
import { getLocalizedMarkerName, useI18n } from '../../core/i18n';
import { exportToMarkdown } from '../../core/io/markdownIO';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { getMarkerRenderInfo } from '../../core/markers/markerSvg';
import { canMoveTopic } from '../../core/model/treeUtils';
import type { CustomMarkerDef, Topic } from '../../core/model/types';
import {
  computeLayoutInsets,
  getOutlineIndentMetrics
} from '../../core/ui/panelLayout';
import {
  formatShortcutLabel,
  isImeComposingKeyEvent,
  isPrimaryModKey,
  matchesShortcutKey
} from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

interface OutlineRowInputProps {
  topic: Topic;
  depth: number;
  isRoot: boolean;
  embedded: boolean;
  autoFocus: boolean;
  placeholder: string;
  untitledFallback: string;
  inputRefCallback: (id: string, el: HTMLInputElement | null) => void;
  onCommitTitle: (id: string, title: string) => void;
  onKeyDownRow: (e: React.KeyboardEvent<HTMLInputElement>, topic: Topic, currentVal: string) => void;
}

const OutlineRowInput: React.FC<OutlineRowInputProps> = ({
  topic,
  depth,
  isRoot,
  embedded,
  autoFocus,
  placeholder,
  untitledFallback,
  inputRefCallback,
  onCommitTitle,
  onKeyDownRow
}) => {
  const [draft, setDraft] = useState(topic.title);
  const isComposingRef = useRef(false);

  useEffect(() => {
    setDraft(topic.title);
  }, [topic.title]);

  return (
    <input
      ref={(el) => {
        inputRefCallback(topic.id, el);
        if (autoFocus && el) {
          el.focus();
          el.select();
        }
      }}
      size={1}
      value={draft}
      title={draft || untitledFallback}
      onCompositionStart={() => {
        isComposingRef.current = true;
      }}
      onCompositionEnd={() => {
        isComposingRef.current = false;
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        const clean = draft.trim() || untitledFallback;
        if (clean !== topic.title) {
          onCommitTitle(topic.id, clean);
        } else {
          setDraft(topic.title);
        }
      }}
      onKeyDown={(e) => {
        if (isComposingRef.current || isImeComposingKeyEvent(e)) return;
        onKeyDownRow(e, topic, draft);
      }}
      placeholder={placeholder}
      className={`bg-transparent outline-none flex-1 ${
        embedded ? 'min-w-[120px]' : 'min-w-[140px]'
      } ${
        isRoot
          ? embedded
            ? 'text-[15px] font-bold'
            : 'text-lg font-bold'
          : depth === 1
            ? embedded
              ? 'text-[13.5px] font-semibold'
              : 'text-[15px] font-semibold'
            : embedded
              ? 'text-[13px]'
              : 'text-sm'
      }`}
      style={{ color: 'var(--wb-text)' }}
    />
  );
};

interface OutlineViewProps {
  embedded?: boolean;
  paneWidth?: number;
  hasLeftBorder?: boolean;
}

export const OutlineView: React.FC<OutlineViewProps> = ({
  embedded = false,
  paneWidth,
  hasLeftBorder = false
}) => {
  const { locale, t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const canUndo = useWorkbookStore((s) => s.canUndo);
  const canRedo = useWorkbookStore((s) => s.canRedo);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);
  const updateTopicTitle = useWorkbookStore((s) => s.updateTopicTitle);
  const addChildTopic = useWorkbookStore((s) => s.addChildTopic);
  const addSiblingTopic = useWorkbookStore((s) => s.addSiblingTopic);
  const indentTopic = useWorkbookStore((s) => s.indentTopic);
  const outdentTopic = useWorkbookStore((s) => s.outdentTopic);
  const reorderSibling = useWorkbookStore((s) => s.reorderSibling);
  const toggleFold = useWorkbookStore((s) => s.toggleFold);
  const foldAll = useWorkbookStore((s) => s.foldAll);
  const foldToLevel = useWorkbookStore((s) => s.foldToLevel);
  const moveNode = useWorkbookStore((s) => s.moveNode);
  const selectTopic = useWorkbookStore((s) => s.selectTopic);
  const deleteSelected = useWorkbookStore((s) => s.deleteSelected);

  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const splitOutlineWidth = useUIStore((s) => s.splitOutlineWidth);
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);
  const indent = getOutlineIndentMetrics(embedded);
  const effectivePaneWidth = paneWidth ?? splitOutlineWidth;
  const primarySelectedId = selectedTopicIds[0] || null;

  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const [draggingTopicId, setDraggingTopicId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    topicId: string;
    position: 'before' | 'inside' | 'after';
  } | null>(null);
  const rowRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowContainerRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const sheet = getActiveSheetFromWorkbook(workbook);

  const customMarkerMap = useMemo(() => {
    const merged = mergeMarkerGroups(
      workbook.embeddedCustomMarkers || [],
      userGroups,
      pluginGroups
    );
    const map = new Map<string, CustomMarkerDef>();
    for (const m of merged.flatMap((g) => g.markers)) map.set(m.id, m);
    return map;
  }, [workbook.embeddedCustomMarkers, userGroups, pluginGroups]);

  const visibleRowOrder = useMemo(() => {
    const ids: string[] = [];
    const walk = (t: Topic) => {
      ids.push(t.id);
      if (!t.folded) {
        for (const c of t.children?.attached || []) {
          walk(c);
        }
      }
    };
    walk(sheet.rootTopic);
    for (const d of sheet.rootTopic.children?.detached || []) {
      walk(d);
    }
    return ids;
  }, [sheet.rootTopic]);

  useEffect(() => {
    if (!pendingFocusId) return;
    const el = rowRefs.current.get(pendingFocusId);
    if (el) {
      el.focus();
      el.select();
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      setPendingFocusId(null);
    }
  }, [pendingFocusId, sheet.rootTopic]);

  useEffect(() => {
    if (!embedded || !primarySelectedId) return;
    const rowEl = rowContainerRefs.current.get(primarySelectedId);
    rowEl?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [embedded, primarySelectedId]);

  const registerRef = (id: string, el: HTMLInputElement | null) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
  };

  const registerRowContainerRef = (id: string, el: HTMLDivElement | null) => {
    if (el) rowContainerRefs.current.set(id, el);
    else rowContainerRefs.current.delete(id);
  };

  const focusAdjacentRow = (currentId: string, delta: -1 | 1) => {
    const idx = visibleRowOrder.indexOf(currentId);
    if (idx === -1) return;
    const targetId = visibleRowOrder[idx + delta];
    if (targetId) {
      const el = rowRefs.current.get(targetId);
      el?.focus();
    }
  };

  const handleKeyDownRow = (
    e: React.KeyboardEvent<HTMLInputElement>,
    topic: Topic,
    currentVal: string
  ) => {
    const isMod = isPrimaryModKey(e, osPlatform);
    const isRoot = topic.id === sheet.rootTopic.id;

    if (isMod && e.altKey && !e.shiftKey) {
      for (let level = 1; level <= 5; level++) {
        if (matchesShortcutKey(e, String(level), `Digit${level}`)) {
          e.preventDefault();
          e.stopPropagation();
          foldToLevel(level);
          showToast(t('toasts.foldedToLevel', { level }));
          return;
        }
      }
    }

    if (isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) redo();
      else undo();
      return;
    }

    if (isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      e.stopPropagation();
      redo();
      return;
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      e.stopPropagation();
      if (currentVal.trim() && currentVal.trim() !== topic.title) {
        updateTopicTitle(topic.id, currentVal.trim());
      }
      reorderSibling(topic.id, e.key === 'ArrowUp' ? -1 : 1);
      setPendingFocusId(topic.id);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      focusAdjacentRow(topic.id, -1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      focusAdjacentRow(topic.id, 1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const clean = currentVal.trim() || t('defaults.untitledTopic');
      if (clean !== topic.title) {
        updateTopicTitle(topic.id, clean);
      }
      const createdId = isRoot
        ? addChildTopic(topic.id, false)
        : addSiblingTopic(topic.id, e.shiftKey, false);
      if (createdId) {
        setPendingFocusId(createdId);
      }
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const clean = currentVal.trim() || t('defaults.untitledTopic');
      if (clean !== topic.title) {
        updateTopicTitle(topic.id, clean);
      }
      if (e.shiftKey) {
        if (!isRoot) {
          outdentTopic(topic.id);
          setPendingFocusId(topic.id);
        }
      } else {
        if (!isRoot && indentTopic(topic.id)) {
          setPendingFocusId(topic.id);
        } else {
          const createdId = addChildTopic(topic.id, false);
          if (createdId) setPendingFocusId(createdId);
        }
      }
      return;
    }

    if (e.key === 'Backspace' && currentVal === '' && !isRoot) {
      e.preventDefault();
      e.stopPropagation();
      const idx = visibleRowOrder.indexOf(topic.id);
      const prevId = idx > 0 ? visibleRowOrder[idx - 1] : sheet.rootTopic.id;
      selectTopic(topic.id);
      deleteSelected();
      setPendingFocusId(prevId);
    }
  };

  const clearDragState = () => {
    setDraggingTopicId(null);
    setDropTarget(null);
  };

  const renderNode = (
    topic: Topic,
    depth: number,
    parentId: string | null = null,
    isDetachedTop = false
  ): React.ReactNode => {
    const children = topic.children?.attached || [];
    const isRoot = depth === 0;
    const hasChildren = children.length > 0;
    const isSelected = selectedTopicIds.includes(topic.id);
    const labels = topic.labels || [];
    const isDragging = draggingTopicId === topic.id;
    const activeDropPos = dropTarget?.topicId === topic.id ? dropTarget.position : null;

    const handleDragOverRow = (e: React.DragEvent<HTMLDivElement>) => {
      if (!draggingTopicId || draggingTopicId === topic.id) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;

      let candidatePos: 'before' | 'inside' | 'after' = 'inside';
      if (!isRoot && !isDetachedTop) {
        if (ratio < 0.28) candidatePos = 'before';
        else if (ratio > 0.72) candidatePos = 'after';
        else candidatePos = 'inside';
      }

      const destParentId = candidatePos === 'inside' ? topic.id : parentId;
      if (!destParentId || !canMoveTopic(sheet.rootTopic, draggingTopicId, destParentId)) {
        if (dropTarget?.topicId === topic.id) setDropTarget(null);
        return;
      }

      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropTarget?.topicId !== topic.id || dropTarget.position !== candidatePos) {
        setDropTarget({ topicId: topic.id, position: candidatePos });
      }
    };

    const handleDropRow = (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const srcId = draggingTopicId || e.dataTransfer.getData('text/mindflowy-topic');
      const targetPos = activeDropPos;
      clearDragState();
      if (!srcId || !targetPos || srcId === topic.id) return;
      const destParentId = targetPos === 'inside' ? topic.id : parentId;
      if (!destParentId || !canMoveTopic(sheet.rootTopic, srcId, destParentId)) return;
      moveNode(srcId, topic.id, targetPos);
    };

    return (
      <div key={topic.id} className="py-[1.5px]">
        <div
          ref={(el) => registerRowContainerRef(topic.id, el)}
          onClick={() => {
            selectTopic(topic.id);
            if (embedded) requestFocusNode(topic.id);
          }}
          onDragOver={handleDragOverRow}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setDropTarget((cur) => (cur?.topicId === topic.id ? null : cur));
            }
          }}
          onDrop={handleDropRow}
          className={`wb-row group relative flex items-center ${
            embedded ? 'gap-1.5 px-1.5 py-1' : 'gap-2 px-2 py-1.5'
          } rounded-ctl transition-colors`}
          style={{
            background:
              activeDropPos === 'inside' || isSelected
                ? 'var(--wb-accent-soft)'
                : undefined,
            outline: activeDropPos === 'inside' ? '2px solid var(--wb-accent)' : undefined,
            outlineOffset: activeDropPos === 'inside' ? '-2px' : undefined,
            opacity: isDragging ? 0.45 : 1
          }}
        >
          {activeDropPos === 'before' && (
            <div
              className="pointer-events-none absolute left-2 right-2 top-0 h-[2px] rounded-full z-10"
              style={{ background: 'var(--wb-accent)' }}
            >
              <span
                className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full"
                style={{ background: 'var(--wb-accent)' }}
              />
            </div>
          )}
          {activeDropPos === 'after' && (
            <div
              className="pointer-events-none absolute left-2 right-2 bottom-0 h-[2px] rounded-full z-10"
              style={{ background: 'var(--wb-accent)' }}
            >
              <span
                className="absolute -left-1 -top-[3px] w-2 h-2 rounded-full"
                style={{ background: 'var(--wb-accent)' }}
              />
            </div>
          )}

          {!isRoot ? (
            <span
              draggable
              onDragStart={(e) => {
                e.stopPropagation();
                setDraggingTopicId(topic.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/mindflowy-topic', topic.id);
                e.dataTransfer.setData('text/plain', topic.title);
                const rowEl = rowContainerRefs.current.get(topic.id);
                if (rowEl && e.dataTransfer.setDragImage) {
                  e.dataTransfer.setDragImage(rowEl, 18, Math.round(rowEl.offsetHeight / 2));
                }
              }}
              onDragEnd={clearDragState}
              onClick={(e) => e.stopPropagation()}
              className="w-4 h-5 flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing opacity-30 group-hover:opacity-80 transition-opacity"
              style={{ color: 'var(--wb-text-muted)' }}
              title={t('outline.dragHandleHint')}
              aria-label={t('outline.dragHandleHint')}
            >
              <GripVertical size={13} />
            </span>
          ) : (
            <span className="w-4 h-5 shrink-0" />
          )}

          {hasChildren && !isRoot ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleFold(topic.id);
              }}
              className={`${
                embedded ? 'w-4 h-4' : 'w-5 h-5'
              } rounded-chip flex items-center justify-center shrink-0 opacity-65 hover:opacity-100`}
              title={topic.folded ? t('outline.unfoldChild') : t('outline.foldChild')}
            >
              {topic.folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span
              className={`${
                embedded ? 'w-4 h-4' : 'w-5 h-5'
              } flex items-center justify-center shrink-0`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: isRoot ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
              />
            </span>
          )}

          <div className="flex-1 flex items-center flex-nowrap gap-1.5 min-w-0">
            {(topic.markers || []).map((mId) => {
              const info = getMarkerRenderInfo(mId, customMarkerMap, embedded ? 15 : 18, locale);
              if (!info) return null;
              return (
                <span
                  key={mId}
                  className="inline-flex align-middle shrink-0"
                  title={getLocalizedMarkerName(mId, info.name, locale)}
                  dangerouslySetInnerHTML={{ __html: info.svg }}
                />
              );
            })}

            <OutlineRowInput
              topic={topic}
              depth={depth}
              isRoot={isRoot}
              embedded={embedded}
              autoFocus={pendingFocusId === topic.id}
              placeholder={t('outline.placeholder')}
              untitledFallback={t('defaults.untitledTopic')}
              inputRefCallback={registerRef}
              onCommitTitle={(id, title) => updateTopicTitle(id, title)}
              onKeyDownRow={handleKeyDownRow}
            />

            {topic.folded && hasChildren && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFold(topic.id);
                }}
                className="px-1.5 py-0.5 rounded-chip text-[11px] font-mono font-semibold shrink-0"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                +{children.length}
              </button>
            )}

            {!embedded &&
              labels.map((lb, idx) => (
                <span
                  key={idx}
                  title={lb}
                  className="px-1.5 py-0.5 rounded-chip text-[11px] font-medium shrink-0 max-w-[140px] truncate"
                  style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                >
                  {lb}
                </span>
              ))}

            {topic.href && (
              <a
                href={topic.href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-0.5 text-xs hover:underline shrink-0"
                style={{ color: 'var(--wb-accent)' }}
              >
                <ExternalLink size={13} />
              </a>
            )}
          </div>

          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-1 top-1/2 -translate-y-1/2 z-10 opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto flex items-center gap-0.5 px-1 py-0.5 rounded-ctl border shadow-sm transition-opacity"
            style={{
              background: 'var(--wb-surface)',
              borderColor: 'var(--wb-border)'
            }}
          >
            {!isRoot && (
              <>
                <button
                  type="button"
                  onClick={() => reorderSibling(topic.id, -1)}
                  className="wb-btn p-1 rounded-chip"
                  title={t('outline.moveUpHint', { shortcut: fmtKey('Alt+↑') })}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  type="button"
                  onClick={() => reorderSibling(topic.id, 1)}
                  className="wb-btn p-1 rounded-chip"
                  title={t('outline.moveDownHint', { shortcut: fmtKey('Alt+↓') })}
                >
                  <ArrowDown size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                const createdId = addChildTopic(topic.id, false);
                if (createdId) setPendingFocusId(createdId);
              }}
              className={
                embedded
                  ? 'wb-btn p-1 rounded-chip flex items-center justify-center'
                  : 'wb-btn px-2 py-0.5 rounded-chip text-[11.5px] border flex items-center gap-1'
              }
              style={embedded ? undefined : { borderColor: 'var(--wb-border)' }}
              title={t('outline.addChildHint')}
            >
              <Plus size={13} />
              {!embedded && <span>{t('outline.addChild')}</span>}
            </button>
            {!isRoot && (
              <button
                type="button"
                onClick={() => {
                  selectTopic(topic.id);
                  deleteSelected();
                }}
                className="wb-btn p-1 rounded-chip"
                style={{ color: 'var(--wb-danger)' }}
                title={t('common.delete')}
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        </div>

        {embedded && labels.length > 0 && (
          <div
            className="ml-6 mb-1 flex flex-wrap items-center gap-1"
            style={{ maxWidth: `${Math.max(140, effectivePaneWidth - 48)}px` }}
          >
            {labels.map((lb, idx) => (
              <span
                key={idx}
                title={lb}
                className="px-1.5 py-[1px] rounded-chip text-[10.5px] font-medium max-w-[120px] truncate"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                {lb}
              </span>
            ))}
          </div>
        )}

        {topic.notes?.plain && (
          <div
            className={`${
              embedded ? 'ml-6 text-[12px] px-2.5 py-1.5' : 'ml-7 text-[12.5px] px-3 py-2'
            } my-1 rounded-ctl border-l-2 whitespace-pre-wrap break-words`}
            style={{
              background: 'var(--wb-surface-muted)',
              borderColor: 'var(--wb-accent)',
              color: 'var(--wb-text-secondary)',
              maxWidth: embedded ? `${Math.max(160, effectivePaneWidth - 52)}px` : undefined
            }}
          >
            {topic.notes.plain}
          </div>
        )}

        {!topic.folded && children.length > 0 && (
          <div
            data-outline-children-rail="true"
            className="border-l"
            style={{
              marginLeft: `${indent.guideMarginLeft}px`,
              paddingLeft: `${indent.childrenPaddingLeft}px`,
              borderColor: 'var(--wb-border)'
            }}
          >
            {children.map((c) => renderNode(c, depth + 1, topic.id, false))}
          </div>
        )}
      </div>
    );
  };

  const detachedTopics = sheet.rootTopic.children?.detached || [];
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

  const handleCopyMarkdown = () => {
    const md = exportToMarkdown(workbook, { mode: 'heading' }, sheet);
    void navigator.clipboard?.writeText(md);
    showToast(t('toasts.copiedMarkdown'));
  };

  if (embedded) {
    return (
      <section
        data-outline-section="true"
        className={`h-full w-full flex flex-col overflow-hidden border-r ${
          hasLeftBorder ? 'border-l' : ''
        }`}
        style={{
          backgroundColor: 'var(--wb-surface)',
          borderColor: 'var(--wb-border)',
          paddingTop: 'calc(58px + var(--wb-doc-tabs-offset, 0px))'
        }}
      >
        <div
          className="shrink-0 px-3 py-2 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <h2 className="text-[13.5px] font-semibold truncate min-w-0" title={sheet.title}>
            {sheet.title}
          </h2>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="wb-secondary-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-35"
              title={`${t('toolbar.undo')} (${fmtKey('Mod+Z')})`}
            >
              <Undo2 size={13.5} />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="wb-secondary-btn w-7 h-7 rounded-ctl flex items-center justify-center disabled:opacity-35"
              title={`${t('toolbar.redo')} (${fmtKey('Mod+Redo')})`}
            >
              <Redo2 size={13.5} />
            </button>
            <button
              type="button"
              onClick={() => foldAll(false)}
              className="wb-secondary-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              title={t('outline.unfoldAll')}
            >
              <ChevronsUpDown size={13.5} />
            </button>
            <button
              type="button"
              onClick={() => foldAll(true)}
              className="wb-secondary-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              title={t('outline.foldAll')}
            >
              <ChevronsDownUp size={13.5} />
            </button>
            <button
              type="button"
              onClick={handleCopyMarkdown}
              className="wb-secondary-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              title={t('outline.copyMarkdown')}
            >
              <Copy size={13.5} />
            </button>
          </div>
        </div>

        <div data-outline-scroll-body="true" className="flex-1 min-h-0 overflow-auto px-2 py-2">
          <div className="min-w-full w-max pb-6">
            <div className="space-y-0.5">{renderNode(sheet.rootTopic, 0, null, false)}</div>

            {detachedTopics.length > 0 && (
              <div className="mt-5 pt-3 border-t" style={{ borderColor: 'var(--wb-border)' }}>
                <div
                  className="text-xs font-semibold mb-2 px-1.5 flex items-center gap-1.5"
                  style={{ color: 'var(--wb-text-muted)' }}
                >
                  <CornerDownRight size={13} />
                  <span>{t('outline.floatingTopics', { count: detachedTopics.length })}</span>
                </div>
                <div className="space-y-0.5">
                  {detachedTopics.map((dt) => renderNode(dt, 1, sheet.rootTopic.id, true))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section
      data-outline-section="true"
      className="absolute inset-0 overflow-y-auto pb-10 transition-[padding] duration-200 ease-[var(--ease-out)]"
      style={{
        backgroundColor: 'var(--wb-canvas)',
        paddingTop: 'calc(68px + var(--wb-doc-tabs-offset, 0px))',
        paddingLeft: `${insets.outlinePaddingLeft}px`,
        paddingRight: `${insets.outlinePaddingRight}px`
      }}
    >
      <div className="max-w-4xl mx-auto">
        <div className="relative wb-glass-strong rounded-modal p-6 sm:p-7">
          <div
            className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <div>
              <div className="text-[11.5px] font-medium mb-0.5" style={{ color: 'var(--wb-accent)' }}>
                {t('outline.guide')}
              </div>
              <h2 className="text-lg font-semibold">{sheet.title}</h2>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                className="wb-secondary-btn w-8 h-8 rounded-ctl flex items-center justify-center disabled:opacity-35"
                title={`${t('toolbar.undo')} (${fmtKey('Mod+Z')})`}
              >
                <Undo2 size={14} />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                className="wb-secondary-btn w-8 h-8 rounded-ctl flex items-center justify-center disabled:opacity-35"
                title={`${t('toolbar.redo')} (${fmtKey('Mod+Redo')})`}
              >
                <Redo2 size={14} />
              </button>
              <button
                type="button"
                onClick={() => foldAll(false)}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <ChevronsUpDown size={14} />
                <span>{t('outline.unfoldAll')}</span>
              </button>
              <button
                type="button"
                onClick={() => foldAll(true)}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <ChevronsDownUp size={14} />
                <span>{t('outline.foldAll')}</span>
              </button>
              <div
                className="inline-flex items-center rounded-ctl border p-0.5 gap-0.5"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
              >
                {([1, 2, 3, 4, 5] as const).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => {
                      foldToLevel(level);
                      showToast(t('toasts.foldedToLevel', { level }));
                    }}
                    className="wb-btn h-6 px-1.5 rounded-chip text-[11.5px] font-semibold"
                    style={{ color: 'var(--wb-text-secondary)' }}
                    title={t('outline.foldLevelTooltip', {
                      level,
                      shortcut: fmtKey(`Mod+Alt+${level}`)
                    })}
                  >
                    {t('outline.foldLevelBtn', { level })}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <Copy size={14} />
                <span>{t('outline.copyMarkdown')}</span>
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-full w-max">
              <div className="space-y-0.5">{renderNode(sheet.rootTopic, 0, null, false)}</div>

              {detachedTopics.length > 0 && (
                <div className="mt-6 pt-4 border-t" style={{ borderColor: 'var(--wb-border)' }}>
                  <div
                    className="text-xs font-semibold mb-2 flex items-center gap-1.5"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    <CornerDownRight size={14} />
                    <span>{t('outline.floatingTopics', { count: detachedTopics.length })}</span>
                  </div>
                  <div className="space-y-0.5">
                    {detachedTopics.map((dt) => renderNode(dt, 1, sheet.rootTopic.id, true))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
