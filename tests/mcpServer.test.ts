import { copyFile, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import {
  LocalWorkspaceBackend,
  PathSecurityError,
  sanitizeRelativePath,
  ServerApiBackend
} from '../mcp/backend';
import { parseCliArgs } from '../mcp/index';
import {
  attachStdioTransport,
  formatStdioMessage,
  JSON_RPC_ERRORS,
  McpServer,
  StdioFramingParser
} from '../mcp/protocol';
import { createMindFlowyHandler } from '../server/index';

interface ToolCallPayload<T = Record<string, unknown>> {
  isError: boolean;
  data: T;
}

async function callTool<T = Record<string, unknown>>(
  server: McpServer,
  name: string,
  args: Record<string, unknown> = {},
  id: number | string = 1
): Promise<ToolCallPayload<T>> {
  const res = await server.handleMessage({
    jsonrpc: '2.0',
    id,
    method: 'tools/call',
    params: { name, arguments: args }
  });
  expect(res).not.toBeNull();
  expect(res?.error).toBeUndefined();
  const result = res?.result as {
    content: Array<{ type: string; text: string }>;
    isError?: boolean;
  };
  expect(Array.isArray(result.content)).toBe(true);
  expect(result.content[0].type).toBe('text');
  return {
    isError: Boolean(result.isError),
    data: JSON.parse(result.content[0].text) as T
  };
}

/**
 * In-process fetch bridge backed directly by MindFlowy's HTTP handler so tests
 * verify the exact REST API contract without opening a network socket.
 */
function createHandlerFetch(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>
): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const urlObj = new URL(rawUrl);
    const method = (init?.method || 'GET').toUpperCase();

    const headerMap: Record<string, string> = {
      host: urlObj.host
    };
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        headerMap[k.toLowerCase()] = v;
      });
    }

    let bodyBuf: Buffer | undefined;
    if (init?.body !== undefined && init.body !== null) {
      if (Buffer.isBuffer(init.body)) {
        bodyBuf = init.body;
      } else if (init.body instanceof Uint8Array) {
        bodyBuf = Buffer.from(init.body);
      } else if (typeof init.body === 'string') {
        bodyBuf = Buffer.from(init.body, 'utf8');
      } else {
        bodyBuf = Buffer.from(String(init.body), 'utf8');
      }
    }

    const reqStream = new Readable({
      read() {
        if (bodyBuf !== undefined) {
          this.push(bodyBuf);
        }
        this.push(null);
      }
    }) as unknown as IncomingMessage;
    reqStream.url = `${urlObj.pathname}${urlObj.search}`;
    reqStream.method = method;
    reqStream.headers = headerMap;

    let statusCode = 200;
    const resHeaders = new Headers();
    const chunks: Buffer[] = [];

    const resMock = {
      writeHead(status: number, hdrs?: Record<string, string | number | string[]>) {
        statusCode = status;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            resHeaders.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          }
        }
        return this;
      },
      setHeader(name: string, val: string | number | string[]) {
        resHeaders.set(name, Array.isArray(val) ? val.join(', ') : String(val));
      },
      end(chunk?: string | Buffer) {
        if (chunk !== undefined) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
        }
      }
    } as unknown as ServerResponse;

    await handler(reqStream, resMock);
    const combined = Buffer.concat(chunks);
    return new Response(combined, { status: statusCode, headers: resHeaders });
  }) as typeof fetch;
}

describe('MindFlowy MCP Server & CLI', () => {
  const tempDirs: string[] = [];

  async function makeTempDir(prefix = 'mindflowy-mcp-'): Promise<string> {
    const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(async () => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('implements MCP lifecycle: initialize, notifications/initialized, ping, tools/list, and JSON-RPC error codes', async () => {
    const dir = await makeTempDir();
    const server = new McpServer({ backend: new LocalWorkspaceBackend(dir), version: '1.2.0' });

    const initRes = await server.handleMessage({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', clientInfo: { name: 'vitest', version: '1.0' } }
    });
    expect(initRes?.error).toBeUndefined();
    expect(initRes?.result).toMatchObject({
      protocolVersion: '2025-03-26',
      capabilities: {
        tools: { listChanged: false },
        resources: { subscribe: false, listChanged: false }
      },
      serverInfo: { name: 'mindflowy-mcp', version: '1.2.0' }
    });

    // Notification must return null (no JSON-RPC response)
    expect(server.isInitialized).toBe(false);
    const notifRes = await server.handleMessage({
      jsonrpc: '2.0',
      method: 'notifications/initialized'
    });
    expect(notifRes).toBeNull();
    expect(server.isInitialized).toBe(true);

    const pingRes = await server.handleMessage({ jsonrpc: '2.0', id: 2, method: 'ping' });
    expect(pingRes).toEqual({ jsonrpc: '2.0', id: 2, result: {} });

    const listRes = await server.handleMessage({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    const tools = (listRes?.result as { tools: Array<{ name: string; inputSchema: unknown }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'list_mindmaps',
      'read_mindmap',
      'create_mindmap',
      'add_topics',
      'update_topic',
      'search_mindmaps',
      'export_mindmap',
      'diff_mindmaps'
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema).toMatchObject({ type: 'object' });
    }

    // Error codes
    const parseErr = await server.handleRawJson('{ invalid json');
    expect(parseErr).toMatchObject({
      jsonrpc: '2.0',
      id: null,
      error: { code: JSON_RPC_ERRORS.PARSE_ERROR }
    });

    const methodErr = await server.handleMessage({ jsonrpc: '2.0', id: 4, method: 'unknown/method' });
    expect(methodErr?.error?.code).toBe(JSON_RPC_ERRORS.METHOD_NOT_FOUND);

    const unknownToolErr = await server.handleMessage({
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'nonexistent_tool', arguments: {} }
    });
    expect(unknownToolErr?.error?.code).toBe(JSON_RPC_ERRORS.INVALID_PARAMS);
  });

  it('executes all 8 tools end-to-end (create -> read -> add_topics -> update_topic -> search -> export -> diff) and resources', async () => {
    const dir = await makeTempDir();
    const server = new McpServer({ backend: new LocalWorkspaceBackend(dir) });

    // 1. create_mindmap with rootTitle + nested nodes
    const created = await callTool<{
      created: boolean;
      path: string;
      rootTopicId: string;
      topicCount: number;
      root: { id: string; title: string; children?: Array<{ id: string; title: string }> };
    }>(server, 'create_mindmap', {
      path: 'projects/v12-plan.mm',
      rootTitle: 'MindFlowy v1.2.0',
      nodes: [
        {
          title: 'MCP Server',
          labels: ['backend', 'ai'],
          notes: 'Native JSON-RPC 2.0 stdio transport',
          callout: 'Priority milestone',
          children: [{ title: 'Protocol Layer' }, { title: 'Tools Layer' }]
        },
        {
          title: 'Documentation',
          markers: ['priority-2']
        }
      ]
    });
    expect(created.isError).toBe(false);
    expect(created.data.created).toBe(true);
    expect(created.data.path).toBe('projects/v12-plan.mm');
    expect(created.data.topicCount).toBe(5);

    const mcpBranchId = created.data.root.children![0].id;
    const docsBranchId = created.data.root.children![1].id;

    // Also create mindmaps from markdown and from a built-in template
    const mdCreated = await callTool<{ path: string; topicCount: number }>(
      server,
      'create_mindmap',
      {
        path: 'notes/meeting',
        markdown: '# Sprint Sync\n## Action Items\n- [ ] Ship MCP CLI `#release`\n> Verify on macOS and Windows'
      }
    );
    expect(mdCreated.isError).toBe(false);
    expect(mdCreated.data.path).toBe('notes/meeting.mm');
    expect(mdCreated.data.topicCount).toBe(3);

    const tplCreated = await callTool<{ path: string; topicCount: number }>(
      server,
      'create_mindmap',
      {
        path: 'templates/roadmap.mm',
        templateId: 'product-roadmap'
      }
    );
    expect(tplCreated.isError).toBe(false);
    expect(tplCreated.data.topicCount).toBeGreaterThan(5);

    // Snapshot v12-plan.mm as v12-plan-base.mm BEFORE mutations so we can diff later
    await copyFile(
      path.join(dir, 'projects/v12-plan.mm'),
      path.join(dir, 'projects/v12-plan-base.mm')
    );

    // 2. list_mindmaps (all + folder filter)
    const listedAll = await callTool<{ count: number; files: Array<{ relPath: string }> }>(
      server,
      'list_mindmaps'
    );
    expect(listedAll.isError).toBe(false);
    expect(listedAll.data.count).toBe(4);
    expect(listedAll.data.files.map((f) => f.relPath)).toEqual([
      'notes/meeting.mm',
      'projects/v12-plan-base.mm',
      'projects/v12-plan.mm',
      'templates/roadmap.mm'
    ]);

    const listedProjects = await callTool<{ count: number; files: Array<{ relPath: string }> }>(
      server,
      'list_mindmaps',
      { folder: 'projects' }
    );
    expect(listedProjects.isError).toBe(false);
    expect(listedProjects.data.count).toBe(2);

    // 3. read_mindmap (json + maxDepth + markdown + sheetIndex)
    const readDepth1 = await callTool<{
      root: {
        title: string;
        children?: Array<{ title: string; truncatedChildrenCount?: number; children?: unknown[] }>;
      };
    }>(server, 'read_mindmap', {
      path: 'projects/v12-plan.mm',
      format: 'json',
      maxDepth: 1
    });
    expect(readDepth1.isError).toBe(false);
    expect(readDepth1.data.root.title).toBe('MindFlowy v1.2.0');
    expect(readDepth1.data.root.children?.[0].truncatedChildrenCount).toBe(2);
    expect(readDepth1.data.root.children?.[0].children).toBeUndefined();

    const readMd = await callTool<{ markdown: string }>(server, 'read_mindmap', {
      path: 'projects/v12-plan.mm',
      format: 'markdown'
    });
    expect(readMd.isError).toBe(false);
    expect(readMd.data.markdown).toContain('# MindFlowy v1.2.0');
    expect(readMd.data.markdown).toContain('## MCP Server');

    // Multi-sheet template: sheetIndex 1 should be the second sheet (fishbone RCA)
    const readSheet1 = await callTool<{ sheetIndex: number; sheetCount: number; sheetTitle: string }>(
      server,
      'read_mindmap',
      { path: 'templates/roadmap.mm', sheetIndex: 1 }
    );
    expect(readSheet1.isError).toBe(false);
    expect(readSheet1.data.sheetCount).toBe(2);
    expect(readSheet1.data.sheetIndex).toBe(1);
    expect(readSheet1.data.sheetTitle).toBe('问题复盘分析');

    // 4. add_topics (under a specific parentTopicId)
    const added = await callTool<{
      parentTopicId: string;
      addedCount: number;
      totalTopics: number;
      addedTopics: Array<{ id: string; title: string; children?: Array<{ id: string; title: string }> }>;
    }>(server, 'add_topics', {
      path: 'projects/v12-plan.mm',
      parentTopicId: mcpBranchId,
      topics: [
        {
          title: 'Security Hardening',
          labels: ['security'],
          children: [{ title: 'Path Traversal Guard' }]
        }
      ]
    });
    expect(added.isError).toBe(false);
    expect(added.data.parentTopicId).toBe(mcpBranchId);
    expect(added.data.addedCount).toBe(2);
    expect(added.data.totalTopics).toBe(7);

    // 5. update_topic (title, notes, labels, markers, task, folded)
    const updated = await callTool<{
      topicId: string;
      updatedFields: string[];
      topic: {
        title: string;
        notes?: string;
        labels?: string[];
        markers?: string[];
        task?: { status?: string; progress?: number; assignee?: string; priority?: number };
        folded?: boolean;
      };
    }>(server, 'update_topic', {
      path: 'projects/v12-plan.mm',
      topicId: docsBranchId,
      title: 'Documentation & Examples',
      notes: 'Include Claude Desktop, Cursor, and Antigravity snippets',
      labels: ['docs', 'v1.2'],
      markers: ['priority-1', 'task-half'],
      task: { status: 'in-progress', progress: 60, assignee: 'alice', priority: 1 },
      folded: true
    });
    expect(updated.isError).toBe(false);
    expect(updated.data.updatedFields).toEqual([
      'title',
      'notes',
      'labels',
      'markers',
      'task',
      'folded'
    ]);
    expect(updated.data.topic).toMatchObject({
      title: 'Documentation & Examples',
      notes: 'Include Claude Desktop, Cursor, and Antigravity snippets',
      labels: ['docs', 'v1.2'],
      markers: ['priority-1', 'task-half'],
      task: { status: 'in-progress', progress: 60, assignee: 'alice', priority: 1 },
      folded: true
    });

    // 6. search_mindmaps (across titles, notes, labels, callouts)
    const searchCallout = await callTool<{
      totalMatches: number;
      matches: Array<{ path: string; topicId: string; matchedFields: string[]; breadcrumb: string[] }>;
    }>(server, 'search_mindmaps', {
      query: 'Priority milestone',
      folder: 'projects'
    });
    expect(searchCallout.isError).toBe(false);
    expect(searchCallout.data.totalMatches).toBe(2); // base + updated
    expect(searchCallout.data.matches[0].matchedFields).toContain('callout');

    const searchNotesAndLabels = await callTool<{
      totalMatches: number;
      matches: Array<{ path: string; matchedFields: string[]; title: string }>;
    }>(server, 'search_mindmaps', {
      query: 'Antigravity'
    });
    expect(searchNotesAndLabels.isError).toBe(false);
    expect(searchNotesAndLabels.data.totalMatches).toBe(1);
    expect(searchNotesAndLabels.data.matches[0]).toMatchObject({
      path: 'projects/v12-plan.mm',
      title: 'Documentation & Examples',
      matchedFields: ['notes']
    });

    // 7. export_mindmap (all 6 formats: md, opml, csv, txt, canvas, svg)
    for (const fmt of ['md', 'opml', 'csv', 'txt', 'canvas', 'svg'] as const) {
      const exp = await callTool<{ format: string; content: string; mimeType: string }>(
        server,
        'export_mindmap',
        { path: 'projects/v12-plan.mm', format: fmt }
      );
      expect(exp.isError, `export_mindmap(${fmt}) should succeed`).toBe(false);
      expect(exp.data.format).toBe(fmt);
      expect(exp.data.content.length).toBeGreaterThan(20);

      if (fmt === 'md') expect(exp.data.content).toContain('# MindFlowy v1.2.0');
      if (fmt === 'opml') expect(exp.data.content).toContain('<opml version="2.0">');
      if (fmt === 'csv') expect(exp.data.content).toContain('Documentation & Examples');
      if (fmt === 'txt') expect(exp.data.content).toContain('Security Hardening');
      if (fmt === 'canvas') {
        const parsedCanvas = JSON.parse(exp.data.content) as { nodes: unknown[]; edges: unknown[] };
        expect(Array.isArray(parsedCanvas.nodes)).toBe(true);
        expect(parsedCanvas.nodes.length).toBeGreaterThan(0);
        expect(Array.isArray(parsedCanvas.edges)).toBe(true);
      }
      if (fmt === 'svg') {
        expect(exp.data.content).toContain('<svg ');
        expect(exp.data.content).toContain('</svg>');
      }
    }

    // 8. diff_mindmaps (compare base vs modified)
    const diff = await callTool<{
      addedCount: number;
      removedCount: number;
      modifiedCount: number;
      entries: Array<{ kind: string; topicId: string; title: string; changes?: string[] }>;
    }>(server, 'diff_mindmaps', {
      basePath: 'projects/v12-plan-base.mm',
      targetPath: 'projects/v12-plan.mm'
    });
    expect(diff.isError).toBe(false);
    expect(diff.data.addedCount).toBe(2); // Security Hardening + Path Traversal Guard
    expect(diff.data.modifiedCount).toBe(1); // Documentation -> Documentation & Examples
    expect(diff.data.removedCount).toBe(0);
    const modEntry = diff.data.entries.find((e) => e.kind === 'modified');
    expect(modEntry?.topicId).toBe(docsBranchId);
    expect(modEntry?.changes).toEqual(
      expect.arrayContaining([
        expect.stringContaining('title:'),
        'notes',
        'labels',
        'markers',
        'task'
      ])
    );

    // 9. resources/list & resources/read
    const resList = await server.handleMessage({
      jsonrpc: '2.0',
      id: 20,
      method: 'resources/list'
    });
    const resources = (resList?.result as { resources: Array<{ uri: string; name: string }> }).resources;
    expect(resources.some((r) => r.uri === 'mindflowy://map/projects/v12-plan.mm')).toBe(true);

    const resRead = await server.handleMessage({
      jsonrpc: '2.0',
      id: 21,
      method: 'resources/read',
      params: { uri: 'mindflowy://map/projects/v12-plan.mm' }
    });
    expect(resRead?.error).toBeUndefined();
    const contents = (resRead?.result as { contents: Array<{ uri: string; mimeType: string; text: string }> }).contents;
    expect(contents).toHaveLength(1);
    expect(contents[0].mimeType).toBe('application/json');
    const parsedResource = JSON.parse(contents[0].text) as { path: string; root: { title: string } };
    expect(parsedResource.path).toBe('projects/v12-plan.mm');
    expect(parsedResource.root.title).toBe('MindFlowy v1.2.0');

    // Missing resource returns RESOURCE_NOT_FOUND (-32002)
    const missingRes = await server.handleMessage({
      jsonrpc: '2.0',
      id: 22,
      method: 'resources/read',
      params: { uri: 'mindflowy://map/does-not-exist.mm' }
    });
    expect(missingRes?.error?.code).toBe(JSON_RPC_ERRORS.RESOURCE_NOT_FOUND);
  });

  it('blocks silent overwrite on create_mindmap unless overwrite: true is explicitly set', async () => {
    const dir = await makeTempDir();
    const server = new McpServer({ backend: new LocalWorkspaceBackend(dir) });

    const first = await callTool(server, 'create_mindmap', {
      path: 'safe.mm',
      rootTitle: 'Original Version'
    });
    expect(first.isError).toBe(false);

    const blocked = await callTool<{ error: string }>(server, 'create_mindmap', {
      path: 'safe.mm',
      rootTitle: 'Accidental Clobber'
    });
    expect(blocked.isError).toBe(true);
    expect(blocked.data.error).toContain('already exists');

    // Original content must remain intact
    const readCheck = await callTool<{ root: { title: string } }>(server, 'read_mindmap', {
      path: 'safe.mm'
    });
    expect(readCheck.data.root.title).toBe('Original Version');

    // Explicit overwrite: true succeeds
    const replaced = await callTool(server, 'create_mindmap', {
      path: 'safe.mm',
      rootTitle: 'Intentional Replacement',
      overwrite: true
    });
    expect(replaced.isError).toBe(false);

    const readAfter = await callTool<{ root: { title: string } }>(server, 'read_mindmap', {
      path: 'safe.mm'
    });
    expect(readAfter.data.root.title).toBe('Intentional Replacement');
  });

  it('rejects path traversal, null bytes, absolute paths, unsupported extensions, and symlink escapes', async () => {
    const dir = await makeTempDir('mindflowy-ws-');
    const outsideDir = await makeTempDir('mindflowy-outside-');
    await writeFile(path.join(outsideDir, 'secret.mm'), '<map><node TEXT="SECRET"/></map>', 'utf8');

    const server = new McpServer({ backend: new LocalWorkspaceBackend(dir) });

    const maliciousPaths = [
      '../secret.mm',
      'sub/../../secret.mm',
      '..\\secret.mm',
      '/etc/passwd.mm',
      'C:\\Windows\\evil.mm',
      'valid.mm\0.png',
      '.hidden.mm',
      'sub/.secret/map.mm',
      'notes.txt'
    ];

    for (const badPath of maliciousPaths) {
      expect(() => sanitizeRelativePath(badPath)).toThrow(PathSecurityError);

      const readRes = await callTool<{ error: string }>(server, 'read_mindmap', { path: badPath });
      expect(readRes.isError, `read_mindmap should reject "${badPath}"`).toBe(true);

      const createRes = await callTool<{ error: string }>(server, 'create_mindmap', {
        path: badPath,
        rootTitle: 'Blocked'
      });
      expect(createRes.isError, `create_mindmap should reject "${badPath}"`).toBe(true);
    }

    // Folder traversal on list_mindmaps
    const badFolder = await callTool<{ error: string }>(server, 'list_mindmaps', {
      folder: '../outside'
    });
    expect(badFolder.isError).toBe(true);

    // Traversal on resources/read (both raw and percent-encoded)
    for (const uri of [
      'mindflowy://map/../secret.mm',
      'mindflowy://map/%2e%2e/secret.mm',
      'mindflowy://map/sub/%2e%2e/%2e%2e/secret.mm',
      'file:///etc/passwd'
    ]) {
      const r = await server.handleMessage({
        jsonrpc: '2.0',
        id: 99,
        method: 'resources/read',
        params: { uri }
      });
      expect(r?.error?.code, `resources/read should reject "${uri}"`).toBe(
        JSON_RPC_ERRORS.INVALID_PARAMS
      );
    }

    // Symlink escape inside workspace pointing to outside file
    const symlinkPath = path.join(dir, 'escape-link.mm');
    try {
      await symlink(path.join(outsideDir, 'secret.mm'), symlinkPath);
      const symlinkRead = await callTool<{ error: string }>(server, 'read_mindmap', {
        path: 'escape-link.mm'
      });
      expect(symlinkRead.isError).toBe(true);
      expect(symlinkRead.data.error.toLowerCase()).toContain('symlink');

      const listed = await callTool<{ files: Array<{ relPath: string }> }>(
        server,
        'list_mindmaps'
      );
      expect(listed.data.files.some((f) => f.relPath === 'escape-link.mm')).toBe(false);
    } catch (err) {
      // On Windows without Developer Mode, symlink creation may fail with EPERM; skip only that sub-assertion
      if ((err as NodeJS.ErrnoException)?.code !== 'EPERM') {
        throw err;
      }
    }
  });

  it('supports BOTH NDJSON and Content-Length framed stdio transport including multi-byte UTF-8 CJK payloads', async () => {
    const dir = await makeTempDir();
    const server = new McpServer({ backend: new LocalWorkspaceBackend(dir) });

    // Test NDJSON over PassThrough streams
    const ndInput = new PassThrough();
    const ndOutput = new PassThrough();
    const ndChunks: Buffer[] = [];
    ndOutput.on('data', (c: Buffer) => ndChunks.push(c));

    const ndTransport = attachStdioTransport(server, {
      input: ndInput,
      output: ndOutput,
      errorLog: () => {}
    });

    ndInput.write(
      JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }) +
        '\n'
    );
    ndInput.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    ndInput.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }) + '\n');
    await ndTransport.whenIdle();
    ndTransport.close();

    const ndLines = Buffer.concat(ndChunks)
      .toString('utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { id: number; result: unknown });
    expect(ndLines).toHaveLength(2);
    expect(ndLines[0].id).toBe(1);
    expect(ndLines[1]).toEqual({ jsonrpc: '2.0', id: 2, result: {} });

    // Test Content-Length framing with multi-byte Chinese/Japanese text split across tiny chunks
    const clInput = new PassThrough();
    const clOutput = new PassThrough();
    const clChunks: Buffer[] = [];
    clOutput.on('data', (c: Buffer) => clChunks.push(c));

    const clTransport = attachStdioTransport(server, {
      input: clInput,
      output: clOutput,
      errorLog: () => {}
    });

    const createFrame = formatStdioMessage(
      {
        jsonrpc: '2.0',
        id: 'cjk-1',
        method: 'tools/call',
        params: {
          name: 'create_mindmap',
          arguments: {
            path: '中文规划.mm',
            rootTitle: '思维导图 2026 ロードマップ 🚀',
            nodes: [{ title: '核心节点' }]
          }
        }
      },
      'content-length'
    );

    // Drip-feed bytes across awkward boundaries (mid-header and mid-UTF8-char)
    clInput.write(createFrame.subarray(0, 12));
    clInput.write(createFrame.subarray(12, 47));
    clInput.write(createFrame.subarray(47));
    await clTransport.whenIdle();
    clTransport.close();

    const parser = new StdioFramingParser();
    const parsedFrames = parser.push(Buffer.concat(clChunks));
    expect(parsedFrames).toHaveLength(1);
    expect(parsedFrames[0].framing).toBe('content-length');
    const clResponse = JSON.parse(parsedFrames[0].payload) as {
      id: string;
      result: { isError: boolean; content: Array<{ text: string }> };
    };
    expect(clResponse.id).toBe('cjk-1');
    expect(clResponse.result.isError).toBe(false);
    const createdBody = JSON.parse(clResponse.result.content[0].text) as {
      path: string;
      root: { title: string };
    };
    expect(createdBody.path).toBe('中文规划.mm');
    expect(createdBody.root.title).toBe('思维导图 2026 ロードマップ 🚀');

    // Confirm file actually exists on disk
    const rawDisk = await readFile(path.join(dir, '中文规划.mm'), 'utf8');
    expect(rawDisk).toContain('思维导图 2026 ロードマップ 🚀');
  });

  it('works in self-hosted server mode against MindFlowy REST API with bearer token and overwrite protection', async () => {
    const serverDataDir = await makeTempDir('mindflowy-server-');
    const accessToken = 'mf-secret-test-token';
    const handler = createMindFlowyHandler({
      dataDir: serverDataDir,
      accessToken,
      authMode: 'token'
    });

    const backend = new ServerApiBackend({
      serverUrl: 'http://mindflowy.local:3000',
      accessToken,
      fetchImpl: createHandlerFetch(handler)
    });
    const server = new McpServer({ backend });

    const created = await callTool<{ created: boolean; path: string; rootTopicId: string }>(
      server,
      'create_mindmap',
      {
        path: 'team/architecture.mm',
        rootTitle: 'Self-Hosted Architecture',
        nodes: [{ title: 'REST API' }]
      }
    );
    expect(created.isError).toBe(false);
    expect(created.data.path).toBe('team/architecture.mm');

    // Overwrite protection via If-None-Match: * (HTTP 409)
    const duplicate = await callTool<{ error: string }>(server, 'create_mindmap', {
      path: 'team/architecture.mm',
      rootTitle: 'Should Not Overwrite'
    });
    expect(duplicate.isError).toBe(true);
    expect(duplicate.data.error).toContain('already exists');

    // List and read back
    const listed = await callTool<{ count: number; files: Array<{ relPath: string }> }>(
      server,
      'list_mindmaps'
    );
    expect(listed.isError).toBe(false);
    expect(listed.data.count).toBe(1);
    expect(listed.data.files[0].relPath).toBe('team/architecture.mm');

    const added = await callTool<{ addedCount: number; totalTopics: number }>(
      server,
      'add_topics',
      {
        path: 'team/architecture.mm',
        topics: [{ title: 'MCP Connector' }]
      }
    );
    expect(added.isError).toBe(false);
    expect(added.data.totalTopics).toBe(3);

    // Reject unauthorized server calls cleanly
    const unauthServer = new McpServer({
      backend: new ServerApiBackend({
        serverUrl: 'http://mindflowy.local:3000',
        accessToken: 'wrong-token',
        fetchImpl: createHandlerFetch(handler)
      })
    });
    const unauthList = await callTool<{ error: string }>(unauthServer, 'list_mindmaps');
    expect(unauthList.isError).toBe(true);
    expect(unauthList.data.error).toContain('401');
  });

  it('parses CLI flags and environment variable defaults cleanly', () => {
    const fromEnv = parseCliArgs([], {
      MINDFLOWY_WORKSPACE_DIR: '/tmp/maps',
      MINDFLOWY_SERVER_URL: 'https://mf.example.com',
      MINDFLOWY_ACCESS_TOKEN: 'tok-env',
      MINDFLOWY_SPACE_ID: 'space-env'
    });
    expect(fromEnv).toEqual({
      dir: '/tmp/maps',
      serverUrl: 'https://mf.example.com',
      accessToken: 'tok-env',
      spaceId: 'space-env',
      help: false,
      version: false
    });

    const overridden = parseCliArgs(
      ['--dir', '/override/dir', '--server=http://localhost:3000', '--token', 'tok-cli', '--space=sp-1', '--help'],
      { MINDFLOWY_WORKSPACE_DIR: '/env/dir' }
    );
    expect(overridden).toEqual({
      dir: '/override/dir',
      serverUrl: 'http://localhost:3000',
      accessToken: 'tok-cli',
      spaceId: 'sp-1',
      help: true,
      version: false
    });

    expect(() => parseCliArgs(['--unknown-flag'])).toThrow(/Unknown CLI argument/);
    expect(() => parseCliArgs(['--dir'])).toThrow(/Missing value for --dir/);
  });
});
