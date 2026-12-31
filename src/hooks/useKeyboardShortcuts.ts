import { useEffect } from 'react';
import { t } from '../core/i18n';
import { getAdjacentDocumentTabId } from '../core/model/documentTabs';
import { createEmptyWorkbook } from '../core/model/factory';
import { findNearestNodeInDirection } from '../core/model/treeUtils';
import type { LayoutResult } from '../core/model/types';
import {
  getEffectiveShortcutSpec,
  isSafeInTextInputShortcut,
  matchesResolvedShortcut,
  type ShortcutActionId
} from '../core/ui/shortcutRegistry';
import { useUIStore } from '../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../store/useWorkbookStore';

export type EffectiveOS = 'darwin' | 'win32' | 'linux';

export interface EditableElementLike {
  tagName?: string;
  isContentEditable?: boolean;
  closest?: (selector: string) => unknown;
}

export function isEditableElement(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false;
  const candidate = el as EditableElementLike;
  const tag = typeof candidate.tagName === 'string' ? candidate.tagName.toUpperCase() : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  if (candidate.isContentEditable) {
    return true;
  }
  if (typeof candidate.closest === 'function') {
    try {
      if (candidate.closest('[contenteditable="true"], [contenteditable=""]')) {
        return true;
      }
    } catch {
      // ignore selector errors on non-standard nodes
    }
  }
  return false;
}

export function isEditableKeyboardEvent(
  e: Pick<Event, 'target'> | null | undefined,
  activeElement?: unknown
): boolean {
  const active =
    activeElement !== undefined
      ? activeElement
      : typeof document !== 'undefined'
        ? document.activeElement
        : null;
  return isEditableElement(active) || isEditableElement(e?.target);
}

export function isImeComposingKeyEvent(e: {
  isComposing?: boolean;
  keyCode?: number;
  nativeEvent?: { isComposing?: boolean; keyCode?: number };
}): boolean {
  return Boolean(
    e.isComposing ||
      e.keyCode === 229 ||
      e.nativeEvent?.isComposing ||
      e.nativeEvent?.keyCode === 229
  );
}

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
    .replace(/\bDeleteKey\b/g, deleteLabel)
    .replace(/\bArrowUp\b/g, '↑')
    .replace(/\bArrowDown\b/g, '↓')
    .replace(/\bArrowLeft\b/g, '←')
    .replace(/\bArrowRight\b/g, '→');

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
const SINGLE_KEY_SYMBOL_RE = /^[⌘⇧⌥⌃⌫⌦↩⇥⎋↑↓←→/\\,\][=+.;'`-]$/;
const NAMED_KEY_RE = /^(?:Ctrl|Shift|Alt|Cmd|Option|Space|Tab|Enter|Return|Esc|Escape|Delete|Backspace|Del|Home|End|PageUp|PageDown|F[1-9]|F1[0-2]|[A-Z0-9])$/;
const WIN_CHORD_RE = /^(?:Ctrl|Shift|Alt)\+(?:(?:Ctrl|Shift|Alt)\+)*(?:F[1-9]|F1[0-2]|Enter|Tab|Esc|Space|Delete|Backspace|Del|Home|End|PageUp|PageDown|[0-9][–-][0-9]|[A-Z0-9↑↓←→/\\,\][=+.;'`-])$/;
const MAC_CHORD_RE = /^[⌘⇧⌥⌃]+(?:F[1-9]|F1[0-2]|Space|Home|End|PageUp|PageDown|[0-9][–-][0-9]|[A-Z0-9⌫⌦↩⇥⎋↑↓←→/\\,\][=+.;'`-])$/;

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

export function handleGlobalKeyDown(e: KeyboardEvent): void {
  if (e.defaultPrevented || isImeComposingKeyEvent(e)) return;

  const ui = useUIStore.getState();
  if (ui.activeModal === 'authModal') return;
  if (ui.pitchModeOpen) return;

  if (e.key === 'Escape') {
    if (ui.activeModal !== 'none') {
      e.preventDefault();
      e.stopImmediatePropagation?.();
      ui.closeModal();
    }
    return;
  }

  const isInputFocused = isEditableKeyboardEvent(e);

      const wb = useWorkbookStore.getState();
      const overrides = ui.customShortcuts;
      const os = ui.osPlatform;

      const matchGlobalAction = (actionId: ShortcutActionId): boolean => {
        const spec = getEffectiveShortcutSpec(actionId, overrides);
        if (isInputFocused && !isSafeInTextInputShortcut(spec)) {
          return false;
        }
        return matchesResolvedShortcut(e, actionId, overrides, os);
      };

      if (matchGlobalAction('pitchMode')) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        ui.openPitchMode(0);
        return;
      }
      if (matchGlobalAction('commandPalette')) {
        e.preventDefault();
        ui.openCommandPalette();
        return;
      }
      if (matchGlobalAction('quickSwitcher')) {
        e.preventDefault();
        ui.toggleModal('quickSwitcher');
        return;
      }
      if (matchGlobalAction('zenMode')) {
        e.preventDefault();
        ui.toggleZenMode();
        return;
      }
      if (matchGlobalAction('toggleWorkspace')) {
        e.preventDefault();
        ui.toggleWorkspaceSidebar();
        return;
      }
      if (matchGlobalAction('toggleAiPanel')) {
        e.preventDefault();
        ui.toggleAiPanel();
        return;
      }
      if (matchGlobalAction('newDoc')) {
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
      if (matchGlobalAction('saveDoc')) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        void wb.saveWorkbook(false);
        return;
      }

      const closeDocCustomized = Boolean(overrides.closeDoc);
      const matchedCloseDoc = closeDocCustomized
        ? matchGlobalAction('closeDoc')
        : (ui.platformKind === 'electron' && matchGlobalAction('closeDoc')) ||
          (isPrimaryModKey(e, os) &&
            !e.altKey &&
            e.shiftKey &&
            matchesShortcutKey(e, 'w', 'KeyW'));
      if (matchedCloseDoc) {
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

      if (matchGlobalAction('prevDocTab')) {
        if (wb.tabs.length >= 2) {
          e.preventDefault();
          const prevId = getAdjacentDocumentTabId(wb.tabs, wb.activeTabId, -1);
          if (prevId) wb.switchDocumentTab(prevId);
        }
        return;
      }
      if (matchGlobalAction('nextDocTab')) {
        if (wb.tabs.length >= 2) {
          e.preventDefault();
          const nextId = getAdjacentDocumentTabId(wb.tabs, wb.activeTabId, 1);
          if (nextId) wb.switchDocumentTab(nextId);
        }
        return;
      }
      if (matchGlobalAction('viewMindmap')) {
        e.preventDefault();
        ui.setViewMode('mindmap');
        return;
      }
      if (matchGlobalAction('viewSplit')) {
        e.preventDefault();
        ui.setViewMode('split');
        return;
      }
      if (matchGlobalAction('viewOutline')) {
        e.preventDefault();
        ui.setViewMode('outline');
        return;
      }
      if (matchGlobalAction('viewGantt')) {
        e.preventDefault();
        ui.setViewMode('gantt');
        return;
      }
      if (matchGlobalAction('viewKanban')) {
        e.preventDefault();
        ui.setViewMode('kanban');
        return;
      }
      if (matchGlobalAction('shortcuts')) {
        e.preventDefault();
        ui.toggleModal('shortcuts');
        return;
      }
      if (matchGlobalAction('settings')) {
        e.preventDefault();
        ui.toggleModal('settings');
        return;
      }

      const isMod = isPrimaryModKey(e, ui.osPlatform);
      if (!isMod || e.altKey) return;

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
      if (matchesShortcutKey(e, 's', 'KeyS') && e.shiftKey) {
        if (!wb.hasOpenDocument) return;
        e.preventDefault();
        void wb.saveWorkbook(true);
        return;
      }
      if (matchesShortcutKey(e, 'o', 'KeyO') && !e.shiftKey) {
        e.preventDefault();
        void wb.openWorkbookFromPicker().then((ok) => {
          if (ok) ui.closeAllModals();
        });
        return;
      }
      if (matchesShortcutKey(e, 'g', 'KeyG') && e.shiftKey) {
        e.preventDefault();
        ui.openModal('aiGenerate');
        return;
      }
      if (matchesShortcutKey(e, 'h', 'KeyH') && e.shiftKey) {
        e.preventDefault();
        ui.toggleModal('home');
        return;
      }
    if (matchesShortcutKey(e, 'e', 'KeyE') && !e.shiftKey) {
      if (!wb.hasOpenDocument) return;
      e.preventDefault();
      ui.openModal('exportCenter');
    }
}

export function useGlobalKeyboardShortcuts(): void {
  useEffect(() => {
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, []);
}

export function handleCanvasKeyDown(
  e: KeyboardEvent,
  getLayout: () => LayoutResult | null,
  onFitCanvas: () => void
): void {
  if (e.defaultPrevented || isImeComposingKeyEvent(e)) return;

  const ui = useUIStore.getState();
  if (ui.activeModal !== 'none' || ui.pitchModeOpen) return;
  const wb = useWorkbookStore.getState();
  if (!wb.hasOpenDocument) return;

  const isInputFocused = isEditableKeyboardEvent(e);

  const isMod = isPrimaryModKey(e, ui.osPlatform);

  if (e.key === 'Escape') {
    if (ui.notePopoverTopicId) {
      e.preventDefault();
      ui.setNotePopoverTopicId(null);
      return;
    }
    if (ui.linkPopoverTopicId) {
      e.preventDefault();
      ui.setLinkPopoverTopicId(null);
      return;
    }
    if (ui.commentPopoverTopicId) {
      e.preventDefault();
      ui.setCommentPopoverTopicId(null);
      return;
    }
    if (ui.commentCenterOpen) {
      if (!isInputFocused) {
        e.preventDefault();
        ui.setCommentCenterOpen(false);
      }
      return;
    }
    if (ui.editingRelationshipId) {
      e.preventDefault();
      ui.setEditingRelationshipId(null);
      return;
    }
    if (ui.editingBoundary) {
      e.preventDefault();
      ui.setEditingBoundary(null);
      return;
    }
    if (ui.editingCalloutTopicId) {
      e.preventDefault();
      ui.setEditingCalloutTopicId(null);
      return;
    }
    if (ui.searchOpen) {
      e.preventDefault();
      ui.setSearchOpen(false);
      return;
    }
    if (ui.filterOpen) {
      e.preventDefault();
      ui.setFilterOpen(false);
      return;
    }
    if (ui.relationDraftFromId) {
      e.preventDefault();
      ui.setRelationDraftFromId(null);
      return;
    }
    if (ui.contextMenu) {
      e.preventDefault();
      ui.setContextMenu(null);
      return;
    }
    if (wb.editingTopicId) {
      e.preventDefault();
      wb.setEditingTopic(null);
      return;
    }
    if (wb.selectedTopicIds.length > 0) {
      e.preventDefault();
      wb.clearSelection();
      return;
    }
    if (ui.drillRootTopicId) {
      e.preventDefault();
      ui.setDrillRootTopicId(null);
      return;
    }
    if (ui.zenMode) {
      e.preventDefault();
      ui.setZenMode(false);
    }
    return;
  }

  // Canvas-level customizable viewport & search shortcuts
  const overrides = ui.customShortcuts;
  const os = ui.osPlatform;
  const matchCanvasAction = (actionId: ShortcutActionId): boolean => {
    const spec = getEffectiveShortcutSpec(actionId, overrides);
    if (isInputFocused && !isSafeInTextInputShortcut(spec)) {
      return false;
    }
    return matchesResolvedShortcut(e, actionId, overrides, os);
  };

  if (matchCanvasAction('search')) {
    e.preventDefault();
    ui.setSearchOpen(true);
    return;
  }
  if (matchCanvasAction('zoomReset')) {
    e.preventDefault();
    ui.setViewport({ panX: 0, panY: 0, scale: 1 });
    return;
  }
  if (matchCanvasAction('fitView')) {
    e.preventDefault();
    onFitCanvas();
    return;
  }
  if (matchCanvasAction('zoomIn')) {
    e.preventDefault();
    ui.setViewport({ scale: ui.viewport.scale * 1.15 });
    return;
  }
  if (matchCanvasAction('zoomOut')) {
    e.preventDefault();
    ui.setViewport({ scale: ui.viewport.scale / 1.15 });
    return;
  }

  if (
    isInputFocused ||
    wb.editingTopicId ||
    ui.editingRelationshipId ||
    ui.editingBoundary ||
    ui.editingCalloutTopicId ||
    ui.activeModal !== 'none'
  ) {
    return;
  }

      const sheet = getActiveSheetFromWorkbook(wb.workbook);
      const selectedId = wb.selectedTopicIds[0] || sheet.rootTopic.id;

      // Customizable topic editing shortcuts
      if (ui.viewMode === 'mindmap' || ui.viewMode === 'split') {
        if (matchesResolvedShortcut(e, 'addParent', overrides, os)) {
          e.preventDefault();
          wb.addParentTopic(selectedId);
          return;
        }
        if (matchesResolvedShortcut(e, 'addFloating', overrides, os)) {
          e.preventDefault();
          wb.addFloatingTopic(undefined, true);
          return;
        }
        if (matchesResolvedShortcut(e, 'addChild', overrides, os)) {
          e.preventDefault();
          wb.addChildTopic(selectedId, true);
          return;
        }
        if (matchesResolvedShortcut(e, 'addSibling', overrides, os)) {
          e.preventDefault();
          wb.addSiblingTopic(selectedId, false, true);
          return;
        }
        if (matchesResolvedShortcut(e, 'toggleFold', overrides, os)) {
          e.preventDefault();
          if (selectedId !== sheet.rootTopic.id) {
            wb.toggleFold(selectedId);
          }
          return;
        }
      }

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
      }

      if (ui.viewMode !== 'mindmap' && ui.viewMode !== 'split') return;

      // Alt + Up/Down reorders sibling node
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        wb.reorderSibling(selectedId, e.key === 'ArrowUp' ? -1 : 1);
        return;
      }

      if (e.key === 'Enter' && e.shiftKey) {
        e.preventDefault();
        wb.addSiblingTopic(selectedId, true, true);
        return;
      }

      if (e.key === ' ' || e.key === 'F2') {
        e.preventDefault();
        wb.setEditingTopic(selectedId);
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
}

export function useKeyboardShortcuts(
  getLayout: () => LayoutResult | null,
  onFitCanvas: () => void
): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      handleCanvasKeyDown(e, getLayout, onFitCanvas);
    };

    const onPaste = (e: ClipboardEvent) => {
      const ui = useUIStore.getState();
      const wb = useWorkbookStore.getState();
      const isInputFocused = isEditableKeyboardEvent(e);

      if (
        isInputFocused ||
        wb.editingTopicId ||
        ui.editingRelationshipId ||
        ui.editingBoundary ||
        ui.editingCalloutTopicId ||
        ui.activeModal !== 'none'
      ) {
        return;
      }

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
