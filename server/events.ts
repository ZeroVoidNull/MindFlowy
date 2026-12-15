import { randomBytes } from 'node:crypto';
import type { ServerResponse } from 'node:http';

export type ServerSyncEventType =
  | 'connected'
  | 'file-updated'
  | 'file-deleted'
  | 'file-renamed'
  | 'folder-created'
  | 'asset-updated'
  | 'share-updated'
  | 'presence-updated';

export interface DocumentPresenceEntry {
  filePath: string;
  clientId: string;
  deviceName: string;
  username?: string;
  updatedAt: string;
  expiresAt: string;
}

export interface ServerSyncEvent {
  id: string;
  type: ServerSyncEventType;
  timestamp: string;
  actorClientId?: string;
  path?: string;
  oldPath?: string;
  etag?: string;
  assetCategory?: 'markers' | 'themes' | 'templates' | 'history';
  shareId?: string;
  presence?: DocumentPresenceEntry[];
}

interface Subscriber {
  id: string;
  clientId: string;
  res: ServerResponse;
  heartbeatTimer: ReturnType<typeof setInterval>;
}

const PRESENCE_TTL_MS = 45_000;
const HEARTBEAT_INTERVAL_MS = 25_000;

function formatSseMessage(ev: ServerSyncEvent): string {
  return `id: ${ev.id}\nevent: ${ev.type}\ndata: ${JSON.stringify(ev)}\n\n`;
}

export class ServerEventHub {
  private readonly subscribersBySpace = new Map<string, Set<Subscriber>>();
  private readonly presenceBySpace = new Map<string, Map<string, DocumentPresenceEntry>>();

  private resolveKey(spaceId?: string): string {
    return spaceId || '__default__';
  }

  private prunePresence(spaceKey: string, nowMs = Date.now()): Map<string, DocumentPresenceEntry> {
    let map = this.presenceBySpace.get(spaceKey);
    if (!map) {
      map = new Map();
      this.presenceBySpace.set(spaceKey, map);
      return map;
    }
    for (const [k, entry] of map.entries()) {
      if (Date.parse(entry.expiresAt) <= nowMs) {
        map.delete(k);
      }
    }
    return map;
  }

  listPresence(spaceId?: string, filePath?: string): DocumentPresenceEntry[] {
    const map = this.prunePresence(this.resolveKey(spaceId));
    const all = Array.from(map.values());
    return filePath ? all.filter((e) => e.filePath === filePath) : all;
  }

  heartbeatPresence(
    spaceId: string | undefined,
    input: {
      filePath: string;
      clientId: string;
      deviceName?: string;
      username?: string;
      active?: boolean;
    }
  ): DocumentPresenceEntry[] {
    const spaceKey = this.resolveKey(spaceId);
    const map = this.prunePresence(spaceKey);
    const key = `${input.filePath}::${input.clientId}`;

    if (input.active === false) {
      map.delete(key);
    } else {
      const now = Date.now();
      map.set(key, {
        filePath: input.filePath,
        clientId: input.clientId,
        deviceName: (input.deviceName || 'MindFlowy Client').trim().slice(0, 64),
        username: input.username,
        updatedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + PRESENCE_TTL_MS).toISOString()
      });
    }

    const filePresence = Array.from(map.values()).filter((e) => e.filePath === input.filePath);
    this.publish(spaceId, {
      type: 'presence-updated',
      actorClientId: input.clientId,
      path: input.filePath,
      presence: filePresence
    });
    return filePresence;
  }

  subscribe(
    spaceId: string | undefined,
    clientId: string,
    res: ServerResponse,
    opts: { closeAfterConnect?: boolean } = {}
  ): () => void {
    const spaceKey = this.resolveKey(spaceId);

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    const initialEvent: ServerSyncEvent = {
      id: `ev_${randomBytes(6).toString('hex')}`,
      type: 'connected',
      timestamp: new Date().toISOString(),
      presence: this.listPresence(spaceId)
    };
    const safeWrite = (chunk: string): boolean => {
      try {
        if (res.writableEnded || res.destroyed) return false;
        if (typeof res.write === 'function') {
          res.write(chunk);
          return true;
        }
        res.end(chunk);
        return false;
      } catch {
        return false;
      }
    };

    safeWrite(formatSseMessage(initialEvent));

    if (opts.closeAfterConnect) {
      res.end();
      return () => {};
    }

    let subs = this.subscribersBySpace.get(spaceKey);
    if (!subs) {
      subs = new Set();
      this.subscribersBySpace.set(spaceKey, subs);
    }

    const sub: Subscriber = {
      id: randomBytes(6).toString('hex'),
      clientId,
      res,
      heartbeatTimer: setInterval(() => {
        if (!safeWrite(': ping\n\n')) {
          cleanup();
        }
      }, HEARTBEAT_INTERVAL_MS)
    };
    if (typeof sub.heartbeatTimer.unref === 'function') {
      sub.heartbeatTimer.unref();
    }

    const cleanup = () => {
      clearInterval(sub.heartbeatTimer);
      subs?.delete(sub);
      if (subs && subs.size === 0) {
        this.subscribersBySpace.delete(spaceKey);
      }
      // Clear any soft edit locks held by this disconnected clientId
      const pMap = this.presenceBySpace.get(spaceKey);
      if (pMap) {
        const affectedPaths = new Set<string>();
        for (const [k, entry] of pMap.entries()) {
          if (entry.clientId === clientId) {
            affectedPaths.add(entry.filePath);
            pMap.delete(k);
          }
        }
        for (const fp of affectedPaths) {
          this.publish(spaceId, {
            type: 'presence-updated',
            actorClientId: clientId,
            path: fp,
            presence: this.listPresence(spaceId, fp)
          });
        }
      }
    };

    subs.add(sub);
    if (typeof res.on === 'function') {
      res.on('close', cleanup);
      res.on('error', cleanup);
    }
    return cleanup;
  }

  publish(
    spaceId: string | undefined,
    payload: Omit<ServerSyncEvent, 'id' | 'timestamp'>
  ): ServerSyncEvent {
    const spaceKey = this.resolveKey(spaceId);
    const ev: ServerSyncEvent = {
      id: `ev_${randomBytes(6).toString('hex')}`,
      timestamp: new Date().toISOString(),
      ...payload
    };
    const subs = this.subscribersBySpace.get(spaceKey);
    if (!subs || subs.size === 0) return ev;

    const frame = formatSseMessage(ev);
    for (const sub of Array.from(subs)) {
      try {
        if (sub.res.writableEnded || sub.res.destroyed) {
          clearInterval(sub.heartbeatTimer);
          subs.delete(sub);
          continue;
        }
        if (typeof sub.res.write === 'function') {
          sub.res.write(frame);
        }
      } catch {
        clearInterval(sub.heartbeatTimer);
        subs.delete(sub);
      }
    }
    return ev;
  }

  getSubscriberCount(spaceId?: string): number {
    return this.subscribersBySpace.get(this.resolveKey(spaceId))?.size || 0;
  }
}
