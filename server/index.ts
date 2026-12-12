import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleAIRoute } from './aiProxy';
import { isAuthorized } from './auth';
import {
  createMindmapFolder,
  createShareRecord,
  deleteMindmapFile,
  deleteShareRecord,
  duplicateMindmapFile,
  ensureDataDirs,
  InvalidPathError,
  listMindmapFiles,
  listServerPlugins,
  listShareRecords,
  listWorkspaceEntries,
  readMarkersLibrary,
  readMindmapFile,
  renameMindmapEntry,
  resolvePublicShare,
  writeMarkersLibrary,
  writeMindmapFile
} from './storage';

export interface MindFlowyServerOptions {
  dataDir: string;
  webDir?: string;
  accessToken?: string;
}

const MIME_MAP: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readBodyBuffer(req: IncomingMessage, maxBytes = 64 * 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('请求体超出 64MB 限制');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function createMindFlowyHandler(
  options: MindFlowyServerOptions
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const { dataDir, webDir, accessToken } = options;

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // Public read-only share viewer (/s/:shareId) — embeddable in iframes with optional per-share password
      if (pathname.startsWith('/s/') && method === 'GET') {
        const shareId = pathname.slice('/s/'.length).replace(/\/$/, '');
        const pwd =
          urlObj.searchParams.get('pwd') ||
          (typeof req.headers['x-share-password'] === 'string'
            ? req.headers['x-share-password']
            : undefined);
        const resolved = await resolvePublicShare(dataDir, shareId, pwd);
        if (resolved.status === 'not_found') {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Share link not found');
          return;
        }
        if (resolved.status === 'expired') {
          res.writeHead(410, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Share link has expired');
          return;
        }
        if (resolved.status === 'password_required') {
          const safeTitle = resolved.title.replace(/</g, '&lt;').replace(/>/g, '&gt;');
          const gateHtml = `<!doctype html><html><head><meta charset="utf-8"/><title>${safeTitle}</title><style>body{font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#f8fafc}form{background:#1e293b;padding:28px;border-radius:14px;width:320px;box-shadow:0 16px 40px rgba(0,0,0,.4)}input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:8px;border:1px solid #334155;background:#0f172a;color:#fff;margin:12px 0}button{width:100%;padding:10px;border-radius:8px;border:0;background:#2563eb;color:#fff;font-weight:600;cursor:pointer}</style></head><body><form method="GET"><h3 style="margin:0 0 6px">${safeTitle}</h3><div style="font-size:13px;opacity:.75">请输入访问密码查看此思维导图</div><input type="password" name="pwd" placeholder="访问密码" autofocus required/><button type="submit">解锁查看</button></form></body></html>`;
          res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(gateHtml);
          return;
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(resolved.html);
        return;
      }

      // Health endpoint (always public so UI knows authRequired state)
      if (pathname === '/api/health' && method === 'GET') {
        await ensureDataDirs(dataDir);
        sendJson(res, 200, {
          ok: true,
          mode: 'self-hosted',
          authRequired: Boolean(accessToken)
        });
        return;
      }

      // API routes require authorization if MINDFLOWY_ACCESS_TOKEN is configured
      if (pathname.startsWith('/api/')) {
        if (!isAuthorized(req, accessToken)) {
          sendJson(res, 401, { error: '未授权访问，请提供有效访问口令' });
          return;
        }

        if (pathname === '/api/auth/verify' && method === 'GET') {
          sendJson(res, 200, { ok: true });
          return;
        }

        if (pathname === '/api/files' && method === 'GET') {
          const [files, entries] = await Promise.all([
            listMindmapFiles(dataDir),
            listWorkspaceEntries(dataDir)
          ]);
          sendJson(res, 200, { files, entries });
          return;
        }

        if (pathname === '/api/folders' && method === 'POST') {
          try {
            const buf = await readBodyBuffer(req, 1024 * 1024);
            const body = JSON.parse(buf.toString('utf8')) as { path?: string };
            if (!body.path) {
              sendJson(res, 400, { error: '缺少文件夹路径' });
              return;
            }
            await createMindmapFolder(dataDir, body.path);
            sendJson(res, 200, { ok: true, path: body.path });
            return;
          } catch (err) {
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/files-ops/rename' && method === 'POST') {
          try {
            const buf = await readBodyBuffer(req, 1024 * 1024);
            const body = JSON.parse(buf.toString('utf8')) as { oldPath?: string; newName?: string };
            if (!body.oldPath || !body.newName) {
              sendJson(res, 400, { error: '缺少重命名参数' });
              return;
            }
            const renamed = await renameMindmapEntry(dataDir, body.oldPath, body.newName);
            sendJson(res, 200, { ok: true, ...renamed });
            return;
          } catch (err) {
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              sendJson(res, 404, { error: '文件或目录不存在' });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/files-ops/duplicate' && method === 'POST') {
          try {
            const buf = await readBodyBuffer(req, 1024 * 1024);
            const body = JSON.parse(buf.toString('utf8')) as { path?: string };
            if (!body.path) {
              sendJson(res, 400, { error: '缺少源文件路径' });
              return;
            }
            const duplicated = await duplicateMindmapFile(dataDir, body.path);
            sendJson(res, 200, { ok: true, ...duplicated });
            return;
          } catch (err) {
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              sendJson(res, 404, { error: '源文件不存在' });
              return;
            }
            throw err;
          }
        }

        if (pathname.startsWith('/api/files/')) {
          const rawName = pathname.slice('/api/files/'.length);
          try {
            if (method === 'GET') {
              const data = await readMindmapFile(dataDir, rawName);
              res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': data.length
              });
              res.end(data);
              return;
            }
            if (method === 'PUT' || method === 'POST') {
              const buf = await readBodyBuffer(req);
              await writeMindmapFile(dataDir, rawName, buf);
              sendJson(res, 200, { ok: true, name: decodeURIComponent(rawName) });
              return;
            }
            if (method === 'DELETE') {
              await deleteMindmapFile(dataDir, rawName);
              sendJson(res, 200, { ok: true });
              return;
            }
          } catch (err) {
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              sendJson(res, 404, { error: '文件不存在' });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/markers') {
          if (method === 'GET') {
            const raw = await readMarkersLibrary(dataDir);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(raw ?? '[]');
            return;
          }
          if (method === 'PUT') {
            const buf = await readBodyBuffer(req, 16 * 1024 * 1024);
            const text = buf.toString('utf8');
            JSON.parse(text); // validate JSON
            await writeMarkersLibrary(dataDir, text);
            sendJson(res, 200, { ok: true });
            return;
          }
        }

        if (pathname === '/api/plugins' && method === 'GET') {
          const plugins = await listServerPlugins(dataDir);
          sendJson(res, 200, { plugins });
          return;
        }

        if (pathname === '/api/shares') {
          if (method === 'GET') {
            const shares = await listShareRecords(dataDir);
            sendJson(res, 200, { shares });
            return;
          }
          if (method === 'POST') {
            const buf = await readBodyBuffer(req, 16 * 1024 * 1024);
            const body = JSON.parse(buf.toString('utf8')) as {
              title?: string;
              htmlContent?: string;
              password?: string;
              expiresInDays?: number;
            };
            if (!body.htmlContent) {
              sendJson(res, 400, { error: '缺少分享页面内容' });
              return;
            }
            const share = await createShareRecord(dataDir, {
              title: body.title || 'MindFlowy Share',
              htmlContent: body.htmlContent,
              password: body.password,
              expiresInDays: body.expiresInDays
            });
            sendJson(res, 200, { ok: true, share, url: `/s/${share.id}` });
            return;
          }
        }

        if (pathname.startsWith('/api/shares/') && method === 'DELETE') {
          const shareId = pathname.slice('/api/shares/'.length);
          const deleted = await deleteShareRecord(dataDir, shareId);
          sendJson(res, deleted ? 200 : 404, { ok: deleted });
          return;
        }

        if (pathname.startsWith('/api/ai/')) {
          const handled = await handleAIRoute(pathname, method, req, res);
          if (handled) return;
        }

        sendJson(res, 404, { error: 'API 路径不存在' });
        return;
      }

      // Static Web Serving (dist-web/)
      if (webDir && existsSync(webDir)) {
        const safeRel = path.normalize(pathname === '/' ? '/index.html' : pathname).replace(/^(\.\.[/\\])+/, '');
        let targetFile = path.resolve(webDir, `.${safeRel}`);
        if (!targetFile.startsWith(path.resolve(webDir))) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!existsSync(targetFile)) {
          targetFile = path.join(webDir, 'index.html');
        }
        const ext = path.extname(targetFile).toLowerCase();
        const data = await readFile(targetFile);
        res.writeHead(200, {
          'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
          'Content-Length': data.length
        });
        res.end(data);
        return;
      }

      res.writeHead(404);
      res.end('Not Found');
    } catch (err) {
      sendJson(res, 500, { error: err instanceof Error ? err.message : '服务器内部错误' });
    }
  };
}

export function createMindFlowyServer(options: MindFlowyServerOptions): http.Server {
  return http.createServer(createMindFlowyHandler(options));
}

// Start server if invoked directly via CLI
const isCliEntry =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isCliEntry) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '0.0.0.0';
  const dataDir = path.resolve(process.env.DATA_DIR || './data');
  const webDir = path.resolve(process.env.WEB_DIR || './dist-web');
  const accessToken = process.env.MINDFLOWY_ACCESS_TOKEN || undefined;

  ensureDataDirs(dataDir).then(() => {
    const server = createMindFlowyServer({ dataDir, webDir, accessToken });
    server.listen(port, host, () => {
      console.log(`MindFlowy self-hosted server listening at http://${host}:${port} (data: ${dataDir})`);
    });
  });
}
