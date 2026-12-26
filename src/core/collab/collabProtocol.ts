import type { Workbook } from '../model/types';
import type { CollabClock, CollabOp } from './crdtEngine';

export interface CollabPeerPresence {
  clientId: string;
  userId?: string;
  displayName: string;
  color: string;
  activeSheetId?: string;
  selectedTopicId?: string;
  editingTopicId?: string;
  cursor?: { x: number; y: number };
  updatedAt: number;
}

export type CollabClientMessage =
  | {
      type: 'join';
      roomKey?: string;
      spaceId?: string | null;
      filePath?: string;
      clientId: string;
      displayName?: string;
      userId?: string;
      color?: string;
      lastKnownLamport?: number;
    }
  | {
      type: 'op-batch';
      ops: CollabOp[];
      clientId: string;
    }
  | {
      type: 'presence';
      presence: Partial<
        Pick<
          CollabPeerPresence,
          'displayName' | 'activeSheetId' | 'selectedTopicId' | 'editingTopicId' | 'cursor'
        >
      >;
    }
  | {
      type: 'sync-request';
      sinceLamport?: number;
    }
  | {
      type: 'ping';
      ts?: number;
    };

export type CollabServerMessage =
  | {
      type: 'joined';
      roomKey: string;
      clientId: string;
      canWrite: boolean;
      workbook: Workbook;
      fieldClocks: Record<string, CollabClock>;
      tombstones: Record<string, CollabClock>;
      lamport: number;
      peers: CollabPeerPresence[];
    }
  | {
      type: 'op-batch';
      ops: CollabOp[];
      senderClientId: string;
      lamport: number;
    }
  | {
      type: 'presence-update';
      peer: CollabPeerPresence;
      peers?: CollabPeerPresence[];
    }
  | {
      type: 'peer-left';
      clientId: string;
    }
  | {
      type: 'sync-response';
      workbook: Workbook;
      fieldClocks: Record<string, CollabClock>;
      tombstones: Record<string, CollabClock>;
      lamport: number;
      missingOps?: CollabOp[];
    }
  | {
      type: 'pong';
      ts?: number;
    }
  | {
      type: 'error';
      code: string;
      message: string;
    };

export const PEER_COLOR_PALETTE: readonly string[] = [
  '#2563eb', // blue
  '#7c3aed', // violet
  '#db2777', // pink
  '#dc2626', // red
  '#ea580c', // orange
  '#059669', // emerald
  '#0891b2', // cyan
  '#4f46e5', // indigo
  '#0d9488', // teal
  '#ca8a04'  // amber
];

/**
 * Deterministically selects a vivid, readable peer color from a seed string.
 */
export function pickPeerColor(seed: string): string {
  const input = (seed || 'peer').trim();
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const idx = (hash >>> 0) % PEER_COLOR_PALETTE.length;
  return PEER_COLOR_PALETTE[idx];
}

/**
 * Builds a canonical room key from spaceId and document relative path.
 */
export function buildCollabRoomKey(
  spaceId: string | null | undefined,
  relPath: string
): string {
  const normalizedSpace = spaceId?.trim() || 'personal';
  const normalizedPath = relPath.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  return `${normalizedSpace}::${normalizedPath}`;
}

/**
 * Safely parses an incoming JSON wire message.
 */
export function parseCollabMessage<T extends CollabClientMessage | CollabServerMessage>(
  raw: string
): T | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    if (typeof (parsed as { type?: unknown }).type !== 'string') return null;
    return parsed as T;
  } catch {
    return null;
  }
}
