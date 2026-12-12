import type { CustomMarkerGroup, Sheet, ThemeConfig, Topic, Workbook } from '../model/types';
import type { RegisteredExporter, RegisteredImporter } from '../io/codecRegistry';

export interface Disposable {
  dispose(): void;
}

export type PluginPermission =
  | 'workbook:read'
  | 'workbook:write'
  | 'ui:mount'
  | 'codecs:register'
  | 'markers:register'
  | 'storage';

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  minAppVersion?: string;
  permissions?: PluginPermission[];
  entry?: string;
  isBuiltin?: boolean;
}

export interface ToolbarActionContribution {
  id: string;
  pluginId: string;
  label: string;
  iconSvg: string;
  tooltip?: string;
  onClick: () => void;
}

export interface InspectorTabContribution {
  id: string;
  pluginId: string;
  title: string;
  render: (container: HTMLElement) => () => void;
}

export interface ContextMenuItemContribution {
  id: string;
  pluginId: string;
  label: string;
  when?: (topic: Topic) => boolean;
  onClick: (topic: Topic) => void;
}

export interface StatusBarItemContribution {
  id: string;
  pluginId: string;
  text: () => string;
  tooltip?: string;
  onClick?: () => void;
}

export interface CommandContribution {
  id: string;
  pluginId: string;
  title: string;
  shortcut?: string;
  handler: () => void;
}

export interface NodeBadgeContribution {
  id: string;
  pluginId: string;
  provider: (topic: Topic) => { text: string; bgColor: string; textColor?: string } | null;
}

export interface PluginContext {
  readonly manifest: PluginManifest;
  workbook: {
    getWorkbook(): Readonly<Workbook>;
    getActiveSheet(): Readonly<Sheet>;
    getSelectedTopicIds(): string[];
    mutate(reason: string, updater: (draft: Workbook) => void): void;
    on(event: 'change' | 'selectionChange' | 'sheetChange', handler: () => void): Disposable;
  };
  commands: {
    register(id: string, title: string, handler: () => void, shortcut?: string): Disposable;
  };
  ui: {
    registerToolbarAction(opts: {
      id: string;
      label: string;
      iconSvg: string;
      tooltip?: string;
      onClick: () => void;
    }): Disposable;
    registerInspectorTab(opts: {
      id: string;
      title: string;
      render: (container: HTMLElement) => () => void;
    }): Disposable;
    registerContextMenuItem(opts: {
      id: string;
      label: string;
      when?: (topic: Topic) => boolean;
      onClick: (topic: Topic) => void;
    }): Disposable;
    registerStatusBarItem(opts: {
      id: string;
      text: () => string;
      tooltip?: string;
      onClick?: () => void;
    }): Disposable;
    showToast(message: string): void;
  };
  codecs: {
    registerExporter(codec: {
      id: string;
      name: string;
      ext: string;
      badge?: string;
      description: string;
      mimeType: string;
      isBinary?: boolean;
      export: RegisteredExporter['export'];
    }): Disposable;
    registerImporter(codec: Omit<RegisteredImporter, 'pluginId'>): Disposable;
  };
  markers: {
    registerGroup(group: CustomMarkerGroup): Disposable;
  };
  themes: {
    registerTheme(theme: ThemeConfig): Disposable;
  };
  renderer: {
    registerNodeBadge(
      provider: (topic: Topic) => { text: string; bgColor: string; textColor?: string } | null
    ): Disposable;
  };
  storage: {
    get<T>(key: string, fallback: T): Promise<T>;
    set<T>(key: string, value: T): Promise<void>;
  };
}

export interface MindFlowyPlugin {
  manifest: PluginManifest;
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}

export interface PluginHostBridge {
  getWorkbook(): Workbook;
  getActiveSheet(): Sheet;
  getSelectedTopicIds(): string[];
  mutateWorkbook(reason: string, updater: (draft: Workbook) => void): void;
  subscribeWorkbook(
    event: 'change' | 'selectionChange' | 'sheetChange',
    handler: () => void
  ): () => void;
  showToast(message: string): void;
  registerPluginMarkerGroup(group: CustomMarkerGroup): () => void;
  readPluginStorage<T>(pluginId: string, key: string, fallback: T): Promise<T>;
  writePluginStorage<T>(pluginId: string, key: string, value: T): Promise<void>;
}
