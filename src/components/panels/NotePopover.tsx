import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bold,
  CheckSquare,
  Code,
  Columns2,
  Eye,
  FileText,
  GitBranchPlus,
  GripHorizontal,
  Heading2,
  Italic,
  List,
  PenLine,
  Quote,
  Trash2,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  extractMarkdownTodos,
  renderMarkdownToSafeHtml
} from '../../core/model/markdownRenderer';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { computeLayoutInsets, NOTE_POPOVER_SIZE_SPEC } from '../../core/ui/panelLayout';
import { useDraggableResizable, type ResizeDirection } from '../../hooks/useDraggableResizable';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

const POPOVER_RESIZE_HANDLES: Array<{ dir: ResizeDirection; className: string }> = [
  { dir: 'n', className: 'top-0 left-3 right-3 h-[6px] cursor-ns-resize' },
  { dir: 's', className: 'bottom-0 left-3 right-3 h-[6px] cursor-ns-resize' },
  { dir: 'e', className: 'right-0 top-3 bottom-3 w-[6px] cursor-ew-resize' },
  { dir: 'w', className: 'left-0 top-3 bottom-3 w-[6px] cursor-ew-resize' },
  { dir: 'nw', className: 'top-0 left-0 w-3 h-3 cursor-nwse-resize' },
  { dir: 'ne', className: 'top-0 right-0 w-3 h-3 cursor-nesw-resize' },
  { dir: 'sw', className: 'bottom-0 left-0 w-3 h-3 cursor-nesw-resize' },
  { dir: 'se', className: 'bottom-0 right-0 w-3.5 h-3.5 cursor-nwse-resize' }
];

type NoteViewMode = 'edit' | 'split' | 'preview';

export const NotePopover: React.FC = () => {
  const { t } = useI18n();
  const topicId = useUIStore((s) => s.notePopoverTopicId);
  const setTopicId = useUIStore((s) => s.setNotePopoverTopicId);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const showToast = useUIStore((s) => s.showToast);
  const windowWidth = useWindowWidth();

  const workbook = useWorkbookStore((s) => s.workbook);
  const setNotes = useWorkbookStore((s) => s.setNotes);
  const insertChildrenFromList = useWorkbookStore((s) => s.insertChildrenFromList);

  const [text, setText] = useState('');
  const [mode, setMode] = useState<NoteViewMode>('edit');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const found = topicId ? findTopicWithParent(sheet.rootTopic, topicId) : null;

  useEffect(() => {
    setText(found?.topic.notes?.markdown || found?.topic.notes?.plain || '');
  }, [topicId, found?.topic.notes?.markdown, found?.topic.notes?.plain]);

  const renderedHtml = useMemo(() => renderMarkdownToSafeHtml(text), [text]);
  const extractedTodos = useMemo(() => extractMarkdownTodos(text, false), [text]);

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

  const bounds = useMemo(
    () => ({
      minWidth: 300,
      minHeight: 240,
      maxWidth: 760,
      maxHeight: 660,
      margin: 8,
      minVisibleHeaderPx: 44
    }),
    []
  );

  const defaultSize = useMemo(
    () => ({
      width: Math.max(400, NOTE_POPOVER_SIZE_SPEC.defaultWidth),
      height: Math.max(320, NOTE_POPOVER_SIZE_SPEC.defaultHeight)
    }),
    []
  );

  const getInitialAnchor = useCallback(
    (vp: { width: number; height: number }, size: { width: number; height: number }) => ({
      x: Math.max(8, vp.width - insets.popoverRight - size.width),
      y: 134
    }),
    [insets.popoverRight]
  );

  const {
    elementRef,
    isPositioned,
    isInteracting,
    rect,
    storedSize,
    startDrag,
    startResize,
    handleHeaderDoubleClick
  } = useDraggableResizable({
    enabled: Boolean(topicId && found),
    draggable: true,
    resizable: true,
    storageKey: NOTE_POPOVER_SIZE_SPEC.storageKey,
    bounds,
    defaultSize,
    getInitialAnchor,
    resetSizeOnHeaderDoubleClick: true
  });

  if (!topicId || !found) return null;

  const insertFormat = (prefix: string, suffix = '', placeholder = '') => {
    const el = textareaRef.current;
    if (!el) {
      setText((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.slice(start, end) || placeholder;
    const next = `${text.slice(0, start)}${prefix}${selected}${suffix}${text.slice(end)}`;
    setText(next);
    requestAnimationFrame(() => {
      el.focus();
      const cursor = start + prefix.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    });
  };

  const fallbackW = storedSize?.width ?? defaultSize.width;
  const fallbackH = storedSize?.height ?? defaultSize.height;

  const style: React.CSSProperties =
    isPositioned && rect
      ? {
          position: 'fixed',
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`
        }
      : {
          top: '134px',
          right: `${insets.popoverRight}px`,
          width: `${fallbackW}px`,
          height: `${fallbackH}px`
        };

  return (
    <div
      ref={elementRef}
      id="note-popover"
      data-resizing={isInteracting ? 'true' : 'false'}
      className={`${isPositioned ? 'fixed' : 'absolute'} z-30 wb-glass-strong rounded-panel p-3.5 flex flex-col overflow-hidden ${
        isPositioned ? '' : 'mf-animate-in'
      }`}
      style={style}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={startDrag}
        onDoubleClick={handleHeaderDoubleClick}
        title={t('notePopover.dragHeaderHint')}
        className="mf-modal-drag-header flex items-center justify-between mb-1.5 select-none shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <FileText size={15} className="shrink-0" style={{ color: 'var(--wb-accent)' }} />
          <span className="text-[13.5px] font-semibold truncate">{t('notePopover.title')}</span>
          <span
            className="text-[10px] px-1.5 py-[1px] rounded-chip font-mono shrink-0"
            style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
          >
            MD
          </span>
          <GripHorizontal
            size={13}
            className="shrink-0 opacity-35"
            style={{ color: 'var(--wb-text-muted)' }}
          />
        </div>
        <button
          type="button"
          onClick={() => setTopicId(null)}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        >
          <X size={14} />
        </button>
      </div>

      <div className="text-[11.5px] mb-2 truncate shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
        {t('notePopover.topicLabel', { title: found.topic.title })}
      </div>

      {/* Markdown Formatting & Mode Toolbar */}
      <div
        className="flex items-center justify-between gap-1.5 pb-2 mb-2 border-b shrink-0 flex-wrap"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => insertFormat('## ', '', 'Heading')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Heading"
          >
            <Heading2 size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('**', '**', 'bold')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Bold"
          >
            <Bold size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('*', '*', 'italic')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Italic"
          >
            <Italic size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('`', '`', 'code')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Code"
          >
            <Code size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('- ', '', 'item')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Bullet list"
          >
            <List size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('- [ ] ', '', 'task')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Checklist"
          >
            <CheckSquare size={13} />
          </button>
          <button
            type="button"
            onClick={() => insertFormat('> ', '', 'quote')}
            className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center"
            title="Quote"
          >
            <Quote size={13} />
          </button>
        </div>

        <div
          className="flex items-center p-0.5 rounded-ctl border"
          style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
        >
          {(
            [
              { id: 'edit', icon: <PenLine size={12} />, label: t('notePopover.modeEdit') },
              { id: 'split', icon: <Columns2 size={12} />, label: t('notePopover.modeSplit') },
              { id: 'preview', icon: <Eye size={12} />, label: t('notePopover.modePreview') }
            ] as Array<{ id: NoteViewMode; icon: React.ReactNode; label: string }>
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setMode(m.id)}
              className="px-2 py-0.5 rounded-chip text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer"
              style={{
                background: mode === m.id ? 'var(--wb-accent-soft)' : 'transparent',
                color: mode === m.id ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
              }}
            >
              {m.icon}
              <span>{m.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Editor / Preview Area */}
      <div className="flex-1 min-h-[120px] flex gap-2 overflow-hidden">
        {(mode === 'edit' || mode === 'split') && (
          <textarea
            ref={textareaRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={t('notePopover.placeholder')}
            className="wb-input flex-1 min-w-0 h-full p-2.5 text-[12.5px] font-mono resize-none leading-relaxed"
          />
        )}
        {(mode === 'preview' || mode === 'split') && (
          <div
            className="flex-1 min-w-0 h-full overflow-y-auto rounded-ctl border p-2.5 text-[13px] select-text"
            style={{
              background: 'var(--wb-well)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-text)'
            }}
          >
            {renderedHtml ? (
              <div dangerouslySetInnerHTML={{ __html: renderedHtml }} />
            ) : (
              <span className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('notePopover.emptyPreview')}
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-1.5 mt-2.5 shrink-0 flex-wrap">
        <div>
          {extractedTodos.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const count = insertChildrenFromList(found.topic.id, extractedTodos);
                if (count > 0) {
                  setNotes(found.topic.id, text, text);
                  showToast(t('toasts.todosConverted', { count }));
                }
              }}
              className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
              style={{ color: 'var(--wb-accent)' }}
            >
              <GitBranchPlus size={13} />
              <span>{t('notePopover.convertTodos', { count: extractedTodos.length })}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setNotes(found.topic.id, '', '');
              setTopicId(null);
              showToast(t('toasts.noteCleared'));
            }}
            className="wb-btn h-8 px-2.5 rounded-ctl text-[12.5px] flex items-center gap-1.5"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            <Trash2 size={13} />
            <span>{t('common.clear')}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setNotes(found.topic.id, text, text);
              setTopicId(null);
              showToast(t('toasts.noteSaved'));
            }}
            className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
          >
            {t('notePopover.save')}
          </button>
        </div>
      </div>

      {/* Multi-edge & corner resize handles */}
      {POPOVER_RESIZE_HANDLES.map((h) => (
        <div
          key={h.dir}
          onPointerDown={(e) => startResize(h.dir, e)}
          className={`absolute z-20 touch-none ${h.className}`}
        />
      ))}

      <svg
        width="10"
        height="10"
        viewBox="0 0 10 10"
        className="mf-modal-resize-corner-cue absolute right-1.5 bottom-1.5"
        style={{ color: 'var(--wb-text-muted)' }}
      >
        <path
          d="M9 3L3 9M9 6.5L6.5 9"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
};
