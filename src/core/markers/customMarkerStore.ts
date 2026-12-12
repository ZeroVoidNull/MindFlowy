import type { CustomMarkerDef, CustomMarkerGroup, Topic } from '../model/types';
import { BUILTIN_MARKER_GROUPS } from './builtins';

export interface MarkerLookupEntry {
  groupId: string;
  groupName: string;
  selectionMode: 'single' | 'multiple';
  siblingIds: string[];
  name: string;
  isCustom: boolean;
}

export function buildMarkerLookup(customGroups: CustomMarkerGroup[]): Map<string, MarkerLookupEntry> {
  const map = new Map<string, MarkerLookupEntry>();

  for (const g of BUILTIN_MARKER_GROUPS) {
    const siblingIds = g.items.map((x) => x.id);
    for (const item of g.items) {
      map.set(item.id, {
        groupId: g.id,
        groupName: g.name,
        selectionMode: g.selectionMode,
        siblingIds,
        name: item.name,
        isCustom: false
      });
    }
  }

  for (const g of customGroups) {
    const siblingIds = g.markers.map((x) => x.id);
    for (const m of g.markers) {
      map.set(m.id, {
        groupId: g.id,
        groupName: g.name,
        selectionMode: g.selectionMode,
        siblingIds,
        name: m.name,
        isCustom: true
      });
    }
  }

  return map;
}

export function mergeMarkerGroups(...groupLists: CustomMarkerGroup[][]): CustomMarkerGroup[] {
  const merged = new Map<string, CustomMarkerGroup>();
  for (const list of groupLists) {
    for (const grp of list) {
      const existing = merged.get(grp.id);
      if (!existing) {
        merged.set(grp.id, {
          ...grp,
          markers: [...grp.markers]
        });
      } else {
        const markerMap = new Map<string, CustomMarkerDef>();
        for (const m of existing.markers) markerMap.set(m.id, m);
        for (const m of grp.markers) markerMap.set(m.id, m);
        merged.set(grp.id, {
          ...existing,
          name: grp.name || existing.name,
          selectionMode: grp.selectionMode || existing.selectionMode,
          markers: Array.from(markerMap.values())
        });
      }
    }
  }
  return Array.from(merged.values());
}

export function toggleMarkerOnTopic(
  topic: Topic,
  markerId: string,
  customGroups: CustomMarkerGroup[]
): void {
  const lookup = buildMarkerLookup(customGroups);
  const entry = lookup.get(markerId);
  const current = [...(topic.markers || [])];
  const exists = current.includes(markerId);

  if (exists) {
    topic.markers = current.filter((id) => id !== markerId);
    return;
  }

  if (entry && entry.selectionMode === 'single') {
    const siblingSet = new Set(entry.siblingIds);
    topic.markers = current.filter((id) => !siblingSet.has(id)).concat(markerId);
  } else {
    topic.markers = current.concat(markerId);
  }
}

export function cycleMarkerOnTopic(
  topic: Topic,
  markerId: string,
  customGroups: CustomMarkerGroup[]
): string | null {
  const lookup = buildMarkerLookup(customGroups);
  const entry = lookup.get(markerId);
  if (!entry || entry.siblingIds.length <= 1) return null;

  const idx = entry.siblingIds.indexOf(markerId);
  if (idx === -1) return null;
  const nextId = entry.siblingIds[(idx + 1) % entry.siblingIds.length];

  topic.markers = (topic.markers || []).map((id) => (id === markerId ? nextId : id));
  return nextId;
}

export interface MarkerPackFile {
  format: 'mindflowy-marker-pack';
  version: 1;
  exportedAt: string;
  groups: CustomMarkerGroup[];
}

export function serializeMarkerPack(groups: CustomMarkerGroup[]): string {
  const payload: MarkerPackFile = {
    format: 'mindflowy-marker-pack',
    version: 1,
    exportedAt: new Date().toISOString(),
    groups
  };
  return JSON.stringify(payload, null, 2);
}

export function parseMarkerPack(jsonText: string): CustomMarkerGroup[] {
  const parsed = JSON.parse(jsonText) as Partial<MarkerPackFile> | CustomMarkerGroup[];
  if (Array.isArray(parsed)) {
    return parsed.filter((g) => g && typeof g.id === 'string' && Array.isArray(g.markers));
  }
  if (parsed && parsed.format === 'mindflowy-marker-pack' && Array.isArray(parsed.groups)) {
    return parsed.groups.filter((g) => g && typeof g.id === 'string' && Array.isArray(g.markers));
  }
  throw new Error('无效的自定义标记包格式 (.mfmarkers.json)');
}
