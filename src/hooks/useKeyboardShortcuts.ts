import { useEffect } from 'react';
import { t } from '../core/i18n';
import { findNearestNodeInDirection } from '../core/model/treeUtils';
import type { LayoutResult } from '../core/model/types';
import { useUIStore } from '../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../store/useWorkbookStore';

export function formatShortcutLabel(key: string, osPlatform: string): string {
  const mod = osPlatform === 'darwin' ? '⌘' : 'Ctrl+';
  return key.replace(/Mod\+/g, mod);
}

export function useGlobalKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;

      const ui = useUIStore.getState();
      if (ui.activeModal === 'authModal') return;
      if (ui.pitchModeOpen) return;

      if (e.key === 'F5') {
        e.preventDefault();
        ui.openPitchMode(0);
        return;
      }

      if (e.key === 'Escape') {
        if (ui.activeModal !== 'none') {
          e.preventDefault();
          ui.closeModal();
        }
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod) return;

      const wb = useWorkbookStore.getState();
      const k = e.key.toLowerCase();

      if (k === 'k') {
        e.preventDefault();
        ui.openCommandPalette();
        return;
      }
      if (k === 'f' && e.shiftKey) {
        e.preventDefault();
        ui.toggleZenMode();
        return;
      }
      if (k === 'o' && e.shiftKey) {
        e.preventDefault();
        const order: Array<'mindmap' | 'split' | 'outline' | 'gantt' | 'kanban'> = [
          'mindmap',
          'split',
          'outline',
          'gantt',
          'kanban'
        ];
        const next = order[(order.indexOf(ui.viewMode) + 1) % order.length];
        ui.setViewMode(next);
        return;
      }
      if (k === 'l' && e.shiftKey) {
        e.preventDefault();
        ui.setFilterOpen(!ui.filterOpen);
        return;
      }

      if (k === 's') {
        e.preventDefault();
        void wb.saveWorkbook(e.shiftKey);
        return;
      }
      if (k === 'o') {
        e.preventDefault();
        ui.requestWithDirtyGuard(wb.dirty, t('unsaved.actionOpenPicker'), async () => {
          const ok = await wb.openWorkbookFromPicker();
          if (ok) ui.closeAllModals();
        });
        return;
      }
      if (k === 'j') {
        e.preventDefault();
        ui.toggleAiPanel();
        return;
      }
      if (k === 'g' && e.shiftKey) {
        e.preventDefault();
        ui.openModal('aiGenerate');
        return;
      }
      if (k === 'p') {
        e.preventDefault();
        ui.toggleModal('quickSwitcher');
        return;
      }
      if (e.key === '\\') {
        e.preventDefault();
        ui.toggleWorkspaceSidebar();
        return;
      }
      if (k === 'h' && e.shiftKey) {
        e.preventDefault();
        ui.toggleModal('home');
        return;
      }
      if (k === 'n') {
        e.preventDefault();
        ui.openModal('templates');
        return;
      }
      if (k === 'e') {
        e.preventDefault();
        ui.openModal('exportCenter');
        return;
      }
      if (e.key === '/') {
        e.preventDefault();
        ui.toggleModal('shortcuts');
        return;
      }
      if (e.key === ',') {
        e.preventDefault();
        ui.toggleModal('settings');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}

export function useKeyboardShortcuts(
  getLayout: () => LayoutResult | null,
  onFitCanvas: () => void
): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;

      const ui = useUIStore.getState();
      if (ui.activeModal !== 'none' || ui.pitchModeOpen) return;
      const wb = useWorkbookStore.getState();

      const active = document.activeElement;
      const isInputFocused =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);

      const isMod = e.metaKey || e.ctrlKey;

      if (e.key === 'Escape') {
        if (ui.notePopoverTopicId) {
          ui.setNotePopoverTopicId(null);
          return;
        }
        if (ui.linkPopoverTopicId) {
          ui.setLinkPopoverTopicId(null);
          return;
        }
        if (ui.commentPopoverTopicId) {
          ui.setCommentPopoverTopicId(null);
          return;
        }
        if (ui.editingRelationshipId) {
          ui.setEditingRelationshipId(null);
          return;
        }
        if (ui.editingBoundary) {
          ui.setEditingBoundary(null);
          return;
        }
        if (ui.searchOpen) {
          ui.setSearchOpen(false);
          return;
        }
        if (ui.filterOpen) {
          ui.setFilterOpen(false);
          return;
        }
        if (ui.relationDraftFromId) {
          ui.setRelationDraftFromId(null);
          return;
        }
        if (ui.contextMenu) {
          ui.setContextMenu(null);
          return;
        }
        if (wb.editingTopicId) {
          wb.setEditingTopic(null);
          return;
        }
        if (wb.selectedTopicIds.length > 0) {
          wb.clearSelection();
          return;
        }
        if (ui.drillRootTopicId) {
          ui.setDrillRootTopicId(null);
          return;
        }
        if (ui.zenMode) {
          ui.setZenMode(false);
        }
        return;
      }

      // Canvas-level Mod shortcuts
      if (isMod) {
        const k = e.key.toLowerCase();
        if (k === 'f' && !e.shiftKey) {
          e.preventDefault();
          ui.setSearchOpen(true);
          return;
        }
        if (k === '0') {
          e.preventDefault();
          ui.setViewport({ panX: 0, panY: 0, scale: 1 });
          return;
        }
        if (k === '1') {
          e.preventDefault();
          onFitCanvas();
          return;
        }
      }

      if (
        isInputFocused ||
        wb.editingTopicId ||
        ui.editingRelationshipId ||
        ui.editingBoundary ||
        ui.activeModal !== 'none'
      ) {
        return;
      }

      const sheet = getActiveSheetFromWorkbook(wb.workbook);
      const selectedId = wb.selectedTopicIds[0] || sheet.rootTopic.id;

      if (isMod) {
        const k = e.key.toLowerCase();
        if (k === 'z') {
          e.preventDefault();
          if (e.shiftKey) wb.redo();
          else wb.undo();
          return;
        }
        if (k === 'y') {
          e.preventDefault();
          wb.redo();
          return;
        }
        if (k === 'a' && (ui.viewMode === 'mindmap' || ui.viewMode === 'split')) {
          e.preventDefault();
          const ids = wb.selectAllTopics();
          if (ids.length > 1) {
            ui.showToast(t('toasts.allSelected', { count: ids.length }));
          }
          return;
        }
        if (k === 'd' && e.shiftKey) {
          e.preventDefault();
          if (ui.drillRootTopicId === selectedId || (ui.drillRootTopicId && selectedId === sheet.rootTopic.id)) {
            ui.setDrillRootTopicId(null);
          } else if (selectedId !== sheet.rootTopic.id) {
            ui.setDrillRootTopicId(selectedId);
            const cur = getLayout()?.nodeMap[selectedId];
            if (cur) ui.showToast(t('toasts.drilledInto', { title: cur.topic.title }));
          } else {
            ui.showToast(t('toasts.drillSelectNonRoot'));
          }
          return;
        }
        if (k === 'c' && e.altKey) {
          e.preventDefault();
          if (wb.copyTopicStyle(selectedId)) {
            ui.showToast(t('toasts.styleCopied'));
          }
          return;
        }
        if (k === 'v' && e.altKey) {
          e.preventDefault();
          if (wb.pasteTopicStyle(wb.selectedTopicIds)) {
            ui.showToast(t('toasts.stylePasted'));
          }
          return;
        }
        if (k === 'c') {
          e.preventDefault();
          wb.copySelected();
          ui.showToast(t('toasts.copiedTopic'));
          return;
        }
        if (k === 'x') {
          e.preventDefault();
          wb.cutSelected();
          return;
        }
        if (k === 'v') {
          e.preventDefault();
          if (navigator.clipboard?.readText) {
            void navigator.clipboard
              .readText()
              .then((txt) => wb.pasteToSelected(txt))
              .catch(() => wb.pasteToSelected());
          } else {
            wb.pasteToSelected();
          }
          return;
        }
        if (k === 'b') {
          e.preventDefault();
          wb.toggleBoundaryOnSelected();
          return;
        }
        if (k === ']') {
          e.preventDefault();
          wb.toggleSummaryOnSelected();
          return;
        }
        if (k === 'l' && !e.shiftKey) {
          e.preventDefault();
          ui.setRelationDraftFromId(selectedId);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          wb.addParentTopic(selectedId);
          return;
        }
      }

      if (ui.viewMode !== 'mindmap' && ui.viewMode !== 'split') return;

      // Alt + Up/Down reorders sibling node
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        wb.reorderSibling(selectedId, e.key === 'ArrowUp' ? -1 : 1);
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        wb.addChildTopic(selectedId, true);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        wb.addSiblingTopic(selectedId, e.shiftKey, true);
        return;
      }

      if (e.key === ' ' || e.key === 'F2') {
        e.preventDefault();
        wb.setEditingTopic(selectedId);
        return;
      }

      if (e.key === '/' && !isMod) {
        e.preventDefault();
        if (selectedId !== sheet.rootTopic.id) {
          wb.toggleFold(selectedId);
        }
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        e.preventDefault();
        wb.deleteSelected();
        return;
      }

      if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        e.preventDefault();
        const layout = getLayout();
        if (!layout) return;
        const dirMap = {
          ArrowUp: 'up',
          ArrowDown: 'down',
          ArrowLeft: 'left',
          ArrowRight: 'right'
        } as const;
        const nextId = findNearestNodeInDirection(layout.nodes, selectedId, dirMap[e.key]);
        if (nextId) {
          wb.selectTopic(nextId, e.shiftKey);
          ui.requestFocusNode(nextId);
        }
        return;
      }

      // Start typing directly on a selected node to edit
      if (!isMod && !e.altKey && e.key.length === 1 && !/^\s$/.test(e.key)) {
        wb.setEditingTopic(selectedId);
      }
    };

    const onPaste = (e: ClipboardEvent) => {
      const ui = useUIStore.getState();
      const wb = useWorkbookStore.getState();
      const active = document.activeElement;
      const isInputFocused =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);

      if (isInputFocused || wb.editingTopicId || ui.activeModal !== 'none') return;

      const files = e.clipboardData?.files;
      if (files && files.length > 0) {
        const imgFile = Array.from(files).find((f) => f.type.startsWith('image/'));
        if (imgFile) {
          e.preventDefault();
          const sheet = getActiveSheetFromWorkbook(wb.workbook);
          const targetId = wb.selectedTopicIds[0] || sheet.rootTopic.id;
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || '');
            const img = new Image();
            img.onload = () => {
              const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
              const w = Math.min(220, Math.max(100, img.naturalWidth));
              const resId = `resources/paste-${Date.now()}.png`;
              wb.setImage(
                targetId,
                {
                  resourceId: resId,
                  width: Math.round(w),
                  height: Math.round(w * ratio),
                  align: 'top'
                },
                { mimeType: imgFile.type, dataUrl }
              );
              ui.showToast(t('toasts.imagePasted'));
            };
            img.src = dataUrl;
          };
          reader.readAsDataURL(imgFile);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onPaste);
    };
  }, [getLayout, onFitCanvas]);
}
