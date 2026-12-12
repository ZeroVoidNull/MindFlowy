import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clampFloatingRect,
  clampPanelWidth,
  computeEffectiveSideWidths,
  computeHorizontalUiOffset,
  computeLayoutInsets,
  DETACHABLE_MODAL_KINDS,
  isDetachableModal,
  PANEL_WIDTH_SPECS
} from '../src/core/ui/panelLayout';
import { useUIStore } from '../src/store/useUIStore';

describe('panelLayout geometry helpers', () => {
  it('clamps panel widths within configured min, max, and viewport ratio bounds', () => {
    expect(clampPanelWidth('workspaceSidebar', 100, 1440)).toBe(
      PANEL_WIDTH_SPECS.workspaceSidebar.minWidth
    );
    expect(clampPanelWidth('workspaceSidebar', 999, 1440)).toBe(
      PANEL_WIDTH_SPECS.workspaceSidebar.maxWidth
    );
    // Narrow viewport caps width by maxViewportRatio (1000 * 0.42 = 420)
    expect(clampPanelWidth('workspaceSidebar', 470, 1000)).toBe(420);
    expect(clampPanelWidth('aiPanel', 650, 1100)).toBe(550);
    expect(clampPanelWidth('inspector', Number.NaN, 1440)).toBe(
      PANEL_WIDTH_SPECS.inspector.defaultWidth
    );
  });

  it('computes dynamic horizontal offsets and layout insets accurately when sidebars stretch', () => {
    const stretchedState = {
      workspaceSidebarOpen: true,
      workspaceSidebarWidth: 400,
      inspectorOpen: true,
      inspectorWidth: 360,
      aiPanelOpen: false,
      aiPanelWidth: 376
    };

    const sides = computeEffectiveSideWidths(stretchedState, 1440);
    expect(sides.leftDockedWidth).toBe(408);
    expect(sides.rightDockedWidth).toBe(368);
    expect(computeHorizontalUiOffset(stretchedState, 1440)).toBe(20);

    const insets = computeLayoutInsets(stretchedState, 1440);
    expect(insets.toolbarLeft).toBe(416);
    expect(insets.toolbarRight).toBe(376);
    expect(insets.sheetLeft).toBe(416);
    expect(insets.popoverRight).toBe(376);
    expect(insets.outlinePaddingLeft).toBe(416);
    expect(insets.outlinePaddingRight).toBe(16);

    // AI panel overrides Inspector on the right
    const aiState = { ...stretchedState, aiPanelOpen: true, aiPanelWidth: 500 };
    const aiInsets = computeLayoutInsets(aiState, 1440);
    expect(aiInsets.toolbarRight).toBe(516);
    expect(aiInsets.outlinePaddingRight).toBe(516);
    expect(computeHorizontalUiOffset(aiState, 1440)).toBe(-50);

    // Narrow viewports collapse docked offsets to zero
    expect(computeHorizontalUiOffset(stretchedState, 880)).toBe(0);
    expect(computeLayoutInsets(stretchedState, 880).toolbarLeft).toBe(8);
  });

  it('clamps floating modal and popover rectangles within viewport bounds', () => {
    const clamped = clampFloatingRect(
      { x: -900, y: -40, width: 1200, height: 900 },
      { width: 1000, height: 700 },
      { minWidth: 320, minHeight: 240, margin: 12, minVisibleHeaderPx: 48 }
    );
    expect(clamped.width).toBe(976);
    expect(clamped.height).toBe(676);
    expect(clamped.y).toBe(12);

    const pushedDown = clampFloatingRect(
      { x: 100, y: 999, width: 400, height: 300 },
      { width: 1000, height: 700 },
      { minWidth: 260, minHeight: 200, margin: 8, minVisibleHeaderPx: 48 }
    );
    expect(pushedDown.y).toBe(652);
  });

  it('identifies the exact 6 Electron detachable modals', () => {
    expect(DETACHABLE_MODAL_KINDS).toEqual([
      'settings',
      'shortcuts',
      'licenses',
      'pluginManager',
      'markerStudio',
      'home'
    ]);
    for (const m of DETACHABLE_MODAL_KINDS) {
      expect(isDetachableModal(m)).toBe(true);
    }
    expect(isDetachableModal('exportCenter')).toBe(false);
    expect(isDetachableModal('aiGenerate')).toBe(false);
    expect(isDetachableModal('quickSwitcher')).toBe(false);
    expect(isDetachableModal('unsavedGuard')).toBe(false);
    expect(isDetachableModal('imageModal')).toBe(false);
    expect(isDetachableModal('versionHistory')).toBe(false);
    expect(isDetachableModal('templates')).toBe(false);
  });
});

describe('useUIStore panel widths and Electron independent modal delegation', () => {
  const originalWindow = globalThis.window;

  beforeEach(() => {
    useUIStore.getState().closeAllModals();
    useUIStore.getState().resetPanelWidth('workspaceSidebar');
    useUIStore.getState().resetPanelWidth('inspector');
    useUIStore.getState().resetPanelWidth('aiPanel');
    useUIStore.getState().setPlatformInfo('browser-local', 'web');
    useUIStore.getState().setOpenModalWindows([]);
  });

  afterEach(() => {
    if (originalWindow === undefined) {
      // @ts-expect-error restoring undefined window in node test env
      delete globalThis.window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  it('updates and resets docked panel widths cleanly', () => {
    useUIStore.getState().setPanelWidth('workspaceSidebar', 380, 1440);
    useUIStore.getState().setPanelWidth('inspector', 420, 1440);
    useUIStore.getState().setPanelWidth('aiPanel', 520, 1440);

    expect(useUIStore.getState().workspaceSidebarWidth).toBe(380);
    expect(useUIStore.getState().inspectorWidth).toBe(420);
    expect(useUIStore.getState().aiPanelWidth).toBe(520);

    useUIStore.getState().resetPanelWidth('workspaceSidebar');
    expect(useUIStore.getState().workspaceSidebarWidth).toBe(
      PANEL_WIDTH_SPECS.workspaceSidebar.defaultWidth
    );
  });

  it('delegates detachable modals to Electron independent windows while keeping coupled modals in-app', () => {
    const openModalWindow = vi.fn().mockResolvedValue(undefined);
    const closeModalWindow = vi.fn().mockResolvedValue(undefined);

    // Simulate Electron renderer window
    globalThis.window = {
      location: { search: '' },
      electronAPI: {
        openModalWindow,
        closeModalWindow
      }
    } as unknown as Window & typeof globalThis;
    useUIStore.getState().setPlatformInfo('electron', 'darwin');

    // Detachable modals delegate to Electron BrowserWindow
    useUIStore.getState().openModal('settings');
    expect(openModalWindow).toHaveBeenCalledWith('settings', { section: 'appearance' });
    expect(useUIStore.getState().activeModal).toBe('none');

    useUIStore.getState().openSettingsSection('ai');
    expect(openModalWindow).toHaveBeenCalledWith('settings', { section: 'ai' });
    expect(useUIStore.getState().activeModal).toBe('none');

    // Toggle closes if already open in openModalWindows
    useUIStore.getState().setOpenModalWindows(['home']);
    useUIStore.getState().toggleModal('home');
    expect(closeModalWindow).toHaveBeenCalledWith('home');

    // Coupled/transient modals still open inside main window
    useUIStore.getState().openModal('quickSwitcher');
    expect(useUIStore.getState().activeModal).toBe('quickSwitcher');

    useUIStore.getState().openModal('exportCenter');
    expect(useUIStore.getState().activeModal).toBe('exportCenter');
  });

  it('falls back to in-window modal cleanly when modal-win:open IPC rejects', async () => {
    const openModalWindow = vi.fn().mockRejectedValue(
      new Error("No handler registered for 'modal-win:open'")
    );
    globalThis.window = {
      electronAPI: { openModalWindow }
    } as unknown as Window & typeof globalThis;
    useUIStore.getState().setPlatformInfo('electron', 'darwin');

    useUIStore.getState().openModal('settings');
    await Promise.resolve();
    await Promise.resolve();
    expect(useUIStore.getState().activeModal).toBe('settings');
  });

  it('applies synced preferences from another window without error', () => {
    useUIStore.getState().applySyncedPreferences({
      appearanceMode: 'dark',
      glassStyle: 'frosted',
      wheelMode: 'scroll',
      showDotGrid: false
    });
    const st = useUIStore.getState();
    expect(st.appearanceMode).toBe('dark');
    expect(st.workbench).toBe('dark');
    expect(st.glassStyle).toBe('frosted');
    expect(st.wheelMode).toBe('scroll');
    expect(st.showDotGrid).toBe(false);

    useUIStore.getState().applySyncedPreferences({ resetAll: true });
    expect(useUIStore.getState().appearanceMode).toBe('system');
    expect(useUIStore.getState().showDotGrid).toBe(true);
  });
});
