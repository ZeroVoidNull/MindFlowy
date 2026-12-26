import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleAIRoute } from './aiProxy';
import { appendAuditLog, queryAuditLogs } from './audit';
import { CollabRoomManager } from './collabRooms';
import { ServerEventHub } from './events';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import type { Workbook } from '../src/core/model/types';
import { handleWebSocketUpgrade } from './wsServer';
import {
  AuthError,
  type AuthMode,
  beginTotpSetup,
  canUserCreateSpaces,
  canUserShare,
  canUserUseAI,
  changeUserPassword,
  completeTwoFactorLogin,
  confirmTotpEnable,
  createInviteCode,
  createUserByAdmin,
  deleteUserByAdmin,
  disableTotp,
  ensureEnvAdminBootstrap,
  extractBearerToken,
  hasAnyUser,
  issueSessionOrChallengeForUserId,
  listDirectoryUsers,
  listInvites,
  listUsers,
  listUserSessions,
  loginOrProvisionOidcUser,
  loginWithPassword,
  registerUser,
  resolveAuthContext,
  revokeInviteCode,
  revokeOtherSessions,
  revokeSession,
  revokeSessionById,
  setupInitialAdmin,
  updateOwnProfile,
  updateUserByAdmin,
  type UserPermissions,
  type UserRole
} from './auth';
import {
  consumeSsoExchangeTicket,
  createOidcAuthorizationUrl,
  getAdminOidcConfig,
  getPublicOidcInfo,
  handleOidcCallback,
  issueSsoExchangeTicket,
  OidcError,
  type OidcStoredConfig,
  saveAdminOidcConfig
} from './oidc';
import {
  addTeamSpaceMember,
  createTeamSpace,
  deleteTeamSpace,
  getTeamSpaceAccess,
  listTeamSpacesForUser,
  removeTeamSpaceMember,
  removeUserFromAllTeamSpaces,
  SpaceError,
  type TeamSpaceRole,
  updateTeamSpace,
  updateTeamSpaceMemberRole
} from './spaces';
import {
  assertSpaceQuotaAvailable,
  ConflictError,
  createMindmapFolder,
  createShareRecord,
  createUserSnapshot,
  deleteMindmapEntry,
  deleteShareRecord,
  deleteUserSnapshot,
  deleteUserSpace,
  deleteUserTemplate,
  duplicateMindmapFile,
  emptyTrash,
  ensureDataDirs,
  getSpaceUsageStats,
  InvalidPathError,
  listMindmapFiles,
  listServerPlugins,
  listShareRecords,
  listTrashEntries,
  listUserSnapshots,
  listUserTemplates,
  listWorkspaceEntries,
  migrateLegacyDataToSpace,
  permanentlyDeleteTrashEntry,
  QuotaExceededError,
  readMarkersLibrary,
  readMindmapFileWithMeta,
  readThemesLibrary,
  readTrashEntryMeta,
  readUserSnapshot,
  readUserTemplate,
  renameMindmapEntry,
  resolvePublicShare,
  restoreTrashEntry,
  updateShareRecord,
  writeMarkersLibrary,
  writeMindmapFile,
  writeThemesLibrary,
  writeUserTemplate
} from './storage';

export interface MindFlowyServerOptions {
  dataDir: string;
  webDir?: string;
  accessToken?: string;
  authMode?: AuthMode;
  allowRegistration?: boolean;
  version?: string;
  oidcFetch?: typeof fetch;
}

const SERVER_VERSION = '1.1.0';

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

function sendJson(
  res: ServerResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {}
): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders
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

async function readJsonBody<T>(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<T> {
  const buf = await readBodyBuffer(req, maxBytes);
  const text = buf.toString('utf8');
  return JSON.parse(text || '{}') as T;
}

function getClientKey(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'local';
}

function getRequestOrigin(req: IncomingMessage): string {
  const xfProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : '';
  const xfHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : '';
  const proto = xfProto === 'https' || xfProto === 'http' ? xfProto : 'http';
  const host = xfHost || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

function escapeHtmlText(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function resolveEffectiveAuthMode(options: MindFlowyServerOptions): AuthMode {
  if (options.authMode) return options.authMode;
  return options.accessToken ? 'token' : 'none';
}

export function createMindFlowyHandler(
  options: MindFlowyServerOptions
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const { dataDir, webDir, accessToken } = options;
  const authMode = resolveEffectiveAuthMode(options);
  const allowRegistration = Boolean(options.allowRegistration);
  const serverVersion = options.version || SERVER_VERSION;
  const eventHub = new ServerEventHub();

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const pathname = urlObj.pathname;
      const method = (req.method || 'GET').toUpperCase();

      // Public read-only share viewer (/s/:shareId)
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

      // Public Health endpoint
      if (pathname === '/api/health' && method === 'GET') {
        await ensureDataDirs(dataDir);
        const setupRequired = authMode === 'multi-user' ? !(await hasAnyUser(dataDir)) : false;
        const oidc =
          authMode === 'multi-user'
            ? await getPublicOidcInfo(dataDir)
            : { enabled: false, providerName: 'SSO' };
        sendJson(res, 200, {
          ok: true,
          mode: 'self-hosted',
          version: serverVersion,
          authMode,
          authRequired: authMode !== 'none',
          setupRequired,
          registrationEnabled: authMode === 'multi-user' && allowRegistration && !setupRequired,
          inviteRegistrationSupported: authMode === 'multi-user' && !setupRequired,
          oidc,
          capabilities: [
            'files',
            'trash',
            'etag',
            'sync-manifest',
            'sse',
            'realtime-collab',
            'live-share',
            'markers',
            'themes',
            'templates',
            'history',
            'shares',
            'plugins',
            'ai',
            ...(authMode === 'multi-user'
              ? [
                  'multi-user',
                  'invite-codes',
                  'session-management',
                  'user-quotas',
                  'team-spaces',
                  '2fa-totp',
                  'oidc-sso',
                  'audit-log'
                ]
              : [])
          ]
        });
        return;
      }

      // Public multi-user auth endpoints
      if (pathname === '/api/auth/setup' && method === 'POST') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        try {
          const body = await readJsonBody<{
            username?: string;
            password?: string;
            displayName?: string;
            deviceName?: string;
          }>(req, 64 * 1024);
          const session = await setupInitialAdmin(dataDir, {
            username: body.username || '',
            password: body.password || '',
            displayName: body.displayName,
            deviceName: body.deviceName
          });
          const migration = await migrateLegacyDataToSpace(dataDir, session.user.id);
          await appendAuditLog(dataDir, {
            action: 'auth.setup',
            actorUserId: session.user.id,
            actorUsername: session.user.username,
            actorIp: getClientKey(req),
            targetType: 'user',
            targetId: session.user.id,
            targetLabel: session.user.username,
            status: 'success'
          });
          sendJson(res, 200, {
            ok: true,
            ...session,
            migratedLegacyFiles: migration.migratedFiles,
            migratedLegacyMarkers: migration.migratedMarkers
          });
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        let attemptedUsername = '';
        try {
          const body = await readJsonBody<{
            username?: string;
            password?: string;
            deviceName?: string;
          }>(req, 64 * 1024);
          attemptedUsername = (body.username || '').trim().toLowerCase();
          const result = await loginWithPassword(dataDir, {
            username: body.username || '',
            password: body.password || '',
            deviceName: body.deviceName,
            clientKey: getClientKey(req)
          });
          await ensureDataDirs(dataDir, result.user.id);
          if (!('requires2FA' in result)) {
            await appendAuditLog(dataDir, {
              action: 'auth.login',
              actorUserId: result.user.id,
              actorUsername: result.user.username,
              actorIp: getClientKey(req),
              targetType: 'session',
              status: 'success',
              details: body.deviceName || undefined
            });
          }
          sendJson(res, 200, { ok: true, ...result });
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            await appendAuditLog(dataDir, {
              action: 'auth.login_failed',
              actorUsername: attemptedUsername || undefined,
              actorIp: getClientKey(req),
              targetType: 'security',
              status: 'failure',
              details: err.code
            });
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      if (pathname === '/api/auth/login/2fa' && method === 'POST') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        try {
          const body = await readJsonBody<{
            challengeToken?: string;
            code?: string;
            deviceName?: string;
          }>(req, 64 * 1024);
          const session = await completeTwoFactorLogin(dataDir, {
            challengeToken: body.challengeToken || '',
            code: body.code || '',
            deviceName: body.deviceName,
            clientKey: getClientKey(req)
          });
          await ensureDataDirs(dataDir, session.user.id);
          await appendAuditLog(dataDir, {
            action: 'auth.login_2fa',
            actorUserId: session.user.id,
            actorUsername: session.user.username,
            actorIp: getClientKey(req),
            targetType: 'security',
            status: 'success',
            details: body.deviceName || undefined
          });
          sendJson(res, 200, { ok: true, ...session });
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            await appendAuditLog(dataDir, {
              action: 'auth.login_2fa',
              actorIp: getClientKey(req),
              targetType: 'security',
              status: 'failure',
              details: err.code
            });
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      // Public OIDC / OAuth2 SSO Flow
      if (pathname === '/api/auth/oidc/start' && method === 'GET') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        try {
          const mode = urlObj.searchParams.get('mode') === 'desktop' ? 'desktop' : 'web';
          const originUrl = getRequestOrigin(req);
          const { authorizationUrl } = await createOidcAuthorizationUrl(dataDir, {
            originUrl,
            mode,
            fetchImpl: options.oidcFetch
          });
          res.writeHead(302, { Location: authorizationUrl });
          res.end();
          return;
        } catch (err) {
          if (err instanceof OidcError) {
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      if (pathname === '/api/auth/oidc/callback' && method === 'GET') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式' });
          return;
        }
        const errParam = urlObj.searchParams.get('error');
        if (errParam) {
          const desc = urlObj.searchParams.get('error_description') || errParam;
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<!doctype html><html><body style="font-family:-apple-system,sans-serif;padding:32px;background:#0f172a;color:#f8fafc"><h3>SSO 登录失败</h3><p>${escapeHtmlText(desc)}</p><a href="/" style="color:#60a5fa">返回 MindFlowy</a></body></html>`
          );
          return;
        }
        const code = urlObj.searchParams.get('code') || '';
        const state = urlObj.searchParams.get('state') || '';
        if (!code || !state) {
          sendJson(res, 400, { error: '缺少 OIDC 回调 code 或 state 参数' });
          return;
        }
        try {
          const resolved = await handleOidcCallback(dataDir, {
            code,
            state,
            fetchImpl: options.oidcFetch
          });
          const { user } = await loginOrProvisionOidcUser(dataDir, resolved.claims, {
            autoProvision: resolved.config.autoProvision,
            defaultRole: resolved.config.defaultRole
          });
          await ensureDataDirs(dataDir, user.id);
          const ticket = issueSsoExchangeTicket(user.id, resolved.config.providerName);
          await appendAuditLog(dataDir, {
            action: 'auth.login_oidc',
            actorUserId: user.id,
            actorUsername: user.username,
            actorIp: getClientKey(req),
            targetType: 'oidc',
            targetLabel: resolved.config.providerName,
            status: 'success'
          });

          if (resolved.mode === 'desktop') {
            const deepLink = `mindflowy://sso?server=${encodeURIComponent(resolved.originUrl)}&ticket=${encodeURIComponent(ticket)}`;
            const safeDeep = escapeHtmlText(deepLink);
            const safeTicket = escapeHtmlText(ticket);
            const html = `<!doctype html><html><head><meta charset="utf-8"/><title>MindFlowy SSO</title><style>body{font-family:-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0f172a;color:#f8fafc}.card{background:#1e293b;padding:28px;border-radius:14px;width:400px;max-width:90vw;box-shadow:0 16px 40px rgba(0,0,0,.4)}a.btn{display:inline-block;padding:10px 16px;border-radius:8px;background:#2563eb;color:#fff;text-decoration:none;font-weight:600;margin-top:12px}code{display:block;word-break:break-all;background:#0f172a;padding:10px;border-radius:8px;margin-top:10px;font-size:12px;color:#93c5fd}</style></head><body><div class="card"><h3 style="margin:0 0 8px">SSO 登录验证成功</h3><p style="font-size:13px;opacity:.8;margin:0">正在唤起本地 MindFlowy 桌面客户端完成连接…</p><a class="btn" href="${safeDeep}">打开 MindFlowy 桌面端</a><p style="font-size:12px;opacity:.65;margin:16px 0 0">若浏览器未自动跳转，可复制下方一次性票据粘贴回桌面端：</p><code>${safeTicket}</code></div><script>window.location.href=${JSON.stringify(deepLink)};</script></body></html>`;
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
          }

          res.writeHead(302, {
            Location: `${resolved.originUrl}/?mf_sso_ticket=${encodeURIComponent(ticket)}`
          });
          res.end();
          return;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'OIDC 回调处理失败';
          await appendAuditLog(dataDir, {
            action: 'auth.login_oidc',
            actorIp: getClientKey(req),
            targetType: 'oidc',
            status: 'failure',
            details: msg.slice(0, 120)
          });
          res.writeHead(400, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(
            `<!doctype html><html><body style="font-family:-apple-system,sans-serif;padding:32px;background:#0f172a;color:#f8fafc"><h3>SSO 登录失败</h3><p>${escapeHtmlText(msg)}</p><a href="/" style="color:#60a5fa">返回 MindFlowy</a></body></html>`
          );
          return;
        }
      }

      if (pathname === '/api/auth/oidc/exchange' && method === 'POST') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        try {
          const body = await readJsonBody<{ ticket?: string; deviceName?: string }>(req, 64 * 1024);
          const consumed = consumeSsoExchangeTicket(body.ticket || '');
          if (!consumed) {
            sendJson(res, 401, { error: 'SSO 登录票据无效或已过期，请重新发起登录', code: 'INVALID_SSO_TICKET' });
            return;
          }
          const result = await issueSessionOrChallengeForUserId(
            dataDir,
            consumed.userId,
            body.deviceName || `MindFlowy (${consumed.providerName})`
          );
          await ensureDataDirs(dataDir, result.user.id);
          sendJson(res, 200, { ok: true, ...result });
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      if (pathname === '/api/auth/register' && method === 'POST') {
        if (authMode !== 'multi-user') {
          sendJson(res, 400, { error: '当前服务端未启用多用户模式', code: 'AUTH_MODE_UNSUPPORTED' });
          return;
        }
        try {
          const body = await readJsonBody<{
            username?: string;
            password?: string;
            displayName?: string;
            deviceName?: string;
            inviteCode?: string;
          }>(req, 64 * 1024);
          const session = await registerUser(dataDir, {
            username: body.username || '',
            password: body.password || '',
            displayName: body.displayName,
            deviceName: body.deviceName,
            inviteCode: body.inviteCode,
            allowOpenRegistration: allowRegistration
          });
          await ensureDataDirs(dataDir, session.user.id);
          await appendAuditLog(dataDir, {
            action: 'auth.register',
            actorUserId: session.user.id,
            actorUsername: session.user.username,
            actorIp: getClientKey(req),
            targetType: 'user',
            targetId: session.user.id,
            targetLabel: session.user.username,
            status: 'success',
            details: body.inviteCode ? 'invite' : 'open'
          });
          sendJson(res, 200, { ok: true, ...session });
          return;
        } catch (err) {
          if (err instanceof AuthError) {
            sendJson(res, err.status, { error: err.message, code: err.code });
            return;
          }
          throw err;
        }
      }

      // Authenticated API routes
      if (pathname.startsWith('/api/')) {
        const authCtx = await resolveAuthContext(req, { dataDir, authMode, accessToken });
        if (!authCtx) {
          sendJson(res, 401, {
            error: authMode === 'multi-user' ? '未登录或会话已过期，请重新登录' : '未授权访问，请提供有效访问口令',
            code: 'UNAUTHORIZED'
          });
          return;
        }

        const personalSpaceId = authCtx.user?.id;
        const actorClientId =
          typeof req.headers['x-mindflowy-client-id'] === 'string'
            ? req.headers['x-mindflowy-client-id'].trim().slice(0, 64) || undefined
            : undefined;
        if (personalSpaceId) {
          await ensureDataDirs(dataDir, personalSpaceId);
        }

        const requestedSpaceId =
          (typeof req.headers['x-mindflowy-space-id'] === 'string'
            ? req.headers['x-mindflowy-space-id'].trim()
            : '') ||
          (urlObj.searchParams.get('spaceId') || '').trim();

        const resolveTargetSpace = async (): Promise<{
          spaceId?: string;
          isTeamSpace: boolean;
          canWrite: boolean;
          quotaBytes: number | null;
        }> => {
          if (
            !requestedSpaceId ||
            requestedSpaceId === 'personal' ||
            requestedSpaceId === personalSpaceId
          ) {
            return {
              spaceId: personalSpaceId,
              isTeamSpace: false,
              canWrite: true,
              quotaBytes: authCtx.user?.quotaBytes ?? null
            };
          }
          if (authMode !== 'multi-user' || !authCtx.user) {
            throw new SpaceError(400, 'AUTH_MODE_UNSUPPORTED', '仅多用户模式支持团队共享空间');
          }
          const access = await getTeamSpaceAccess(dataDir, requestedSpaceId, authCtx.user);
          await ensureDataDirs(dataDir, access.space.id);
          return {
            spaceId: access.space.id,
            isTeamSpace: true,
            canWrite: access.canWrite,
            quotaBytes: access.space.quotaBytes
          };
        };

        // SSE Live Sync Stream & Soft Edit Lock / Presence (supports personal & team spaces)
        if (pathname === '/api/events' && method === 'GET') {
          try {
            const target = await resolveTargetSpace();
            const clientId =
              actorClientId ||
              urlObj.searchParams.get('clientId')?.trim().slice(0, 64) ||
              'anonymous';
            const closeAfterConnect = urlObj.searchParams.get('once') === '1';
            eventHub.subscribe(target.spaceId, clientId, res, { closeAfterConnect });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/events/presence') {
          try {
            const target = await resolveTargetSpace();
            if (method === 'GET') {
              const filePath = urlObj.searchParams.get('filePath') || undefined;
              sendJson(res, 200, { presence: eventHub.listPresence(target.spaceId, filePath) });
              return;
            }
            if (method === 'POST') {
              const body = await readJsonBody<{
                filePath?: string;
                clientId?: string;
                deviceName?: string;
                active?: boolean;
              }>(req, 64 * 1024);
              if (!body.filePath) {
                sendJson(res, 400, { error: '缺少文档路径' });
                return;
              }
              if (!target.canWrite) {
                sendJson(res, 200, {
                  ok: true,
                  presence: eventHub.listPresence(target.spaceId, body.filePath)
                });
                return;
              }
              const clientId = (body.clientId || actorClientId || 'client').trim().slice(0, 64);
              const presence = eventHub.heartbeatPresence(target.spaceId, {
                filePath: body.filePath,
                clientId,
                deviceName: body.deviceName,
                username: authCtx.user?.displayName || authCtx.user?.username,
                active: body.active !== false
              });
              sendJson(res, 200, { ok: true, presence });
              return;
            }
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        // Sync Manifest for Local-First 3-Way Bidirectional Sync
        if (pathname === '/api/sync/manifest' && method === 'GET') {
          try {
            const target = await resolveTargetSpace();
            const files = await listMindmapFiles(dataDir, target.spaceId);
            sendJson(res, 200, {
              generatedAt: new Date().toISOString(),
              spaceId: target.spaceId || null,
              entries: files.map((f) => ({
                relPath: f.relPath,
                size: f.size,
                updatedAt: f.updatedAt,
                etag: f.etag || ''
              }))
            });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/auth/verify' && method === 'GET') {
          sendJson(res, 200, {
            ok: true,
            authMode: authCtx.mode,
            ...(authCtx.user ? { user: authCtx.user } : {})
          });
          return;
        }

        if (pathname === '/api/auth/me' && method === 'GET') {
          const spaceUsage = await getSpaceUsageStats(dataDir, personalSpaceId);
          sendJson(res, 200, {
            ok: true,
            authMode: authCtx.mode,
            user: authCtx.user || null,
            spaceUsage
          });
          return;
        }

        if (pathname === '/api/auth/profile' && method === 'PATCH') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持修改个人资料' });
            return;
          }
          try {
            const body = await readJsonBody<{ displayName?: string }>(req, 64 * 1024);
            const user = await updateOwnProfile(dataDir, authCtx.user.id, {
              displayName: body.displayName
            });
            sendJson(res, 200, { ok: true, user });
            return;
          } catch (err) {
            if (err instanceof AuthError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        // User Device / Session Management
        if (pathname === '/api/auth/sessions' && method === 'GET') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 200, { sessions: [] });
            return;
          }
          const sessions = await listUserSessions(dataDir, authCtx.user.id, authCtx.tokenHash);
          sendJson(res, 200, { sessions });
          return;
        }

        if (pathname === '/api/auth/sessions/revoke-others' && method === 'POST') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持会话管理' });
            return;
          }
          const revokedCount = await revokeOtherSessions(
            dataDir,
            authCtx.user.id,
            authCtx.tokenHash
          );
          sendJson(res, 200, { ok: true, revokedCount });
          return;
        }

        if (pathname.startsWith('/api/auth/sessions/') && method === 'DELETE') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持会话管理' });
            return;
          }
          const sessionId = decodeURIComponent(pathname.slice('/api/auth/sessions/'.length));
          const ok = await revokeSessionById(dataDir, authCtx.user.id, sessionId);
          sendJson(res, ok ? 200 : 404, { ok });
          return;
        }

        if (pathname === '/api/auth/logout' && method === 'POST') {
          const token = extractBearerToken(req);
          if (token && authMode === 'multi-user') {
            await revokeSession(dataDir, token);
          }
          sendJson(res, 200, { ok: true });
          return;
        }

        if (pathname === '/api/auth/password' && method === 'POST') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持修改密码' });
            return;
          }
          try {
            const body = await readJsonBody<{ currentPassword?: string; newPassword?: string }>(
              req,
              64 * 1024
            );
            await changeUserPassword(dataDir, authCtx.user.id, {
              currentPassword: body.currentPassword || '',
              newPassword: body.newPassword || '',
              keepTokenHash: authCtx.tokenHash
            });
            await appendAuditLog(dataDir, {
              action: 'auth.password_changed',
              actorUserId: authCtx.user.id,
              actorUsername: authCtx.user.username,
              actorIp: getClientKey(req),
              targetType: 'security',
              status: 'success'
            });
            sendJson(res, 200, { ok: true });
            return;
          } catch (err) {
            if (err instanceof AuthError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        // User TOTP 2FA Management
        if (pathname === '/api/auth/2fa/setup' && method === 'POST') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持双因素认证' });
            return;
          }
          const setup = await beginTotpSetup(dataDir, authCtx.user.id);
          sendJson(res, 200, { ok: true, ...setup });
          return;
        }

        if (pathname === '/api/auth/2fa/enable' && method === 'POST') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持双因素认证' });
            return;
          }
          try {
            const body = await readJsonBody<{ code?: string }>(req, 64 * 1024);
            const result = await confirmTotpEnable(dataDir, authCtx.user.id, body.code || '');
            await appendAuditLog(dataDir, {
              action: 'auth.2fa_enabled',
              actorUserId: authCtx.user.id,
              actorUsername: authCtx.user.username,
              actorIp: getClientKey(req),
              targetType: 'security',
              status: 'success'
            });
            sendJson(res, 200, { ok: true, ...result });
            return;
          } catch (err) {
            if (err instanceof AuthError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/auth/2fa/disable' && method === 'POST') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '当前鉴权模式不支持双因素认证' });
            return;
          }
          try {
            const body = await readJsonBody<{ currentPassword?: string; code?: string }>(
              req,
              64 * 1024
            );
            const user = await disableTotp(dataDir, authCtx.user.id, {
              currentPassword: body.currentPassword,
              code: body.code || ''
            });
            await appendAuditLog(dataDir, {
              action: 'auth.2fa_disabled',
              actorUserId: authCtx.user.id,
              actorUsername: authCtx.user.username,
              actorIp: getClientKey(req),
              targetType: 'security',
              status: 'success'
            });
            sendJson(res, 200, { ok: true, user });
            return;
          } catch (err) {
            if (err instanceof AuthError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        // Authenticated Active User Directory (for picking team space collaborators)
        if (pathname === '/api/users/directory' && method === 'GET') {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 200, { users: [] });
            return;
          }
          const query = urlObj.searchParams.get('q') || undefined;
          const users = await listDirectoryUsers(dataDir, query);
          sendJson(res, 200, { users });
          return;
        }

        // Team Shared Spaces & Collaborator RBAC
        if (pathname === '/api/spaces' || pathname.startsWith('/api/spaces/')) {
          if (authMode !== 'multi-user' || !authCtx.user) {
            sendJson(res, 400, { error: '仅多用户模式支持团队共享空间', code: 'AUTH_MODE_UNSUPPORTED' });
            return;
          }

          try {
            if (pathname === '/api/spaces' && method === 'GET') {
              const includeAll = urlObj.searchParams.get('all') === '1';
              const spaces = await listTeamSpacesForUser(dataDir, authCtx.user, {
                includeAllForAdmin: includeAll
              });
              sendJson(res, 200, { spaces });
              return;
            }

            if (pathname === '/api/spaces' && method === 'POST') {
              if (!canUserCreateSpaces(authCtx.user)) {
                sendJson(res, 403, {
                  error: '您的账号未被授权创建团队共享空间',
                  code: 'SPACE_CREATE_DENIED'
                });
                return;
              }
              const body = await readJsonBody<{
                name?: string;
                description?: string;
                quotaBytes?: number | null;
              }>(req, 64 * 1024);
              const space = await createTeamSpace(dataDir, authCtx.user, {
                name: body.name || '',
                description: body.description,
                quotaBytes: body.quotaBytes
              });
              sendJson(res, 200, { ok: true, space });
              return;
            }

            const rest = pathname.slice('/api/spaces/'.length);
            const parts = rest.split('/').filter(Boolean);
            const targetSpaceId = parts[0] ? decodeURIComponent(parts[0]) : '';

            if (parts.length === 1 && targetSpaceId) {
              if (method === 'PATCH') {
                const body = await readJsonBody<{
                  name?: string;
                  description?: string;
                  quotaBytes?: number | null;
                }>(req, 64 * 1024);
                const space = await updateTeamSpace(dataDir, targetSpaceId, authCtx.user, body);
                sendJson(res, 200, { ok: true, space });
                return;
              }
              if (method === 'DELETE') {
                const deleted = await deleteTeamSpace(dataDir, targetSpaceId, authCtx.user);
                sendJson(res, deleted ? 200 : 404, { ok: deleted });
                return;
              }
            }

            if (parts.length === 2 && parts[1] === 'members' && method === 'POST') {
              const body = await readJsonBody<{
                usernameOrUserId?: string;
                username?: string;
                userId?: string;
                role?: TeamSpaceRole;
              }>(req, 64 * 1024);
              const space = await addTeamSpaceMember(dataDir, targetSpaceId, authCtx.user, {
                usernameOrUserId: body.usernameOrUserId || body.username || body.userId || '',
                role: body.role || 'editor'
              });
              sendJson(res, 200, { ok: true, space });
              return;
            }

            if (parts.length === 3 && parts[1] === 'members') {
              const memberUserId = decodeURIComponent(parts[2]);
              if (method === 'PATCH') {
                const body = await readJsonBody<{ role?: TeamSpaceRole }>(req, 64 * 1024);
                const space = await updateTeamSpaceMemberRole(
                  dataDir,
                  targetSpaceId,
                  authCtx.user,
                  memberUserId,
                  body.role || 'viewer'
                );
                sendJson(res, 200, { ok: true, space });
                return;
              }
              if (method === 'DELETE') {
                const space = await removeTeamSpaceMember(
                  dataDir,
                  targetSpaceId,
                  authCtx.user,
                  memberUserId
                );
                sendJson(res, 200, { ok: true, space });
                return;
              }
            }
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        // Admin OIDC / SSO Configuration routes
        if (pathname === '/api/admin/oidc') {
          if (authMode !== 'multi-user' || authCtx.user?.role !== 'admin') {
            sendJson(res, 403, { error: '仅管理员可管理 OIDC 单点登录配置', code: 'FORBIDDEN' });
            return;
          }
          if (method === 'GET') {
            const config = await getAdminOidcConfig(dataDir);
            sendJson(res, 200, { config });
            return;
          }
          if (method === 'PUT' || method === 'PATCH') {
            const body = await readJsonBody<
              Partial<OidcStoredConfig> & { clearClientSecret?: boolean }
            >(req, 64 * 1024);
            const config = await saveAdminOidcConfig(dataDir, body);
            await appendAuditLog(dataDir, {
              action: 'admin.oidc_updated',
              actorUserId: authCtx.user.id,
              actorUsername: authCtx.user.username,
              actorIp: getClientKey(req),
              targetType: 'oidc',
              targetLabel: config.providerName,
              status: 'success',
              details: config.enabled ? 'enabled' : 'disabled'
            });
            sendJson(res, 200, { ok: true, config });
            return;
          }
        }

        // Admin Audit Logs route
        if (pathname === '/api/admin/audit' && method === 'GET') {
          if (authMode !== 'multi-user' || authCtx.user?.role !== 'admin') {
            sendJson(res, 403, { error: '仅管理员可查看审计日志', code: 'FORBIDDEN' });
            return;
          }
          const statusParam = urlObj.searchParams.get('status');
          const result = await queryAuditLogs(dataDir, {
            action: urlObj.searchParams.get('action') || undefined,
            actor: urlObj.searchParams.get('actor') || undefined,
            status:
              statusParam === 'success' || statusParam === 'failure' ? statusParam : undefined,
            query: urlObj.searchParams.get('q') || undefined,
            limit: Number(urlObj.searchParams.get('limit') || 100) || 100
          });
          sendJson(res, 200, result);
          return;
        }

        // Admin Invite Codes routes
        if (pathname === '/api/admin/invites' || pathname.startsWith('/api/admin/invites/')) {
          if (authMode !== 'multi-user' || authCtx.user?.role !== 'admin') {
            sendJson(res, 403, { error: '仅管理员可管理邀请码', code: 'FORBIDDEN' });
            return;
          }
          if (pathname === '/api/admin/invites' && method === 'GET') {
            const invites = await listInvites(dataDir);
            sendJson(res, 200, { invites });
            return;
          }
          if (pathname === '/api/admin/invites' && method === 'POST') {
            const body = await readJsonBody<{
              role?: UserRole;
              permissions?: Partial<UserPermissions>;
              quotaBytes?: number | null;
              maxUses?: number;
              expiresInHours?: number;
              note?: string;
            }>(req, 64 * 1024);
            const invite = await createInviteCode(dataDir, authCtx.user, body);
            await appendAuditLog(dataDir, {
              action: 'admin.invite_created',
              actorUserId: authCtx.user.id,
              actorUsername: authCtx.user.username,
              actorIp: getClientKey(req),
              targetType: 'invite',
              targetId: invite.id,
              targetLabel: invite.code,
              status: 'success',
              details: invite.note
            });
            sendJson(res, 200, { ok: true, invite });
            return;
          }
          if (pathname.startsWith('/api/admin/invites/') && method === 'DELETE') {
            const inviteId = decodeURIComponent(pathname.slice('/api/admin/invites/'.length));
            const ok = await revokeInviteCode(dataDir, inviteId);
            if (ok) {
              await appendAuditLog(dataDir, {
                action: 'admin.invite_revoked',
                actorUserId: authCtx.user.id,
                actorUsername: authCtx.user.username,
                actorIp: getClientKey(req),
                targetType: 'invite',
                targetId: inviteId,
                status: 'success'
              });
            }
            sendJson(res, ok ? 200 : 404, { ok });
            return;
          }
        }

        // Admin user management routes
        if (pathname === '/api/admin/users' || pathname.startsWith('/api/admin/users/')) {
          if (authMode !== 'multi-user' || authCtx.user?.role !== 'admin') {
            sendJson(res, 403, { error: '仅管理员可访问用户管理接口', code: 'FORBIDDEN' });
            return;
          }

          if (pathname === '/api/admin/users' && method === 'GET') {
            const users = await listUsers(dataDir);
            const enriched = await Promise.all(
              users.map(async (u) => ({
                ...u,
                spaceUsage: await getSpaceUsageStats(dataDir, u.id)
              }))
            );
            sendJson(res, 200, { users: enriched });
            return;
          }

          if (pathname === '/api/admin/users' && method === 'POST') {
            try {
              const body = await readJsonBody<{
                username?: string;
                password?: string;
                displayName?: string;
                role?: UserRole;
                permissions?: Partial<UserPermissions>;
                quotaBytes?: number | null;
              }>(req, 64 * 1024);
              const user = await createUserByAdmin(dataDir, {
                username: body.username || '',
                password: body.password || '',
                displayName: body.displayName,
                role: body.role,
                permissions: body.permissions,
                quotaBytes: body.quotaBytes
              });
              await ensureDataDirs(dataDir, user.id);
              await appendAuditLog(dataDir, {
                action: 'admin.user_created',
                actorUserId: authCtx.user.id,
                actorUsername: authCtx.user.username,
                actorIp: getClientKey(req),
                targetType: 'user',
                targetId: user.id,
                targetLabel: user.username,
                status: 'success',
                details: user.role
              });
              sendJson(res, 200, {
                ok: true,
                user: { ...user, spaceUsage: { fileCount: 0, totalBytes: 0 } }
              });
              return;
            } catch (err) {
              if (err instanceof AuthError) {
                sendJson(res, err.status, { error: err.message, code: err.code });
                return;
              }
              throw err;
            }
          }

          const userRest = pathname.slice('/api/admin/users/'.length);
          const userParts = userRest.split('/').filter(Boolean);
          const targetId = userParts[0] ? decodeURIComponent(userParts[0]) : '';

          if (userParts.length === 2 && userParts[1] === 'sessions' && method === 'GET') {
            const sessions = await listUserSessions(dataDir, targetId);
            sendJson(res, 200, { sessions });
            return;
          }

          if (userParts.length === 3 && userParts[1] === 'sessions' && method === 'DELETE') {
            const sid = decodeURIComponent(userParts[2]);
            const ok = await revokeSessionById(dataDir, targetId, sid);
            sendJson(res, ok ? 200 : 404, { ok });
            return;
          }

          if (userParts.length === 1 && targetId && method === 'PATCH') {
            try {
              const body = await readJsonBody<{
                displayName?: string;
                role?: UserRole;
                disabled?: boolean;
                newPassword?: string;
                permissions?: Partial<UserPermissions>;
                quotaBytes?: number | null;
                resetTotp?: boolean;
              }>(req, 64 * 1024);
              const updated = await updateUserByAdmin(dataDir, targetId, body);
              await appendAuditLog(dataDir, {
                action: 'admin.user_updated',
                actorUserId: authCtx.user.id,
                actorUsername: authCtx.user.username,
                actorIp: getClientKey(req),
                targetType: 'user',
                targetId: updated.id,
                targetLabel: updated.username,
                status: 'success',
                details: [
                  body.role ? `role=${body.role}` : '',
                  body.disabled !== undefined ? `disabled=${body.disabled}` : '',
                  body.newPassword ? 'password_reset' : '',
                  body.resetTotp ? '2fa_reset' : ''
                ]
                  .filter(Boolean)
                  .join(', ')
              });
              sendJson(res, 200, {
                ok: true,
                user: {
                  ...updated,
                  spaceUsage: await getSpaceUsageStats(dataDir, updated.id)
                }
              });
              return;
            } catch (err) {
              if (err instanceof AuthError) {
                sendJson(res, err.status, { error: err.message, code: err.code });
                return;
              }
              throw err;
            }
          }

          if (userParts.length === 1 && targetId && method === 'DELETE') {
            try {
              const purgeSpace = urlObj.searchParams.get('purge') === 'true';
              const deleted = await deleteUserByAdmin(dataDir, targetId, authCtx.user.id);
              if (!deleted) {
                sendJson(res, 404, { error: '用户不存在' });
                return;
              }
              await removeUserFromAllTeamSpaces(dataDir, targetId).catch(() => {});
              if (purgeSpace) {
                await deleteUserSpace(dataDir, targetId).catch(() => {});
              }
              await appendAuditLog(dataDir, {
                action: 'admin.user_deleted',
                actorUserId: authCtx.user.id,
                actorUsername: authCtx.user.username,
                actorIp: getClientKey(req),
                targetType: 'user',
                targetId,
                status: 'success',
                details: purgeSpace ? 'purged' : undefined
              });
              sendJson(res, 200, { ok: true });
              return;
            } catch (err) {
              if (err instanceof AuthError) {
                sendJson(res, err.status, { error: err.message, code: err.code });
                return;
              }
              throw err;
            }
          }
        }

        // Workspace Files & Folders (scoped to personal or authorized team space)
        if (pathname === '/api/files' && method === 'GET') {
          try {
            const target = await resolveTargetSpace();
            const [files, entries] = await Promise.all([
              listMindmapFiles(dataDir, target.spaceId),
              listWorkspaceEntries(dataDir, target.spaceId)
            ]);
            sendJson(res, 200, { files, entries, canWrite: target.canWrite });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/folders' && method === 'POST') {
          try {
            const target = await resolveTargetSpace();
            if (!target.canWrite) {
              sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权创建文件夹', code: 'SPACE_READ_ONLY' });
              return;
            }
            const body = await readJsonBody<{ path?: string }>(req, 1024 * 1024);
            if (!body.path) {
              sendJson(res, 400, { error: '缺少文件夹路径' });
              return;
            }
            await createMindmapFolder(dataDir, body.path, target.spaceId);
            eventHub.publish(target.spaceId, {
              type: 'folder-created',
              actorClientId,
              path: body.path
            });
            sendJson(res, 200, { ok: true, path: body.path });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            throw err;
          }
        }

        if (pathname === '/api/files-ops/rename' && method === 'POST') {
          try {
            const target = await resolveTargetSpace();
            if (!target.canWrite) {
              sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权重命名', code: 'SPACE_READ_ONLY' });
              return;
            }
            const body = await readJsonBody<{ oldPath?: string; newName?: string }>(
              req,
              1024 * 1024
            );
            if (!body.oldPath || !body.newName) {
              sendJson(res, 400, { error: '缺少重命名参数' });
              return;
            }
            const renamed = await renameMindmapEntry(
              dataDir,
              body.oldPath,
              body.newName,
              target.spaceId
            );
            eventHub.publish(target.spaceId, {
              type: 'file-renamed',
              actorClientId,
              oldPath: body.oldPath,
              path: renamed.newPath
            });
            sendJson(res, 200, { ok: true, ...renamed });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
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
            const target = await resolveTargetSpace();
            if (!target.canWrite) {
              sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权复制文件', code: 'SPACE_READ_ONLY' });
              return;
            }
            const body = await readJsonBody<{ path?: string }>(req, 1024 * 1024);
            if (!body.path) {
              sendJson(res, 400, { error: '缺少源文件路径' });
              return;
            }
            if (target.quotaBytes) {
              const srcMeta = await readMindmapFileWithMeta(dataDir, body.path, target.spaceId);
              await assertSpaceQuotaAvailable(dataDir, {
                spaceId: target.spaceId,
                quotaBytes: target.quotaBytes,
                incomingBytes: srcMeta.size
              });
            }
            const duplicated = await duplicateMindmapFile(dataDir, body.path, target.spaceId);
            eventHub.publish(target.spaceId, {
              type: 'file-updated',
              actorClientId,
              path: duplicated.newPath
            });
            sendJson(res, 200, { ok: true, ...duplicated });
            return;
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            if (err instanceof QuotaExceededError) {
              sendJson(res, err.status, {
                error: err.message,
                code: err.code,
                quotaBytes: err.quotaBytes,
                usedBytes: err.usedBytes
              });
              return;
            }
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
            const target = await resolveTargetSpace();
            if (method === 'GET') {
              const { data, etag, updatedAt } = await readMindmapFileWithMeta(
                dataDir,
                rawName,
                target.spaceId
              );
              res.writeHead(200, {
                'Content-Type': 'application/octet-stream',
                'Content-Length': data.length,
                ETag: `"${etag}"`,
                'X-MindFlowy-Updated-At': updatedAt,
                'X-MindFlowy-Can-Write': target.canWrite ? '1' : '0'
              });
              res.end(data);
              return;
            }
            if (method === 'PUT' || method === 'POST') {
              if (!target.canWrite) {
                sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权修改文档', code: 'SPACE_READ_ONLY' });
                return;
              }
              const buf = await readBodyBuffer(req);
              await assertSpaceQuotaAvailable(dataDir, {
                spaceId: target.spaceId,
                quotaBytes: target.quotaBytes,
                incomingBytes: buf.length,
                replacingMindmapPath: rawName
              });
              const ifMatch =
                typeof req.headers['if-match'] === 'string' ? req.headers['if-match'] : undefined;
              const ifNoneMatchStar =
                typeof req.headers['if-none-match'] === 'string' &&
                req.headers['if-none-match'].trim() === '*';
              const saved = await writeMindmapFile(dataDir, rawName, buf, {
                spaceId: target.spaceId,
                expectedEtag: ifMatch,
                ifNoneMatchStar
              });
              const decodedName = decodeURIComponent(rawName);
              eventHub.publish(target.spaceId, {
                type: 'file-updated',
                actorClientId,
                path: decodedName,
                etag: saved.etag
              });
              sendJson(
                res,
                200,
                {
                  ok: true,
                  name: decodedName,
                  etag: saved.etag,
                  updatedAt: saved.updatedAt
                },
                { ETag: `"${saved.etag}"` }
              );
              return;
            }
            if (method === 'DELETE') {
              if (!target.canWrite) {
                sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权删除文档', code: 'SPACE_READ_ONLY' });
                return;
              }
              const trashed = await deleteMindmapEntry(dataDir, rawName, target.spaceId);
              await appendAuditLog(dataDir, {
                action: 'trash.moved',
                actorUserId: authCtx.user?.id,
                actorUsername: authCtx.user?.username,
                actorIp: getClientKey(req),
                targetType: 'trash',
                targetId: trashed.id,
                targetLabel: trashed.originalRelPath,
                status: 'success',
                details: target.spaceId ? `space=${target.spaceId}` : undefined
              });
              eventHub.publish(target.spaceId, {
                type: 'file-deleted',
                actorClientId,
                path: decodeURIComponent(rawName)
              });
              sendJson(res, 200, { ok: true, trashed });
              return;
            }
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            if (err instanceof QuotaExceededError) {
              sendJson(res, err.status, {
                error: err.message,
                code: err.code,
                quotaBytes: err.quotaBytes,
                usedBytes: err.usedBytes
              });
              return;
            }
            if (err instanceof ConflictError) {
              sendJson(res, 409, {
                error: err.message,
                code: err.code,
                serverEtag: err.serverEtag,
                serverUpdatedAt: err.serverUpdatedAt
              });
              return;
            }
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

        // Workspace Trash (Space-Isolated Soft Delete)
        if (pathname === '/api/trash' || pathname.startsWith('/api/trash/')) {
          try {
            const target = await resolveTargetSpace();
            if (pathname === '/api/trash' && method === 'GET') {
              const entries = await listTrashEntries(dataDir, target.spaceId);
              sendJson(res, 200, { entries, canWrite: target.canWrite });
              return;
            }
            if (pathname === '/api/trash' && method === 'DELETE') {
              if (!target.canWrite) {
                sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权清空回收站', code: 'SPACE_READ_ONLY' });
                return;
              }
              const deletedCount = await emptyTrash(dataDir, target.spaceId);
              await appendAuditLog(dataDir, {
                action: 'trash.emptied',
                actorUserId: authCtx.user?.id,
                actorUsername: authCtx.user?.username,
                actorIp: getClientKey(req),
                targetType: 'trash',
                status: 'success',
                details: `count=${deletedCount}${target.spaceId ? `, space=${target.spaceId}` : ''}`
              });
              sendJson(res, 200, { ok: true, deletedCount });
              return;
            }
            if (pathname.startsWith('/api/trash/')) {
              const rest = pathname.slice('/api/trash/'.length);
              if (method === 'POST' && rest.endsWith('/restore')) {
                if (!target.canWrite) {
                  sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权恢复文件', code: 'SPACE_READ_ONLY' });
                  return;
                }
                const rawId = rest.slice(0, -'/restore'.length);
                if (target.quotaBytes) {
                  const meta = await readTrashEntryMeta(dataDir, rawId, target.spaceId);
                  if (meta && meta.size > 0) {
                    await assertSpaceQuotaAvailable(dataDir, {
                      spaceId: target.spaceId,
                      quotaBytes: target.quotaBytes,
                      incomingBytes: meta.size
                    });
                  }
                }
                const restored = await restoreTrashEntry(dataDir, rawId, target.spaceId);
                await appendAuditLog(dataDir, {
                  action: 'trash.restored',
                  actorUserId: authCtx.user?.id,
                  actorUsername: authCtx.user?.username,
                  actorIp: getClientKey(req),
                  targetType: 'trash',
                  targetId: restored.entry.id,
                  targetLabel: restored.restoredPath,
                  status: 'success',
                  details: restored.renamed ? 'renamed_on_collision' : undefined
                });
                eventHub.publish(target.spaceId, {
                  type: 'file-updated',
                  actorClientId,
                  path: restored.restoredPath
                });
                sendJson(res, 200, {
                  ok: true,
                  restoredPath: restored.restoredPath,
                  renamed: restored.renamed
                });
                return;
              }
              if (method === 'DELETE' && rest.length > 0) {
                if (!target.canWrite) {
                  sendJson(res, 403, { error: '您在当前共享空间中为只读成员，无权彻底删除文件', code: 'SPACE_READ_ONLY' });
                  return;
                }
                const result = await permanentlyDeleteTrashEntry(dataDir, rest, target.spaceId);
                if (!result.deleted) {
                  sendJson(res, 404, { error: '回收站条目不存在' });
                  return;
                }
                await appendAuditLog(dataDir, {
                  action: 'trash.deleted',
                  actorUserId: authCtx.user?.id,
                  actorUsername: authCtx.user?.username,
                  actorIp: getClientKey(req),
                  targetType: 'trash',
                  targetId: result.entry?.id || decodeURIComponent(rest),
                  targetLabel: result.entry?.originalRelPath,
                  status: 'success'
                });
                sendJson(res, 200, { ok: true });
                return;
              }
            }
          } catch (err) {
            if (err instanceof SpaceError) {
              sendJson(res, err.status, { error: err.message, code: err.code });
              return;
            }
            if (err instanceof QuotaExceededError) {
              sendJson(res, err.status, {
                error: err.message,
                code: err.code,
                quotaBytes: err.quotaBytes,
                usedBytes: err.usedBytes
              });
              return;
            }
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              sendJson(res, 404, { error: '回收站条目不存在' });
              return;
            }
            throw err;
          }
        }

        const spaceId = personalSpaceId;

        // Custom Markers Library (scoped by spaceId)
        if (pathname === '/api/markers') {
          if (method === 'GET') {
            const raw = await readMarkersLibrary(dataDir, spaceId);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(raw ?? '[]');
            return;
          }
          if (method === 'PUT') {
            const buf = await readBodyBuffer(req, 16 * 1024 * 1024);
            const text = buf.toString('utf8');
            JSON.parse(text); // validate JSON
            const meta = await writeMarkersLibrary(dataDir, text, spaceId);
            eventHub.publish(spaceId, {
              type: 'asset-updated',
              actorClientId,
              assetCategory: 'markers'
            });
            sendJson(res, 200, { ok: true, ...meta });
            return;
          }
        }

        // Custom Themes Library (scoped by spaceId)
        if (pathname === '/api/assets/themes') {
          if (method === 'GET') {
            const raw = await readThemesLibrary(dataDir, spaceId);
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(raw ?? '[]');
            return;
          }
          if (method === 'PUT') {
            const buf = await readBodyBuffer(req, 4 * 1024 * 1024);
            const text = buf.toString('utf8');
            const parsed = JSON.parse(text);
            if (!Array.isArray(parsed)) {
              sendJson(res, 400, { error: '主题库必须是 JSON 数组' });
              return;
            }
            const meta = await writeThemesLibrary(dataDir, text, spaceId);
            eventHub.publish(spaceId, {
              type: 'asset-updated',
              actorClientId,
              assetCategory: 'themes'
            });
            sendJson(res, 200, { ok: true, ...meta });
            return;
          }
        }

        // Custom Templates (scoped by spaceId)
        if (pathname === '/api/assets/templates' && method === 'GET') {
          const templates = await listUserTemplates(dataDir, spaceId);
          sendJson(res, 200, { templates });
          return;
        }

        if (pathname.startsWith('/api/assets/templates/')) {
          const rawName = pathname.slice('/api/assets/templates/'.length);
          try {
            if (method === 'GET') {
              const { data, etag, updatedAt } = await readUserTemplate(dataDir, rawName, spaceId);
              res.writeHead(200, {
                'Content-Type': 'application/xml; charset=utf-8',
                'Content-Length': data.length,
                ETag: `"${etag}"`,
                'X-MindFlowy-Updated-At': updatedAt
              });
              res.end(data);
              return;
            }
            if (method === 'PUT' || method === 'POST') {
              const buf = await readBodyBuffer(req, 16 * 1024 * 1024);
              const meta = await writeUserTemplate(dataDir, rawName, buf, spaceId);
              eventHub.publish(spaceId, {
                type: 'asset-updated',
                actorClientId,
                assetCategory: 'templates',
                path: meta.name
              });
              sendJson(res, 200, { ok: true, template: meta });
              return;
            }
            if (method === 'DELETE') {
              await deleteUserTemplate(dataDir, rawName, spaceId);
              eventHub.publish(spaceId, {
                type: 'asset-updated',
                actorClientId,
                assetCategory: 'templates',
                path: decodeURIComponent(rawName)
              });
              sendJson(res, 200, { ok: true });
              return;
            }
          } catch (err) {
            if (err instanceof InvalidPathError) {
              sendJson(res, 400, { error: err.message });
              return;
            }
            if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
              sendJson(res, 404, { error: '模板不存在' });
              return;
            }
            throw err;
          }
        }

        // Version History Snapshots (scoped by spaceId)
        if (pathname === '/api/assets/history') {
          if (method === 'GET') {
            const filePathFilter = urlObj.searchParams.get('filePath') || undefined;
            const snapshots = await listUserSnapshots(dataDir, spaceId, filePathFilter);
            sendJson(res, 200, { snapshots });
            return;
          }
          if (method === 'POST') {
            const body = await readJsonBody<{
              id?: string;
              filePath?: string;
              docTitle?: string;
              createdAt?: string;
              topicCount?: number;
              xmlContent?: string;
              source?: 'manual' | 'auto';
            }>(req, 16 * 1024 * 1024);
            if (!body.xmlContent) {
              sendJson(res, 400, { error: '缺少快照内容' });
              return;
            }
            const meta = await createUserSnapshot(
              dataDir,
              {
                id: body.id,
                filePath: body.filePath || `${body.docTitle || 'untitled'}.mm`,
                docTitle: body.docTitle || 'Untitled',
                createdAt: body.createdAt,
                topicCount: body.topicCount ?? 0,
                xmlContent: body.xmlContent,
                source: body.source === 'auto' ? 'auto' : body.source === 'manual' ? 'manual' : undefined
              },
              spaceId
            );
            eventHub.publish(spaceId, {
              type: 'asset-updated',
              actorClientId,
              assetCategory: 'history'
            });
            sendJson(res, 200, { ok: true, snapshot: meta });
            return;
          }
        }

        if (pathname.startsWith('/api/assets/history/')) {
          const snapId = decodeURIComponent(pathname.slice('/api/assets/history/'.length));
          if (method === 'GET') {
            const found = await readUserSnapshot(dataDir, snapId, spaceId);
            if (!found) {
              sendJson(res, 404, { error: '快照不存在' });
              return;
            }
            sendJson(res, 200, { snapshot: { ...found.meta, xmlContent: found.xmlContent } });
            return;
          }
          if (method === 'DELETE') {
            const deleted = await deleteUserSnapshot(dataDir, snapId, spaceId);
            sendJson(res, deleted ? 200 : 404, { ok: deleted });
            return;
          }
        }

        // Global Server Plugins (readable by all authenticated users)
        if (pathname === '/api/plugins' && method === 'GET') {
          const plugins = await listServerPlugins(dataDir);
          sendJson(res, 200, { plugins });
          return;
        }

        // Shares (management scoped by ownerUserId in multi-user mode; gated by canShare)
        if (pathname === '/api/shares') {
          if (method === 'GET') {
            const shares = await listShareRecords(dataDir, spaceId);
            sendJson(res, 200, { shares });
            return;
          }
          if (method === 'POST') {
            if (!canUserShare(authCtx.user)) {
              sendJson(res, 403, {
                error: '您的账号未被授权创建公开分享链接',
                code: 'SHARE_PERMISSION_DENIED'
              });
              return;
            }
            const body = await readJsonBody<{
              title?: string;
              htmlContent?: string;
              password?: string;
              expiresInDays?: number;
              sourcePath?: string;
              sourceSpaceId?: string;
            }>(req, 16 * 1024 * 1024);
            if (!body.htmlContent) {
              sendJson(res, 400, { error: '缺少分享页面内容' });
              return;
            }
            const share = await createShareRecord(dataDir, {
              title: body.title || 'MindFlowy Share',
              htmlContent: body.htmlContent,
              password: body.password,
              expiresInDays: body.expiresInDays,
              ownerUserId: spaceId,
              sourcePath: body.sourcePath,
              sourceSpaceId: body.sourceSpaceId
            });
            eventHub.publish(spaceId, {
              type: 'share-updated',
              actorClientId,
              shareId: share.id,
              path: share.sourcePath
            });
            sendJson(res, 200, { ok: true, share, url: `/s/${share.id}` });
            return;
          }
        }

        if (pathname.startsWith('/api/shares/')) {
          const shareId = pathname.slice('/api/shares/'.length);
          if (method === 'PUT') {
            if (!canUserShare(authCtx.user)) {
              sendJson(res, 403, {
                error: '您的账号未被授权更新公开分享链接',
                code: 'SHARE_PERMISSION_DENIED'
              });
              return;
            }
            const body = await readJsonBody<{
              title?: string;
              htmlContent?: string;
              password?: string | null;
              expiresInDays?: number;
              sourcePath?: string;
              sourceSpaceId?: string;
            }>(req, 16 * 1024 * 1024);
            if (!body.htmlContent) {
              sendJson(res, 400, { error: '缺少分享页面内容' });
              return;
            }
            const updated = await updateShareRecord(
              dataDir,
              shareId,
              {
                title: body.title,
                htmlContent: body.htmlContent,
                password: body.password,
                expiresInDays: body.expiresInDays,
                sourcePath: body.sourcePath,
                sourceSpaceId: body.sourceSpaceId
              },
              spaceId
            );
            if (!updated) {
              sendJson(res, 404, { error: '分享链接不存在或无权更新' });
              return;
            }
            eventHub.publish(spaceId, {
              type: 'share-updated',
              actorClientId,
              shareId: updated.id,
              path: updated.sourcePath
            });
            sendJson(res, 200, { ok: true, share: updated, url: `/s/${updated.id}` });
            return;
          }
          if (method === 'DELETE') {
            const deleted = await deleteShareRecord(dataDir, shareId, spaceId);
            if (deleted) {
              eventHub.publish(spaceId, {
                type: 'share-updated',
                actorClientId,
                shareId
              });
            }
            sendJson(res, deleted ? 200 : 404, { ok: deleted });
            return;
          }
        }

        if (pathname.startsWith('/api/ai/')) {
          if (!canUserUseAI(authCtx.user)) {
            if (pathname === '/api/ai/config' && method === 'GET') {
              sendJson(res, 200, { serverManagedAvailable: false, deniedByPermission: true });
              return;
            }
            sendJson(res, 403, {
              error: '您的账号未被授权使用服务端托管 AI',
              code: 'AI_PERMISSION_DENIED'
            });
            return;
          }
          const handled = await handleAIRoute(pathname, method, req, res);
          if (handled) return;
        }

        sendJson(res, 404, { error: 'API 路径不存在' });
        return;
      }

      // Static Web Serving (dist-web/)
      if (webDir && existsSync(webDir)) {
        const safeRel = path
          .normalize(pathname === '/' ? '/index.html' : pathname)
          .replace(/^(\.\.[/\\])+/, '');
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

function extractCookieToken(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === 'mf_token' || key === 'mf_session' || key === 'mindflowy_token') {
      const val = decodeURIComponent(part.slice(eqIdx + 1).trim());
      if (val) return val;
    }
  }
  return null;
}

export function createMindFlowyServer(options: MindFlowyServerOptions): http.Server {
  const { dataDir, accessToken } = options;
  const authMode = resolveEffectiveAuthMode(options);

  const collabRooms = new CollabRoomManager({
    persistence: {
      loadWorkbook: async (spaceId, relPath): Promise<Workbook | null> => {
        try {
          const { data } = await readMindmapFileWithMeta(dataDir, relPath, spaceId);
          const lower = relPath.toLowerCase();
          if (lower.endsWith('.xmind')) {
            const wb = await importFromXMind(new Uint8Array(data));
            wb.filePath = relPath;
            return wb;
          }
          const wb = importFromFreeMindMM(data.toString('utf8'));
          wb.filePath = relPath;
          return wb;
        } catch (err) {
          if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
            return null;
          }
          return null;
        }
      },
      saveWorkbook: async (spaceId, relPath, workbook): Promise<void> => {
        const lower = relPath.toLowerCase();
        if (lower.endsWith('.xmind')) {
          const bytes = await exportToXMind(workbook);
          await writeMindmapFile(dataDir, relPath, Buffer.from(bytes), { spaceId });
          return;
        }
        const xml = exportToFreeMindMM(workbook, { includeHook: true });
        await writeMindmapFile(dataDir, relPath, Buffer.from(xml, 'utf8'), { spaceId });
      }
    }
  });

  const server = http.createServer(createMindFlowyHandler(options));

  server.on('upgrade', (req, socket, head) => {
    void (async () => {
      try {
        const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
        if (urlObj.pathname !== '/api/collab/ws') {
          socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        // Authenticate via Bearer header, session cookie, or ?token=... query parameter
        const queryToken = urlObj.searchParams.get('token')?.trim() || '';
        const cookieToken = extractCookieToken(req.headers.cookie);
        const fallbackToken = queryToken || cookieToken;
        const authReq =
          !req.headers.authorization && fallbackToken
            ? ({
                headers: {
                  ...req.headers,
                  authorization: `Bearer ${fallbackToken}`
                }
              } as IncomingMessage)
            : req;

        const authCtx = await resolveAuthContext(authReq, { dataDir, authMode, accessToken });
        if (!authCtx) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        const relPath = (
          urlObj.searchParams.get('filePath') ||
          urlObj.searchParams.get('path') ||
          ''
        ).trim();
        if (!relPath) {
          socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }

        const personalSpaceId = authCtx.user?.id;
        const requestedSpaceId = (urlObj.searchParams.get('spaceId') || '').trim();
        let targetSpaceId: string | undefined = personalSpaceId;
        let canWrite = true;

        if (
          requestedSpaceId &&
          requestedSpaceId !== 'personal' &&
          requestedSpaceId !== personalSpaceId
        ) {
          if (authMode !== 'multi-user' || !authCtx.user) {
            socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            socket.destroy();
            return;
          }
          try {
            const access = await getTeamSpaceAccess(dataDir, requestedSpaceId, authCtx.user);
            await ensureDataDirs(dataDir, access.space.id);
            targetSpaceId = access.space.id;
            canWrite = access.canWrite;
          } catch (err) {
            const status = err instanceof SpaceError ? err.status : 403;
            const statusText = status === 404 ? 'Not Found' : 'Forbidden';
            socket.write(`HTTP/1.1 ${status} ${statusText}\r\nConnection: close\r\n\r\n`);
            socket.destroy();
            return;
          }
        } else if (personalSpaceId) {
          await ensureDataDirs(dataDir, personalSpaceId);
        }

        // Allow client to voluntarily request read-only mode (never escalate privileges)
        if (urlObj.searchParams.get('readOnly') === '1' || urlObj.searchParams.get('readOnly') === 'true') {
          canWrite = false;
        }

        const conn = handleWebSocketUpgrade(req, socket, head);
        if (!conn) return;

        collabRooms.attachConnection(conn, {
          spaceId: targetSpaceId,
          relPath,
          userId: authCtx.user?.id,
          displayName: authCtx.user?.displayName || authCtx.user?.username,
          canWrite
        });
      } catch {
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
          socket.destroy();
        }
      }
    })();
  });

  server.on('close', () => {
    void collabRooms.dispose();
  });

  return server;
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

  const rawAuthMode = (process.env.MINDFLOWY_AUTH_MODE || '').trim().toLowerCase();
  const authMode: AuthMode =
    rawAuthMode === 'multi-user' || rawAuthMode === 'token' || rawAuthMode === 'none'
      ? rawAuthMode
      : accessToken
        ? 'token'
        : 'multi-user';
  const allowRegistration = process.env.MINDFLOWY_ALLOW_REGISTRATION === 'true';

  ensureDataDirs(dataDir).then(async () => {
    if (authMode === 'multi-user') {
      const bootstrapped = await ensureEnvAdminBootstrap(dataDir, {
        username: process.env.MINDFLOWY_ADMIN_USERNAME,
        password: process.env.MINDFLOWY_ADMIN_PASSWORD,
        displayName: process.env.MINDFLOWY_ADMIN_DISPLAY_NAME
      });
      if (bootstrapped) {
        await migrateLegacyDataToSpace(dataDir, bootstrapped.id);
        console.log(`Initialized admin account "${bootstrapped.username}" from environment variables.`);
      }
    }

    const server = createMindFlowyServer({
      dataDir,
      webDir,
      accessToken,
      authMode,
      allowRegistration
    });
    server.listen(port, host, () => {
      console.log(
        `MindFlowy self-hosted server listening at http://${host}:${port} (data: ${dataDir}, auth: ${authMode})`
      );
    });
  });
}
