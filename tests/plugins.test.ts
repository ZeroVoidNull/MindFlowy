import { describe, expect, it } from 'vitest';
import { CommandManager } from '../src/core/history/commandManager';
import { codecRegistry } from '../src/core/io/codecRegistry';
import { createWorkbookFromTemplate } from '../src/core/model/factory';
import type { Workbook } from '../src/core/model/types';
import { mermaidExporterPlugin } from '../src/core/plugins/builtins/mermaidExporterPlugin';
import { statsWidgetPlugin } from '../src/core/plugins/builtins/statsWidgetPlugin';
import { PluginManager } from '../src/core/plugins/pluginManager';
import type { MindFlowyPlugin } from '../src/core/plugins/types';

function createTestHost(initialWb: Workbook) {
  let wb = initialWb;
  const cmdMgr = new CommandManager<Workbook>(50);
  const listeners = new Set<() => void>();
  const toasts: string[] = [];
  const store = new Map<string, string>();

  return {
    getWb: () => wb,
    toasts,
    undo: () => {
      wb = cmdMgr.undo(wb).state;
    },
    bridge: {
      getWorkbook: () => wb,
      getActiveSheet: () => wb.sheets.find((s) => s.id === wb.activeSheetId) || wb.sheets[0],
      getSelectedTopicIds: () => [wb.sheets[0].rootTopic.id],
      mutateWorkbook: (reason: string, updater: (draft: Workbook) => void) => {
        wb = cmdMgr.execute(wb, reason, updater);
        listeners.forEach((fn) => fn());
      },
      subscribeWorkbook: (_ev: 'change' | 'selectionChange' | 'sheetChange', fn: () => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      showToast: (msg: string) => toasts.push(msg),
      registerPluginMarkerGroup: () => () => {},
      readPluginStorage: async <T,>(pid: string, k: string, fb: T) => {
        const raw = store.get(`${pid}:${k}`);
        return raw ? (JSON.parse(raw) as T) : fb;
      },
      writePluginStorage: async <T,>(pid: string, k: string, v: T) => {
        store.set(`${pid}:${k}`, JSON.stringify(v));
      }
    }
  };
}

describe('Plugin System & Built-in Plugins', () => {
  it('activates built-in plugins, executes commands, and cleanly disposes on deactivate', async () => {
    const host = createTestHost(createWorkbookFromTemplate('product-roadmap'));
    const pm = new PluginManager(host.bridge);

    pm.register(mermaidExporterPlugin);
    pm.register(statsWidgetPlugin);

    await pm.activate(mermaidExporterPlugin.manifest.id);
    await pm.activate(statsWidgetPlugin.manifest.id);

    expect(pm.isEnabled('mindflowy.mermaid-exporter')).toBe(true);
    expect(codecRegistry.getExporter('mmd')).toBeDefined();
    expect(pm.getStatusBarItems().length).toBe(1);
    expect(pm.getStatusBarItems()[0].text()).toContain('字');

    pm.runCommand('mindflowy.stats.summary');
    expect(host.toasts[0]).toContain('当前画布统计');

    await pm.deactivate(mermaidExporterPlugin.manifest.id);
    expect(codecRegistry.getExporter('mmd')).toBeUndefined();

    await pm.deactivate(statsWidgetPlugin.manifest.id);
    expect(pm.getStatusBarItems().length).toBe(0);
    expect(pm.getCommands().length).toBe(0);
  });

  it('allows workbook mutation integrated with undo/redo and isolates failing plugins', async () => {
    const host = createTestHost(createWorkbookFromTemplate('classic-mindmap'));
    const pm = new PluginManager(host.bridge);

    const mutatorPlugin: MindFlowyPlugin = {
      manifest: { id: 'test.mutator', name: 'Mutator', version: '1.0.0', description: 'test' },
      activate(ctx) {
        ctx.commands.register('test.renameRoot', 'Rename Root', () => {
          ctx.workbook.mutate('Plugin Rename', (draft) => {
            draft.sheets[0].rootTopic.title = '插件修改后的标题';
          });
        });
      }
    };

    const brokenPlugin: MindFlowyPlugin = {
      manifest: { id: 'test.broken', name: 'Broken', version: '1.0.0', description: 'throws' },
      activate(ctx) {
        ctx.ui.registerStatusBarItem({ id: 'orphan', text: () => 'bad' });
        throw new Error('插件初始化故意崩溃');
      }
    };

    pm.register(mutatorPlugin);
    pm.register(brokenPlugin);

    expect(await pm.activate('test.mutator')).toBe(true);
    pm.runCommand('test.renameRoot');
    expect(host.getWb().sheets[0].rootTopic.title).toBe('插件修改后的标题');

    host.undo();
    expect(host.getWb().sheets[0].rootTopic.title).toBe('中心主题');

    // Broken plugin fails cleanly and rolls back its partial statusBarItem
    expect(await pm.activate('test.broken')).toBe(false);
    expect(pm.getStatusBarItems().length).toBe(0);
    expect(pm.getPlugins().find((p) => p.manifest.id === 'test.broken')?.error).toContain('故意崩溃');
  });
});
