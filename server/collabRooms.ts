import {
  applyCollabOps,
  type CollabDocState,
  type CollabOp,
  createCollabDocState
} from '../src/core/collab/crdtEngine';
import {
  buildCollabRoomKey,
  type CollabClientMessage,
  type CollabPeerPresence,
  type CollabServerMessage,
  parseCollabMessage,
  pickPeerColor
} from '../src/core/collab/collabProtocol';
import { createEmptyWorkbook } from '../src/core/model/factory';
import type { Workbook } from '../src/core/model/types';
import type { WsConnection } from './wsServer';

export interface CollabRoomPersistence {
  loadWorkbook: (spaceId: string | undefined, relPath: string) => Promise<Workbook | null>;
  saveWorkbook: (
    spaceId: string | undefined,
    relPath: string,
    workbook: Workbook
  ) => Promise<void>;
}

export interface CollabRoomManagerOptions {
  persistence?: CollabRoomPersistence;
  persistDebounceMs?: number;
  emptyRoomGraceMs?: number;
  opRingBufferSize?: number;
}

export interface CollabConnectionContext {
  spaceId?: string;
  relPath: string;
  userId?: string;
  displayName?: string;
  canWrite: boolean;
}

interface RoomPeer {
  conn: WsConnection;
  clientId: string;
  userId?: string;
  displayName: string;
  color: string;
  canWrite: boolean;
  presence: CollabPeerPresence;
}

interface CollabRoom {
  roomKey: string;
  spaceId?: string;
  relPath: string;
  docState: CollabDocState;
  opLog: CollabOp[];
  peers: Map<string, RoomPeer>; // keyed by conn.id
  persistTimer: ReturnType<typeof setTimeout> | null;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  dirty: boolean;
}

function sendMsg(conn: WsConnection, msg: CollabServerMessage): void {
  if (!conn.isOpen) return;
  conn.send(JSON.stringify(msg));
}

export class CollabRoomManager {
  private readonly persistence?: CollabRoomPersistence;
  private readonly persistDebounceMs: number;
  private readonly emptyRoomGraceMs: number;
  private readonly opRingBufferSize: number;

  private readonly rooms = new Map<string, CollabRoom>();
  private readonly loadingRooms = new Map<string, Promise<CollabRoom>>();

  constructor(options: CollabRoomManagerOptions = {}) {
    this.persistence = options.persistence;
    this.persistDebounceMs = options.persistDebounceMs ?? 1200;
    this.emptyRoomGraceMs = options.emptyRoomGraceMs ?? 30_000;
    this.opRingBufferSize = options.opRingBufferSize ?? 500;
  }

  getActiveRoomCount(): number {
    return this.rooms.size;
  }

  getRoomPeerCount(roomKey: string): number {
    return this.rooms.get(roomKey)?.peers.size ?? 0;
  }

  getRoomWorkbook(roomKey: string): Workbook | null {
    return this.rooms.get(roomKey)?.docState.workbook ?? null;
  }

  /**
   * Attaches an authenticated WebSocket connection to the collaboration protocol handler.
   */
  attachConnection(conn: WsConnection, ctx: CollabConnectionContext): void {
    const roomKey = buildCollabRoomKey(ctx.spaceId, ctx.relPath);
    let joinedRoom: CollabRoom | null = null;
    let joinedPeer: RoomPeer | null = null;

    conn.onMessage((raw) => {
      const msg = parseCollabMessage<CollabClientMessage>(raw);
      if (!msg) {
        sendMsg(conn, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Malformed collaboration message'
        });
        return;
      }

      if (msg.type === 'ping') {
        sendMsg(conn, { type: 'pong', ts: msg.ts });
        return;
      }

      if (msg.type === 'join') {
        void this.handleJoin(conn, ctx, roomKey, msg)
          .then(({ room, peer }) => {
            joinedRoom = room;
            joinedPeer = peer;
          })
          .catch((err) => {
            sendMsg(conn, {
              type: 'error',
              code: 'JOIN_FAILED',
              message: err instanceof Error ? err.message : 'Failed to join collaboration room'
            });
          });
        return;
      }

      if (!joinedRoom || !joinedPeer) {
        sendMsg(conn, {
          type: 'error',
          code: 'NOT_JOINED',
          message: 'Must join room before sending collaboration messages'
        });
        return;
      }

      if (msg.type === 'op-batch') {
        this.handleOpBatch(joinedRoom, joinedPeer, msg.ops || []);
        return;
      }

      if (msg.type === 'presence') {
        this.handlePresence(joinedRoom, joinedPeer, msg.presence || {});
        return;
      }

      if (msg.type === 'sync-request') {
        this.handleSyncRequest(joinedRoom, joinedPeer, msg.sinceLamport);
        return;
      }
    });

    conn.onClose(() => {
      if (joinedRoom && joinedPeer) {
        this.handleLeave(joinedRoom, joinedPeer);
        joinedRoom = null;
        joinedPeer = null;
      }
    });
  }

  async flushRoomPersistence(roomKey: string): Promise<void> {
    const room = this.rooms.get(roomKey);
    if (!room || !room.dirty || !this.persistence) return;
    if (room.persistTimer) {
      clearTimeout(room.persistTimer);
      room.persistTimer = null;
    }
    room.dirty = false;
    try {
      await this.persistence.saveWorkbook(room.spaceId, room.relPath, room.docState.workbook);
    } catch {
      room.dirty = true;
    }
  }

  async dispose(): Promise<void> {
    const flushPromises: Promise<void>[] = [];
    for (const room of this.rooms.values()) {
      if (room.persistTimer) {
        clearTimeout(room.persistTimer);
        room.persistTimer = null;
      }
      if (room.cleanupTimer) {
        clearTimeout(room.cleanupTimer);
        room.cleanupTimer = null;
      }
      for (const peer of room.peers.values()) {
        peer.conn.close(1001, 'Server shutting down');
      }
      room.peers.clear();
      if (room.dirty && this.persistence) {
        flushPromises.push(this.flushRoomPersistence(room.roomKey));
      }
    }
    await Promise.allSettled(flushPromises);
    this.rooms.clear();
    this.loadingRooms.clear();
  }

  private async getOrLoadRoom(
    roomKey: string,
    spaceId: string | undefined,
    relPath: string
  ): Promise<CollabRoom> {
    const existing = this.rooms.get(roomKey);
    if (existing) {
      if (existing.cleanupTimer) {
        clearTimeout(existing.cleanupTimer);
        existing.cleanupTimer = null;
      }
      return existing;
    }

    const inflight = this.loadingRooms.get(roomKey);
    if (inflight) return inflight;

    const promise = (async () => {
      let workbook: Workbook | null = null;
      if (this.persistence) {
        try {
          workbook = await this.persistence.loadWorkbook(spaceId, relPath);
        } catch {
          workbook = null;
        }
      }
      if (!workbook) {
        workbook = createEmptyWorkbook();
        workbook.filePath = relPath;
      }
      const docState = createCollabDocState(workbook, 'server');
      const room: CollabRoom = {
        roomKey,
        spaceId,
        relPath,
        docState,
        opLog: [],
        peers: new Map(),
        persistTimer: null,
        cleanupTimer: null,
        dirty: false
      };
      this.rooms.set(roomKey, room);
      return room;
    })();

    this.loadingRooms.set(roomKey, promise);
    try {
      return await promise;
    } finally {
      this.loadingRooms.delete(roomKey);
    }
  }

  private async handleJoin(
    conn: WsConnection,
    ctx: CollabConnectionContext,
    roomKey: string,
    msg: Extract<CollabClientMessage, { type: 'join' }>
  ): Promise<{ room: CollabRoom; peer: RoomPeer }> {
    const room = await this.getOrLoadRoom(roomKey, ctx.spaceId, ctx.relPath);
    if (!conn.isOpen) {
      throw new Error('Connection closed during room join');
    }

    const clientId = (msg.clientId || conn.id).trim().slice(0, 64);
    const displayName = (
      ctx.displayName ||
      msg.displayName ||
      `User-${clientId.slice(-4)}`
    )
      .trim()
      .slice(0, 48);
    const userId = ctx.userId || msg.userId;
    const color = msg.color || pickPeerColor(userId || clientId);

    const presence: CollabPeerPresence = {
      clientId,
      ...(userId ? { userId } : {}),
      displayName,
      color,
      activeSheetId: room.docState.workbook.activeSheetId,
      updatedAt: Date.now()
    };

    const peer: RoomPeer = {
      conn,
      clientId,
      userId,
      displayName,
      color,
      canWrite: ctx.canWrite,
      presence
    };

    room.peers.set(conn.id, peer);

    const peersList = Array.from(room.peers.values()).map((p) => p.presence);

    // Send full initial snapshot to the joining peer
    sendMsg(conn, {
      type: 'joined',
      roomKey: room.roomKey,
      clientId,
      canWrite: peer.canWrite,
      workbook: room.docState.workbook,
      fieldClocks: room.docState.fieldClocks,
      tombstones: room.docState.tombstones,
      lamport: room.docState.lamport,
      peers: peersList
    });

    // Notify existing peers
    this.broadcastExcept(room, conn.id, {
      type: 'presence-update',
      peer: peer.presence,
      peers: peersList
    });

    return { room, peer };
  }

  private handleOpBatch(room: CollabRoom, peer: RoomPeer, ops: CollabOp[]): void {
    if (!peer.canWrite) {
      sendMsg(peer.conn, {
        type: 'error',
        code: 'READ_ONLY',
        message: 'Read-only viewers are not permitted to modify this document.'
      });
      return;
    }

    if (!Array.isArray(ops) || ops.length === 0) return;

    const { appliedCount } = applyCollabOps(room.docState, ops);
    if (appliedCount === 0) return;

    // Append to bounded ring buffer
    for (const op of ops) {
      room.opLog.push(op);
    }
    if (room.opLog.length > this.opRingBufferSize) {
      room.opLog.splice(0, room.opLog.length - this.opRingBufferSize);
    }

    // Broadcast to all other peers in room
    this.broadcastExcept(room, peer.conn.id, {
      type: 'op-batch',
      ops,
      senderClientId: peer.clientId,
      lamport: room.docState.lamport
    });

    // Schedule debounced persistence
    if (this.persistence) {
      room.dirty = true;
      if (room.persistTimer) clearTimeout(room.persistTimer);
      room.persistTimer = setTimeout(() => {
        room.persistTimer = null;
        void this.flushRoomPersistence(room.roomKey);
      }, this.persistDebounceMs);
    }
  }

  private handlePresence(
    room: CollabRoom,
    peer: RoomPeer,
    patch: Partial<
      Pick<
        CollabPeerPresence,
        'displayName' | 'activeSheetId' | 'selectedTopicId' | 'editingTopicId' | 'cursor'
      >
    >
  ): void {
    if (typeof patch.displayName === 'string' && patch.displayName.trim()) {
      peer.presence.displayName = patch.displayName.trim().slice(0, 48);
    }
    if (patch.activeSheetId !== undefined) {
      peer.presence.activeSheetId = patch.activeSheetId;
    }
    if (patch.selectedTopicId !== undefined) {
      peer.presence.selectedTopicId = patch.selectedTopicId;
    }
    if (patch.editingTopicId !== undefined) {
      peer.presence.editingTopicId = patch.editingTopicId;
    }
    if (patch.cursor !== undefined) {
      peer.presence.cursor = patch.cursor;
    }
    peer.presence.updatedAt = Date.now();

    this.broadcastExcept(room, peer.conn.id, {
      type: 'presence-update',
      peer: peer.presence
    });
  }

  private handleSyncRequest(room: CollabRoom, peer: RoomPeer, sinceLamport?: number): void {
    const missingOps =
      typeof sinceLamport === 'number'
        ? room.opLog.filter((op) => op.clock.ts > sinceLamport)
        : undefined;

    sendMsg(peer.conn, {
      type: 'sync-response',
      workbook: room.docState.workbook,
      fieldClocks: room.docState.fieldClocks,
      tombstones: room.docState.tombstones,
      lamport: room.docState.lamport,
      ...(missingOps && missingOps.length > 0 ? { missingOps } : {})
    });
  }

  private handleLeave(room: CollabRoom, peer: RoomPeer): void {
    const existed = room.peers.delete(peer.conn.id);
    if (!existed) return;

    this.broadcastExcept(room, peer.conn.id, {
      type: 'peer-left',
      clientId: peer.clientId
    });

    if (room.peers.size === 0) {
      if (room.dirty && this.persistence) {
        void this.flushRoomPersistence(room.roomKey);
      }
      if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
      room.cleanupTimer = setTimeout(() => {
        room.cleanupTimer = null;
        if (room.peers.size === 0) {
          this.rooms.delete(room.roomKey);
        }
      }, this.emptyRoomGraceMs);
    }
  }

  private broadcastExcept(
    room: CollabRoom,
    excludeConnId: string,
    msg: CollabServerMessage
  ): void {
    const serialized = JSON.stringify(msg);
    for (const [id, peer] of room.peers.entries()) {
      if (id === excludeConnId) continue;
      if (peer.conn.isOpen) {
        peer.conn.send(serialized);
      }
    }
  }
}
