import { mkdtemp, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { CollabClient } from '../src/core/collab/collabClient';
import {
  buildCollabRoomKey,
  type CollabServerMessage,
  pickPeerColor
} from '../src/core/collab/collabProtocol';
import {
  advanceClock,
  applyCollabOps,
  type CollabOp,
  compareClocks,
  createCollabDocState,
  diffWorkbookToCollabOps,
  nextClock
} from '../src/core/collab/crdtEngine';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { findTopicWithParent, moveTopic, walkTopics } from '../src/core/model/treeUtils';
import type { Topic, Workbook } from '../src/core/model/types';
import { createMindFlowyServer } from '../server/index';
import { readMindmapFileWithMeta, writeMindmapFile } from '../server/storage';
import {
  computeWebSocketAcceptKey,
  decodeWsFrames,
  encodeWsCloseFrame,
  encodeWsFrame,
  WS_OPCODE
} from '../server/wsServer';

function createFixtureWorkbook(): Workbook {
  const wb = createEmptyWorkbook('Central Topic');
  const root = wb.sheets[0].rootTopic;
  root.id = 'root';
  wb.sheets[0].id = 'sheet-1';
  wb.activeSheetId = 'sheet-1';

  const nodeA: Topic = {
    id: 'topic-a',
    title: 'Branch A',
    children: { attached: [] }
  };
  const nodeB: Topic = {
    id: 'topic-b',
    title: 'Branch B',
    children: { attached: [] }
  };
  const nodeC: Topic = {
    id: 'topic-c',
    title: 'Branch C',
    children: { attached: [] }
  };
  const nodeE: Topic = {
    id: 'topic-e',
    title: 'To Be Deleted',
    children: { attached: [] }
  };
  root.children.attached = [nodeA, nodeB, nodeC, nodeE];
  return wb;
}

function assertTreeIsAcyclic(root: Topic): Set<string> {
  const visited = new Set<string>();
  const walk = (node: Topic, ancestors: Set<string>) => {
    expect(ancestors.has(node.id), `Cycle detected at topic ${node.id}`).toBe(false);
    expect(visited.has(node.id), `Duplicate topic reference ${node.id}`).toBe(false);
    visited.add(node.id);
    const nextAnc = new Set(ancestors);
    nextAnc.add(node.id);
    for (const c of node.children?.attached || []) walk(c, nextAnc);
    for (const d of node.children?.detached || []) walk(d, nextAnc);
    for (const s of node.children?.summary || []) walk(s, nextAnc);
  };
  walk(root, new Set());
  return visited;
}

function deterministicShuffle<T>(items: readonly T[], seed: number): T[] {
  const arr = [...items];
  let s = seed >>> 0;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 5000,
  intervalMs = 20
): Promise<void> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (predicate()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Timed out after ${timeoutMs}ms waiting for condition`));
        return;
      }
      setTimeout(check, intervalMs);
    };
    check();
  });
}

describe('CRDT engine (clocks, diff, apply, convergence)', () => {
  it('orders logical clocks totally and deterministically', () => {
    const c1 = nextClock(0, 'client-a');
    expect(c1).toEqual({ ts: 1, clientId: 'client-a' });
    const c2 = nextClock(c1, 'client-a');
    expect(c2).toEqual({ ts: 2, clientId: 'client-a' });

    expect(compareClocks({ ts: 1, clientId: 'z' }, { ts: 2, clientId: 'a' })).toBeLessThan(0);
    expect(compareClocks({ ts: 2, clientId: 'a' }, { ts: 2, clientId: 'b' })).toBeLessThan(0);
    expect(compareClocks({ ts: 2, clientId: 'b' }, { ts: 2, clientId: 'a' })).toBeGreaterThan(0);
    expect(compareClocks({ ts: 2, clientId: 'a' }, { ts: 2, clientId: 'a' })).toBe(0);

    expect(advanceClock(3, 10)).toBe(11);
    expect(advanceClock(12, 4)).toBe(13);

    expect(pickPeerColor('alice')).toBe(pickPeerColor('alice'));
    expect(buildCollabRoomKey(null, '/docs/plan.mm')).toBe('personal::docs/plan.mm');
    expect(buildCollabRoomKey('team_abc', 'notes/q1.mm')).toBe('team_abc::notes/q1.mm');
  });

  it('round-trips rich workbook edits via diffWorkbookToCollabOps + applyCollabOps and is idempotent', () => {
    const baseWb = createFixtureWorkbook();
    const stateA = createCollabDocState(baseWb, 'client-a');
    const stateB = createCollabDocState(baseWb, 'client-b');

    const edited = structuredClone(baseWb);
    const sheet = edited.sheets[0];
    const topicA = findTopicWithParent(sheet.rootTopic, 'topic-a')!.topic;
    topicA.title = 'Updated Branch A';
    topicA.notes = { plain: 'Detailed note content' };
    topicA.labels = ['urgent', 'q1'];
    topicA.markers = ['priority-1'];
    topicA.task = { status: 'in-progress', progress: 50, assignee: 'Alice' };
    topicA.href = 'https://example.com';
    topicA.folded = true;
    topicA.equation = { latex: 'E = mc^2' };
    topicA.callout = { id: 'co-1', title: 'Watch out' };

    const newChild = createTopic('New Subtopic');
    newChild.id = 'topic-sub-1';
    topicA.children.attached.push(newChild);

    // Add relationship and sheet config update
    sheet.relationships.push({
      id: 'rel-1',
      end1Id: 'topic-a',
      end2Id: 'topic-b',
      title: 'Depends on'
    });
    sheet.rainbowBranches = true;
    sheet.layoutDensity = 'relaxed';

    const ops = diffWorkbookToCollabOps(baseWb, edited, 'client-a', stateA);
    expect(ops.length).toBeGreaterThan(0);

    const res1 = applyCollabOps(stateB, ops);
    expect(res1.appliedCount).toBe(ops.length);

    // Applying the exact same ops again must be a strict no-op (idempotent)
    const res2 = applyCollabOps(stateB, ops);
    expect(res2.appliedCount).toBe(0);

    const targetSheet = stateB.workbook.sheets[0];
    const syncedA = findTopicWithParent(targetSheet.rootTopic, 'topic-a')!.topic;
    expect(syncedA.title).toBe('Updated Branch A');
    expect(syncedA.notes?.plain).toBe('Detailed note content');
    expect(syncedA.labels).toEqual(['urgent', 'q1']);
    expect(syncedA.markers).toEqual(['priority-1']);
    expect(syncedA.task).toEqual({ status: 'in-progress', progress: 50, assignee: 'Alice' });
    expect(syncedA.href).toBe('https://example.com');
    expect(syncedA.folded).toBe(true);
    expect(syncedA.equation).toEqual({ latex: 'E = mc^2' });
    expect(syncedA.callout).toEqual({ id: 'co-1', title: 'Watch out' });
    expect(syncedA.children.attached.map((c) => c.id)).toEqual(['topic-sub-1']);
    expect(targetSheet.relationships).toHaveLength(1);
    expect(targetSheet.relationships[0].title).toBe('Depends on');
    expect(targetSheet.rainbowBranches).toBe(true);
    expect(targetSheet.layoutDensity).toBe('relaxed');
  });

  it('prevents stale upserts from resurrecting tombstoned topics', () => {
    const baseWb = createFixtureWorkbook();
    const state = createCollabDocState(baseWb, 'client-a');

    const deleteOp: CollabOp = {
      opId: 'del-e-10',
      clock: { ts: 10, clientId: 'client-a' },
      kind: 'topic.delete',
      sheetId: 'sheet-1',
      topicId: 'topic-e'
    };

    const staleUpsertOp: CollabOp = {
      opId: 'stale-upsert-e-4',
      clock: { ts: 4, clientId: 'client-b' },
      kind: 'topic.upsert',
      sheetId: 'sheet-1',
      topicId: 'topic-e',
      parentId: 'root',
      container: 'attached',
      orderIndex: 3,
      fields: { title: 'Zombie Title' }
    };

    applyCollabOps(state, [deleteOp]);
    expect(findTopicWithParent(state.workbook.sheets[0].rootTopic, 'topic-e')).toBeNull();

    // Stale upsert arriving AFTER tombstone must NOT resurrect the deleted node
    applyCollabOps(state, [staleUpsertOp]);
    expect(findTopicWithParent(state.workbook.sheets[0].rootTopic, 'topic-e')).toBeNull();
  });

  it('converges identically across 3 clients with concurrent edits, additions, deletions, and cycle-forming moves in 3 shuffled orders', () => {
    const baseWb = createFixtureWorkbook();

    // Client 1: edits A.title, B.notes, adds D1 under A, moves A under B
    const stateC1 = createCollabDocState(baseWb, 'client-1');
    const wb1 = structuredClone(baseWb);
    const s1 = wb1.sheets[0];
    findTopicWithParent(s1.rootTopic, 'topic-a')!.topic.title = 'Alpha from C1';
    findTopicWithParent(s1.rootTopic, 'topic-b')!.topic.notes = { plain: 'Note B from C1' };
    findTopicWithParent(s1.rootTopic, 'topic-a')!.topic.children.attached.push({
      id: 'topic-d1',
      title: 'Child D1',
      children: { attached: [] }
    });
    expect(moveTopic(s1.rootTopic, 'topic-a', 'topic-b', 'inside')).toBe(true);
    const ops1 = diffWorkbookToCollabOps(baseWb, wb1, 'client-1', stateC1);

    // Client 2: edits A.title (conflict!), edits A.notes, adds D2 under B, moves B under A (CYCLE CONFLICT with C1!)
    const stateC2 = createCollabDocState(baseWb, 'client-2');
    const wb2 = structuredClone(baseWb);
    const s2 = wb2.sheets[0];
    findTopicWithParent(s2.rootTopic, 'topic-a')!.topic.title = 'Alpha from C2';
    findTopicWithParent(s2.rootTopic, 'topic-a')!.topic.notes = { plain: 'Note A from C2' };
    findTopicWithParent(s2.rootTopic, 'topic-b')!.topic.children.attached.push({
      id: 'topic-d2',
      title: 'Child D2',
      children: { attached: [] }
    });
    expect(moveTopic(s2.rootTopic, 'topic-b', 'topic-a', 'inside')).toBe(true);
    const ops2 = diffWorkbookToCollabOps(baseWb, wb2, 'client-2', stateC2);

    // Client 3: edits C.title, adds D3 under root, deletes E
    const stateC3 = createCollabDocState(baseWb, 'client-3');
    const wb3 = structuredClone(baseWb);
    const s3 = wb3.sheets[0];
    findTopicWithParent(s3.rootTopic, 'topic-c')!.topic.title = 'Gamma from C3';
    s3.rootTopic.children.attached.push({
      id: 'topic-d3',
      title: 'Child D3',
      children: { attached: [] }
    });
    s3.rootTopic.children.attached = s3.rootTopic.children.attached.filter((t) => t.id !== 'topic-e');
    const ops3 = diffWorkbookToCollabOps(baseWb, wb3, 'client-3', stateC3);

    const allOps: CollabOp[] = [...ops1, ...ops2, ...ops3];

    // Apply in 3 distinct arrival orders to 3 fresh replicas
    const order1 = [...allOps];
    const order2 = [...allOps].reverse();
    const order3 = deterministicShuffle(allOps, 424242);

    const replica1 = createCollabDocState(baseWb, 'replica-1');
    const replica2 = createCollabDocState(baseWb, 'replica-2');
    const replica3 = createCollabDocState(baseWb, 'replica-3');

    applyCollabOps(replica1, order1);
    applyCollabOps(replica2, order2);
    applyCollabOps(replica3, order3);

    // Exact convergence across all 3 replicas!
    expect(replica1.workbook).toEqual(replica2.workbook);
    expect(replica2.workbook).toEqual(replica3.workbook);

    // Verify zero cycles and expected state invariants
    const visitedIds = assertTreeIsAcyclic(replica1.workbook.sheets[0].rootTopic);
    expect(visitedIds.has('root')).toBe(true);
    expect(visitedIds.has('topic-a')).toBe(true);
    expect(visitedIds.has('topic-b')).toBe(true);
    expect(visitedIds.has('topic-c')).toBe(true);
    expect(visitedIds.has('topic-d1')).toBe(true);
    expect(visitedIds.has('topic-d2')).toBe(true);
    expect(visitedIds.has('topic-d3')).toBe(true);
    expect(visitedIds.has('topic-e')).toBe(false);

    // Verify independent LWW fields merged cleanly without clobbering each other
    const finalRoot = replica1.workbook.sheets[0].rootTopic;
    expect(findTopicWithParent(finalRoot, 'topic-a')!.topic.notes?.plain).toBe('Note A from C2');
    expect(findTopicWithParent(finalRoot, 'topic-b')!.topic.notes?.plain).toBe('Note B from C1');
    expect(findTopicWithParent(finalRoot, 'topic-c')!.topic.title).toBe('Gamma from C3');

    // Verify one of the two conflicting moves succeeded cleanly and the cycle-forming move was skipped
    const aParent = findTopicWithParent(finalRoot, 'topic-a')!.parent!.id;
    const bParent = findTopicWithParent(finalRoot, 'topic-b')!.parent!.id;
    expect((aParent === 'topic-b' && bParent === 'root') || (bParent === 'topic-a' && aParent === 'root')).toBe(true);
  });
});

describe('RFC 6455 WebSocket frame encoder & decoder', () => {
  it('computes RFC 6455 Section 1.3 Sec-WebSocket-Accept test vector', () => {
    expect(computeWebSocketAcceptKey('dGhlIHNhbXBsZSBub25jZQ==')).toBe(
      's3pPLMBiTxaQ9kYGzzhZRbK+xOo='
    );
  });

  it('encodes and decodes 7-bit, 16-bit, 64-bit, masked, ping/pong, and close frames', () => {
    const small = encodeWsFrame('hello world');
    const smallDec = decodeWsFrames(small);
    expect(smallDec.error).toBeUndefined();
    expect(smallDec.remainder.length).toBe(0);
    expect(smallDec.frames).toHaveLength(1);
    expect(smallDec.frames[0].opcode).toBe(WS_OPCODE.TEXT);
    expect(smallDec.frames[0].payload.toString('utf8')).toBe('hello world');

    // 16-bit extended payload (2000 bytes, masked)
    const medText = 'M'.repeat(2000);
    const medFrame = encodeWsFrame(medText, {
      mask: true,
      maskKey: Buffer.from([0x12, 0x34, 0x56, 0x78])
    });
    const medDec = decodeWsFrames(medFrame);
    expect(medDec.error).toBeUndefined();
    expect(medDec.frames).toHaveLength(1);
    expect(medDec.frames[0].masked).toBe(true);
    expect(medDec.frames[0].payload.toString('utf8')).toBe(medText);

    // 64-bit extended payload (70,000 bytes, masked)
    const largeText = 'L'.repeat(70_000);
    const largeFrame = encodeWsFrame(largeText, { mask: true });
    const largeDec = decodeWsFrames(largeFrame);
    expect(largeDec.error).toBeUndefined();
    expect(largeDec.frames).toHaveLength(1);
    expect(largeDec.frames[0].payload.toString('utf8')).toBe(largeText);

    // Ping, Pong, and Close frames
    const pingFrame = encodeWsFrame('ping-data', { opcode: WS_OPCODE.PING, mask: true });
    const pongFrame = encodeWsFrame('ping-data', { opcode: WS_OPCODE.PONG });
    const closeFrame = encodeWsCloseFrame(1000, 'bye', { mask: true });
    const combined = Buffer.concat([pingFrame, pongFrame, closeFrame]);
    const ctrlDec = decodeWsFrames(combined);
    expect(ctrlDec.error).toBeUndefined();
    expect(ctrlDec.frames).toHaveLength(3);
    expect(ctrlDec.frames[0].opcode).toBe(WS_OPCODE.PING);
    expect(ctrlDec.frames[0].payload.toString('utf8')).toBe('ping-data');
    expect(ctrlDec.frames[1].opcode).toBe(WS_OPCODE.PONG);
    expect(ctrlDec.frames[2].opcode).toBe(WS_OPCODE.CLOSE);
    expect(ctrlDec.frames[2].payload.readUInt16BE(0)).toBe(1000);
    expect(ctrlDec.frames[2].payload.subarray(2).toString('utf8')).toBe('bye');
  });

  it('handles split TCP chunks across arbitrary byte boundaries and enforces max payload guard', () => {
    const f1 = encodeWsFrame('chunked-frame-one', { mask: true });
    const f2 = encodeWsFrame('B'.repeat(300), { mask: true });
    const stream = Buffer.concat([f1, f2]);

    // Feed 7 bytes at a time
    let remainder: Buffer = Buffer.alloc(0);
    const collected: string[] = [];
    for (let i = 0; i < stream.length; i += 7) {
      const piece = stream.subarray(i, Math.min(stream.length, i + 7));
      const res = decodeWsFrames(Buffer.concat([remainder, piece]));
      expect(res.error).toBeUndefined();
      remainder = res.remainder;
      for (const frame of res.frames) {
        collected.push(frame.payload.toString('utf8'));
      }
    }
    expect(remainder.length).toBe(0);
    expect(collected).toEqual(['chunked-frame-one', 'B'.repeat(300)]);

    // DoS max payload limit
    const bigFrame = encodeWsFrame('X'.repeat(2048), { mask: true });
    const guarded = decodeWsFrames(bigFrame, 1024);
    expect(guarded.error?.code).toBe(1009);
  });
});

describe('End-to-end TCP WebSocket CRDT collaboration server', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!;
      await fn();
    }
  });

  it('synchronizes edits, presence, offline queue, and rejects read-only viewer writes over real TCP WebSocket', async () => {
    const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-collab-e2e-'));
    const server = createMindFlowyServer({
      dataDir: tmpDir,
      authMode: 'token',
      accessToken: 'secret-collab-token'
    });

    // Seed an initial .mm document on the server
    const seedWb = createFixtureWorkbook();
    const seedXml = exportToFreeMindMM(seedWb, { includeHook: true });
    await writeMindmapFile(tmpDir, 'collab-demo.mm', Buffer.from(seedXml, 'utf8'));

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as AddressInfo;
    const baseWsUrl = `ws://127.0.0.1:${addr.port}/api/collab/ws`;

    cleanups.push(async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await rm(tmpDir, { recursive: true, force: true });
    });

    // 1. Verify raw TCP WebSocket handshake + PING -> PONG + fragmented text frame handling
    await new Promise<void>((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port: addr.port }, () => {
        const key = Buffer.from('0123456789abcdef').toString('base64');
        sock.write(
          [
            `GET /api/collab/ws?filePath=collab-demo.mm&token=secret-collab-token HTTP/1.1`,
            `Host: 127.0.0.1:${addr.port}`,
            `Upgrade: websocket`,
            `Connection: Upgrade`,
            `Sec-WebSocket-Key: ${key}`,
            `Sec-WebSocket-Version: 13`,
            `\r\n`
          ].join('\r\n')
        );
      });

      let upgraded = false;
      let buf: Buffer = Buffer.alloc(0);
      let sawPong = false;

      sock.on('data', (chunk) => {
        const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        buf = Buffer.concat([buf, chunkBuf]);
        if (!upgraded) {
          const headerEnd = buf.indexOf('\r\n\r\n');
          if (headerEnd === -1) return;
          const headers = buf.subarray(0, headerEnd).toString('utf8');
          expect(headers).toContain('101 Switching Protocols');
          upgraded = true;
          buf = buf.subarray(headerEnd + 4);
          // Send masked PING frame
          sock.write(encodeWsFrame('hb', { opcode: WS_OPCODE.PING, mask: true }));
          // Also send a fragmented JSON ping message split into 2 frames
          const fragPayload = JSON.stringify({ type: 'ping', ts: 12345 });
          const half = Math.floor(fragPayload.length / 2);
          sock.write(encodeWsFrame(fragPayload.slice(0, half), { opcode: WS_OPCODE.TEXT, fin: false, mask: true }));
          sock.write(encodeWsFrame(fragPayload.slice(half), { opcode: WS_OPCODE.CONTINUATION, fin: true, mask: true }));
        }

        const decoded = decodeWsFrames(buf);
        buf = decoded.remainder;
        for (const frame of decoded.frames) {
          if (frame.opcode === WS_OPCODE.PONG && frame.payload.toString('utf8') === 'hb') {
            sawPong = true;
          }
          if (frame.opcode === WS_OPCODE.TEXT) {
            const msg = JSON.parse(frame.payload.toString('utf8')) as CollabServerMessage;
            if (msg.type === 'pong' && msg.ts === 12345 && sawPong) {
              sock.write(encodeWsCloseFrame(1000, 'done', { mask: true }));
              sock.end();
              resolve();
            }
          }
        }
      });

      sock.on('error', reject);
      setTimeout(() => reject(new Error('Raw TCP WebSocket ping/fragment test timed out')), 4000);
    });

    // 2. Connect Client A (writer), Client B (writer), and Client C (read-only viewer)
    let stateA: ReturnType<typeof createCollabDocState> | null = null;
    let stateB: ReturnType<typeof createCollabDocState> | null = null;
    let stateC: ReturnType<typeof createCollabDocState> | null = null;
    const presenceSeenByB: Array<{ clientId: string; selectedTopicId?: string; editingTopicId?: string }> = [];
    const errorsSeenByC: Array<{ code: string; message: string }> = [];

    const clientA = new CollabClient({
      url: `${baseWsUrl}?filePath=collab-demo.mm&token=secret-collab-token`,
      clientId: 'client-a',
      displayName: 'Alice',
      filePath: 'collab-demo.mm',
      heartbeatIntervalMs: 0,
      onMessage: (msg) => {
        if (msg.type === 'joined') {
          stateA = createCollabDocState(msg.workbook, 'client-a', {
            fieldClocks: msg.fieldClocks,
            tombstones: msg.tombstones,
            lamport: msg.lamport
          });
        } else if (msg.type === 'op-batch' && stateA) {
          applyCollabOps(stateA, msg.ops);
        }
      }
    });

    const clientB = new CollabClient({
      url: `${baseWsUrl}?filePath=collab-demo.mm&token=secret-collab-token`,
      clientId: 'client-b',
      displayName: 'Bob',
      filePath: 'collab-demo.mm',
      heartbeatIntervalMs: 0,
      onMessage: (msg) => {
        if (msg.type === 'joined') {
          stateB = createCollabDocState(msg.workbook, 'client-b', {
            fieldClocks: msg.fieldClocks,
            tombstones: msg.tombstones,
            lamport: msg.lamport
          });
        } else if (msg.type === 'op-batch' && stateB) {
          applyCollabOps(stateB, msg.ops);
        } else if (msg.type === 'presence-update') {
          presenceSeenByB.push({
            clientId: msg.peer.clientId,
            selectedTopicId: msg.peer.selectedTopicId,
            editingTopicId: msg.peer.editingTopicId
          });
        }
      }
    });

    const clientC = new CollabClient({
      url: `${baseWsUrl}?filePath=collab-demo.mm&token=secret-collab-token&readOnly=1`,
      clientId: 'client-viewer',
      displayName: 'Charlie (Viewer)',
      filePath: 'collab-demo.mm',
      heartbeatIntervalMs: 0,
      onMessage: (msg) => {
        if (msg.type === 'joined') {
          expect(msg.canWrite).toBe(false);
          stateC = createCollabDocState(msg.workbook, 'client-viewer', {
            fieldClocks: msg.fieldClocks,
            tombstones: msg.tombstones,
            lamport: msg.lamport
          });
        } else if (msg.type === 'op-batch' && stateC) {
          applyCollabOps(stateC, msg.ops);
        }
      },
      onError: (err) => {
        errorsSeenByC.push(err);
      }
    });

    cleanups.push(async () => {
      clientA.disconnect();
      clientB.disconnect();
      clientC.disconnect();
    });

    clientA.connect();
    clientB.connect();
    clientC.connect();

    await waitForCondition(() => stateA !== null && stateB !== null && stateC !== null);

    // 3. Client A edits topic-a title & adds a new child topic
    const prevA = stateA!.workbook;
    const nextA = structuredClone(prevA);
    const topicA = findTopicWithParent(nextA.sheets[0].rootTopic, 'topic-a')!.topic;
    topicA.title = 'Branch A (Live Edited)';
    topicA.children.attached.push({
      id: 'topic-live-1',
      title: 'Realtime Subtopic',
      children: { attached: [] }
    });

    const opsFromA = diffWorkbookToCollabOps(prevA, nextA, 'client-a', stateA!);
    applyCollabOps(stateA!, opsFromA);
    clientA.sendOps(opsFromA);

    // Wait for Client B and Client C to receive ops and converge
    await waitForCondition(() => {
      const bTopic = findTopicWithParent(stateB!.workbook.sheets[0].rootTopic, 'topic-a')?.topic;
      const cTopic = findTopicWithParent(stateC!.workbook.sheets[0].rootTopic, 'topic-a')?.topic;
      return (
        bTopic?.title === 'Branch A (Live Edited)' &&
        cTopic?.title === 'Branch A (Live Edited)' &&
        Boolean(findTopicWithParent(stateB!.workbook.sheets[0].rootTopic, 'topic-live-1'))
      );
    });

    expect(stateB!.workbook).toEqual(stateA!.workbook);
    expect(stateC!.workbook).toEqual(stateA!.workbook);

    // 4. Presence propagation: Client A selects & edits topic-live-1 -> Client B receives it
    clientA.sendPresence({
      activeSheetId: stateA!.workbook.activeSheetId,
      selectedTopicId: 'topic-live-1',
      editingTopicId: 'topic-live-1'
    });

    await waitForCondition(() =>
      presenceSeenByB.some(
        (p) =>
          p.clientId === 'client-a' &&
          p.selectedTopicId === 'topic-live-1' &&
          p.editingTopicId === 'topic-live-1'
      )
    );

    // 5. Read-only viewer write rejection: Client C tries to mutate topic-b -> rejected with READ_ONLY
    const prevC = stateC!.workbook;
    const illegalNextC = structuredClone(prevC);
    findTopicWithParent(illegalNextC.sheets[0].rootTopic, 'topic-b')!.topic.title =
      'Unauthorized Edit';
    const illegalOps = diffWorkbookToCollabOps(prevC, illegalNextC, 'client-viewer', stateC!);
    clientC.sendOps(illegalOps);

    await waitForCondition(() => errorsSeenByC.some((e) => e.code === 'READ_ONLY'));

    // Give a brief moment and verify Client A and Client B were NOT mutated by viewer's rejected op
    await new Promise((r) => setTimeout(r, 120));
    expect(findTopicWithParent(stateA!.workbook.sheets[0].rootTopic, 'topic-b')!.topic.title).toBe(
      'Branch B'
    );
    expect(findTopicWithParent(stateB!.workbook.sheets[0].rootTopic, 'topic-b')!.topic.title).toBe(
      'Branch B'
    );

    // 6. Verify offline op queue flushes automatically upon connecting
    const offlineClient = new CollabClient({
      url: `${baseWsUrl}?filePath=collab-demo.mm&token=secret-collab-token`,
      clientId: 'client-offline',
      displayName: 'Offline Queue Tester',
      filePath: 'collab-demo.mm',
      heartbeatIntervalMs: 0
    });
    cleanups.push(async () => offlineClient.disconnect());

    const queuedOp: CollabOp = {
      opId: 'offline-op-1',
      clock: { ts: 999, clientId: 'client-offline' },
      kind: 'topic.upsert',
      sheetId: stateA!.workbook.sheets[0].id,
      topicId: 'topic-c',
      fields: { title: 'Updated From Offline Queue' }
    };
    offlineClient.sendOps([queuedOp]);
    expect(offlineClient.getQueuedOpCount()).toBe(1);
    offlineClient.connect();

    await waitForCondition(
      () =>
        findTopicWithParent(stateB!.workbook.sheets[0].rootTopic, 'topic-c')?.topic.title ===
        'Updated From Offline Queue'
    );
    expect(offlineClient.getQueuedOpCount()).toBe(0);

    // 7. Disconnect all clients so server flushes persistence to disk, and verify .mm persisted!
    clientA.disconnect();
    clientB.disconnect();
    clientC.disconnect();
    offlineClient.disconnect();

    let persistedTitles: string[] = [];
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
      const persisted = await readMindmapFileWithMeta(tmpDir, 'collab-demo.mm');
      const parsedPersisted = importFromFreeMindMM(persisted.data.toString('utf8'));
      const titles: string[] = [];
      walkTopics(parsedPersisted.sheets[0].rootTopic, (t) => titles.push(t.title));
      persistedTitles = titles;
      if (titles.includes('Updated From Offline Queue')) break;
    }
    expect(persistedTitles).toContain('Branch A (Live Edited)');
    expect(persistedTitles).toContain('Realtime Subtopic');
    expect(persistedTitles).toContain('Updated From Offline Queue');
    expect(persistedTitles).not.toContain('Unauthorized Edit');
  });
});
