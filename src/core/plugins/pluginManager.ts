import { codecRegistry } from '../io/codecRegistry';
import { registerDynamicTheme, unregisterDynamicTheme } from '../themes/presets';
import type {
  CommandContribution,
  ContextMenuItemContribution,
  Disposable,
  InspectorTabContribution,
  MindFlowyPlugin,
  NodeBadgeContribution,
  PluginContext,
  PluginHostBridge,
  PluginManifest,
  StatusBarItemContribution,
  ToolbarActionContribution
} from './types';

export interface PluginEntry {
  plugin: MindFlowyPlugin;
  enabled: boolean;
  error?: string;
}

export class PluginManager {
  private entries = new Map<string, PluginEntry>();
  private disposables = new Map<string, Disposable[]>();
  private toolbarActions: ToolbarActionContribution[] = [];
  private inspectorTabs: InspectorTabContribution[] = [];
  private contextMenuItems: ContextMenuItemContribution[] = [];
  private statusBarItems: StatusBarItemContribution[] = [];
  private commands: CommandContribution[] = [];
  private nodeBadges: NodeBadgeContribution[] = [];
  private listeners = new Set<() => void>();
  private host: PluginHostBridge;

  constructor(host: PluginHostBridge) {
    this.host = host;
  }

  setHost(host: PluginHostBridge): void {
    this.host = host;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // Ignore listener error
      }
    }
  }

  register(plugin: MindFlowyPlugin): void {
    const id = plugin.manifest.id;
    this.entries.set(id, { plugin, enabled: false });
    this.notify();
  }

  async activate(pluginId: string): Promise<boolean> {
    const entry = this.entries.get(pluginId);
    if (!entry) return false;
    if (entry.enabled) return true;

    const bag: Disposable[] = [];
    const track = (dispose: () => void): Disposable => {
      let disposed = false;
      const d: Disposable = {
        dispose: () => {
          if (disposed) return;
          disposed = true;
          dispose();
        }
      };
      bag.push(d);
      return d;
    };

    const ctx: PluginContext = {
      manifest: entry.plugin.manifest,
      workbook: {
        getWorkbook: () => this.host.getWorkbook(),
        getActiveSheet: () => this.host.getActiveSheet(),
        getSelectedTopicIds: () => this.host.getSelectedTopicIds(),
        mutate: (reason, updater) => this.host.mutateWorkbook(reason, updater),
        on: (event, handler) => track(this.host.subscribeWorkbook(event, handler))
      },
      commands: {
        register: (id, title, handler, shortcut) => {
          const cmd: CommandContribution = { id, pluginId, title, handler, shortcut };
          this.commands.push(cmd);
          this.notify();
          return track(() => {
            this.commands = this.commands.filter((c) => !(c.id === id && c.pluginId === pluginId));
            this.notify();
          });
        }
      },
      ui: {
        registerToolbarAction: (opts) => {
          const item: ToolbarActionContribution = { ...opts, pluginId };
          this.toolbarActions.push(item);
          this.notify();
          return track(() => {
            this.toolbarActions = this.toolbarActions.filter(
              (x) => !(x.id === opts.id && x.pluginId === pluginId)
            );
            this.notify();
          });
        },
        registerInspectorTab: (opts) => {
          const tab: InspectorTabContribution = { ...opts, pluginId };
          this.inspectorTabs.push(tab);
          this.notify();
          return track(() => {
            this.inspectorTabs = this.inspectorTabs.filter(
              (x) => !(x.id === opts.id && x.pluginId === pluginId)
            );
            this.notify();
          });
        },
        registerContextMenuItem: (opts) => {
          const item: ContextMenuItemContribution = { ...opts, pluginId };
          this.contextMenuItems.push(item);
          this.notify();
          return track(() => {
            this.contextMenuItems = this.contextMenuItems.filter(
              (x) => !(x.id === opts.id && x.pluginId === pluginId)
            );
            this.notify();
          });
        },
        registerStatusBarItem: (opts) => {
          const item: StatusBarItemContribution = { ...opts, pluginId };
          this.statusBarItems.push(item);
          this.notify();
          return track(() => {
            this.statusBarItems = this.statusBarItems.filter(
              (x) => !(x.id === opts.id && x.pluginId === pluginId)
            );
            this.notify();
          });
        },
        showToast: (msg) => this.host.showToast(msg)
      },
      codecs: {
        registerExporter: (codec) =>
          track(
            codecRegistry.registerExporter({
              ...codec,
              category: 'plugin',
              isBinary: Boolean(codec.isBinary),
              pluginId
            })
          ),
        registerImporter: (codec) =>
          track(
            codecRegistry.registerImporter({
              ...codec,
              pluginId
            })
          )
      },
      markers: {
        registerGroup: (group) => track(this.host.registerPluginMarkerGroup(group))
      },
      themes: {
        registerTheme: (theme) => {
          registerDynamicTheme(theme);
          this.notify();
          return track(() => {
            unregisterDynamicTheme(theme.id);
            this.notify();
          });
        }
      },
      renderer: {
        registerNodeBadge: (provider) => {
          const id = `${pluginId}-badge-${Math.random().toString(36).slice(2, 8)}`;
          this.nodeBadges.push({ id, pluginId, provider });
          this.notify();
          return track(() => {
            this.nodeBadges = this.nodeBadges.filter((b) => b.id !== id);
            this.notify();
          });
        }
      },
      storage: {
        get: (key, fallback) => this.host.readPluginStorage(pluginId, key, fallback),
        set: (key, val) => this.host.writePluginStorage(pluginId, key, val)
      }
    };

    try {
      this.disposables.set(pluginId, bag);
      await entry.plugin.activate(ctx);
      entry.enabled = true;
      entry.error = undefined;
      this.notify();
      return true;
    } catch (err) {
      // Rollback partial registrations on failure
      for (const d of bag) {
        try {
          d.dispose();
        } catch {
          // ignore
        }
      }
      this.disposables.delete(pluginId);
      entry.enabled = false;
      entry.error = err instanceof Error ? err.message : String(err);
      this.notify();
      return false;
    }
  }

  async deactivate(pluginId: string): Promise<void> {
    const entry = this.entries.get(pluginId);
    if (!entry || !entry.enabled) return;

    try {
      await entry.plugin.deactivate?.();
    } catch {
      // Isolate plugin errors
    }

    const bag = this.disposables.get(pluginId) || [];
    for (const d of bag) {
      try {
        d.dispose();
      } catch {
        // ignore
      }
    }
    this.disposables.delete(pluginId);
    entry.enabled = false;
    this.notify();
  }

  getPlugins(): Array<{ manifest: PluginManifest; enabled: boolean; error?: string }> {
    return Array.from(this.entries.values()).map((e) => ({
      manifest: e.plugin.manifest,
      enabled: e.enabled,
      error: e.error
    }));
  }

  isEnabled(pluginId: string): boolean {
    return Boolean(this.entries.get(pluginId)?.enabled);
  }

  getToolbarActions(): ToolbarActionContribution[] {
    return this.toolbarActions;
  }

  getInspectorTabs(): InspectorTabContribution[] {
    return this.inspectorTabs;
  }

  getContextMenuItems(): ContextMenuItemContribution[] {
    return this.contextMenuItems;
  }

  getStatusBarItems(): StatusBarItemContribution[] {
    return this.statusBarItems;
  }

  getCommands(): CommandContribution[] {
    return this.commands;
  }

  getNodeBadges(): NodeBadgeContribution[] {
    return this.nodeBadges;
  }

  runCommand(id: string): boolean {
    const cmd = this.commands.find((c) => c.id === id);
    if (!cmd) return false;
    try {
      cmd.handler();
      return true;
    } catch {
      return false;
    }
  }
}
