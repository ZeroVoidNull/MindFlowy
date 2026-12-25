import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Cloud, FileText, Plus, X } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { createEmptyWorkbook } from '../../core/model/factory';
import { formatShortcutLabel } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';

interface TabContextMenuState {
  tabId: string;
  tabIndex: number;
  x: number;
  y: number;
}

export const DocumentTabBar: React.FC = () => {
  const { t } = useI18n();
  const zenMode = useUIStore((s) => s.zenMode);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);
  const showToast = useUIStore((s) => s.showToast);

  const tabs = useWorkbookStore((s) => s.tabs);
  const activeTabId = useWorkbookStore((s) => s.activeTabId);
  const activeDocTitle = useWorkbookStore((s) => s.docTitle);
  const activeDirty = useWorkbookStore((s) => s.dirty);
  const activeFilePath = useWorkbookStore((s) => s.workbook.filePath);
  const switchDocumentTab = useWorkbookStore((s) => s.switchDocumentTab);
  const openTabFromWorkbook = useWorkbookStore((s) => s.openTabFromWorkbook);
  const closeDocumentTab = useWorkbookStore((s) => s.closeDocumentTab);
  const closeOtherDocumentTabs = useWorkbookStore((s) => s.closeOtherDocumentTabs);
  const closeRightDocumentTabs = useWorkbookStore((s) => s.closeRightDocumentTabs);
  const reorderDocumentTab = useWorkbookStore((s) => s.reorderDocumentTab);
  const saveDocumentTabs = useWorkbookStore((s) => s.saveDocumentTabs);

  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndicator, setDropIndicator] = useState<{
    index: number;
    side: 'left' | 'right';
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<TabContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    const handleResize = () => setContextMenu(null);
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [contextMenu]);

  if (zenMode || tabs.length < 2) {
    return null;
  }

  const getTabTitle = (tabId: string, fallback: string) =>
    tabId === activeTabId ? activeDocTitle : fallback;
  const getTabDirty = (tabId: string, fallback: boolean) =>
    tabId === activeTabId ? activeDirty : fallback;
  const getTabFilePath = (tabId: string, fallback?: string) =>
    tabId === activeTabId ? activeFilePath : fallback;

  const handleCloseSingleTab = (tabId: string) => {
    const tab = tabs.find((item) => item.tabId === tabId);
    if (!tab) return;
    const isDirty = getTabDirty(tab.tabId, tab.dirty);
    const title = getTabTitle(tab.tabId, tab.docTitle);
    requestWithDirtyGuard(
      isDirty,
      t('unsaved.actionCloseTab', { title }),
      () => {
        closeDocumentTab(tabId);
        showToast(t('toasts.docClosed'));
      },
      {
        variant: 'close',
        docTitle: title,
        onSave: () => saveDocumentTabs([tabId])
      }
    );
  };

  const handleCloseOtherTabs = (keepTabId: string) => {
    const targetTabs = tabs.filter((item) => item.tabId !== keepTabId);
    if (targetTabs.length === 0) return;
    const dirtyTargets = targetTabs.filter((item) => getTabDirty(item.tabId, item.dirty));
    if (dirtyTargets.length === 0) {
      closeOtherDocumentTabs(keepTabId);
      return;
    }
    const singleTitle =
      dirtyTargets.length === 1
        ? getTabTitle(dirtyTargets[0].tabId, dirtyTargets[0].docTitle)
        : undefined;
    requestWithDirtyGuard(
      true,
      t('unsaved.actionCloseOtherTabs'),
      () => {
        closeOtherDocumentTabs(keepTabId);
      },
      {
        variant: 'close',
        docTitle: singleTitle,
        dirtyCount: dirtyTargets.length,
        onSave: () => saveDocumentTabs(dirtyTargets.map((item) => item.tabId))
      }
    );
  };

  const handleCloseRightTabs = (anchorTabId: string) => {
    const idx = tabs.findIndex((item) => item.tabId === anchorTabId);
    if (idx === -1 || idx >= tabs.length - 1) return;
    const targetTabs = tabs.slice(idx + 1);
    const dirtyTargets = targetTabs.filter((item) => getTabDirty(item.tabId, item.dirty));
    if (dirtyTargets.length === 0) {
      closeRightDocumentTabs(anchorTabId);
      return;
    }
    const singleTitle =
      dirtyTargets.length === 1
        ? getTabTitle(dirtyTargets[0].tabId, dirtyTargets[0].docTitle)
        : undefined;
    requestWithDirtyGuard(
      true,
      t('unsaved.actionCloseRightTabs'),
      () => {
        closeRightDocumentTabs(anchorTabId);
      },
      {
        variant: 'close',
        docTitle: singleTitle,
        dirtyCount: dirtyTargets.length,
        onSave: () => saveDocumentTabs(dirtyTargets.map((item) => item.tabId))
      }
    );
  };

  const handleNewBlankTab = () => {
    openTabFromWorkbook(
      createEmptyWorkbook(t('defaults.centralTopic')),
      t('defaults.untitledMap'),
      undefined,
      { forceNew: true }
    );
  };

  const portalRoot =
    typeof document !== 'undefined'
      ? document.getElementById('mindflowy-app') || document.body
      : null;

  const menuPos = contextMenu
    ? {
        left: Math.min(
          contextMenu.x,
          (typeof window !== 'undefined' ? window.innerWidth : 1200) - 216
        ),
        top: Math.min(
          contextMenu.y,
          (typeof window !== 'undefined' ? window.innerHeight : 800) - 136
        )
      }
    : null;

  return (
    <nav
      id="document-tab-bar"
      aria-label={t('docTabs.tabBarAria')}
      className="wb-glass-bar absolute top-[52px] left-0 right-0 z-[29] h-[36px] px-2 flex items-center gap-1 select-none"
    >
      <div
        role="tablist"
        aria-label={t('docTabs.tabBarAria')}
        className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto no-scrollbar py-1"
      >
        {tabs.map((tab, idx) => {
          const isActive = tab.tabId === activeTabId;
          const title = getTabTitle(tab.tabId, tab.docTitle);
          const isDirty = getTabDirty(tab.tabId, tab.dirty);
          const filePath = getTabFilePath(tab.tabId, tab.filePath);
          const isDragging = dragIndex === idx;
          const indicatorSide = dropIndicator?.index === idx ? dropIndicator.side : null;
          const tooltip = [
            filePath || title,
            isDirty ? t('titlebar.dirtyTooltip') : null,
            t('docTabs.dragReorderHint')
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <div
              key={tab.tabId}
              role="tab"
              aria-selected={isActive}
              draggable
              onDragStart={(e) => {
                setDragIndex(idx);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/mindflowy-doc-tab-index', String(idx));
                e.dataTransfer.setData('text/plain', title);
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
                  reorderDocumentTab(from, toIndex);
                }
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDropIndicator(null);
              }}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCloseSingleTab(tab.tabId);
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({
                  tabId: tab.tabId,
                  tabIndex: idx,
                  x: e.clientX,
                  y: e.clientY
                });
              }}
              onClick={() => switchDocumentTab(tab.tabId)}
              title={tooltip}
              style={{
                opacity: isDragging ? 0.45 : 1,
                color: isActive ? 'var(--wb-text)' : 'var(--wb-text-secondary)'
              }}
              className={`group relative h-[26px] max-w-[216px] min-w-[92px] px-2.5 pr-1.5 rounded-ctl flex items-center gap-1.5 cursor-pointer shrink-0 transition-[background-color,color,box-shadow] duration-150 ${
                isActive ? 'wb-segmented-pill-active font-semibold' : 'wb-btn font-medium'
              }`}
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

              {tab.docOrigin.scope === 'remote' ? (
                <Cloud
                  size={12.5}
                  className="shrink-0"
                  style={{ color: isActive ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
                />
              ) : (
                <FileText
                  size={12.5}
                  className="shrink-0 opacity-70"
                  style={{ color: isActive ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
                />
              )}

              <span className="truncate text-[12px] leading-none flex-1 min-w-0">
                {title}
              </span>

              {isDirty && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ background: 'var(--wb-warning)' }}
                  aria-label={t('titlebar.dirtyTooltip')}
                />
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleCloseSingleTab(tab.tabId);
                }}
                className={`wb-btn w-4 h-4 rounded-chip flex items-center justify-center shrink-0 transition-opacity ${
                  isActive
                    ? 'opacity-65 hover:opacity-100'
                    : 'opacity-0 group-hover:opacity-75 hover:!opacity-100'
                }`}
                style={{ color: 'var(--wb-text-secondary)' }}
                title={t('docTabs.closeTab')}
                aria-label={t('docTabs.closeTab')}
              >
                <X size={11.5} />
              </button>
            </div>
          );
        })}
      </div>

      <div className="h-4 w-px mx-0.5 shrink-0" style={{ background: 'var(--wb-border)' }} />

      <button
        type="button"
        onClick={handleNewBlankTab}
        className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
        style={{ color: 'var(--wb-text-secondary)' }}
        title={`${t('docTabs.newTab')} (${formatShortcutLabel('Mod+N', osPlatform)})`}
        aria-label={t('docTabs.newTab')}
      >
        <Plus size={14.5} />
      </button>

      {contextMenu &&
        menuPos &&
        portalRoot &&
        createPortal(
          <div
            ref={menuRef}
            data-context-menu="true"
            className="fixed w-[204px] rounded-panel p-1.5 wb-acrylic-menu z-[65] mf-animate-in space-y-0.5"
            style={{ top: `${menuPos.top}px`, left: `${menuPos.left}px` }}
          >
            <button
              type="button"
              onClick={() => {
                const id = contextMenu.tabId;
                setContextMenu(null);
                handleCloseSingleTab(id);
              }}
              className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between gap-2 text-left"
            >
              <span>{t('docTabs.closeTab')}</span>
            </button>
            <button
              type="button"
              disabled={tabs.length <= 1}
              onClick={() => {
                const id = contextMenu.tabId;
                setContextMenu(null);
                handleCloseOtherTabs(id);
              }}
              className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between gap-2 text-left disabled:opacity-40 disabled:pointer-events-none"
            >
              <span>{t('docTabs.closeOthers')}</span>
            </button>
            <button
              type="button"
              disabled={contextMenu.tabIndex >= tabs.length - 1}
              onClick={() => {
                const id = contextMenu.tabId;
                setContextMenu(null);
                handleCloseRightTabs(id);
              }}
              className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between gap-2 text-left disabled:opacity-40 disabled:pointer-events-none"
            >
              <span>{t('docTabs.closeRight')}</span>
            </button>
          </div>,
          portalRoot
        )}
    </nav>
  );
};
