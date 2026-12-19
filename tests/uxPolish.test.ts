import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  formatShortcutLabel,
  getModKeyLabel,
  getModPrefix,
  isPrimaryModKey,
  matchesShortcutKey,
  parseShortcutTokens,
  resolveEffectiveOS
} from '../src/hooks/useKeyboardShortcuts';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';
import { useWorkspaceStore } from '../src/store/useWorkspaceStore';

describe('Cross-OS shortcuts, recents clearing, close guard & startup library behavior', () => {
  beforeEach(() => {
    useUIStore.getState().closeAllModals();
    useWorkspaceStore.setState({ recentFiles: [] });
  });

  it('formats shortcuts idiomatically for Windows, Linux, and macOS with zero Mac glyphs on Win/Linux', () => {
    const winCases: Array<[string, string]> = [
      ['Mod+S', 'Ctrl+S'],
      ['Mod+Shift+H', 'Ctrl+Shift+H'],
      ['Mod+Shift+G', 'Ctrl+Shift+G'],
      ['Mod+Alt+C / Mod+Alt+V', 'Ctrl+Alt+C / Ctrl+Alt+V'],
      ['Alt+↑ / Alt+↓', 'Alt+↑ / Alt+↓'],
      ['Mod+Z / Mod+Redo', 'Ctrl+Z / Ctrl+Y'],
      ['DeleteKey', 'Delete / Backspace'],
      ['Mod+Enter', 'Ctrl+Enter'],
      ['⌘⇧F', 'Ctrl+Shift+F']
    ];
    for (const [input, expected] of winCases) {
      const actual = formatShortcutLabel(input, 'win32');
      expect(actual).toBe(expected);
      expect(actual).not.toMatch(/[⌘⇧⌥⌃]/);
    }

    // Linux follows GNOME/KDE HIG (Ctrl+Shift+Z for redo, Ctrl/Shift/Alt labels)
    expect(formatShortcutLabel('Mod+Z / Mod+Redo', 'linux')).toBe('Ctrl+Z / Ctrl+Shift+Z');
    expect(formatShortcutLabel('Mod+Alt+C / Mod+Alt+V', 'linux')).toBe('Ctrl+Alt+C / Ctrl+Alt+V');
    expect(formatShortcutLabel('DeleteKey', 'linux')).toBe('Delete / Backspace');
    expect(formatShortcutLabel('⌘⇧H', 'linux')).toBe('Ctrl+Shift+H');

    expect(getModKeyLabel('win32')).toBe('Ctrl');
    expect(getModPrefix('win32')).toBe('Ctrl+');
    expect(getModKeyLabel('linux')).toBe('Ctrl');
    expect(getModPrefix('linux')).toBe('Ctrl+');

    expect(formatShortcutLabel('Mod+Shift+H', 'darwin')).toBe('⌘⇧H');
    expect(formatShortcutLabel('Mod+Alt+C / Mod+Alt+V', 'darwin')).toBe('⌘⌥C / ⌘⌥V');
    expect(formatShortcutLabel('Alt+↑ / Alt+↓', 'darwin')).toBe('⌥↑ / ⌥↓');
    expect(formatShortcutLabel('Mod+Z / Mod+Redo', 'darwin')).toBe('⌘Z / ⌘⇧Z');
    expect(formatShortcutLabel('DeleteKey', 'darwin')).toBe('⌫ / ⌦');
    expect(getModKeyLabel('darwin')).toBe('⌘');
    expect(getModPrefix('darwin')).toBe('⌘');
  });

  it('handles primary modifiers across macOS, Windows, Linux, AltGr, and physical key codes', () => {
    expect(resolveEffectiveOS('darwin')).toBe('darwin');
    expect(resolveEffectiveOS('win32')).toBe('win32');
    expect(resolveEffectiveOS('linux')).toBe('linux');

    // Windows & Linux: Ctrl only, reject Meta (Win/Super) and AltGr
    for (const os of ['win32', 'linux'] as const) {
      expect(isPrimaryModKey({ ctrlKey: true, metaKey: false }, os)).toBe(true);
      expect(isPrimaryModKey({ ctrlKey: false, metaKey: true }, os)).toBe(false);
      expect(isPrimaryModKey({ ctrlKey: true, metaKey: true }, os)).toBe(false);
      expect(
        isPrimaryModKey(
          {
            ctrlKey: true,
            metaKey: false,
            getModifierState: (k) => k === 'AltGraph'
          },
          os
        )
      ).toBe(false);
    }

    // macOS: Cmd only (never let Ctrl+A/E/K hijack macOS text navigation)
    expect(isPrimaryModKey({ ctrlKey: false, metaKey: true }, 'darwin')).toBe(true);
    expect(isPrimaryModKey({ ctrlKey: true, metaKey: false }, 'darwin')).toBe(false);
    expect(isPrimaryModKey({ ctrlKey: true, metaKey: true }, 'darwin')).toBe(false);

    // Physical key code fallback handles macOS Option+C ('ç'), Option+V ('√'), and IME punctuation
    expect(matchesShortcutKey({ key: 'ç', code: 'KeyC' }, 'c', 'KeyC')).toBe(true);
    expect(matchesShortcutKey({ key: '√', code: 'KeyV' }, 'v', 'KeyV')).toBe(true);
    expect(matchesShortcutKey({ key: '、', code: 'Backslash' }, '\\', 'Backslash')).toBe(true);
    expect(matchesShortcutKey({ key: '，', code: 'Comma' }, ',', 'Comma')).toBe(true);
    expect(matchesShortcutKey({ key: 'x', code: 'KeyX' }, 'c', 'KeyC')).toBe(false);
  });

  it('clears and removes recent files cleanly in workspace store', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear()
    });
    try {
      localStorage.setItem('mf_browser_recent', JSON.stringify(['/a/one.mm', '/b/two.mm']));
      localStorage.setItem(
        'mf_last_opened_file_v1',
        JSON.stringify({ filePath: '/a/one.mm', scope: 'local', updatedAt: new Date().toISOString() })
      );
      useWorkspaceStore.setState({ recentFiles: ['/a/one.mm', '/b/two.mm'] });

      await useWorkspaceStore.getState().removeRecent('/a/one.mm');
      expect(useWorkspaceStore.getState().recentFiles).toEqual(['/b/two.mm']);
      expect(localStorage.getItem('mf_last_opened_file_v1')).toBeNull();

      localStorage.setItem(
        'mf_last_opened_file_v1',
        JSON.stringify({ filePath: '/b/two.mm', scope: 'local', updatedAt: new Date().toISOString() })
      );
      await useWorkspaceStore.getState().clearRecents();
      expect(useWorkspaceStore.getState().recentFiles).toEqual([]);
      expect(localStorage.getItem('mf_browser_recent')).toBeNull();
      expect(localStorage.getItem('mf_last_opened_file_v1')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('supports close-app variant on in-app UnsavedGuardModal with cancel callback', () => {
    const onProceed = vi.fn();
    const onCancel = vi.fn();

    useUIStore.getState().requestWithDirtyGuard(true, '关闭应用', onProceed, {
      variant: 'close',
      onCancel
    });

    const pending = useUIStore.getState().pendingDirtyAction;
    expect(useUIStore.getState().activeModal).toBe('unsavedGuard');
    expect(pending?.variant).toBe('close');

    // Cancelling invokes onCancel and closes modal
    useUIStore.getState().clearPendingDirtyAction();
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().activeModal).toBe('none');

    // Proceeding with skipCancel does not invoke onCancel
    useUIStore.getState().requestWithDirtyGuard(true, '关闭应用', onProceed, {
      variant: 'close',
      onCancel
    });
    useUIStore.getState().clearPendingDirtyAction({ skipCancel: true });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().activeModal).toBe('none');
  });

  it('opens home inline when requested and toggles it closed cleanly', () => {
    useUIStore.getState().openModal('home', { inline: true });
    expect(useUIStore.getState().activeModal).toBe('home');

    useUIStore.getState().toggleModal('home');
    expect(useUIStore.getState().activeModal).toBe('none');
  });

  it('initializes with a clean blank workbook instead of a sample roadmap and opens library when no recent file exists', async () => {
    const state = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(state.workbook);
    expect(state.docTitle).not.toBe('产品研发规划');
    expect(sheet.relationships.length).toBe(0);
    expect(state.workbook.embeddedCustomMarkers?.length || 0).toBe(0);
    expect(sheet.rootTopic.children.attached.every((c) => c.children.attached.length === 0)).toBe(true);

    const outcome = await useWorkbookStore.getState().restoreStartupSession();
    expect(outcome).toBe('library');
  });

  it('formats and tokenizes macOS & Win/Linux shortcuts cleanly into structured keycaps', () => {
    expect(formatShortcutLabel('Mod+Enter', 'darwin')).toBe('⌘↩');
    expect(formatShortcutLabel('Shift+Enter', 'darwin')).toBe('⇧↩');
    expect(formatShortcutLabel('Del', 'darwin')).toBe('⌫');
    expect(formatShortcutLabel('Tab', 'darwin')).toBe('⇥');
    expect(formatShortcutLabel('Esc', 'darwin')).toBe('⎋');
    expect(formatShortcutLabel('Mod+滚轮', 'darwin')).toBe('⌘ + 滚轮');
    expect(formatShortcutLabel('Shift+滚轮', 'darwin')).toBe('⇧ + 滚轮');
    expect(formatShortcutLabel('Shift + 左键拖拽', 'darwin')).toBe('⇧ + 左键拖拽');
    expect(formatShortcutLabel('编辑时 Shift+Enter', 'darwin')).toBe('编辑时 ⇧↩');

    expect(parseShortcutTokens('Mod+Alt+C / Mod+Alt+V', 'darwin')).toEqual([
      { kind: 'key', label: '⌘' },
      { kind: 'key', label: '⌥' },
      { kind: 'key', label: 'C' },
      { kind: 'sep', label: '/' },
      { kind: 'key', label: '⌘' },
      { kind: 'key', label: '⌥' },
      { kind: 'key', label: 'V' }
    ]);
    expect(parseShortcutTokens('↑ ↓ ← →', 'darwin')).toEqual([
      { kind: 'key', label: '↑' },
      { kind: 'key', label: '↓' },
      { kind: 'key', label: '←' },
      { kind: 'key', label: '→' }
    ]);
    expect(parseShortcutTokens('滚轮 / Mod+滚轮 / 双指捏合', 'darwin')).toEqual([
      { kind: 'text', label: '滚轮' },
      { kind: 'sep', label: '/' },
      { kind: 'key', label: '⌘' },
      { kind: 'sep', label: '+' },
      { kind: 'text', label: '滚轮' },
      { kind: 'sep', label: '/' },
      { kind: 'text', label: '双指捏合' }
    ]);
    expect(parseShortcutTokens('编辑时 Shift+Enter', 'darwin')).toEqual([
      { kind: 'text', label: '编辑时' },
      { kind: 'key', label: '⇧' },
      { kind: 'key', label: '↩' }
    ]);
    expect(parseShortcutTokens('Mod+Shift+F', 'win32')).toEqual([
      { kind: 'key', label: 'Ctrl' },
      { kind: 'key', label: 'Shift' },
      { kind: 'key', label: 'F' }
    ]);
  });

  it('toggles, persists, and resets collapsible right-sidebar section states', () => {
    const ui = useUIStore.getState();
    ui.setInspectorSectionCollapsed('style.nodeShape', true);
    expect(useUIStore.getState().collapsedInspectorSections['style.nodeShape']).toBe(true);

    ui.toggleInspectorSection('style.nodeShape', false);
    expect(useUIStore.getState().collapsedInspectorSections['style.nodeShape']).toBe(false);

    // Toggling an unseen defaultCollapsed=true section opens it (collapsed -> false)
    ui.toggleInspectorSection('map.themes', true);
    expect(useUIStore.getState().collapsedInspectorSections['map.themes']).toBe(false);

    ui.resetPreferences();
    expect(useUIStore.getState().collapsedInspectorSections).toEqual({});
  });
});
