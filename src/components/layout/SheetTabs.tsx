import React, { useRef, useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { countTopics } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

export const SheetTabs: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const viewMode = useUIStore((s) => s.viewMode);
  const zenMode = useUIStore((s) => s.zenMode);
  const windowWidth = useWindowWidth();
  const switchSheet = useWorkbookStore((s) => s.switchSheet);
  const addSheet = useWorkbookStore((s) => s.addSheet);
  const renameSheet = useWorkbookStore((s) => s.renameSheet);
  const duplicateSheet = useWorkbookStore((s) => s.duplicateSheet);
  const deleteSheet = useWorkbookStore((s) => s.deleteSheet);
  const reorderSheet = useWorkbookStore((s) => s.reorderSheet);

  const statusBarItems = usePluginStore((s) => s.statusBarItems);

  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const sheetEditSettledRef = useRef(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    index: number;
    side: 'left' | 'right';
  } | null>(null);

  const activeSheet = getActiveSheetFromWorkbook(workbook);
  const topicCount = countTopics(activeSheet.rootTopic, true);
  const insets = computeLayoutInsets(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      inspectorOpen,
      inspectorWidth,
      aiPanelOpen,
      aiPanelWidth,
      zenMode,
      viewMode
    },
    windowWidth
  );

  return (
    <div
      id="sheet-bar"
      className="absolute bottom-[8px] z-20 wb-glass rounded-panel overflow-hidden transition-[left,max-width] duration-200 ease-[var(--ease-out)]"
      style={{
        left: `${insets.sheetLeft}px`,
        maxWidth: `${insets.sheetMaxWidthPx}px`
      }}
    >
      <div className="p-[6px] flex items-center gap-1 overflow-x-auto">
      <div className="flex items-center gap-1">
        {workbook.sheets.map((sheet, idx) => {
          const active = sheet.id === workbook.activeSheetId;
          const canDrag = workbook.sheets.length > 1 && editingSheetId !== sheet.id;
          const isDragging = dragIndex === idx;
          const indicatorSide = dropIndicator?.index === idx ? dropIndicator.side : null;

          if (editingSheetId === sheet.id) {
            const commitSheetName = () => {
              if (sheetEditSettledRef.current) return;
              sheetEditSettledRef.current = true;
              if (draftName.trim()) renameSheet(sheet.id, draftName);
              setEditingSheetId(null);
            };
            const cancelSheetName = () => {
              if (sheetEditSettledRef.current) return;
              sheetEditSettledRef.current = true;
              setEditingSheetId(null);
            };
            return (
              <input
                key={sheet.id}
                autoFocus
                value={draftName}
                onFocus={() => {
                  sheetEditSettledRef.current = false;
                }}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={commitSheetName}
                onKeyDown={(e) => {
                  if (isImeComposingKeyEvent(e)) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    commitSheetName();
                  } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    cancelSheetName();
                  }
                }}
                className="wb-input h-[32px] px-2.5 text-[13px] w-32"
              />
            );
          }

          return (
            <div
              key={sheet.id}
              draggable={canDrag}
              onDragStart={(e) => {
                if (!canDrag) return;
                setDragIndex(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/mindflowy-sheet-index', String(idx));
                e.dataTransfer.setData('text/plain', sheet.title);
              }}
              onDragOver={(e) => {
                if (dragIndex === null || dragIndex === idx) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const side: 'left' | 'right' =
                  e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
                const slot = side === 'left' ? idx : idx + 1;
                const toIndex = slot > dragIndex ? slot - 1 : slot;
                if (toIndex === dragIndex) {
                  if (dropIndicator !== null) setDropIndicator(null);
                  return;
                }
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                if (dropIndicator?.index !== idx || dropIndicator.side !== side) {
                  setDropIndicator({ index: idx, side });
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setDropIndicator((cur) => (cur?.index === idx ? null : cur));
                }
              }}
              onDrop={(e) => {
                e.preventDefault();
                const from = dragIndex;
                const side =
                  dropIndicator?.index === idx
                    ? dropIndicator.side
                    : (() => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        return e.clientX < rect.left + rect.width / 2 ? 'left' : 'right';
                      })();
                setDragIndex(null);
                setDropIndicator(null);
                if (from === null || from === idx) return;
                const slot = side === 'left' ? idx : idx + 1;
                const toIndex = slot > from ? slot - 1 : slot;
                if (toIndex !== from) {
                  reorderSheet(from, toIndex);
                }
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDropIndicator(null);
              }}
              className="relative group flex items-center gap-0.5"
              style={{ opacity: isDragging ? 0.45 : 1 }}
            >
              {indicatorSide === 'left' && (
                <span
                  className="pointer-events-none absolute left-0 top-1 bottom-1 w-[2px] rounded-full z-10"
                  style={{ background: 'var(--wb-accent)' }}
                />
              )}
              {indicatorSide === 'right' && (
                <span
                  className="pointer-events-none absolute right-0 top-1 bottom-1 w-[2px] rounded-full z-10"
                  style={{ background: 'var(--wb-accent)' }}
                />
              )}
              <button
                onClick={() => switchSheet(sheet.id)}
                onDoubleClick={() => {
                  setEditingSheetId(sheet.id);
                  setDraftName(sheet.title);
                }}
                className={`h-[32px] px-3 rounded-ctl text-[13px] whitespace-nowrap flex items-center transition-[background-color,color,box-shadow] duration-150 ${
                  active ? 'wb-segmented-pill-active font-semibold' : 'font-medium wb-btn'
                }`}
                style={{
                  color: active ? 'var(--wb-text)' : 'var(--wb-text-secondary)'
                }}
                title={canDrag ? t('sheets.dragReorderHint') : t('sheets.renameHint')}
              >
                {sheet.title}
              </button>
              {active && (
                <div className="flex items-center gap-0.5 pr-0.5">
                  <button
                    onClick={() => duplicateSheet(sheet.id)}
                    className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center opacity-65 hover:opacity-100"
                    title={t('sheets.duplicate')}
                  >
                    <Copy size={12} />
                  </button>
                  {workbook.sheets.length > 1 && (
                    <button
                      onClick={() => deleteSheet(sheet.id)}
                      className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center opacity-65 hover:opacity-100"
                      style={{ color: 'var(--wb-danger)' }}
                      title={t('sheets.delete')}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <button
        onClick={addSheet}
        className="wb-btn w-[32px] h-[32px] rounded-ctl flex items-center justify-center shrink-0"
        style={{ color: 'var(--wb-text-secondary)' }}
        title={t('sheets.new')}
      >
        <Plus size={16} />
      </button>

      <div className="h-5 w-px mx-0.5 shrink-0" style={{ background: 'var(--wb-border)' }} />

      <span
        className="wb-num text-[12.5px] px-2 h-[32px] flex items-center whitespace-nowrap font-medium"
        style={{ color: 'var(--wb-text-muted)' }}
      >
        {t('sheets.topicCount', { count: topicCount })}
      </span>

      {statusBarItems.map((item) => (
        <button
          key={`${item.pluginId}:${item.id}`}
          onClick={item.onClick}
          title={item.tooltip}
          className="wb-btn text-[12.5px] px-2.5 h-[32px] rounded-ctl flex items-center whitespace-nowrap font-medium"
          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
        >
          {item.text()}
        </button>
      ))}
      </div>
    </div>
  );
};
