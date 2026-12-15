import { mkdtemp, rm } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMindFlowyHandler } from '../server/index';

interface MockResponse {
  status: number;
  headers: Record<string, string | number | string[]>;
  body: Buffer;
  text: () => string;
  json: <T = unknown>() => T;
}

async function invokeHandler(
  handler: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  method: string,
  url: string,
  opts: { headers?: Record<string, string>; body?: string | Buffer } = {}
): Promise<MockResponse> {
  const reqStream = new Readable({
    read() {
      if (opts.body !== undefined) {
        this.push(typeof opts.body === 'string' ? Buffer.from(opts.body, 'utf8') : opts.body);
      }
      this.push(null);
    }
  }) as unknown as IncomingMessage;

  reqStream.url = url;
  reqStream.method = method;
  reqStream.headers = {
    host: '127.0.0.1:3000',
    ...Object.fromEntries(
      Object.entries(opts.headers || {}).map(([k, v]) => [k.toLowerCase(), v])
    )
  };

  let statusCode = 200;
  const headers: Record<string, string | number | string[]> = {};
  const chunks: Buffer[] = [];

  const resMock = {
    writeHead(status: number, hdrs?: Record<string, string | number | string[]>) {
      statusCode = status;
      if (hdrs) Object.assign(headers, hdrs);
      return this;
    },
    setHeader(name: string, val: string | number | string[]) {
      headers[name.toLowerCase()] = val;
    },
    end(chunk?: string | Buffer) {
      if (chunk !== undefined) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, 'utf8'));
      }
    }
  } as unknown as ServerResponse;

  await handler(reqStream, resMock);
  const body = Buffer.concat(chunks);
  return {
    status: statusCode,
    headers,
    body,
    text: () => body.toString('utf8'),
    json: <T = unknown>() => JSON.parse(body.toString('utf8')) as T
  };
}

describe('Self-Hosted MindFlowy Server', () => {
  const tempDirs: string[] = [];

  afterEach(async () => {
    while (tempDirs.length > 0) {
      await rm(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('supports .mm file CRUD, markers library sync, and blocks path traversal', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-srv-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir });

    const health = await invokeHandler(handler, 'GET', '/api/health');
    expect(health.status).toBe(200);
    expect(health.json()).toMatchObject({
      ok: true,
      mode: 'self-hosted',
      authMode: 'none',
      authRequired: false,
      setupRequired: false
    });

    // Write .mm file
    const mmContent = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Server Test"/></map>';
    const putRes = await invokeHandler(handler, 'PUT', '/api/files/demo.mm', {
      body: mmContent
    });
    expect(putRes.status).toBe(200);

    // List files
    const listRes = await invokeHandler(handler, 'GET', '/api/files');
    const listJson = listRes.json<{ files: Array<{ name: string }> }>();
    expect(listJson.files.map((f) => f.name)).toContain('demo.mm');

    // Read file back
    const getRes = await invokeHandler(handler, 'GET', '/api/files/demo.mm');
    expect(getRes.status).toBe(200);
    expect(getRes.text()).toBe(mmContent);

    // Path traversal attack rejected
    const badRes = await invokeHandler(handler, 'GET', '/api/files/..%2F..%2Fetc%2Fpasswd.mm');
    expect(badRes.status).toBe(400);

    // Custom markers sync
    const mPut = await invokeHandler(handler, 'PUT', '/api/markers', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([{ id: 'g1', name: 'Test', selectionMode: 'single', markers: [] }])
    });
    expect(mPut.status).toBe(200);

    const mGet = await invokeHandler(handler, 'GET', '/api/markers');
    expect(mGet.text()).toContain('Test');

    // Delete file
    const delRes = await invokeHandler(handler, 'DELETE', '/api/files/demo.mm');
    expect(delRes.status).toBe(200);
  });

  it('supports multi-level workspace folders, file renaming, and duplication', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-ws-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir });

    // Create folder
    const folderRes = await invokeHandler(handler, 'POST', '/api/folders', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '产品研发/2027路线图' })
    });
    expect(folderRes.status).toBe(200);

    // Save a file inside nested folder
    const mmXml = '<?xml version="1.0"?><map version="1.0.1"><node TEXT="Nested Map"/></map>';
    const putNested = await invokeHandler(
      handler,
      'PUT',
      `/api/files/${encodeURIComponent('产品研发/2027路线图/架构.mm')}`,
      { body: mmXml }
    );
    expect(putNested.status).toBe(200);

    // Duplicate the file
    const dupRes = await invokeHandler(handler, 'POST', '/api/files-ops/duplicate', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: '产品研发/2027路线图/架构.mm' })
    });
    expect(dupRes.status).toBe(200);
    expect(dupRes.json<{ newName: string }>().newName).toBe('架构 副本.mm');

    // Rename the file
    const renRes = await invokeHandler(handler, 'POST', '/api/files-ops/rename', {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        oldPath: '产品研发/2027路线图/架构.mm',
        newName: '核心架构V2.mm'
      })
    });
    expect(renRes.status).toBe(200);
    expect(renRes.json<{ newPath: string }>().newPath).toBe('产品研发/2027路线图/核心架构V2.mm');

    // List workspace entries (should contain folders and files)
    const listRes = await invokeHandler(handler, 'GET', '/api/files');
    const listData = listRes.json<{
      entries: Array<{ relPath: string; kind: 'file' | 'directory' }>;
    }>();
    expect(listData.entries.some((e) => e.relPath === '产品研发' && e.kind === 'directory')).toBe(true);
    expect(
      listData.entries.some(
        (e) => e.relPath === '产品研发/2027路线图/核心架构V2.mm' && e.kind === 'file'
      )
    ).toBe(true);
  });

  it('enforces MINDFLOWY_ACCESS_TOKEN Bearer authorization when configured', async () => {
    const dataDir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-auth-'));
    tempDirs.push(dataDir);
    const handler = createMindFlowyHandler({ dataDir, accessToken: 'super-secret-token' });

    const health = await invokeHandler(handler, 'GET', '/api/health');
    expect(health.json<{ authRequired: boolean }>().authRequired).toBe(true);

    const unauth = await invokeHandler(handler, 'GET', '/api/files');
    expect(unauth.status).toBe(401);

    const wrong = await invokeHandler(handler, 'GET', '/api/files', {
      headers: { Authorization: 'Bearer wrong-token' }
    });
    expect(wrong.status).toBe(401);

    const ok = await invokeHandler(handler, 'GET', '/api/files', {
      headers: { Authorization: 'Bearer super-secret-token' }
    });
    expect(ok.status).toBe(200);
  });
});

describe('Self-Hosted AI Proxy Routes', () => {
  const aiTempDirs: string[] = [];

  afterEach(async () => {
    while (aiTempDirs.length > 0) {
      await rm(aiTempDirs.pop()!, { recursive: true, force: true });
    }
  });

  const makeTempDir = async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'mindflowy-ai-srv-'));
    aiTempDirs.push(dir);
    return dir;
  };

  const envKeys = [
    'MINDFLOWY_AI_API_KEY',
    'MINDFLOWY_AI_PROVIDER',
    'MINDFLOWY_AI_PROTOCOL',
    'MINDFLOWY_AI_BASE_URL',
    'MINDFLOWY_AI_MODEL'
  ] as const;

  const withEnv = async (
    overrides: Partial<Record<(typeof envKeys)[number], string | undefined>>,
    fn: () => Promise<void>
  ) => {
    const backup: Record<string, string | undefined> = {};
    for (const k of envKeys) {
      backup[k] = process.env[k];
      if (overrides[k] === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = overrides[k];
      }
    }
    try {
      await fn();
    } finally {
      for (const k of envKeys) {
        if (backup[k] === undefined) delete process.env[k];
        else process.env[k] = backup[k];
      }
    }
  };

  it('reports server-managed AI availability without leaking API keys', async () => {
    const dir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir: dir });

    await withEnv({ MINDFLOWY_AI_API_KEY: undefined }, async () => {
      const res = await invokeHandler(handler, 'GET', '/api/ai/config');
      expect(res.status).toBe(200);
      expect(res.json<{ serverManagedAvailable: boolean }>().serverManagedAvailable).toBe(false);
    });

    await withEnv(
      {
        MINDFLOWY_AI_API_KEY: 'sk-super-secret-value-1234',
        MINDFLOWY_AI_PROVIDER: 'deepseek',
        MINDFLOWY_AI_PROTOCOL: 'openai',
        MINDFLOWY_AI_BASE_URL: 'https://api.deepseek.com/v1',
        MINDFLOWY_AI_MODEL: 'deepseek-chat'
      },
      async () => {
        const res = await invokeHandler(handler, 'GET', '/api/ai/config');
        expect(res.status).toBe(200);
        const bodyText = res.text();
        expect(bodyText).not.toContain('sk-super-secret-value-1234');
        expect(res.json<Record<string, unknown>>()).toEqual({
          serverManagedAvailable: true,
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          model: 'deepseek-chat',
          protocol: 'openai'
        });
      }
    );

    await withEnv(
      {
        MINDFLOWY_AI_API_KEY: 'sk-only-key',
        MINDFLOWY_AI_MODEL: undefined
      },
      async () => {
        const res = await invokeHandler(handler, 'GET', '/api/ai/config');
        expect(res.status).toBe(200);
        expect(res.json<{ model: string }>().model).toBe('');
      }
    );
  });

  it('rejects non-http(s) base URLs on /api/ai/chat with 400', async () => {
    const dir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir: dir });

    const res = await invokeHandler(handler, 'POST', '/api/ai/chat', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: {
          protocol: 'openai',
          baseUrl: 'file:///etc/passwd',
          model: 'gpt-4o-mini'
        },
        messages: [{ role: 'user', content: 'hi' }]
      })
    });
    expect(res.status).toBe(400);
    expect(res.json<{ error: string }>().error).toContain('Unsupported protocol');
  });

  it('enforces Bearer token auth on AI routes when accessToken is configured', async () => {
    const dir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir: dir, accessToken: 'ai-secret-token' });

    const unauth = await invokeHandler(handler, 'GET', '/api/ai/config');
    expect(unauth.status).toBe(401);

    const auth = await invokeHandler(handler, 'GET', '/api/ai/config', {
      headers: { authorization: 'Bearer ai-secret-token' }
    });
    expect(auth.status).toBe(200);
    expect(auth.json<{ serverManagedAvailable: boolean }>().serverManagedAvailable).toBeDefined();

    const unauthModels = await invokeHandler(handler, 'POST', '/api/ai/models', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1' } })
    });
    expect(unauthModels.status).toBe(401);
  });

  it('rejects non-http(s) base URLs on /api/ai/models with 400', async () => {
    const dir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir: dir });

    const res = await invokeHandler(handler, 'POST', '/api/ai/models', {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        config: {
          protocol: 'openai',
          baseUrl: 'file:///etc/passwd'
        }
      })
    });
    expect(res.status).toBe(400);
    const json = res.json<{ ok: boolean; models: string[]; error: string }>();
    expect(json.ok).toBe(false);
    expect(json.models).toEqual([]);
    expect(json.error).toContain('Unsupported protocol');
  });

  it('fetches upstream models on /api/ai/models using user key or server-managed key', async () => {
    const dir = await makeTempDir();
    const handler = createMindFlowyHandler({ dataDir: dir });

    await withEnv(
      {
        MINDFLOWY_AI_API_KEY: 'sk-server-secret',
        MINDFLOWY_AI_PROVIDER: 'openai',
        MINDFLOWY_AI_PROTOCOL: 'openai',
        MINDFLOWY_AI_BASE_URL: 'https://api.openai.com/v1',
        MINDFLOWY_AI_MODEL: ''
      },
      async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
          new Response(
            JSON.stringify({ data: [{ id: 'gpt-4o-mini' }, { id: 'gpt-4.1' }] }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        );
        try {
          const res = await invokeHandler(handler, 'POST', '/api/ai/models', {
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ config: { useServerManagedKey: true } })
          });
          expect(res.status).toBe(200);
          expect(res.json<{ ok: boolean; models: string[] }>()).toEqual({
            ok: true,
            models: ['gpt-4.1', 'gpt-4o-mini']
          });
          expect(fetchSpy).toHaveBeenCalledWith(
            'https://api.openai.com/v1/models',
            expect.objectContaining({
              method: 'GET',
              headers: { Authorization: 'Bearer sk-server-secret' }
            })
          );
        } finally {
          fetchSpy.mockRestore();
        }
      }
    );
  });
});
