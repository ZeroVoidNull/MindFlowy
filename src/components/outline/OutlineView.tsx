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
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import {
  formatShortcutLabel,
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
      value={draft}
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
        if (isComposingRef.current || e.nativeEvent.isComposing) return;
        onKeyDownRow(e, topic, draft);
      }}
      placeholder={placeholder}
      className={`bg-transparent outline-none flex-1 min-w-[140px] ${
        isRoot
          ? 'text-lg font-bold'
          : depth === 1
            ? 'text-[15px] font-semibold'
            : 'text-sm'
      }`}
      style={{ color: 'var(--wb-text)' }}
    />
  );
};

interface OutlineViewProps {
  embedded?: boolean;
}

export const OutlineView: React.FC<OutlineViewProps> = ({ embedded = false }) => {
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
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);

  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const [draggingTopicId, setDraggingTopicId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    topicId: string;
    position: 'before' | 'inside' | 'after';
  } | null>(null);
  const rowRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowBoxRefs = useRef<Map<string, HTMLDivElement>>(new Map());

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
      setPendingFocusId(null);
    }
  }, [pendingFocusId, sheet.rootTopic]);

  const registerRef = (id: string, el: HTMLInputElement | null) => {
    if (el) rowRefs.current.set(id, el);
    else rowRefs.current.delete(id);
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
          foldToLevel(level);
          showToast(t('toasts.foldedToLevel', { level }));
          return;
        }
      }
    }

    if (isMod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }

    if (isMod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }

    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (currentVal.trim() && currentVal.trim() !== topic.title) {
        updateTopicTitle(topic.id, currentVal.trim());
      }
      reorderSibling(topic.id, e.key === 'ArrowUp' ? -1 : 1);
      setPendingFocusId(topic.id);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      focusAdjacentRow(topic.id, -1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      focusAdjacentRow(topic.id, 1);
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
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
      <div
        key={topic.id}
        className="py-0.5"
        style={{ paddingLeft: `${depth * (embedded ? 15 : 22)}px` }}
      >
        <div
          ref={(el) => {
            if (el) rowBoxRefs.current.set(topic.id, el);
            else rowBoxRefs.current.delete(topic.id);
          }}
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
          className="relative wb-row group flex items-center gap-1.5 px-2 py-1.5 rounded-ctl transition-colors"
          style={{
            background:
              activeDropPos === 'inside' || (embedded && isSelected)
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
                const rowEl = rowBoxRefs.current.get(topic.id);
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
              onClick={() => toggleFold(topic.id)}
              className="w-5 h-5 rounded-chip flex items-center justify-center shrink-0 opacity-65 hover:opacity-100"
              title={topic.folded ? t('outline.unfoldChild') : t('outline.foldChild')}
            >
              {topic.folded ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : (
            <span className="w-5 h-5 flex items-center justify-center shrink-0">
              <span
                className="w-1.5 h-1.5 rounded-full"
                style={{ background: isRoot ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
              />
            </span>
          )}

          <div className="flex-1 flex items-center flex-wrap gap-2 min-w-0">
            {(topic.markers || []).map((mId) => {
              const info = getMarkerRenderInfo(mId, customMarkerMap, 18);
              if (!info) return null;
              return (
                <span
                  key={mId}
                  className="inline-flex align-middle"
                  title={getLocalizedMarkerName(mId, info.name, locale)}
                  dangerouslySetInnerHTML={{ __html: info.svg }}
                />
              );
            })}

            <OutlineRowInput
              topic={topic}
              depth={depth}
              isRoot={isRoot}
              autoFocus={pendingFocusId === topic.id}
              placeholder={t('outline.placeholder')}
              untitledFallback={t('defaults.untitledTopic')}
              inputRefCallback={registerRef}
              onCommitTitle={(id, title) => updateTopicTitle(id, title)}
              onKeyDownRow={handleKeyDownRow}
            />

            {topic.folded && hasChildren && (
              <button
                onClick={() => toggleFold(topic.id)}
                className="px-1.5 py-0.5 rounded-chip text-[11px] font-mono font-semibold"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                +{children.length}
              </button>
            )}

            {(topic.labels || []).map((lb, idx) => (
              <span
                key={idx}
                className="px-1.5 py-0.5 rounded-chip text-[11px] font-medium"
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
                className="inline-flex items-center gap-0.5 text-xs hover:underline"
                style={{ color: 'var(--wb-accent)' }}
              >
                <ExternalLink size={13} />
              </a>
            )}
          </div>

          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity shrink-0">
            {!isRoot && (
              <>
                <button
                  onClick={() => reorderSibling(topic.id, -1)}
                  className="wb-btn p-1 rounded-chip"
                  title={t('outline.moveUpHint', { shortcut: fmtKey('Alt+↑') })}
                >
                  <ArrowUp size={13} />
                </button>
                <button
                  onClick={() => reorderSibling(topic.id, 1)}
                  className="wb-btn p-1 rounded-chip"
                  title={t('outline.moveDownHint', { shortcut: fmtKey('Alt+↓') })}
                >
                  <ArrowDown size={13} />
                </button>
              </>
            )}
            <button
              onClick={() => {
                const createdId = addChildTopic(topic.id, false);
                if (createdId) setPendingFocusId(createdId);
              }}
              className="wb-btn px-2 py-0.5 rounded-chip text-[11.5px] border flex items-center gap-1"
              style={{ borderColor: 'var(--wb-border)' }}
              title={t('outline.addChildHint')}
            >
              <Plus size={12} /> {t('outline.addChild')}
            </button>
            {!isRoot && (
              <button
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

        {topic.notes?.plain && (
          <div
            className="ml-7 my-1 text-[12.5px] px-3 py-2 rounded-ctl border-l-2"
            style={{
              background: 'var(--wb-surface-muted)',
              borderColor: 'var(--wb-accent)',
              color: 'var(--wb-text-secondary)'
            }}
          >
            {topic.notes.plain}
          </div>
        )}

        {!topic.folded && children.map((c) => renderNode(c, depth + 1, topic.id, false))}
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

  return (
    <section
      data-outline-section="true"
      className={
        embedded
          ? 'h-full w-full overflow-y-auto pt-[60px] pb-6 px-3 border-r'
          : 'absolute inset-0 overflow-y-auto pt-[68px] pb-10 transition-[padding] duration-200 ease-[var(--ease-out)]'
      }
      style={
        embedded
          ? {
              backgroundColor: 'var(--wb-surface)',
              borderColor: 'var(--wb-border)'
            }
          : {
              backgroundColor: 'var(--wb-canvas)',
              paddingLeft: `${insets.outlinePaddingLeft}px`,
              paddingRight: `${insets.outlinePaddingRight}px`
            }
      }
    >
      <div className={embedded ? 'w-full' : 'max-w-4xl mx-auto'}>
        <div
          className={
            embedded ? 'relative p-2' : 'relative wb-glass-strong rounded-modal p-6 sm:p-7'
          }
        >
          <div
            className={`flex flex-wrap items-center justify-between gap-2 ${
              embedded ? 'pb-3 mb-3' : 'pb-4 mb-4'
            } border-b`}
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <div>
              {!embedded && (
                <div className="text-[11.5px] font-medium mb-0.5" style={{ color: 'var(--wb-accent)' }}>
                  {t('outline.guide')}
                </div>
              )}
              <h2 className={embedded ? 'text-[14.5px] font-semibold' : 'text-lg font-semibold'}>
                {sheet.title}
              </h2>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                onClick={undo}
                disabled={!canUndo}
                className="wb-secondary-btn w-8 h-8 rounded-ctl flex items-center justify-center disabled:opacity-35"
                title={`${t('toolbar.undo')} (${fmtKey('Mod+Z')})`}
              >
                <Undo2 size={14} />
              </button>
              <button
                onClick={redo}
                disabled={!canRedo}
                className="wb-secondary-btn w-8 h-8 rounded-ctl flex items-center justify-center disabled:opacity-35"
                title={`${t('toolbar.redo')} (${fmtKey('Mod+Redo')})`}
              >
                <Redo2 size={14} />
              </button>
              <button
                onClick={() => foldAll(false)}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <ChevronsUpDown size={14} />
                <span>{t('outline.unfoldAll')}</span>
              </button>
              <button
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
                onClick={() => {
                  const md = exportToMarkdown(workbook, { mode: 'heading' }, sheet);
                  void navigator.clipboard?.writeText(md);
                  showToast(t('toasts.copiedMarkdown'));
                }}
                className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <Copy size={14} />
                <span>{t('outline.copyMarkdown')}</span>
              </button>
            </div>
          </div>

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
    </section>
  );
};
