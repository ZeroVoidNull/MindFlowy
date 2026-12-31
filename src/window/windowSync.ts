import type { AIConfig } from '../core/ai/types';
import type { LocalePreference } from '../core/i18n';
import type { StructureType } from '../core/model/types';
import type {
  CanvasLeftDragMode,
  CanvasMiddleDragMode,
  CanvasRightClickMode
} from '../core/viewport/canvasInteraction';
import type { WheelMode } from '../core/viewport/wheelController';
import type {
  ActiveModalKind,
  AppearanceMode,
  AutoSnapshotIntervalMin,
  AutoSnapshotMaxCount,
  GlassStyle,
  SettingsSectionId
} from '../store/useUIStore';

export interface UIPrefsSyncPatch {
  appearanceMode?: AppearanceMode;
  glassStyle?: GlassStyle;
  canvasDarkSync?: boolean;
  localePreference?: LocalePreference;
  wheelMode?: WheelMode;
  showDotGrid?: boolean;
  showMiniMap?: boolean;
  dragDetachEnabled?: boolean;
  canvasLeftDragMode?: CanvasLeftDragMode;
  canvasMiddleDragMode?: CanvasMiddleDragMode;
  canvasRightClickMode?: CanvasRightClickMode;
  mmIncludeHookDefault?: boolean;
  autoSaveEnabled?: boolean;
  autoSnapshotIntervalMin?: AutoSnapshotIntervalMin;
  autoSnapshotMaxCount?: AutoSnapshotMaxCount;
  accountFeaturesEnabled?: boolean;
  customShortcuts?: Record<string, string>;
  resetAll?: boolean;
}

export type WindowSyncMessage =
  | { domain: 'ui-prefs'; patch: UIPrefsSyncPatch }
  | {
      domain: 'ai-config';
      config: AIConfig;
      providerCache: Record<
        string,
        { apiKey?: string; baseUrl?: string; model?: string; protocol?: AIConfig['protocol'] }
      >;
    }
  | { domain: 'markers-reload' }
  | { domain: 'plugins-reload' }
  | { domain: 'workspace-refresh' }
  | { domain: 'remote-server-refresh' }
  | { domain: 'storage-policy-refresh' }
  | { domain: 'doc-meta'; docTitle: string; dirty: boolean }
  | { domain: 'doc-meta-request' };

export type MainWindowAction =
  | { type: 'doc:open-workspace-file'; targetPath: string; name: string; closeHome?: boolean }
  | { type: 'doc:create-structure'; structure: StructureType; label: string; closeHome?: boolean }
  | { type: 'doc:create-template'; templateId: string; templateName: string; closeHome?: boolean }
  | { type: 'doc:open-picker'; closeHome?: boolean }
  | {
      type: 'marker:apply-to-selected';
      markerId: string;
      markerName: string;
      closeMarkerStudio?: boolean;
    }
  | { type: 'modal:open-in-main'; modal: ActiveModalKind }
  | { type: 'sidebar:open-git'; closeSettings?: boolean };

export interface ModalWindowParams {
  section?: SettingsSectionId;
}

export function broadcastWindowSync(msg: WindowSyncMessage): void {
  if (typeof window === 'undefined') return;
  void window.electronAPI?.broadcastWindowSync?.(msg);
}

export function dispatchMainWindowAction(action: MainWindowAction): void {
  if (typeof window === 'undefined') return;
  void window.electronAPI?.dispatchMainAction?.(action);
}
