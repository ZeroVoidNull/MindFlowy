import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyWorkbook } from '../src/core/model/factory';
import {
  handleCanvasKeyDown,
  handleGlobalKeyDown,
  isEditableElement,
  isEditableKeyboardEvent,
  isImeComposingKeyEvent
} from '../src/hooks/useKeyboardShortcuts';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

const ROOT_DIR = path.resolve(__dirname, '..');

function makeKeyEvent(
  overrides: Partial<{
    key: string;
    code: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
    isComposing: boolean;
    keyCode: number;
    defaultPrevented: boolean;
    target: unknown;
  }> = {}
) {
  let defaultPrevented = Boolean(overrides.defaultPrevented);
  let propagationStopped = false;
  let immediateStopped = false;

  const event = {
    key: overrides.key ?? 'Enter',
    code: overrides.code ?? '',
    metaKey: Boolean(overrides.metaKey),
    ctrlKey: Boolean(overrides.ctrlKey),
    altKey: Boolean(overrides.altKey),
    shiftKey: Boolean(overrides.shiftKey),
    isComposing: Boolean(overrides.isComposing),
    keyCode: overrides.keyCode ?? 0,
    target: overrides.target ?? { tagName: 'BODY' },
    get defaultPrevented() {
      return defaultPrevented;
    },
    preventDefault() {
      defaultPrevented = true;
    },
    stopPropagation() {
      propagationStopped = true;
    },
    stopImmediatePropagation() {
      immediateStopped = true;
      propagationStopped = true;
    },
    get _propagationStopped() {
      return propagationStopped;
    },
    get _immediateStopped() {
      return immediateStopped;
    }
  };

  return event;
}

describe('Inline editing Enter confirmation & keyboard shortcut leakage guards', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Root Topic');
    useWorkbookStore.getState().loadWorkbook(wb, 'Key Leakage Regression');
    const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const firstChildId = sheet.rootTopic.children.attached[0].id;
    useWorkbookStore.setState({
      hasOpenDocument: true,
      selectedTopicIds: [firstChildId],
      editingTopicId: null
    });
    useUIStore.setState({
      activeModal: 'none',
      modalStack: [],
      pitchModeOpen: false,
      viewMode: 'mindmap',
      osPlatform: 'darwin',
      customShortcuts: {},
      notePopoverTopicId: null,
      linkPopoverTopicId: null,
      commentPopoverTopicId: null,
      commentCenterOpen: false,
      editingRelationshipId: null,
      editingBoundary: null,
      editingCalloutTopicId: null,
      searchOpen: false,
      filterOpen: false,
      relationDraftFromId: null,
      contextMenu: null,
      drillRootTopicId: null,
      zenMode: false
    });
  });

  it('detects editable elements including detached inputs, selects, and contentEditable nodes', () => {
    expect(isEditableElement({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableElement({ tagName: 'textarea' })).toBe(true);
    expect(isEditableElement({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableElement({ tagName: 'DIV', isContentEditable: true })).toBe(true);
    expect(
      isEditableElement({
        tagName: 'SPAN',
        closest: (sel: string) => (sel.includes('contenteditable') ? {} : null)
      })
    ).toBe(true);
    expect(isEditableElement({ tagName: 'BODY' })).toBe(false);
    expect(isEditableElement({ tagName: 'BUTTON' })).toBe(false);
    expect(isEditableElement(null)).toBe(false);

    // Even when activeElement reverted to BODY after unmount, event.target still marks it editable
    expect(
      isEditableKeyboardEvent(
        { target: { tagName: 'TEXTAREA' } as unknown as EventTarget },
        { tagName: 'BODY' }
      )
    ).toBe(true);
  });

  it('detects IME composition across native and synthetic keyboard events', () => {
    expect(isImeComposingKeyEvent({ isComposing: true })).toBe(true);
    expect(isImeComposingKeyEvent({ keyCode: 229 })).toBe(true);
    expect(isImeComposingKeyEvent({ nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposingKeyEvent({ nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeComposingKeyEvent({ isComposing: false, keyCode: 13 })).toBe(false);
  });

  it('does NOT create a sibling topic when Enter bubbles from an unmounted inline textarea or input', () => {
    const initialCount = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook)
      .rootTopic.children.attached.length;

    // Simulate InlineEditor committing & unmounting synchronously:
    // editingTopicId is already null and document.activeElement is BODY,
    // while event.target is the detached TEXTAREA.
    vi.stubGlobal('document', { activeElement: { tagName: 'BODY' } });
    try {
      const textareaEnter = makeKeyEvent({
        key: 'Enter',
        code: 'Enter',
        target: { tagName: 'TEXTAREA' }
      });
      handleCanvasKeyDown(textareaEnter as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .length
      ).toBe(initialCount);

      // Same for relationship / boundary / callout / title / sheet / link / quickswitcher <input>
      const inputEnter = makeKeyEvent({
        key: 'Enter',
        code: 'Enter',
        target: { tagName: 'INPUT' }
      });
      handleCanvasKeyDown(inputEnter as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .length
      ).toBe(initialCount);

      // Same for already defaultPrevented Enter from custom controls (e.g. SelectControl)
      const preventedEnter = makeKeyEvent({
        key: 'Enter',
        code: 'Enter',
        target: { tagName: 'BUTTON' },
        defaultPrevented: true
      });
      handleCanvasKeyDown(preventedEnter as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .length
      ).toBe(initialCount);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('does NOT trigger addParent on Mod+Enter or deleteSelected on Backspace from an unmounted input', () => {
    const sheetBefore = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const initialCount = sheetBefore.rootTopic.children.attached.length;
    const firstChildId = sheetBefore.rootTopic.children.attached[0].id;

    vi.stubGlobal('document', { activeElement: { tagName: 'BODY' } });
    try {
      // EquationModal Mod+Enter closes modal and unmounts textarea
      const modEnter = makeKeyEvent({
        key: 'Enter',
        code: 'Enter',
        metaKey: true,
        target: { tagName: 'TEXTAREA' }
      });
      handleCanvasKeyDown(modEnter as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .map((c) => c.id)
      ).toContain(firstChildId);

      // OutlineView split-mode Backspace on empty row deletes row and unmounts input
      useUIStore.setState({ viewMode: 'split' });
      const backspace = makeKeyEvent({
        key: 'Backspace',
        code: 'Backspace',
        target: { tagName: 'INPUT' }
      });
      handleCanvasKeyDown(backspace as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .length
      ).toBe(initialCount);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('still allows Enter and Tab to create sibling/child topics when no editor is active on the canvas', () => {
    const initialCount = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook)
      .rootTopic.children.attached.length;

    vi.stubGlobal('document', { activeElement: { tagName: 'BODY' } });
    try {
      const canvasEnter = makeKeyEvent({
        key: 'Enter',
        code: 'Enter',
        target: { tagName: 'BODY' }
      });
      handleCanvasKeyDown(canvasEnter as unknown as KeyboardEvent, () => null, () => {});
      const afterSibling = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(afterSibling.rootTopic.children.attached.length).toBe(initialCount + 1);
      expect(useWorkbookStore.getState().editingTopicId).toBeTruthy();

      // Exit edit mode, then Tab adds a child topic
      const createdId = useWorkbookStore.getState().selectedTopicIds[0];
      useWorkbookStore.getState().setEditingTopic(null);
      const canvasTab = makeKeyEvent({
        key: 'Tab',
        code: 'Tab',
        target: { tagName: 'BODY' }
      });
      handleCanvasKeyDown(canvasTab as unknown as KeyboardEvent, () => null, () => {});
      const createdNode = getActiveSheetFromWorkbook(
        useWorkbookStore.getState().workbook
      ).rootTopic.children.attached.find((c) => c.id === createdId);
      expect(createdNode?.children.attached.length).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('blocks canvas shortcuts while editingCalloutTopicId is active and cancels only callout on Escape', () => {
    const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const firstChildId = sheet.rootTopic.children.attached[0].id;
    const initialCount = sheet.rootTopic.children.attached.length;

    useUIStore.setState({ editingCalloutTopicId: firstChildId });

    vi.stubGlobal('document', { activeElement: { tagName: 'BODY' } });
    try {
      const enterEvt = makeKeyEvent({ key: 'Enter', code: 'Enter', target: { tagName: 'BODY' } });
      handleCanvasKeyDown(enterEvt as unknown as KeyboardEvent, () => null, () => {});
      expect(
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook).rootTopic.children.attached
          .length
      ).toBe(initialCount);

      const escEvt = makeKeyEvent({ key: 'Escape', code: 'Escape', target: { tagName: 'BODY' } });
      handleCanvasKeyDown(escEvt as unknown as KeyboardEvent, () => null, () => {});
      expect(useUIStore.getState().editingCalloutTopicId).toBeNull();
      // Selection must remain intact on the same Escape press
      expect(useWorkbookStore.getState().selectedTopicIds).toEqual([firstChildId]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('prevents a single Escape closing a modal from also clearing canvas selection or exiting zen mode', () => {
    const sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const firstChildId = sheet.rootTopic.children.attached[0].id;
    useUIStore.setState({ activeModal: 'settings', zenMode: true });

    vi.stubGlobal('document', { activeElement: { tagName: 'BODY' } });
    try {
      const escEvt = makeKeyEvent({ key: 'Escape', code: 'Escape', target: { tagName: 'BODY' } });
      handleGlobalKeyDown(escEvt as unknown as KeyboardEvent);
      expect(useUIStore.getState().activeModal).toBe('none');
      expect(escEvt.defaultPrevented).toBe(true);
      expect(escEvt._immediateStopped).toBe(true);

      // Even if handleCanvasKeyDown receives the same event, defaultPrevented stops double-handling
      handleCanvasKeyDown(escEvt as unknown as KeyboardEvent, () => null, () => {});
      expect(useWorkbookStore.getState().selectedTopicIds).toEqual([firstChildId]);
      expect(useUIStore.getState().zenMode).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('enforces stopPropagation, IME guards, and blur-after-cancel protection across inline editors', () => {
    const inlineEditorSrc = readFileSync(
      path.join(ROOT_DIR, 'src/components/canvas/InlineEditor.tsx'),
      'utf8'
    );
    expect(inlineEditorSrc).toContain('e.stopPropagation()');
    expect(inlineEditorSrc).toContain('isImeComposingKeyEvent');
    expect(inlineEditorSrc).toContain('settledRef');
    expect(inlineEditorSrc).toContain('InlineLabelEditor');

    const canvasSrc = readFileSync(
      path.join(ROOT_DIR, 'src/components/canvas/MindMapCanvas.tsx'),
      'utf8'
    );
    expect(canvasSrc).toContain('<InlineLabelEditor');
    expect(canvasSrc).toContain('ui.editingCalloutTopicId');

    const guardedFiles = [
      'src/components/layout/SheetTabs.tsx',
      'src/components/layout/TitleBar.tsx',
      'src/components/layout/WorkspaceSidebar.tsx',
      'src/components/outline/OutlineView.tsx',
      'src/components/views/KanbanView.tsx',
      'src/components/panels/LinkPopover.tsx',
      'src/components/panels/QuickSwitcherModal.tsx',
      'src/components/panels/EquationModal.tsx',
      'src/components/panels/StyleTab.tsx',
      'src/components/panels/SearchReplaceBar.tsx',
      'src/components/panels/AIAssistantPanel.tsx',
      'src/components/panels/MentionComposer.tsx',
      'src/components/common/SelectControl.tsx',
      'src/components/common/ResizeHandle.tsx'
    ];
    for (const rel of guardedFiles) {
      const src = readFileSync(path.join(ROOT_DIR, rel), 'utf8');
      expect(src, `${rel} must stopPropagation on handled keyboard events`).toContain(
        'e.stopPropagation()'
      );
    }
  });
});
