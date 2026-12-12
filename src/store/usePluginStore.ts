import { create } from 'zustand';
import { mermaidExporterPlugin } from '../core/plugins/builtins/mermaidExporterPlugin';
import { statsWidgetPlugin } from '../core/plugins/builtins/statsWidgetPlugin';
import { PluginManager, type PluginEntry } from '../core/plugins/pluginManager';
import type {
  CommandContribution,
  ContextMenuItemContribution,
  InspectorTabContribution,
  NodeBadgeContribution,
  PluginManifest,
  StatusBarItemContribution,
  ToolbarActionContribution
} from '../core/plugins/types';
import { getPlatformAdapter } from '../platform';
import { broadcastWindowSync } from '../window/windowSync';
import { useMarkerStore } from './useMarkerStore';
import { useUIStore } from './useUIStore';
import {
  getActiveSheetFromWorkbook,
  subscribeWorkbookEvent,
  useWorkbookStore
} from './useWorkbookStore';

const ENABLED_STORAGE_KEY = 'mf_enabled_plugins_v1';

const manager = new PluginManager({
  getWorkbook: () => useWorkbookStore.getState().workbook,
  getActiveSheet: () => getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook),
  getSelectedTopicIds: () => useWorkbookStore.getState().selectedTopicIds,
  mutateWorkbook: (reason, updater) => useWorkbookStore.getState().mutate(reason, updater),
  subscribeWorkbook: (event, handler) => subscribeWorkbookEvent(event, handler),
  showToast: (msg) => useUIStore.getState().showToast(msg),
  registerPluginMarkerGroup: (group) => useMarkerStore.getState().registerPluginGroup(group),
  readPluginStorage: (pluginId, key, fallback) =>
    getPlatformAdapter().readPluginStorage(pluginId, key, fallback),
  writePluginStorage: (pluginId, key, value) =>
    getPlatformAdapter().writePluginStorage(pluginId, key, value)
});

interface PluginStoreState {
  initialized: boolean;
  plugins: Array<{ manifest: PluginManifest; enabled: boolean; error?: string }>;
  toolbarActions: ToolbarActionContribution[];
  inspectorTabs: InspectorTabContribution[];
  contextMenuItems: ContextMenuItemContribution[];
  statusBarItems: StatusBarItemContribution[];
  commands: CommandContribution[];
  nodeBadges: NodeBadgeContribution[];

  bootPlugins: () => Promise<void>;
  togglePlugin: (pluginId: string) => Promise<void>;
  syncPluginsFromStorage: () => Promise<void>;
  runCommand: (id: string) => void;
}

function readSavedEnabledSet(): Set<string> | null {
  try {
    const raw = localStorage.getItem(ENABLED_STORAGE_KEY);
    if (!raw) return null;
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr) : null;
  } catch {
    return null;
  }
}

function saveEnabledSet(plugins: Array<{ manifest: PluginManifest; enabled: boolean }>): void {
  try {
    const enabledIds = plugins.filter((p) => p.enabled).map((p) => p.manifest.id);
    localStorage.setItem(ENABLED_STORAGE_KEY, JSON.stringify(enabledIds));
  } catch {
    // ignore
  }
}

export const usePluginStore = create<PluginStoreState>((set, get) => {
  const syncSnapshot = () => {
    set({
      plugins: manager.getPlugins(),
      toolbarActions: manager.getToolbarActions(),
      inspectorTabs: manager.getInspectorTabs(),
      contextMenuItems: manager.getContextMenuItems(),
      statusBarItems: manager.getStatusBarItems(),
      commands: manager.getCommands(),
      nodeBadges: manager.getNodeBadges()
    });
  };

  manager.subscribe(syncSnapshot);

  return {
    initialized: false,
    plugins: [],
    toolbarActions: [],
    inspectorTabs: [],
    contextMenuItems: [],
    statusBarItems: [],
    commands: [],
    nodeBadges: [],

    bootPlugins: async () => {
      if (get().initialized) return;
      manager.register(mermaidExporterPlugin);
      manager.register(statsWidgetPlugin);

      // Discover external plugin manifests from Electron userData/plugins or self-hosted /api/plugins
      try {
        const external = await getPlatformAdapter().listExternalPlugins();
        for (const pkg of external) {
          try {
            const manifest = JSON.parse(pkg.manifestJson) as PluginManifest;
            if (manifest.id) {
              manager.register({
                manifest: { ...manifest, isBuiltin: false },
                activate: async (ctx) => {
                  if (!pkg.entryCode) return;
                  const cleanCode = pkg.entryCode
                    .replace(/^\s*export\s+default\s+/, 'return ')
                    .trim();
                  const fn = new Function('ctx', cleanCode);
                  const exported = fn(ctx);
                  if (exported && typeof exported.activate === 'function') {
                    await exported.activate(ctx);
                  } else if (typeof exported === 'function') {
                    await exported(ctx);
                  }
                }
              });
            }
          } catch {
            // ignore invalid manifest
          }
        }
      } catch {
        // ignore discovery errors
      }

      const saved = readSavedEnabledSet();
      for (const p of manager.getPlugins()) {
        const shouldEnable = saved ? saved.has(p.manifest.id) : Boolean(p.manifest.isBuiltin);
        if (shouldEnable) {
          await manager.activate(p.manifest.id);
        }
      }
      syncSnapshot();
      set({ initialized: true });
    },

    togglePlugin: async (pluginId) => {
      if (manager.isEnabled(pluginId)) {
        await manager.deactivate(pluginId);
      } else {
        await manager.activate(pluginId);
      }
      syncSnapshot();
      saveEnabledSet(get().plugins);
      broadcastWindowSync({ domain: 'plugins-reload' });
    },

    syncPluginsFromStorage: async () => {
      if (!get().initialized) {
        await get().bootPlugins();
        return;
      }
      const saved = readSavedEnabledSet();
      if (!saved) return;
      for (const p of manager.getPlugins()) {
        const shouldEnable = saved.has(p.manifest.id);
        const currentlyEnabled = manager.isEnabled(p.manifest.id);
        if (shouldEnable && !currentlyEnabled) {
          await manager.activate(p.manifest.id);
        } else if (!shouldEnable && currentlyEnabled) {
          await manager.deactivate(p.manifest.id);
        }
      }
      syncSnapshot();
    },

    runCommand: (id) => {
      manager.runCommand(id);
    }
  };
});

export { manager as globalPluginManager };
export type { PluginEntry };
