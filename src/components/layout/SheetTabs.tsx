import React, { useState } from 'react';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { countTopics } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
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

  const statusBarItems = usePluginStore((s) => s.statusBarItems);

  const [editingSheetId, setEditingSheetId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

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
        {workbook.sheets.map((sheet) => {
          const active = sheet.id === workbook.activeSheetId;
          if (editingSheetId === sheet.id) {
            return (
              <input
                key={sheet.id}
                autoFocus
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => {
                  if (draftName.trim()) renameSheet(sheet.id, draftName);
                  setEditingSheetId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (draftName.trim()) renameSheet(sheet.id, draftName);
                    setEditingSheetId(null);
                  } else if (e.key === 'Escape') {
                    e.stopPropagation();
                    setEditingSheetId(null);
                  }
                }}
                className="wb-input h-[32px] px-2.5 text-[13px] w-32"
              />
            );
          }

          return (
            <div key={sheet.id} className="group flex items-center gap-0.5">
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
                title={t('sheets.renameHint')}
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
