import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import { createMindFlowyHandler } from '../server/index';
import { codecRegistry } from '../src/core/io/codecRegistry';
import {
  decryptMindFlowyEnvelope,
  encryptMindFlowyEnvelope,
  isEncryptedMindFlowyEnvelope
} from '../src/core/io/cryptoIO';
import { exportToFreeMindMM } from '../src/core/io/freemindIO';
import {
  importFromMermaidMindmap,
  isMermaidMindmapText
} from '../src/core/io/mermaidImporter';
import { importFromMindManager } from '../src/core/io/mmapImporter';
import { exportToPptx } from '../src/core/io/pptxExporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { diffWorkbooks } from '../src/core/model/workbookDiff';
import { cullLayoutToViewport } from '../src/core/viewport/viewportCulling';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

interface MockResponseResult {
  status: number;
  headers: Record<string, string | number>;
  body: string;
}

async function invokeHandler(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  opts: {
    method: string;
    url: string;
    headers?: Record<string, string>;
    body?: string;
  }
): Promise<MockResponseResult> {
  const reqStream = Readable.from(opts.body ? [Buffer.from(opts.body, 'utf8')] : []);
  const normalizedHeaders: Record<string, string> = { host: 'localhost:3456' };
  for (const [k, v] of Object.entries(opts.headers || {})) {
    normalizedHeaders[k.toLowerCase()] = v;
  }
  const req = Object.assign(reqStream, {
    method: opts.method,
    url: opts.url,
    headers: normalizedHeaders
  }) as unknown as IncomingMessage;

  let status = 200;
  let headers: Record<string, string | number> = {};
  const chunks: Buffer[] = [];

  const res = {
    writeHead(code: number, hdrs?: Record<string, string | number>) {
      status = code;
      if (hdrs) headers = { ...headers, ...hdrs };
      return res;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      }
      return res;
    }
  } as unknown as ServerResponse;

  await handler(req, res);
  return {
    status,
    headers,
    body: Buffer.concat(chunks).toString('utf8')
  };
}

describe('Phase 4 commercial ecosystem, crypto, diff, comments, culling & sharing', () => {
  beforeEach(() => {
    const wb = createEmptyWorkbook('Phase 4 Roadmap');
    useWorkbookStore.getState().loadWorkbook(wb, 'Phase 4 Roadmap');
    useUIStore.getState().closeModal();
    useUIStore.getState().clearPendingEncryptedFile();
  });

  describe('PowerPoint (.pptx) exporter', () => {
    it('generates a valid OpenXML .pptx archive with slides and speaker notes', async () => {
      const wb = createEmptyWorkbook('Q4 Strategy');
      const sheet = wb.sheets[0];
      sheet.rootTopic.notes = { plain: 'Executive summary for Q4 keynote' };
      sheet.rootTopic.children.attached[0].title = 'Product Launch';
      sheet.rootTopic.children.attached[0].notes = { plain: 'Highlight launch timeline and KPIs' };
      sheet.rootTopic.children.attached[0].children.attached.push(
        createTopic('Beta Program'),
        createTopic('GA Rollout')
      );

      const bytes = await exportToPptx(wb, sheet);
      expect(bytes).toBeInstanceOf(Uint8Array);
      expect(bytes.byteLength).toBeGreaterThan(1000);

      const zip = await JSZip.loadAsync(bytes);
      expect(zip.file('[Content_Types].xml')).toBeTruthy();
      expect(zip.file('ppt/presentation.xml')).toBeTruthy();
      expect(zip.file('ppt/slides/slide1.xml')).toBeTruthy();
      expect(zip.file('ppt/slides/slide2.xml')).toBeTruthy();

      const slide1 = await zip.file('ppt/slides/slide1.xml')!.async('string');
      expect(slide1).toContain('Q4 Strategy');

      const notesFiles = Object.keys(zip.files).filter((f) => f.startsWith('ppt/notesSlides/notesSlide'));
      expect(notesFiles.length).toBeGreaterThan(0);
      const notesXml = await zip.file(notesFiles[0])!.async('string');
      expect(notesXml).toContain('Executive summary for Q4 keynote');
    });
  });

  describe('Mermaid mindmap importer', () => {
    it('detects Mermaid mindmap text and parses nested hierarchy with node shapes', async () => {
      const src = [
        '```mermaid',
        'mindmap',
        '  root((Product Architecture))',
        '    [Frontend Engine]',
        '      (Canvas Renderer)',
        '      {Layout Solver}',
        '    ((Backend Storage))',
        '      Self-hosted API',
        '```'
      ].join('\n');

      expect(isMermaidMindmapText(src)).toBe(true);
      expect(isMermaidMindmapText('# Ordinary Markdown')).toBe(false);

      const wb = importFromMermaidMindmap(src, 'arch.mmd');
      const root = wb.sheets[0].rootTopic;
      expect(root.title).toBe('Product Architecture');
      expect(root.style?.shape).toBe('ellipse');
      expect(root.children.attached).toHaveLength(2);

      const fe = root.children.attached[0];
      expect(fe.title).toBe('Frontend Engine');
      expect(fe.style?.shape).toBe('rect');
      expect(fe.children.attached[0].style?.shape).toBe('capsule');
      expect(fe.children.attached[1].style?.shape).toBe('diamond');

      const viaRegistry = await codecRegistry.importFile(new TextEncoder().encode(src), 'arch.mmd');
      expect(viaRegistry.sheets[0].rootTopic.title).toBe('Product Architecture');
    });
  });

  describe('MindManager (.mmap) importer', () => {
    it('imports topics, notes, hyperlinks, and task progress from .mmap ZIP Document.xml', async () => {
      const docXml = `<?xml version="1.0" encoding="UTF-8"?>
<ap:Map xmlns:ap="http://schemas.mindjet.com/MindManager/Application/2003">
  <ap:OneTopic>
    <ap:Topic OId="root-1">
      <ap:Text PlainText="MindManager Root"/>
      <ap:SubTopics>
        <ap:Topic OId="t-1">
          <ap:Text PlainText="Research Phase"/>
          <ap:NotesGroup>
            <ap:NotesXhtmlData PreviewPlainText="Competitor matrix notes"/>
          </ap:NotesGroup>
          <ap:Hyperlink Url="https://example.com/spec"/>
          <ap:Task TaskPercentage="75" StartDate="2026-06-01T00:00:00" DueDate="2026-06-15T00:00:00" TaskPriority="1"/>
          <ap:SubTopics>
            <ap:Topic OId="t-1-1">
              <ap:Text PlainText="Benchmarking"/>
            </ap:Topic>
          </ap:SubTopics>
        </ap:Topic>
      </ap:SubTopics>
    </ap:Topic>
  </ap:OneTopic>
</ap:Map>`;

      const zip = new JSZip();
      zip.file('Document.xml', docXml);
      const mmapBytes = await zip.generateAsync({ type: 'uint8array' });

      const wb = await importFromMindManager(mmapBytes, 'plan.mmap');
      const root = wb.sheets[0].rootTopic;
      expect(root.title).toBe('MindManager Root');
      expect(root.children.attached).toHaveLength(1);

      const child = root.children.attached[0];
      expect(child.title).toBe('Research Phase');
      expect(child.notes?.plain).toBe('Competitor matrix notes');
      expect(child.href).toBe('https://example.com/spec');
      expect(child.task?.progress).toBe(75);
      expect(child.task?.startDate).toBe('2026-06-01');
      expect(child.task?.dueDate).toBe('2026-06-15');
      expect(child.children.attached[0].title).toBe('Benchmarking');

      const viaRegistry = await codecRegistry.importFile(mmapBytes, 'plan.mmap');
      expect(viaRegistry.sheets[0].rootTopic.title).toBe('MindManager Root');
    });
  });

  describe('AES-256-GCM encrypted file envelope (.mfenc)', () => {
    it('encrypts, detects, decrypts with right password, rejects wrong password, and triggers decrypt modal', async () => {
      const wb = createEmptyWorkbook('Secret Plan');
      const xml = exportToFreeMindMM(wb, { includeHook: true });

      const encrypted = await encryptMindFlowyEnvelope(xml, 's3cr3t-pass', 'Project codename');
      expect(isEncryptedMindFlowyEnvelope(encrypted)).toBe(true);
      expect(isEncryptedMindFlowyEnvelope(xml)).toBe(false);

      const decrypted = await decryptMindFlowyEnvelope(encrypted, 's3cr3t-pass');
      expect(decrypted).toBe(xml);

      await expect(decryptMindFlowyEnvelope(encrypted, 'wrong-pass')).rejects.toThrow();

      // Opening encrypted bytes via store should open decryptModal without crashing
      await useWorkbookStore
        .getState()
        .openWorkbookFromBytes(new TextEncoder().encode(encrypted), 'secret.mfenc');
      expect(useUIStore.getState().activeModal).toBe('decryptModal');
      expect(useUIStore.getState().pendingEncryptedFile?.hint).toBe('Project codename');
    });
  });

  describe('Workbook Snapshot Diff', () => {
    it('detects added, removed, and modified topics between two workbook snapshots', () => {
      const older = createEmptyWorkbook('Release Plan');
      const oldRoot = older.sheets[0].rootTopic;
      oldRoot.children.attached = [
        createTopic('Keep Unchanged', { id: 'a' }),
        createTopic('Old Title', { id: 'b', notes: { plain: 'v1' } }),
        createTopic('To Be Removed', { id: 'c' })
      ];

      const newer = structuredClone(older);
      const newRoot = newer.sheets[0].rootTopic;
      newRoot.children.attached = [
        createTopic('Keep Unchanged', { id: 'a' }),
        createTopic('New Title', {
          id: 'b',
          notes: { plain: 'v2' },
          task: { status: 'in-progress', progress: 50 }
        }),
        createTopic('Brand New Branch', { id: 'd' })
      ];

      const diff = diffWorkbooks(older, newer);
      expect(diff.addedCount).toBe(1);
      expect(diff.removedCount).toBe(1);
      expect(diff.modifiedCount).toBe(1);
      expect(diff.entries.find((e) => e.topicId === 'd')?.kind).toBe('added');
      expect(diff.entries.find((e) => e.topicId === 'c')?.kind).toBe('removed');
      const mod = diff.entries.find((e) => e.topicId === 'b');
      expect(mod?.kind).toBe('modified');
      expect(mod?.changes?.length).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Viewport Culling for Large Maps', () => {
    it('bypasses culling under threshold and culls off-screen nodes while keeping pinned IDs on 200+ node maps', () => {
      const smallWb = createEmptyWorkbook('Small');
      const smallLayout = computeSheetLayout(smallWb.sheets[0]);
      const smallRes = cullLayoutToViewport(
        smallLayout,
        { panX: 0, panY: 0, scale: 1 },
        { width: 1000, height: 700 },
        0
      );
      expect(smallRes.isVirtualizing).toBe(false);
      expect(smallRes.nodes.length).toBe(smallLayout.nodes.length);

      // Build a 180-node map
      const bigWb = createEmptyWorkbook('Big');
      const bigRoot = bigWb.sheets[0].rootTopic;
      bigRoot.children.attached = [];
      for (let i = 0; i < 30; i++) {
        const branch = createTopic(`Branch ${i}`, { id: `b-${i}` });
        for (let j = 0; j < 5; j++) {
          branch.children.attached.push(createTopic(`Leaf ${i}-${j}`, { id: `l-${i}-${j}` }));
        }
        bigRoot.children.attached.push(branch);
      }

      const bigLayout = computeSheetLayout(bigWb.sheets[0]);
      expect(bigLayout.nodes.length).toBeGreaterThan(150);

      // Zoomed in tightly on center, pin a far-away leaf
      const pinnedId = 'l-29-4';
      const culled = cullLayoutToViewport(
        bigLayout,
        { panX: 0, panY: 0, scale: 1.8 },
        { width: 600, height: 400 },
        0,
        { threshold: 120, bufferPx: 80, pinnedIds: new Set([pinnedId]) }
      );

      expect(culled.isVirtualizing).toBe(true);
      expect(culled.culledCount).toBeGreaterThan(0);
      expect(culled.nodes.length).toBeLessThan(bigLayout.nodes.length);
      expect(culled.nodes.some((n) => n.id === pinnedId)).toBe(true);
    });
  });

  describe('Topic Comments & Layout Comment Badge Count', () => {
    it('adds, resolves, deletes, and undoes topic comments and reflects unresolved count in layout', () => {
      const wb = useWorkbookStore.getState();
      const sheet = getActiveSheetFromWorkbook(wb.workbook);
      const targetId = sheet.rootTopic.children.attached[0].id;

      wb.addTopicComment(targetId, 'Please verify API contract', 'Alice');
      wb.addTopicComment(targetId, 'Looks good overall', 'Bob');

      let updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      let topic = updated.rootTopic.children.attached[0];
      expect(topic.comments).toHaveLength(2);

      let layout = computeSheetLayout(updated);
      expect(layout.nodeMap[targetId].commentCount).toBe(2);

      // Resolve one comment -> unresolved count drops to 1
      useWorkbookStore.getState().toggleResolveComment(targetId, topic.comments![0].id);
      updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      layout = computeSheetLayout(updated);
      expect(layout.nodeMap[targetId].commentCount).toBe(1);

      // Delete second comment -> unresolved count drops to 0
      useWorkbookStore.getState().deleteTopicComment(targetId, topic.comments![1].id);
      updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(updated.rootTopic.children.attached[0].comments).toHaveLength(1);

      // Undo restores deleted comment
      useWorkbookStore.getState().undo();
      updated = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      expect(updated.rootTopic.children.attached[0].comments).toHaveLength(2);
    });
  });

  describe('Self-hosted Server Share Links (/api/shares & /s/:id)', () => {
    it('creates, lists, password-gates, serves, and deletes public share links', async () => {
      const tempDir = await mkdtemp(path.join(tmpdir(), 'mf-share-test-'));
      try {
        const handler = createMindFlowyHandler({
          dataDir: tempDir,
          accessToken: 'admin-token'
        });

        // Unauthorized POST rejected
        const unauth = await invokeHandler(handler, {
          method: 'POST',
          url: '/api/shares',
          body: JSON.stringify({ title: 'Demo', htmlContent: '<html>ok</html>' })
        });
        expect(unauth.status).toBe(401);

        // Authorized POST creates password-protected share
        const createdRes = await invokeHandler(handler, {
          method: 'POST',
          url: '/api/shares',
          headers: { Authorization: 'Bearer admin-token' },
          body: JSON.stringify({
            title: 'Architecture Review',
            htmlContent: '<!doctype html><html><body>MINDMAP_OK</body></html>',
            password: 'team-secret',
            expiresInDays: 7
          })
        });
        expect(createdRes.status).toBe(200);
        const created = JSON.parse(createdRes.body) as {
          share: { id: string; hasPassword: boolean; title: string };
          url: string;
        };
        expect(created.share.hasPassword).toBe(true);
        expect(created.url).toBe(`/s/${created.share.id}`);

        // List shares
        const listRes = await invokeHandler(handler, {
          method: 'GET',
          url: '/api/shares',
          headers: { Authorization: 'Bearer admin-token' }
        });
        expect(listRes.status).toBe(200);
        expect(JSON.parse(listRes.body).shares).toHaveLength(1);

        // Public GET without password returns 401 HTML password gate
        const gatedRes = await invokeHandler(handler, {
          method: 'GET',
          url: created.url
        });
        expect(gatedRes.status).toBe(401);
        expect(gatedRes.body).toContain('Architecture Review');

        // Public GET with correct password returns 200 HTML content
        const okRes = await invokeHandler(handler, {
          method: 'GET',
          url: `${created.url}?pwd=team-secret`
        });
        expect(okRes.status).toBe(200);
        expect(okRes.body).toContain('MINDMAP_OK');

        // Delete share -> public GET returns 404
        const delRes = await invokeHandler(handler, {
          method: 'DELETE',
          url: `/api/shares/${created.share.id}`,
          headers: { Authorization: 'Bearer admin-token' }
        });
        expect(delRes.status).toBe(200);

        const afterDel = await invokeHandler(handler, {
          method: 'GET',
          url: created.url
        });
        expect(afterDel.status).toBe(404);
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });
});
