import { create } from 'zustand';
import { t } from '../core/i18n';
import { makeId } from '../core/model/factory';
import type { CustomMarkerDef, CustomMarkerGroup } from '../core/model/types';
import {
  mergeMarkerGroups,
  parseMarkerPack,
  serializeMarkerPack
} from '../core/markers/customMarkerStore';
import { getPlatformAdapter } from '../platform';
import { broadcastWindowSync } from '../window/windowSync';
import { useRemoteServerStore } from './useRemoteServerStore';

const DEFAULT_CUSTOM_GROUPS: CustomMarkerGroup[] = [
  {
    id: 'grp-status',
    name: '审核状态',
    selectionMode: 'single',
    markers: [
      {
        id: 'custom:grp-status:core',
        groupId: 'grp-status',
        name: '核心',
        kind: 'badge',
        badge: { shape: 'pill', bgColor: '#4f46e5', textColor: '#ffffff', label: '核心' }
      },
      {
        id: 'custom:grp-status:draft',
        groupId: 'grp-status',
        name: '草稿',
        kind: 'badge',
        badge: { shape: 'rounded', bgColor: '#f59e0b', textColor: '#ffffff', label: '草稿' }
      },
      {
        id: 'custom:grp-status:pass',
        groupId: 'grp-status',
        name: '稳健',
        kind: 'badge',
        badge: { shape: 'circle', bgColor: '#10b981', textColor: '#ffffff', label: '稳' }
      }
    ]
  },
  {
    id: 'grp-biz',
    name: '业务标签',
    selectionMode: 'multiple',
    markers: [
      {
        id: 'custom:grp-biz:hot',
        groupId: 'grp-biz',
        name: '热点需求',
        kind: 'badge',
        badge: { shape: 'circle', bgColor: '#ef4444', textColor: '#ffffff', label: '🔥' }
      },
      {
        id: 'custom:grp-biz:ai',
        groupId: 'grp-biz',
        name: 'AI 能力',
        kind: 'badge',
        badge: { shape: 'diamond', bgColor: '#8b5cf6', textColor: '#ffffff', label: 'AI' }
      }
    ]
  }
];

interface MarkerState {
  userGroups: CustomMarkerGroup[];
  pluginGroups: CustomMarkerGroup[];

  loadFromPlatform: () => Promise<void>;
  persistToPlatform: () => Promise<void>;
  createGroup: (name: string, selectionMode: 'single' | 'multiple') => CustomMarkerGroup;
  renameGroup: (groupId: string, name: string) => void;
  deleteGroup: (groupId: string) => void;
  setGroupSelectionMode: (groupId: string, mode: 'single' | 'multiple') => void;
  addMarker: (groupId: string, def: Omit<CustomMarkerDef, 'id' | 'groupId'>) => CustomMarkerDef;
  deleteMarker: (groupId: string, markerId: string) => void;
  archiveImportedGroups: (groups: CustomMarkerGroup[]) => number;
  importMarkerPackJson: (jsonText: string) => number;
  exportMarkerPackJson: () => string;
  registerPluginGroup: (group: CustomMarkerGroup) => () => void;
}

export const useMarkerStore = create<MarkerState>((set, get) => ({
  userGroups: DEFAULT_CUSTOM_GROUPS,
  pluginGroups: [],

  loadFromPlatform: async () => {
    try {
      const synced = await useRemoteServerStore.getState().syncMarkersAsset(get().userGroups);
      if (synced && synced.length > 0) {
        set({ userGroups: synced });
        return;
      }
      const raw = await getPlatformAdapter().loadCustomMarkers();
      if (!raw) return;
      const parsed = JSON.parse(raw) as CustomMarkerGroup[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        set({ userGroups: parsed });
      }
    } catch {
      // keep defaults
    }
  },

  persistToPlatform: async () => {
    try {
      await useRemoteServerStore.getState().persistMarkersAsset(get().userGroups);
      broadcastWindowSync({ domain: 'markers-reload' });
    } catch {
      // ignore
    }
  },

  createGroup: (name, selectionMode) => {
    const grp: CustomMarkerGroup = {
      id: makeId('grp'),
      name: name.trim() || t('defaults.customGroup'),
      selectionMode,
      markers: []
    };
    set((s) => ({ userGroups: [...s.userGroups, grp] }));
    void get().persistToPlatform();
    return grp;
  },

  renameGroup: (groupId, name) => {
    set((s) => ({
      userGroups: s.userGroups.map((g) => (g.id === groupId ? { ...g, name } : g))
    }));
    void get().persistToPlatform();
  },

  deleteGroup: (groupId) => {
    set((s) => ({
      userGroups: s.userGroups.filter((g) => g.id !== groupId)
    }));
    void get().persistToPlatform();
  },

  setGroupSelectionMode: (groupId, selectionMode) => {
    set((s) => ({
      userGroups: s.userGroups.map((g) => (g.id === groupId ? { ...g, selectionMode } : g))
    }));
    void get().persistToPlatform();
  },

  addMarker: (groupId, partial) => {
    const def: CustomMarkerDef = {
      ...partial,
      id: `custom:${groupId}:${makeId('m')}`,
      groupId
    };
    set((s) => ({
      userGroups: s.userGroups.map((g) =>
        g.id === groupId ? { ...g, markers: [...g.markers, def] } : g
      )
    }));
    void get().persistToPlatform();
    return def;
  },

  deleteMarker: (groupId, markerId) => {
    set((s) => ({
      userGroups: s.userGroups.map((g) =>
        g.id === groupId
          ? { ...g, markers: g.markers.filter((m) => m.id !== markerId) }
          : g
      )
    }));
    void get().persistToPlatform();
  },

  archiveImportedGroups: (groups) => {
    if (!groups || groups.length === 0) return 0;
    const beforeCount = get().userGroups.reduce((s, g) => s + g.markers.length, 0);
    const merged = mergeMarkerGroups(get().userGroups, groups);
    const afterCount = merged.reduce((s, g) => s + g.markers.length, 0);
    set({ userGroups: merged });
    void get().persistToPlatform();
    return Math.max(0, afterCount - beforeCount);
  },

  importMarkerPackJson: (jsonText) => {
    const groups = parseMarkerPack(jsonText);
    return get().archiveImportedGroups(groups);
  },

  exportMarkerPackJson: () => serializeMarkerPack(get().userGroups),

  registerPluginGroup: (group) => {
    set((s) => ({
      pluginGroups: [...s.pluginGroups.filter((g) => g.id !== group.id), group]
    }));
    return () => {
      set((s) => ({
        pluginGroups: s.pluginGroups.filter((g) => g.id !== group.id)
      }));
    };
  }
}));
