import { create } from 'zustand';
import {
  CollabClient,
  type CollabConnectionStatus,
  type WebSocketConstructor
} from '../core/collab/collabClient';
import {
  buildCollabRoomKey,
  type CollabPeerPresence,
  type CollabServerMessage,
  pickPeerColor
} from '../core/collab/collabProtocol';
import {
  applyCollabOps,
  type CollabDocState,
  createCollabDocState,
  diffWorkbookToCollabOps
} from '../core/collab/crdtEngine';
import type { Workbook } from '../core/model/types';

export interface JoinDocumentRoomParams {
  wsUrl: string;
  spaceId?: string | null;
  filePath: string;
  displayName: string;
  userId?: string;
  initialWorkbook: Workbook;
  WebSocketImpl?: WebSocketConstructor;
  onRemoteWorkbookApplied?: (wb: Workbook) => void;
}

export interface CollabStoreState {
  status: CollabConnectionStatus;
  enabled: boolean;
  roomKey: string | null;
  filePath: string | null;
  spaceId: string | null;
  canWrite: boolean;
  peers: CollabPeerPresence[];
  localClientId: string;
  error: string | null;
  isApplyingRemote: boolean;

  setEnabled: (enabled: boolean) => void;
  joinDocumentRoom: (params: JoinDocumentRoomParams) => void;
  leaveRoom: () => void;
  broadcastLocalWorkbookChange: (prev: Workbook, next: Workbook) => number;
  updateLocalPresence: (
    patch: Partial<
      Pick<
        CollabPeerPresence,
        'displayName' | 'activeSheetId' | 'selectedTopicId' | 'editingTopicId' | 'cursor'
      >
    >
  ) => void;
  getRemotePeers: () => CollabPeerPresence[];
  getDocState: () => CollabDocState | null;
}

function generateClientId(): string {
  return `mf_c_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36)}`;
}

let activeClient: CollabClient | null = null;
let activeDocState: CollabDocState | null = null;
let activeRemoteCallback: ((wb: Workbook) => void) | null = null;
let lastPresencePayload: Partial<
  Pick<
    CollabPeerPresence,
    'displayName' | 'activeSheetId' | 'selectedTopicId' | 'editingTopicId' | 'cursor'
  >
> | null = null;

function upsertPeer(list: CollabPeerPresence[], peer: CollabPeerPresence): CollabPeerPresence[] {
  const idx = list.findIndex((p) => p.clientId === peer.clientId);
  if (idx === -1) return [...list, peer];
  const next = [...list];
  next[idx] = peer;
  return next;
}

export const useCollabStore = create<CollabStoreState>((set, get) => ({
  status: 'offline',
  enabled: true,
  roomKey: null,
  filePath: null,
  spaceId: null,
  canWrite: true,
  peers: [],
  localClientId: generateClientId(),
  error: null,
  isApplyingRemote: false,

  setEnabled: (enabled) => {
    set({ enabled });
    if (!enabled) {
      get().leaveRoom();
    }
  },

  joinDocumentRoom: (params) => {
    const prevRoomKey = get().roomKey;
    const nextRoomKey = buildCollabRoomKey(params.spaceId, params.filePath);

    if (prevRoomKey === nextRoomKey && activeClient && get().status !== 'offline') {
      activeRemoteCallback = params.onRemoteWorkbookApplied || null;
      return;
    }

    // Tear down previous session cleanly
    get().leaveRoom();

    const localClientId = get().localClientId;
    activeDocState = createCollabDocState(params.initialWorkbook, localClientId);
    activeRemoteCallback = params.onRemoteWorkbookApplied || null;

    set({
      status: 'connecting',
      roomKey: nextRoomKey,
      filePath: params.filePath,
      spaceId: params.spaceId ?? null,
      canWrite: true,
      peers: [],
      error: null
    });

    const handleServerMessage = (msg: CollabServerMessage) => {
      if (msg.type === 'joined') {
        // Hydrate authoritative room snapshot from server
        const preservedFilePath = activeDocState?.workbook.filePath || params.filePath;
        const hydrated = createCollabDocState(msg.workbook, localClientId, {
          fieldClocks: msg.fieldClocks,
          tombstones: msg.tombstones,
          lamport: msg.lamport
        });
        if (preservedFilePath && !hydrated.workbook.filePath) {
          hydrated.workbook.filePath = preservedFilePath;
        }
        activeDocState = hydrated;

        set({
          canWrite: msg.canWrite,
          peers: msg.peers || [],
          error: null,
          isApplyingRemote: true
        });
        try {
          activeRemoteCallback?.(hydrated.workbook);
        } finally {
          set({ isApplyingRemote: false });
        }

        if (lastPresencePayload && activeClient) {
          activeClient.sendPresence(lastPresencePayload);
        }
        return;
      }

      if (msg.type === 'op-batch') {
        if (!activeDocState || !Array.isArray(msg.ops) || msg.ops.length === 0) return;
        const { workbook, appliedCount } = applyCollabOps(activeDocState, msg.ops);
        if (appliedCount > 0) {
          set({ isApplyingRemote: true });
          try {
            activeRemoteCallback?.(workbook);
          } finally {
            set({ isApplyingRemote: false });
          }
        }
        return;
      }

      if (msg.type === 'sync-response') {
        const preservedFilePath = activeDocState?.workbook.filePath || params.filePath;
        const hydrated = createCollabDocState(msg.workbook, localClientId, {
          fieldClocks: msg.fieldClocks,
          tombstones: msg.tombstones,
          lamport: msg.lamport
        });
        if (msg.missingOps && msg.missingOps.length > 0) {
          applyCollabOps(hydrated, msg.missingOps);
        }
        if (preservedFilePath && !hydrated.workbook.filePath) {
          hydrated.workbook.filePath = preservedFilePath;
        }
        activeDocState = hydrated;
        set({ isApplyingRemote: true });
        try {
          activeRemoteCallback?.(hydrated.workbook);
        } finally {
          set({ isApplyingRemote: false });
        }
        return;
      }

      if (msg.type === 'presence-update') {
        if (Array.isArray(msg.peers) && msg.peers.length > 0) {
          set({ peers: msg.peers });
        } else if (msg.peer) {
          set((s) => ({ peers: upsertPeer(s.peers, msg.peer) }));
        }
        return;
      }

      if (msg.type === 'peer-left') {
        set((s) => ({
          peers: s.peers.filter((p) => p.clientId !== msg.clientId)
        }));
        return;
      }

      if (msg.type === 'error') {
        set({ error: msg.message });
      }
    };

    const client = new CollabClient({
      url: params.wsUrl,
      clientId: localClientId,
      displayName: params.displayName,
      userId: params.userId,
      color: pickPeerColor(params.userId || localClientId),
      roomKey: nextRoomKey,
      spaceId: params.spaceId,
      filePath: params.filePath,
      WebSocketImpl: params.WebSocketImpl,
      onStatusChange: (status) => {
        if (activeClient !== client) return;
        set({ status });
      },
      onMessage: (msg) => {
        if (activeClient !== client) return;
        handleServerMessage(msg);
      },
      onError: (err) => {
        if (activeClient !== client) return;
        set({ error: err.message });
      }
    });

    activeClient = client;
    client.connect();
  },

  leaveRoom: () => {
    if (activeClient) {
      const client = activeClient;
      activeClient = null;
      client.disconnect();
    }
    activeDocState = null;
    activeRemoteCallback = null;
    set({
      status: 'offline',
      roomKey: null,
      filePath: null,
      spaceId: null,
      canWrite: true,
      peers: [],
      error: null,
      isApplyingRemote: false
    });
  },

  broadcastLocalWorkbookChange: (prev, next) => {
    const state = get();
    if (state.isApplyingRemote) return 0;
    if (!activeClient || !activeDocState) return 0;
    if (state.status === 'offline' || !state.canWrite) return 0;

    const ops = diffWorkbookToCollabOps(prev, next, state.localClientId, activeDocState);
    if (ops.length === 0) return 0;

    // Apply locally to keep CRDT clocks, seenOpIds, and moveLog synchronized
    applyCollabOps(activeDocState, ops);
    activeClient.sendOps(ops);
    return ops.length;
  },

  updateLocalPresence: (patch) => {
    lastPresencePayload = {
      ...(lastPresencePayload || {}),
      ...patch
    };
    if (!activeClient || get().status !== 'connected') return;
    activeClient.sendPresence(lastPresencePayload);
  },

  getRemotePeers: () => {
    const { peers, localClientId } = get();
    return peers.filter((p) => p.clientId !== localClientId);
  },

  getDocState: () => activeDocState
}));
