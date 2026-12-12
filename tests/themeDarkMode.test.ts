import { afterEach, describe, expect, it } from 'vitest';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createDefaultSheet, createTopic } from '../src/core/model/factory';
import { getAllThemes, getThemeById } from '../src/core/themes/presets';
import {
  adaptThemeForDarkMode,
  isColorDark,
  resolveSheetTheme,
  resolveTopicStyle
} from '../src/core/themes/styleResolver';
import { useUIStore } from '../src/store/useUIStore';

describe('Commercial Dark Mode & Smart Canvas Adaptation', () => {
  afterEach(() => {
    const ui = useUIStore.getState();
    ui.setAppearanceMode('light');
    ui.setGlassStyle('luminous');
    ui.setCanvasDarkSync(true);
    ui.setAiPanelOpen(false);
    ui.setInspectorOpen(true);
  });

  it('includes commercial native dark themes with verified dark backgrounds', () => {
    for (const id of ['midnight-stars', 'nord-frost', 'obsidian-gold']) {
      const theme = getThemeById(id);
      expect(theme.id).toBe(id);
      expect(theme.isDarkCanvas).toBe(true);
      expect(isColorDark(theme.backgroundColor)).toBe(true);

      const adapted = adaptThemeForDarkMode(theme);
      expect(adapted).toBe(theme);
    }
  });

  it('adapts every built-in theme cleanly for dark canvas with readable text contrast', () => {
    for (const theme of getAllThemes()) {
      const dark = adaptThemeForDarkMode(theme);
      expect(dark.isDarkCanvas).toBe(true);
      expect(isColorDark(dark.backgroundColor)).toBe(true);
      expect(isColorDark(dark.mainBranch.textColor)).toBe(false);
      expect(isColorDark(dark.subTopic.textColor)).toBe(false);
      expect(isColorDark(dark.floatingTopic.textColor)).toBe(false);
      expect(isColorDark(dark.summaryTopic.textColor)).toBe(false);
    }
  });

  it('ensures light underline subtopics gain bright legible text under adaptDarkCanvas', () => {
    const sheet = createDefaultSheet('Dark Test', 'mind-map', 'classic-blue');
    const grandChild = createTopic('Leaf Topic');
    sheet.rootTopic.children.attached[0].children.attached.push(grandChild);

    const lightTheme = resolveSheetTheme(sheet, { adaptDark: false });
    expect(lightTheme.isDarkCanvas).toBeFalsy();
    const lightSubStyle = resolveTopicStyle(grandChild, 2, 0, sheet, { adaptDark: false });
    expect(isColorDark(lightSubStyle.textColor)).toBe(true);

    const darkSubStyle = resolveTopicStyle(grandChild, 2, 0, sheet, { adaptDark: true });
    expect(isColorDark(darkSubStyle.textColor)).toBe(false);

    const lightLayout = computeSheetLayout(sheet, { adaptDarkCanvas: false });
    const darkLayout = computeSheetLayout(sheet, { adaptDarkCanvas: true });
    expect(isColorDark(lightLayout.nodeMap[grandChild.id].style.textColor)).toBe(true);
    expect(isColorDark(darkLayout.nodeMap[grandChild.id].style.textColor)).toBe(false);
  });

  it('preserves explicit user backgroundColor without forcing dark canvas adaptation', () => {
    const sheet = createDefaultSheet('Custom BG', 'mind-map', 'classic-blue');
    sheet.backgroundColor = '#ffffff';

    const resolved = resolveSheetTheme(sheet, { adaptDark: true });
    expect(resolved.id).toBe('classic-blue');
    expect(resolved.isDarkCanvas).toBeFalsy();
  });

  it('supports 3-state appearanceMode, OS sync gating, canvasDarkSync toggle, and AI/Inspector mutual exclusion', () => {
    const store = useUIStore.getState();

    store.setAppearanceMode('dark');
    expect(useUIStore.getState().appearanceMode).toBe('dark');
    expect(useUIStore.getState().workbench).toBe('dark');

    store.setAppearanceMode('light');
    store.syncSystemAppearance(true);
    // Manual light overrides OS dark change
    expect(useUIStore.getState().workbench).toBe('light');

    store.setAppearanceMode('system');
    store.syncSystemAppearance(true);
    expect(useUIStore.getState().workbench).toBe('dark');
    store.syncSystemAppearance(false);
    expect(useUIStore.getState().workbench).toBe('light');

    store.setCanvasDarkSync(false);
    expect(useUIStore.getState().canvasDarkSync).toBe(false);

    store.setAiPanelOpen(true);
    expect(useUIStore.getState().aiPanelOpen).toBe(true);
    expect(useUIStore.getState().inspectorOpen).toBe(false);

    store.setInspectorOpen(true);
    expect(useUIStore.getState().inspectorOpen).toBe(true);
    expect(useUIStore.getState().aiPanelOpen).toBe(false);
  });

  it('supports 3-tier Liquid Acrylic glassStyle presets and resets cleanly', () => {
    const store = useUIStore.getState();
    expect(store.glassStyle).toBe('luminous');

    store.setGlassStyle('frosted');
    expect(useUIStore.getState().glassStyle).toBe('frosted');

    store.setGlassStyle('solid');
    expect(useUIStore.getState().glassStyle).toBe('solid');

    store.resetPreferences();
    expect(useUIStore.getState().glassStyle).toBe('luminous');
  });
});
