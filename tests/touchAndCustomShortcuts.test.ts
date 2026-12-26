import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALE_DICTIONARIES } from '../src/core/i18n';
import {
  DEFAULT_SHORTCUT_DEFINITIONS,
  findShortcutConflicts,
  getEffectiveShortcutSpec,
  keyboardEventToShortcutSpec,
  matchesResolvedShortcut,
  normalizeShortcutSpec,
  type ShortcutActionId
} from '../src/core/ui/shortcutRegistry';
import {
  computePinchMetrics,
  computePinchViewportUpdate,
  DEFAULT_TOUCH_LONG_PRESS_MOVE_PX,
  DEFAULT_TOUCH_LONG_PRESS_MS,
  shouldTriggerLongPress,
  type TouchContainerRect
} from '../src/core/ui/touchGestures';
import { useUIStore } from '../src/store/useUIStore';

describe('Multi-touch pinch, pan, and long-press gesture engine', () => {
  const rect: TouchContainerRect = { left: 40, top: 60, width: 1000, height: 700 };

  function screenToWorld(
    vp: { panX: number; panY: number; scale: number },
    clientX: number,
    clientY: number,
    containerRect: TouchContainerRect,
    uiOffset = 0
  ) {
    const originX = containerRect.left + containerRect.width / 2 + vp.panX + uiOffset;
    const originY = containerRect.top + containerRect.height / 2 + vp.panY;
    return {
      x: (clientX - originX) / vp.scale,
      y: (clientY - originY) / vp.scale
    };
  }

  it('computes pinch midpoint and Euclidean distance accurately', () => {
    const m1 = computePinchMetrics({ id: 1, x: 100, y: 200 }, { id: 2, x: 160, y: 280 });
    expect(m1.centerX).toBe(130);
    expect(m1.centerY).toBe(240);
    expect(m1.distance).toBeCloseTo(100, 6);

    const same = computePinchMetrics({ id: 1, x: 50, y: 50 }, { id: 2, x: 50, y: 50 });
    expect(same.centerX).toBe(50);
    expect(same.centerY).toBe(50);
    expect(same.distance).toBe(0);
  });

  it('preserves exact world-space midpoint anchoring when pinching to zoom', () => {
    const prevVp = { panX: 45, panY: -30, scale: 1.2 };
    const prevMetrics = computePinchMetrics({ id: 1, x: 240, y: 220 }, { id: 2, x: 340, y: 220 });
    // Expand finger spacing 2x around the exact same midpoint (290, 220)
    const nextMetrics = computePinchMetrics({ id: 1, x: 190, y: 220 }, { id: 2, x: 390, y: 220 });

    const uiOffset = -120;
    const worldBefore = screenToWorld(prevVp, prevMetrics.centerX, prevMetrics.centerY, rect, uiOffset);
    const nextVp = computePinchViewportUpdate(prevVp, prevMetrics, nextMetrics, rect, { uiOffset });
    const worldAfter = screenToWorld(nextVp, nextMetrics.centerX, nextMetrics.centerY, rect, uiOffset);

    expect(nextVp.scale).toBeCloseTo(2.4, 6);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
  });

  it('supports simultaneous pinch zoom and two-finger pan without drift', () => {
    const prevVp = { panX: -80, panY: 50, scale: 0.9 };
    const prevMetrics = { centerX: 400, centerY: 320, distance: 120 };
    // Spread fingers by 1.5x AND drag midpoint by (+65, -40)
    const nextMetrics = { centerX: 465, centerY: 280, distance: 180 };

    const worldBefore = screenToWorld(prevVp, prevMetrics.centerX, prevMetrics.centerY, rect);
    const nextVp = computePinchViewportUpdate(prevVp, prevMetrics, nextMetrics, rect);
    const worldAfter = screenToWorld(nextVp, nextMetrics.centerX, nextMetrics.centerY, rect);

    expect(nextVp.scale).toBeCloseTo(1.35, 6);
    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 6);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 6);
  });

  it('performs pure two-finger pan when finger separation distance is unchanged', () => {
    const prevVp = { panX: 10, panY: 20, scale: 1.5 };
    const prevMetrics = { centerX: 300, centerY: 250, distance: 140 };
    const nextMetrics = { centerX: 375, centerY: 210, distance: 140 };

    const nextVp = computePinchViewportUpdate(prevVp, prevMetrics, nextMetrics, rect);
    expect(nextVp.scale).toBeCloseTo(1.5, 6);
    expect(nextVp.panX).toBeCloseTo(85, 6);
    expect(nextVp.panY).toBeCloseTo(-20, 6);
  });

  it('clamps scale to minScale and maxScale while keeping midpoint anchored', () => {
    const prevVp = { panX: 0, panY: 0, scale: 2.5 };
    const prevMetrics = { centerX: 600, centerY: 400, distance: 100 };
    const zoomInMetrics = { centerX: 620, centerY: 410, distance: 300 };

    const worldBeforeIn = screenToWorld(prevVp, prevMetrics.centerX, prevMetrics.centerY, rect);
    const clampedMax = computePinchViewportUpdate(prevVp, prevMetrics, zoomInMetrics, rect, {
      minScale: 0.2,
      maxScale: 3.0
    });
    expect(clampedMax.scale).toBe(3.0);
    const worldAfterIn = screenToWorld(clampedMax, zoomInMetrics.centerX, zoomInMetrics.centerY, rect);
    expect(worldAfterIn.x).toBeCloseTo(worldBeforeIn.x, 6);
    expect(worldAfterIn.y).toBeCloseTo(worldBeforeIn.y, 6);

    const zoomOutMetrics = { centerX: 590, centerY: 390, distance: 1 };
    const clampedMin = computePinchViewportUpdate(prevVp, prevMetrics, zoomOutMetrics, rect, {
      minScale: 0.2,
      maxScale: 3.0
    });
    expect(clampedMin.scale).toBe(0.2);
    const worldAfterOut = screenToWorld(clampedMin, zoomOutMetrics.centerX, zoomOutMetrics.centerY, rect);
    expect(worldAfterOut.x).toBeCloseTo(worldBeforeIn.x, 6);
    expect(worldAfterOut.y).toBeCloseTo(worldBeforeIn.y, 6);
  });

  it('evaluates long-press trigger threshold cleanly for duration and finger movement', () => {
    const start = { x: 200, y: 300 };
    // Below duration threshold
    expect(shouldTriggerLongPress(start, { x: 200, y: 300 }, DEFAULT_TOUCH_LONG_PRESS_MS - 1)).toBe(false);
    // Exactly at duration threshold with small jitter <= 10px
    expect(shouldTriggerLongPress(start, { x: 206, y: 308 }, DEFAULT_TOUCH_LONG_PRESS_MS)).toBe(true);
    // Movement beyond 10px cancels long press
    expect(
      shouldTriggerLongPress(
        start,
        { x: 200 + DEFAULT_TOUCH_LONG_PRESS_MOVE_PX + 1, y: 300 },
        DEFAULT_TOUCH_LONG_PRESS_MS + 100
      )
    ).toBe(false);
    // Custom options
    expect(
      shouldTriggerLongPress(start, { x: 215, y: 300 }, 350, {
        minDurationMs: 300,
        maxDistancePx: 20
      })
    ).toBe(true);
  });
});

describe('Customizable keyboard shortcut registry', () => {
  it('defines all expected actions with zero default conflicts and localized labels', () => {
    const requiredIds: ShortcutActionId[] = [
      'quickSwitcher',
      'commandPalette',
      'search',
      'newDoc',
      'saveDoc',
      'closeDoc',
      'zenMode',
      'pitchMode',
      'toggleWorkspace',
      'toggleAiPanel',
      'viewMindmap',
      'viewOutline',
      'viewSplit',
      'viewGantt',
      'viewKanban',
      'fitView',
      'zoomIn',
      'zoomOut',
      'zoomReset',
      'addChild',
      'addSibling',
      'addParent',
      'addFloating',
      'toggleFold',
      'settings',
      'shortcuts',
      'prevDocTab',
      'nextDocTab'
    ];

    const registeredIds = new Set(DEFAULT_SHORTCUT_DEFINITIONS.map((d) => d.id));
    for (const id of requiredIds) {
      expect(registeredIds.has(id), `Missing actionId: ${id}`).toBe(true);
    }

    // Default bindings must never conflict
    expect(findShortcutConflicts({}).size).toBe(0);

    // Every labelKey exists in all locales
    for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
      expect(LOCALE_DICTIONARIES['en'][def.labelKey]).toBeTruthy();
      expect(LOCALE_DICTIONARIES['zh-CN'][def.labelKey]).toBeTruthy();
      expect(LOCALE_DICTIONARIES['zh-TW'][def.labelKey]).toBeTruthy();
      expect(LOCALE_DICTIONARIES['ja'][def.labelKey]).toBeTruthy();
    }
  });

  it('normalizes shortcut specs into canonical Mod+Ctrl+Alt+Shift+<Key> order', () => {
    expect(normalizeShortcutSpec('shift+mod+p')).toBe('Mod+Shift+P');
    expect(normalizeShortcutSpec('Shift + Alt + Ctrl + Cmd + k')).toBe('Mod+Ctrl+Alt+Shift+K');
    expect(normalizeShortcutSpec('option+arrowup')).toBe('Alt+ArrowUp');
    expect(normalizeShortcutSpec('mod+shift+{')).toBe('Mod+Shift+[');
    expect(normalizeShortcutSpec('f5')).toBe('F5');
    expect(normalizeShortcutSpec('  tab  ')).toBe('Tab');
    expect(normalizeShortcutSpec('mod+=')).toBe('Mod+=');
    expect(normalizeShortcutSpec('mod+-')).toBe('Mod+-');
    expect(normalizeShortcutSpec('Mod+Shift')).toBe('');
    expect(normalizeShortcutSpec('')).toBe('');
  });

  it('captures real keyboard events into portable specs across macOS and Windows/Linux', () => {
    // macOS Command+Shift+P -> Mod+Shift+P
    expect(
      keyboardEventToShortcutSpec(
        { key: 'P', code: 'KeyP', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true },
        'darwin'
      )
    ).toBe('Mod+Shift+P');

    // macOS Option+C (emits 'ç' in e.key, KeyC in e.code) -> Mod+Alt+C
    expect(
      keyboardEventToShortcutSpec(
        { key: 'ç', code: 'KeyC', metaKey: true, ctrlKey: false, altKey: true, shiftKey: false },
        'darwin'
      )
    ).toBe('Mod+Alt+C');

    // macOS Ctrl+K keeps Ctrl distinct from Mod (Cmd)
    expect(
      keyboardEventToShortcutSpec(
        { key: 'k', code: 'KeyK', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBe('Ctrl+K');

    // Windows/Linux Ctrl+Shift+P -> Mod+Shift+P
    expect(
      keyboardEventToShortcutSpec(
        { key: 'P', code: 'KeyP', metaKey: false, ctrlKey: true, altKey: false, shiftKey: true },
        'win32'
      )
    ).toBe('Mod+Shift+P');
    expect(
      keyboardEventToShortcutSpec(
        { key: 'k', code: 'KeyK', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        'linux'
      )
    ).toBe('Mod+K');

    // Windows Super/Meta key is ignored
    expect(
      keyboardEventToShortcutSpec(
        { key: 'k', code: 'KeyK', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        'win32'
      )
    ).toBeNull();

    // Bare modifier keys are ignored
    expect(
      keyboardEventToShortcutSpec(
        { key: 'Shift', code: 'ShiftLeft', metaKey: false, ctrlKey: false, altKey: false, shiftKey: true },
        'darwin'
      )
    ).toBeNull();
    expect(
      keyboardEventToShortcutSpec(
        { key: 'Meta', code: 'MetaLeft', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBeNull();

    // Bare Escape cancels recording
    expect(
      keyboardEventToShortcutSpec(
        { key: 'Escape', code: 'Escape', metaKey: false, ctrlKey: false, altKey: false, shiftKey: false },
        'darwin'
      )
    ).toBeNull();
  });

  it('matches default and custom overridden shortcuts accurately per OS', () => {
    const cmdP = { key: 'p', code: 'KeyP', metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
    const ctrlP = { key: 'p', code: 'KeyP', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false };
    const cmdShiftJ = { key: 'J', code: 'KeyJ', metaKey: true, ctrlKey: false, altKey: false, shiftKey: true };
    const ctrlShiftJ = { key: 'J', code: 'KeyJ', metaKey: false, ctrlKey: true, altKey: false, shiftKey: true };

    // Default quickSwitcher is Mod+P
    expect(matchesResolvedShortcut(cmdP, 'quickSwitcher', {}, 'darwin')).toBe(true);
    expect(matchesResolvedShortcut(ctrlP, 'quickSwitcher', {}, 'darwin')).toBe(false);
    expect(matchesResolvedShortcut(ctrlP, 'quickSwitcher', {}, 'win32')).toBe(true);
    expect(matchesResolvedShortcut(cmdP, 'quickSwitcher', {}, 'win32')).toBe(false);

    // Custom override shifts quickSwitcher to Mod+Shift+J
    const overrides = { quickSwitcher: 'shift+mod+j' };
    expect(getEffectiveShortcutSpec('quickSwitcher', overrides)).toBe('Mod+Shift+J');
    expect(matchesResolvedShortcut(cmdP, 'quickSwitcher', overrides, 'darwin')).toBe(false);
    expect(matchesResolvedShortcut(cmdShiftJ, 'quickSwitcher', overrides, 'darwin')).toBe(true);
    expect(matchesResolvedShortcut(ctrlShiftJ, 'quickSwitcher', overrides, 'linux')).toBe(true);

    // macOS Option+1 (emits '¡') matches viewMindmap (Alt+1) via e.code fallback
    expect(
      matchesResolvedShortcut(
        { key: '¡', code: 'Digit1', metaKey: false, ctrlKey: false, altKey: true, shiftKey: false },
        'viewMindmap',
        {},
        'darwin'
      )
    ).toBe(true);

    // NumpadAdd matches zoomIn (Mod+=)
    expect(
      matchesResolvedShortcut(
        { key: '+', code: 'NumpadAdd', metaKey: false, ctrlKey: true, altKey: false, shiftKey: false },
        'zoomIn',
        {},
        'win32'
      )
    ).toBe(true);
  });

  it('detects live shortcut conflicts across overrides and defaults', () => {
    // Rebind quickSwitcher to Mod+K -> conflicts with commandPalette
    const conflicts = findShortcutConflicts({ quickSwitcher: 'mod+k' });
    expect(conflicts.size).toBe(1);
    expect(conflicts.get('Mod+K')).toEqual(['commandPalette', 'quickSwitcher']);

    // Rebind search to Mod+K as well -> 3-way conflict
    const triple = findShortcutConflicts({ quickSwitcher: 'Mod+K', search: 'cmd+k' });
    expect(triple.get('Mod+K')).toEqual(['commandPalette', 'quickSwitcher', 'search']);

    // Swapping quickSwitcher <-> commandPalette resolves the conflict completely
    const swapped = findShortcutConflicts({
      quickSwitcher: 'Mod+K',
      commandPalette: 'Mod+P'
    });
    expect(swapped.size).toBe(0);
  });
});

describe('useUIStore custom shortcuts persistence and cross-window sync', () => {
  const storage = new Map<string, string>();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => (storage.has(k) ? storage.get(k)! : null),
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear()
    });
    useUIStore.getState().resetAllCustomShortcuts();
  });

  afterEach(() => {
    useUIStore.getState().resetAllCustomShortcuts();
    vi.unstubAllGlobals();
  });

  it('persists, updates, resets, and syncs customShortcuts cleanly', () => {
    const ui = useUIStore.getState();
    ui.setCustomShortcut('commandPalette', 'shift+mod+p');
    expect(useUIStore.getState().customShortcuts).toEqual({
      commandPalette: 'Mod+Shift+P'
    });
    expect(JSON.parse(storage.get('mf_custom_shortcuts_v1') || '{}')).toEqual({
      commandPalette: 'Mod+Shift+P'
    });

    // Setting back to default removes the override entry
    useUIStore.getState().setCustomShortcut('commandPalette', 'Mod+K');
    expect(useUIStore.getState().customShortcuts).toEqual({});

    // Multiple overrides + single reset + reset all
    useUIStore.getState().setCustomShortcut('zenMode', 'Alt+Z');
    useUIStore.getState().setCustomShortcut('toggleAiPanel', 'Mod+Shift+A');
    expect(useUIStore.getState().customShortcuts).toEqual({
      zenMode: 'Alt+Z',
      toggleAiPanel: 'Mod+Shift+A'
    });

    useUIStore.getState().resetCustomShortcut('zenMode');
    expect(useUIStore.getState().customShortcuts).toEqual({
      toggleAiPanel: 'Mod+Shift+A'
    });

    // Cross-window sync applies sanitized overrides
    useUIStore.getState().applySyncedPreferences({
      customShortcuts: {
        fitView: 'shift+mod+1',
        // Default value gets stripped cleanly
        saveDoc: 'Mod+S'
      }
    });
    expect(useUIStore.getState().customShortcuts).toEqual({
      fitView: 'Mod+Shift+1'
    });

    useUIStore.getState().resetAllCustomShortcuts();
    expect(useUIStore.getState().customShortcuts).toEqual({});
    expect(storage.get('mf_custom_shortcuts_v1')).toBe('{}');
  });
});
