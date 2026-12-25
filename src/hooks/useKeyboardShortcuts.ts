import { useEffect } from 'react';
import { t } from '../core/i18n';
import { getAdjacentDocumentTabId } from '../core/model/documentTabs';
import { createEmptyWorkbook } from '../core/model/factory';
import { findNearestNodeInDirection } from '../core/model/treeUtils';
import type { LayoutResult } from '../core/model/types';
import { useUIStore } from '../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../store/useWorkbookStore';

export type EffectiveOS = 'darwin' | 'win32' | 'linux';

export function resolveEffectiveOS(osPlatform: string): EffectiveOS {
  if (osPlatform === 'darwin' || osPlatform === 'win32' || osPlatform === 'linux') {
    return osPlatform;
  }
  if (typeof navigator !== 'undefined') {
    const uaDataPlatform = (
      navigator as Navigator & { userAgentData?: { platform?: string } }
    ).userAgentData?.platform;
    const probe = `${uaDataPlatform || ''} ${navigator.platform || ''} ${navigator.userAgent || ''}`;
    if (/Mac|iPhone|iPad|iPod|Darwin/i.test(probe)) return 'darwin';
    if (/Linux|X11|CrOS/i.test(probe) && !/Android/i.test(probe)) return 'linux';
  }
  return 'win32';
}

export function isApplePlatform(osPlatform: string): boolean {
  return resolveEffectiveOS(osPlatform) === 'darwin';
}

export function isPrimaryModKey(
  e: Pick<KeyboardEvent, 'metaKey' | 'ctrlKey'> & {
    getModifierState?: (keyArg: 'AltGraph') => boolean;
  },
  osPlatform: string
): boolean {
  // Ignore AltGr on European Windows/Linux keyboard layouts (fires ctrlKey + altKey)
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) {
    return false;
  }
  const os = resolveEffectiveOS(osPlatform);
  if (os === 'darwin') {
    return e.metaKey && !e.ctrlKey;
  }
  // Windows & Linux: Ctrl is primary modifier; never let Win/Super (metaKey) trigger app shortcuts
  return e.ctrlKey && !e.metaKey;
}

export function matchesShortcutKey(
  e: Pick<KeyboardEvent, 'key' | 'code'>,
  keyChar: string,
  code?: string
): boolean {
  if (e.key.toLowerCase() === keyChar.toLowerCase()) return true;
  if (code && e.code === code) return true;
  return false;
}

export function getModKeyLabel(osPlatform: string): string {
  return isApplePlatform(osPlatform) ? '⌘' : 'Ctrl';
}

export function getModPrefix(osPlatform: string): string {
  return isApplePlatform(osPlatform) ? '⌘' : 'Ctrl+';
}

export function formatShortcutLabel(key: string, osPlatform: string): string {
  const os = resolveEffectiveOS(osPlatform);
  const apple = os === 'darwin';
  const redoLabel = apple ? '⌘⇧Z' : os === 'linux' ? 'Ctrl+Shift+Z' : 'Ctrl+Y';
  const deleteLabel = apple ? '⌫ / ⌦' : 'Delete / Backspace';

  let out = key
    .replace(/Mod\+Redo/g, redoLabel)
    .replace(/\bDeleteKey\b/g, deleteLabel);

  if (apple) {
    // Spaced or gesture combinations (e.g. "Shift + 左键拖拽", "Mod+滚轮", "Shift+Wheel")
    // Note: exclude arrow/key symbols like ↑↓←→ so "Alt+↑" formats tightly as "⌥↑"
    out = out
      .replace(/\bMod\s*\+\s*(?=[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]|(?:Wheel|Drag|Click|Scroll|Left|Right|Middle)\b)/gi, '⌘ + ')
      .replace(/\bShift\s*\+\s*(?=[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]|(?:Wheel|Drag|Click|Scroll|Left|Right|Middle)\b)/gi, '⇧ + ')
      .replace(/\bAlt\s*\+\s*(?=[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]|(?:Wheel|Drag|Click|Scroll|Left|Right|Middle)\b)/gi, '⌥ + ')
      .replace(/\bCtrl\s*\+\s*(?=[\u3040-\u30FF\u3400-\u9FFF\uAC00-\uD7AF]|(?:Wheel|Drag|Click|Scroll|Left|Right|Middle)\b)/gi, '⌃ + ');

    out = out
      .replace(/Mod\+/g, '⌘')
      .replace(/Shift\+/g, '⇧')
      .replace(/Alt\+/g, '⌥')
      .replace(/Ctrl\+/g, '⌃')
      .replace(/(^|[\s/⌘⇧⌥⌃])Enter\b/g, '$1↩')
      .replace(/(^|[\s/⌘⇧⌥⌃])Tab\b/g, '$1⇥')
      .replace(/(^|[\s/⌘⇧⌥⌃])Esc(?:ape)?\b/g, '$1⎋')
      .replace(/(^|[\s/⌘⇧⌥⌃])Del(?:ete)?\b/g, '$1⌫')
      .replace(/(^|[\s/⌘⇧⌥⌃])Backspace\b/g, '$1⌫');
  } else {
    out = out
      .replace(/Mod\+/g, 'Ctrl+')
      .replace(/⌘/g, 'Ctrl+')
      .replace(/⇧/g, 'Shift+')
      .replace(/⌥/g, 'Alt+')
      .replace(/⌃/g, 'Ctrl+')
      .replace(/↩/g, 'Enter')
      .replace(/⇥/g, 'Tab')
      .replace(/⎋/g, 'Esc')
      .replace(/⌫/g, 'Backspace')
      .replace(/⌦/g, 'Delete')
      .replace(/\+\+/g, '+');
  }
  return out;
}

export type ShortcutDisplayToken =
  | { kind: 'key'; label: string }
  | { kind: 'sep'; label: string }
  | { kind: 'text'; label: string };

const MAC_MOD_SET = new Set(['⌘', '⇧', '⌥', '⌃']);
const SINGLE_KEY_SYMBOL_RE = /^[⌘⇧⌥⌃⌫⌦↩⇥⎋↑↓←→/\\,\][=+-]$/;
const NAMED_KEY_RE = /^(?:Ctrl|Shift|Alt|Cmd|Option|Space|Tab|Enter|Return|Esc|Escape|Delete|Backspace|Del|F[1-9]|F1[0-2]|[A-Z0-9])$/;
const WIN_CHORD_RE = /^(?:Ctrl|Shift|Alt)\+(?:(?:Ctrl|Shift|Alt)\+)*(?:F[1-9]|F1[0-2]|Enter|Tab|Esc|Space|Delete|Backspace|Del|[0-9][–-][0-9]|[A-Z0-9↑↓←→/\\,\][=+-])$/;
const MAC_CHORD_RE = /^[⌘⇧⌥⌃]+(?:F[1-9]|F1[0-2]|Space|[0-9][–-][0-9]|[A-Z0-9⌫⌦↩⇥⎋↑↓←→/\\,\][=+-])$/;

function tokenizeShortcutSegment(segment: string): ShortcutDisplayToken[] {
  const trimmed = segment.trim();
  if (!trimmed) return [];

  if (MAC_CHORD_RE.test(trimmed)) {
    const tokens: ShortcutDisplayToken[] = [];
    let i = 0;
    while (i < trimmed.length && MAC_MOD_SET.has(trimmed[i])) {
      tokens.push({ kind: 'key', label: trimmed[i] });
      i += 1;
    }
    const rest = trimmed.slice(i);
    if (rest) tokens.push({ kind: 'key', label: rest });
    return tokens;
  }

  if (WIN_CHORD_RE.test(trimmed)) {
    return trimmed.split('+').map((part) => ({ kind: 'key', label: part }));
  }

  if (SINGLE_KEY_SYMBOL_RE.test(trimmed) || NAMED_KEY_RE.test(trimmed)) {
    return [{ kind: 'key', label: trimmed }];
  }

  // Handle arrow cluster "↑ ↓ ← →"
  const spaceParts = trimmed.split(/\s+/);
  if (spaceParts.length > 1 && spaceParts.every((p) => SINGLE_KEY_SYMBOL_RE.test(p))) {
    return spaceParts.map((p) => ({ kind: 'key', label: p }));
  }

  // Handle "⌘ + 滚轮", "Shift + 左键拖拽", "Ctrl+Wheel" etc.
  const plusGestureMatch = trimmed.match(/^([⌘⇧⌥⌃]|Ctrl|Shift|Alt)\s*\+\s*(.+)$/);
  if (plusGestureMatch) {
    const modPart = plusGestureMatch[1];
    const rhs = plusGestureMatch[2].trim();
    if (NAMED_KEY_RE.test(rhs) || SINGLE_KEY_SYMBOL_RE.test(rhs)) {
      return [
        { kind: 'key', label: modPart },
        { kind: 'key', label: rhs }
      ];
    }
    return [
      { kind: 'key', label: modPart },
      { kind: 'sep', label: '+' },
      { kind: 'text', label: rhs }
    ];
  }

  // Handle mixed prose + key chord, e.g. "编辑时 ⇧↩", "Shift+Enter while editing", "編集中に ⇧↩"
  const inlineParts = trimmed.split(/\s+/);
  if (inlineParts.length > 1) {
    const out: ShortcutDisplayToken[] = [];
    let textBuf: string[] = [];
    let foundKey = false;
    const flushText = () => {
      if (textBuf.length > 0) {
        out.push({ kind: 'text', label: textBuf.join(' ') });
        textBuf = [];
      }
    };
    for (const part of inlineParts) {
      if (MAC_CHORD_RE.test(part) || WIN_CHORD_RE.test(part)) {
        foundKey = true;
        flushText();
        out.push(...tokenizeShortcutSegment(part));
      } else {
        textBuf.push(part);
      }
    }
    flushText();
    if (foundKey) return out;
  }

  return [{ kind: 'text', label: trimmed }];
}

export function parseShortcutTokens(key: string, osPlatform: string): ShortcutDisplayToken[] {
  const formatted = formatShortcutLabel(key, osPlatform).trim();
  if (!formatted) return [];
  if (formatted === '/') return [{ kind: 'key', label: '/' }];

  const segments = formatted.split(/\s+\/\s+/);
  const tokens: ShortcutDisplayToken[] = [];
  segments.forEach((seg, idx) => {
    if (idx > 0) {
      tokens.push({ kind: 'sep', label: '/' });
    }
    tokens.push(...tokenizeShortcutSegment(seg));
  });

  // If the entire expression contains no keyboard keys at all (pure mouse hint),
  // collapse back into a single clean text token so slash lists stay tidy.
  if (!tokens.some((tok) => tok.kind === 'key')) {
    return [{ kind: 'text', label: formatted }];
  }
  return tokens;
}

export function useGlobalKeyboardShortcuts(): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;

      const ui = useUIStore.getState();
      if (ui.activeModal === 'authModal') return;
      if (ui.pitchModeOpen) return;

      if (e.key === 'F5') {
        if (!useWorkbookStore.getState().hasOpenDocument) return;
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

      const isMod = isPrimaryModKey(e, ui.osPlatform);
      if (!isMod || e.altKey) return;

      const wb = useWorkbookStore.getState();

      if (matchesShortcutKey(e, 'k', 'KeyK') && !e.shiftKey) {
        e.preventDefault();
        ui.openCommandPalette();
        return;
      }
      if (matchesShortcutKey(e, 'f', 'KeyF') && e.shiftKey) {
        e.preventDefault();
        ui.toggleZenMode();
        return;
      }
      if (matchesShortcutKey(e, 'o', 'KeyO') && e.shiftKey) {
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
      if (matchesShortcutKey(e, 'l', 'KeyL') && e.shiftKey) {
        e.preventDefault();
        ui.setFilterOpen(!ui.filterOpen);
        return;
      }

      if (
        e.shiftKey &&
        (matchesShortcutKey(e, '[', 'BracketLeft') || e.key === '{')
      ) {
        if (wb.tabs.length >= 2) {
          e.preventDefault();
          const prevId = getAdjacentDocumentTabId(wb.tabs, wb.activeTabId, -1);
          if (prevId) wb.switchDocumentTab(prevId);
        }
        return;
      }
      if (
        e.shiftKey &&
        (matchesShortcutKey(e, ']', 'BracketRight') || e.key === '}')
      ) {
        if (wb.tabs.length >= 2) {
          e.preventDefault();
          const nextId = getAdjacentDocumentTabId(wb.tabs, wb.activeTabId, 1);
          if (nextId) wb.switchDocumentTab(nextId);
        }
        return;
      }
      if (matchesShortcutKey(e, 's', 'KeyS')) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        void wb.saveWorkbook(e.shiftKey);
        return;
      }
      if (
        matchesShortcutKey(e, 'w', 'KeyW') &&
        (e.shiftKey || ui.platformKind === 'electron')
      ) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        ui.requestWithDirtyGuard(
          wb.dirty,
          t('unsaved.actionCloseDoc'),
          () => {
            useWorkbookStore.getState().closeCurrentDocument();
            ui.closeAllModals();
            ui.showToast(t('toasts.docClosed'));
          },
          { variant: 'close' }
        );
        return;
      }
      if (matchesShortcutKey(e, 'o', 'KeyO') && !e.shiftKey) {
        e.preventDefault();
        void wb.openWorkbookFromPicker().then((ok) => {
          if (ok) ui.closeAllModals();
        });
        return;
      }
      if (matchesShortcutKey(e, 'j', 'KeyJ') && !e.shiftKey) {
        e.preventDefault();
        ui.toggleAiPanel();
        return;
      }
      if (matchesShortcutKey(e, 'g', 'KeyG') && e.shiftKey) {
        e.preventDefault();
        ui.openModal('aiGenerate');
        return;
      }
      if (matchesShortcutKey(e, 'p', 'KeyP') && !e.shiftKey) {
        e.preventDefault();
        ui.toggleModal('quickSwitcher');
        return;
      }
      if (matchesShortcutKey(e, '\\', 'Backslash') && !e.shiftKey) {
        e.preventDefault();
        ui.toggleWorkspaceSidebar();
        return;
      }
      if (matchesShortcutKey(e, 'h', 'KeyH') && e.shiftKey) {
        e.preventDefault();
        ui.toggleModal('home');
        return;
      }
      if (matchesShortcutKey(e, 'n', 'KeyN') && !e.shiftKey) {
        e.preventDefault();
        wb.openTabFromWorkbook(
          createEmptyWorkbook(t('defaults.centralTopic')),
          t('defaults.untitledMap'),
          undefined,
          { forceNew: true }
        );
        ui.closeAllModals();
        return;
      }
      if (matchesShortcutKey(e, 'e', 'KeyE') && !e.shiftKey) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        ui.openModal('exportCenter');
        return;
      }
      if (matchesShortcutKey(e, '/', 'Slash') && !e.shiftKey) {
        e.preventDefault();
        ui.toggleModal('shortcuts');
        return;
      }
      if (matchesShortcutKey(e, ',', 'Comma') && !e.shiftKey) {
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
      if (!wb.hasOpenDocument) return;

      const active = document.activeElement;
      const isInputFocused =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        (active instanceof HTMLElement && active.isContentEditable);

      const isMod = isPrimaryModKey(e, ui.osPlatform);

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
      if (isMod && !e.altKey) {
        if (matchesShortcutKey(e, 'f', 'KeyF') && !e.shiftKey) {
          e.preventDefault();
          ui.setSearchOpen(true);
          return;
        }
        if (matchesShortcutKey(e, '0', 'Digit0') && !e.shiftKey) {
          e.preventDefault();
          ui.setViewport({ panX: 0, panY: 0, scale: 1 });
          return;
        }
        if (matchesShortcutKey(e, '1', 'Digit1') && !e.shiftKey) {
          e.preventDefault();
          onFitCanvas();
          return;
        }
        if (e.key === '=' || e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          ui.setViewport({ scale: ui.viewport.scale * 1.15 });
          return;
        }
        if (e.key === '-' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          ui.setViewport({ scale: ui.viewport.scale / 1.15 });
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
        // Format painter uses Mod+Alt+C / V; use e.code fallback because macOS Option+C/V emits 'ç'/'√'
        if (e.altKey && !e.shiftKey && matchesShortcutKey(e, 'c', 'KeyC')) {
          e.preventDefault();
          if (wb.copyTopicStyle(selectedId)) {
            ui.showToast(t('toasts.styleCopied'));
          }
          return;
        }
        if (e.altKey && !e.shiftKey && matchesShortcutKey(e, 'v', 'KeyV')) {
          e.preventDefault();
          if (wb.pasteTopicStyle(wb.selectedTopicIds)) {
            ui.showToast(t('toasts.stylePasted'));
          }
          return;
        }
        // Fold to depth 1–5 uses Mod+Alt+1..5; e.code Digit1..Digit5 fallback handles macOS Option layouts
        if (e.altKey && !e.shiftKey) {
          for (let level = 1; level <= 5; level++) {
            if (matchesShortcutKey(e, String(level), `Digit${level}`)) {
              e.preventDefault();
              wb.foldToLevel(level);
              ui.showToast(t('toasts.foldedToLevel', { level }));
              return;
            }
          }
        }
        if (e.altKey) return;

        if (matchesShortcutKey(e, 'z', 'KeyZ')) {
          e.preventDefault();
          if (e.shiftKey) wb.redo();
          else wb.undo();
          return;
        }
        if (matchesShortcutKey(e, 'y', 'KeyY') && !e.shiftKey) {
          e.preventDefault();
          wb.redo();
          return;
        }
        if (
          matchesShortcutKey(e, 'a', 'KeyA') &&
          !e.shiftKey &&
          (ui.viewMode === 'mindmap' || ui.viewMode === 'split')
        ) {
          e.preventDefault();
          const ids = wb.selectAllTopics();
          if (ids.length > 1) {
            ui.showToast(t('toasts.allSelected', { count: ids.length }));
          }
          return;
        }
        if (matchesShortcutKey(e, 'd', 'KeyD') && e.shiftKey) {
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
        if (matchesShortcutKey(e, 'c', 'KeyC') && !e.shiftKey) {
          e.preventDefault();
          wb.copySelected();
          ui.showToast(t('toasts.copiedTopic'));
          return;
        }
        if (matchesShortcutKey(e, 'x', 'KeyX') && !e.shiftKey) {
          e.preventDefault();
          wb.cutSelected();
          return;
        }
        if (matchesShortcutKey(e, 'v', 'KeyV') && !e.shiftKey) {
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
        if (matchesShortcutKey(e, 'b', 'KeyB') && !e.shiftKey) {
          e.preventDefault();
          wb.toggleBoundaryOnSelected();
          return;
        }
        if (matchesShortcutKey(e, ']', 'BracketRight') && !e.shiftKey) {
          e.preventDefault();
          wb.toggleSummaryOnSelected();
          return;
        }
        if (matchesShortcutKey(e, 'l', 'KeyL') && !e.shiftKey) {
          e.preventDefault();
          ui.setRelationDraftFromId(selectedId);
          return;
        }
        if (e.key === 'Enter' && !e.shiftKey) {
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
