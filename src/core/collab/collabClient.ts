import type { CollabOp } from './crdtEngine';
import {
  type CollabClientMessage,
  type CollabPeerPresence,
  type CollabServerMessage,
  parseCollabMessage,
  pickPeerColor
} from './collabProtocol';

export type CollabConnectionStatus = 'offline' | 'connecting' | 'connected' | 'reconnecting';

export interface WebSocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  addEventListener?(type: string, listener: (ev: unknown) => void): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
}

export type WebSocketConstructor = new (url: string) => WebSocketLike;

export interface CollabClientOptions {
  url: string;
  clientId: string;
  displayName: string;
  userId?: string;
  color?: string;
  roomKey?: string;
  spaceId?: string | null;
  filePath?: string;
  WebSocketImpl?: WebSocketConstructor;
  initialReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  heartbeatIntervalMs?: number;
  maxOfflineQueueSize?: number;
  onStatusChange?: (status: CollabConnectionStatus) => void;
  onMessage?: (msg: CollabServerMessage) => void;
  onError?: (err: { code: string; message: string }) => void;
}

const WS_OPEN = 1;

export class CollabClient {
  private readonly opts: Required<
    Pick<
      CollabClientOptions,
      | 'url'
      | 'clientId'
      | 'displayName'
      | 'color'
      | 'initialReconnectDelayMs'
      | 'maxReconnectDelayMs'
      | 'heartbeatIntervalMs'
      | 'maxOfflineQueueSize'
    >
  > &
    CollabClientOptions;

  private ws: WebSocketLike | null = null;
  private status: CollabConnectionStatus = 'offline';
  private joined = false;
  private disposed = false;
  private reconnectAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private offlineQueue: CollabOp[] = [];
  private lastKnownLamport = 0;

  constructor(options: CollabClientOptions) {
    this.opts = {
      ...options,
      color: options.color || pickPeerColor(options.userId || options.clientId),
      initialReconnectDelayMs: options.initialReconnectDelayMs ?? 500,
      maxReconnectDelayMs: options.maxReconnectDelayMs ?? 15_000,
      heartbeatIntervalMs: options.heartbeatIntervalMs ?? 25_000,
      maxOfflineQueueSize: options.maxOfflineQueueSize ?? 2000
    };
  }

  getStatus(): CollabConnectionStatus {
    return this.status;
  }

  getQueuedOpCount(): number {
    return this.offlineQueue.length;
  }

  connect(): void {
    this.disposed = false;
    this.clearReconnectTimer();
    this.openSocket(false);
  }

  disconnect(): void {
    this.disposed = true;
    this.joined = false;
    this.clearReconnectTimer();
    this.clearHeartbeat();
    const sock = this.ws;
    this.ws = null;
    if (sock) {
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onerror = null;
        sock.onclose = null;
        sock.close(1000, 'Client disconnected');
      } catch {
        // ignore close error
      }
    }
    this.setStatus('offline');
  }

  sendOps(ops: CollabOp[]): void {
    if (ops.length === 0) return;
    if (this.joined && this.ws && this.ws.readyState === WS_OPEN) {
      this.sendRaw({
        type: 'op-batch',
        ops,
        clientId: this.opts.clientId
      });
      return;
    }

    // Buffer local ops while offline/reconnecting
    for (const op of ops) {
      if (this.offlineQueue.length >= this.opts.maxOfflineQueueSize) {
        this.offlineQueue.shift();
      }
      this.offlineQueue.push(op);
    }
  }

  sendPresence(
    presence: Partial<
      Pick<
        CollabPeerPresence,
        'displayName' | 'activeSheetId' | 'selectedTopicId' | 'editingTopicId' | 'cursor'
      >
    >
  ): void {
    if (!this.joined || !this.ws || this.ws.readyState !== WS_OPEN) return;
    this.sendRaw({ type: 'presence', presence });
  }

  requestSync(sinceLamport?: number): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    this.sendRaw({
      type: 'sync-request',
      sinceLamport: sinceLamport ?? this.lastKnownLamport
    });
  }

  private setStatus(next: CollabConnectionStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.opts.onStatusChange?.(next);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.disposed) return;

    const WsCtor =
      this.opts.WebSocketImpl ||
      (typeof globalThis !== 'undefined'
        ? (globalThis as unknown as { WebSocket?: WebSocketConstructor }).WebSocket
        : undefined);

    if (!WsCtor) {
      this.opts.onError?.({
        code: 'WS_UNAVAILABLE',
        message: 'WebSocket API is unavailable in this environment'
      });
      this.setStatus('offline');
      return;
    }

    this.joined = false;
    this.setStatus(isReconnect ? 'reconnecting' : 'connecting');

    let sock: WebSocketLike;
    try {
      sock = new WsCtor(this.opts.url);
    } catch (err) {
      this.opts.onError?.({
        code: 'WS_CONNECT_FAILED',
        message: err instanceof Error ? err.message : String(err)
      });
      this.scheduleReconnect();
      return;
    }

    this.ws = sock;

    sock.onopen = () => {
      if (this.disposed || this.ws !== sock) return;
      this.sendRaw({
        type: 'join',
        roomKey: this.opts.roomKey,
        spaceId: this.opts.spaceId,
        filePath: this.opts.filePath,
        clientId: this.opts.clientId,
        displayName: this.opts.displayName,
        userId: this.opts.userId,
        color: this.opts.color,
        lastKnownLamport: this.lastKnownLamport
      });
      this.startHeartbeat();
    };

    sock.onmessage = (ev) => {
      if (this.disposed || this.ws !== sock) return;
      const raw = typeof ev.data === 'string' ? ev.data : String(ev.data ?? '');
      const msg = parseCollabMessage<CollabServerMessage>(raw);
      if (!msg) return;

      if (msg.type === 'joined') {
        this.joined = true;
        this.reconnectAttempt = 0;
        this.lastKnownLamport = Math.max(this.lastKnownLamport, msg.lamport || 0);
        this.setStatus('connected');
        this.opts.onMessage?.(msg);
        this.flushOfflineQueue();
        return;
      }

      if (msg.type === 'op-batch') {
        this.lastKnownLamport = Math.max(this.lastKnownLamport, msg.lamport || 0);
      } else if (msg.type === 'sync-response') {
        this.lastKnownLamport = Math.max(this.lastKnownLamport, msg.lamport || 0);
      } else if (msg.type === 'error') {
        this.opts.onError?.({ code: msg.code, message: msg.message });
      }

      this.opts.onMessage?.(msg);
    };

    sock.onerror = () => {
      // onclose handles reconnect transition cleanly
    };

    sock.onclose = () => {
      if (this.ws === sock) {
        this.ws = null;
      }
      this.joined = false;
      this.clearHeartbeat();
      if (!this.disposed) {
        this.scheduleReconnect();
      }
    };
  }

  private flushOfflineQueue(): void {
    if (!this.joined || !this.ws || this.ws.readyState !== WS_OPEN) return;
    if (this.offlineQueue.length === 0) return;
    const batch = this.offlineQueue.splice(0, this.offlineQueue.length);
    this.sendRaw({
      type: 'op-batch',
      ops: batch,
      clientId: this.opts.clientId
    });
  }

  private sendRaw(msg: CollabClientMessage): void {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    try {
      this.ws.send(JSON.stringify(msg));
    } catch {
      // ignore send failure; close handler triggers reconnect
    }
  }

  private scheduleReconnect(): void {
    if (this.disposed) return;
    this.setStatus('reconnecting');
    this.clearReconnectTimer();
    const expDelay = Math.min(
      this.opts.maxReconnectDelayMs,
      this.opts.initialReconnectDelayMs * Math.pow(2, this.reconnectAttempt)
    );
    const jitter = Math.floor(Math.random() * Math.min(250, expDelay * 0.2));
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket(true);
    }, expDelay + jitter);
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    if (this.opts.heartbeatIntervalMs <= 0) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.ws && this.ws.readyState === WS_OPEN) {
        this.sendRaw({ type: 'ping', ts: Date.now() });
      }
    }, this.opts.heartbeatIntervalMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
}
