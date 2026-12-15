import {
  createHash,
  randomBytes,
  scrypt as scryptCb,
  timingSafeEqual
} from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyTotpCode
} from './totp';

export type AuthMode = 'multi-user' | 'token' | 'none';
export type UserRole = 'admin' | 'member';

export interface UserPermissions {
  canUseAI: boolean;
  canShare: boolean;
  canCreateSpaces: boolean;
}

export const DEFAULT_USER_PERMISSIONS: UserPermissions = {
  canUseAI: true,
  canShare: true,
  canCreateSpaces: true
};

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  disabled: boolean;
  permissions: UserPermissions;
  quotaBytes: number | null;
  totpEnabled: boolean;
  ssoLinked: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface DirectoryUser {
  id: string;
  username: string;
  displayName: string;
}

export interface PublicSessionInfo {
  id: string;
  deviceName: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface InviteRecord {
  id: string;
  code: string;
  role: UserRole;
  permissions: UserPermissions;
  quotaBytes: number | null;
  maxUses: number;
  usedCount: number;
  note?: string;
  createdByUserId: string;
  createdByUsername: string;
  createdAt: string;
  expiresAt?: string;
  revoked: boolean;
}

interface OidcIdentityLink {
  issuer: string;
  sub: string;
  email?: string;
}

interface StoredUserRecord
  extends Omit<PublicUser, 'permissions' | 'quotaBytes' | 'totpEnabled' | 'ssoLinked'> {
  permissions?: Partial<UserPermissions>;
  quotaBytes?: number | null;
  passwordHash: string;
  totpEnabled?: boolean;
  totpSecret?: string;
  pendingTotpSecret?: string;
  totpRecoveryCodeHashes?: string[];
  oidcIdentities?: OidcIdentityLink[];
  ssoOnly?: boolean;
}

interface StoredSessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  deviceName: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string;
}

export interface AuthContext {
  mode: AuthMode;
  user?: PublicUser;
  tokenHash?: string;
}

export interface AuthSessionResult {
  user: PublicUser;
  token: string;
  expiresAt: string;
}

export interface TwoFactorChallengeResult {
  requires2FA: true;
  challengeToken: string;
  user: PublicUser;
}

export type LoginResult = AuthSessionResult | TwoFactorChallengeResult;

export class AuthError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'AuthError';
    this.status = status;
    this.code = code;
  }
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,31}$/;
const SESSION_TTL_DAYS = 30;
const MAX_SESSIONS_PER_USER = 32;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 10;

const SESSION_TOUCH_INTERVAL_MS = 60_000;
const TWO_FA_CHALLENGE_TTL_MS = 5 * 60 * 1000;
const authDirLocks = new Map<string, Promise<unknown>>();
const loginAttempts = new Map<string, number[]>();
const sessionLastTouched = new Map<string, number>();
const twoFactorChallenges = new Map<
  string,
  { userId: string; username: string; expiresAt: number }
>();

function withAuthLock<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dataDir);
  const prev = authDirLocks.get(key) || Promise.resolve();
  const result = prev.then(fn);
  const tail = result.then(
    () => undefined,
    () => undefined
  );
  authDirLocks.set(key, tail);
  void tail.then(() => {
    if (authDirLocks.get(key) === tail) {
      authDirLocks.delete(key);
    }
  });
  return result;
}

function scryptAsync(password: string, salt: string, keylen: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(password, salt, keylen, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt$16384$8$1$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, , , , salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    const derived = await scryptAsync(password, salt, expectedBuf.length);
    if (derived.length !== expectedBuf.length) return false;
    return timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(`mf-session:${token}`).digest('hex');
}

export function normalizeUsername(raw: string): string {
  const clean = raw.trim().toLowerCase();
  if (!USERNAME_RE.test(clean)) {
    throw new AuthError(
      400,
      'INVALID_USERNAME',
      '用户名需为 2-32 位小写字母、数字或 . _ -，且以字母或数字开头'
    );
  }
  return clean;
}

export function validatePassword(raw: string): void {
  if (typeof raw !== 'string' || raw.length < 6 || raw.length > 128) {
    throw new AuthError(400, 'INVALID_PASSWORD', '密码长度需在 6 至 128 位之间');
  }
}

export function normalizeUserPermissions(
  raw?: Partial<UserPermissions> | null,
  base: UserPermissions = DEFAULT_USER_PERMISSIONS
): UserPermissions {
  return {
    canUseAI: typeof raw?.canUseAI === 'boolean' ? raw.canUseAI : base.canUseAI,
    canShare: typeof raw?.canShare === 'boolean' ? raw.canShare : base.canShare,
    canCreateSpaces:
      typeof raw?.canCreateSpaces === 'boolean' ? raw.canCreateSpaces : base.canCreateSpaces
  };
}

export function normalizeQuotaBytes(raw?: number | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (!Number.isFinite(raw) || raw <= 0) return null;
  return Math.floor(raw);
}

export function canUserUseAI(user?: PublicUser | null): boolean {
  if (!user) return true;
  if (user.role === 'admin') return true;
  return user.permissions.canUseAI;
}

export function canUserShare(user?: PublicUser | null): boolean {
  if (!user) return true;
  if (user.role === 'admin') return true;
  return user.permissions.canShare;
}

export function canUserCreateSpaces(user?: PublicUser | null): boolean {
  if (!user) return true;
  if (user.role === 'admin') return true;
  return user.permissions.canCreateSpaces;
}

function normalizeDisplayName(raw: string | undefined, fallback: string): string {
  const clean = (raw || '').trim().slice(0, 64);
  return clean || fallback;
}

function toPublicUser(rec: StoredUserRecord): PublicUser {
  return {
    id: rec.id,
    username: rec.username,
    displayName: rec.displayName,
    role: rec.role,
    disabled: Boolean(rec.disabled),
    permissions: normalizeUserPermissions(rec.permissions),
    quotaBytes: normalizeQuotaBytes(rec.quotaBytes),
    totpEnabled: Boolean(rec.totpEnabled && rec.totpSecret),
    ssoLinked: Boolean(rec.oidcIdentities && rec.oidcIdentities.length > 0),
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt
  };
}

function getAuthDir(dataDir: string): string {
  return path.join(dataDir, 'auth');
}

async function atomicWriteJson(targetPath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, targetPath);
}

async function readUsersRaw(dataDir: string): Promise<StoredUserRecord[]> {
  try {
    const raw = await readFile(path.join(getAuthDir(dataDir), 'users.json'), 'utf8');
    const parsed = JSON.parse(raw) as StoredUserRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeUsersRaw(dataDir: string, users: StoredUserRecord[]): Promise<void> {
  await atomicWriteJson(path.join(getAuthDir(dataDir), 'users.json'), users);
}

async function readSessionsRaw(dataDir: string): Promise<StoredSessionRecord[]> {
  try {
    const raw = await readFile(path.join(getAuthDir(dataDir), 'sessions.json'), 'utf8');
    const parsed = JSON.parse(raw) as StoredSessionRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSessionsRaw(dataDir: string, sessions: StoredSessionRecord[]): Promise<void> {
  await atomicWriteJson(path.join(getAuthDir(dataDir), 'sessions.json'), sessions);
}

async function readInvitesRaw(dataDir: string): Promise<InviteRecord[]> {
  try {
    const raw = await readFile(path.join(getAuthDir(dataDir), 'invites.json'), 'utf8');
    const parsed = JSON.parse(raw) as InviteRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeInvitesRaw(dataDir: string, invites: InviteRecord[]): Promise<void> {
  await atomicWriteJson(path.join(getAuthDir(dataDir), 'invites.json'), invites);
}

function generateInviteCodeString(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += chars[bytes[i] % chars.length];
  }
  return `MF-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function touchSessionLastUsedAsync(dataDir: string, tokenHash: string): void {
  const now = Date.now();
  const prev = sessionLastTouched.get(tokenHash) || 0;
  if (now - prev < SESSION_TOUCH_INTERVAL_MS) return;
  sessionLastTouched.set(tokenHash, now);
  const nowIso = new Date(now).toISOString();
  void withAuthLock(dataDir, async () => {
    const sessions = await readSessionsRaw(dataDir);
    const target = sessions.find((s) => s.tokenHash === tokenHash);
    if (!target) return;
    target.lastUsedAt = nowIso;
    await writeSessionsRaw(dataDir, sessions);
  }).catch(() => {
    // non-fatal best-effort touch
  });
}

function pruneExpiredSessions(sessions: StoredSessionRecord[], nowMs = Date.now()): StoredSessionRecord[] {
  return sessions.filter((s) => {
    const exp = Date.parse(s.expiresAt);
    return Number.isFinite(exp) && exp > nowMs;
  });
}

async function issueSessionUnlocked(
  dataDir: string,
  userId: string,
  deviceName = 'MindFlowy Client'
): Promise<{ token: string; expiresAt: string; tokenHash: string }> {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_DAYS * 86_400_000).toISOString();
  const token = `mfu_${randomBytes(32).toString('base64url')}`;
  const tokenHash = hashSessionToken(token);
  const existing = pruneExpiredSessions(await readSessionsRaw(dataDir), now.getTime());

  const userSessions = existing.filter((s) => s.userId === userId);
  const otherSessions = existing.filter((s) => s.userId !== userId);
  const trimmedUserSessions = userSessions.slice(-(MAX_SESSIONS_PER_USER - 1));

  const nextRec: StoredSessionRecord = {
    id: `ses_${randomBytes(6).toString('hex')}`,
    tokenHash,
    userId,
    deviceName: (deviceName || 'MindFlowy Client').trim().slice(0, 80),
    createdAt: now.toISOString(),
    expiresAt,
    lastUsedAt: now.toISOString()
  };

  await writeSessionsRaw(dataDir, [...otherSessions, ...trimmedUserSessions, nextRec]);
  return { token, expiresAt, tokenHash };
}

function checkLoginRateLimit(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  if (recent.length === 0) {
    loginAttempts.delete(key);
    return;
  }
  loginAttempts.set(key, recent);
  if (recent.length >= MAX_LOGIN_ATTEMPTS) {
    throw new AuthError(429, 'RATE_LIMITED', '登录失败次数过多，请稍后再试');
  }
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  recent.push(now);
  loginAttempts.set(key, recent);
}

function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

export function resetAuthRateLimitsForTests(): void {
  loginAttempts.clear();
  twoFactorChallenges.clear();
}

function issueTwoFactorChallenge(user: StoredUserRecord): TwoFactorChallengeResult {
  const now = Date.now();
  for (const [k, v] of twoFactorChallenges.entries()) {
    if (v.expiresAt <= now) twoFactorChallenges.delete(k);
  }
  const challengeToken = `mf2fa_${randomBytes(24).toString('base64url')}`;
  twoFactorChallenges.set(challengeToken, {
    userId: user.id,
    username: user.username,
    expiresAt: now + TWO_FA_CHALLENGE_TTL_MS
  });
  return {
    requires2FA: true,
    challengeToken,
    user: toPublicUser(user)
  };
}

function verifyAndConsumeTotpOrRecovery(user: StoredUserRecord, code: string): boolean {
  if (user.totpSecret && verifyTotpCode(user.totpSecret, code)) {
    return true;
  }
  if (Array.isArray(user.totpRecoveryCodeHashes) && user.totpRecoveryCodeHashes.length > 0) {
    const h = hashRecoveryCode(code);
    const idx = user.totpRecoveryCodeHashes.indexOf(h);
    if (idx !== -1) {
      user.totpRecoveryCodeHashes.splice(idx, 1);
      return true;
    }
  }
  return false;
}

export function extractBearerToken(req: IncomingMessage): string | null {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token || null;
}

/** Legacy single-token check kept for backward compatibility. */
export function isAuthorized(req: IncomingMessage, accessToken?: string): boolean {
  if (!accessToken) return true;
  const provided = extractBearerToken(req);
  if (!provided) return false;
  const expectedBuf = Buffer.from(accessToken, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export async function hasAnyUser(dataDir: string): Promise<boolean> {
  const users = await readUsersRaw(dataDir);
  return users.length > 0;
}

export async function resolveAuthContext(
  req: IncomingMessage,
  opts: { dataDir: string; authMode: AuthMode; accessToken?: string }
): Promise<AuthContext | null> {
  if (opts.authMode === 'none') {
    return { mode: 'none' };
  }
  if (opts.authMode === 'token') {
    return isAuthorized(req, opts.accessToken) ? { mode: 'token' } : null;
  }

  const token = extractBearerToken(req);
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const [sessions, users] = await Promise.all([
    readSessionsRaw(opts.dataDir),
    readUsersRaw(opts.dataDir)
  ]);

  const nowMs = Date.now();
  const session = sessions.find(
    (s) => s.tokenHash === tokenHash && Date.parse(s.expiresAt) > nowMs
  );
  if (!session) return null;

  const user = users.find((u) => u.id === session.userId);
  if (!user || user.disabled) return null;

  touchSessionLastUsedAsync(opts.dataDir, tokenHash);

  return {
    mode: 'multi-user',
    user: toPublicUser(user),
    tokenHash
  };
}

export async function setupInitialAdmin(
  dataDir: string,
  input: { username: string; password: string; displayName?: string; deviceName?: string }
): Promise<AuthSessionResult> {
  const username = normalizeUsername(input.username);
  validatePassword(input.password);
  const displayName = normalizeDisplayName(input.displayName, username);

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    if (users.length > 0) {
      throw new AuthError(409, 'ALREADY_INITIALIZED', '服务端管理员已完成初始化');
    }

    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(input.password);
    const adminRec: StoredUserRecord = {
      id: `usr_${randomBytes(8).toString('hex')}`,
      username,
      displayName,
      role: 'admin',
      disabled: false,
      permissions: { ...DEFAULT_USER_PERMISSIONS },
      quotaBytes: null,
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    await writeUsersRaw(dataDir, [adminRec]);
    const session = await issueSessionUnlocked(dataDir, adminRec.id, input.deviceName);
    return {
      user: toPublicUser(adminRec),
      token: session.token,
      expiresAt: session.expiresAt
    };
  });
}

export async function ensureEnvAdminBootstrap(
  dataDir: string,
  input: { username?: string; password?: string; displayName?: string }
): Promise<PublicUser | null> {
  const rawUser = (input.username || '').trim();
  const rawPass = input.password || '';
  if (!rawUser || !rawPass) return null;

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    if (users.length > 0) return null;
    const username = normalizeUsername(rawUser);
    validatePassword(rawPass);
    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(rawPass);
    const adminRec: StoredUserRecord = {
      id: `usr_${randomBytes(8).toString('hex')}`,
      username,
      displayName: normalizeDisplayName(input.displayName, username),
      role: 'admin',
      disabled: false,
      permissions: { ...DEFAULT_USER_PERMISSIONS },
      quotaBytes: null,
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    await writeUsersRaw(dataDir, [adminRec]);
    return toPublicUser(adminRec);
  });
}

export async function loginWithPassword(
  dataDir: string,
  input: { username: string; password: string; deviceName?: string; clientKey?: string }
): Promise<LoginResult> {
  const cleanUsername = (input.username || '').trim().toLowerCase();
  const rateKey = `${input.clientKey || 'local'}:${cleanUsername || '_'}`;
  checkLoginRateLimit(rateKey);

  if (!cleanUsername || typeof input.password !== 'string' || !input.password) {
    recordLoginFailure(rateKey);
    throw new AuthError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
  }

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.username === cleanUsername);
    if (!user) {
      recordLoginFailure(rateKey);
      throw new AuthError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }
    const ok = await verifyPassword(input.password, user.passwordHash);
    if (!ok) {
      recordLoginFailure(rateKey);
      throw new AuthError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    }
    if (user.disabled) {
      throw new AuthError(403, 'USER_DISABLED', '该账号已被管理员禁用');
    }

    clearLoginFailures(rateKey);
    if (user.totpEnabled && user.totpSecret) {
      return issueTwoFactorChallenge(user);
    }

    const session = await issueSessionUnlocked(dataDir, user.id, input.deviceName);
    return {
      user: toPublicUser(user),
      token: session.token,
      expiresAt: session.expiresAt
    };
  });
}

export async function completeTwoFactorLogin(
  dataDir: string,
  input: { challengeToken: string; code: string; deviceName?: string; clientKey?: string }
): Promise<AuthSessionResult> {
  const cleanChallenge = (input.challengeToken || '').trim();
  const challenge = twoFactorChallenges.get(cleanChallenge);
  if (!challenge || challenge.expiresAt <= Date.now()) {
    twoFactorChallenges.delete(cleanChallenge);
    throw new AuthError(401, 'INVALID_2FA_CHALLENGE', '二次验证会话已过期，请重新登录');
  }

  const rateKey = `${input.clientKey || 'local'}:2fa:${challenge.username}`;
  checkLoginRateLimit(rateKey);

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === challenge.userId);
    if (!user || user.disabled || !user.totpEnabled || !user.totpSecret) {
      twoFactorChallenges.delete(cleanChallenge);
      throw new AuthError(401, 'INVALID_2FA_CHALLENGE', '账号状态异常，请重新登录');
    }

    const prevRecoveryLen = user.totpRecoveryCodeHashes?.length || 0;
    const valid = verifyAndConsumeTotpOrRecovery(user, input.code || '');
    if (!valid) {
      recordLoginFailure(rateKey);
      throw new AuthError(401, 'INVALID_2FA_CODE', '验证码或恢复码不正确');
    }

    clearLoginFailures(rateKey);
    twoFactorChallenges.delete(cleanChallenge);
    if ((user.totpRecoveryCodeHashes?.length || 0) !== prevRecoveryLen) {
      user.updatedAt = new Date().toISOString();
      await writeUsersRaw(dataDir, users);
    }

    const session = await issueSessionUnlocked(dataDir, user.id, input.deviceName);
    return {
      user: toPublicUser(user),
      token: session.token,
      expiresAt: session.expiresAt
    };
  });
}

export async function beginTotpSetup(
  dataDir: string,
  userId: string
): Promise<{ secret: string; otpauthUri: string; issuer: string; accountName: string }> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    const secret = generateTotpSecret(20);
    user.pendingTotpSecret = secret;
    user.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);

    return {
      secret,
      issuer: 'MindFlowy',
      accountName: user.username,
      otpauthUri: buildOtpAuthUri({
        issuer: 'MindFlowy',
        accountName: user.username,
        secret
      })
    };
  });
}

export async function confirmTotpEnable(
  dataDir: string,
  userId: string,
  code: string
): Promise<{ user: PublicUser; recoveryCodes: string[] }> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    if (!user.pendingTotpSecret) {
      throw new AuthError(400, 'TOTP_NOT_INITIALIZED', '请先初始化双因素认证密钥');
    }
    if (!verifyTotpCode(user.pendingTotpSecret, code || '')) {
      throw new AuthError(400, 'INVALID_2FA_CODE', '动态验证码不正确，请确认设备时间并重试');
    }

    const recoveryCodes = generateRecoveryCodes(8);
    user.totpSecret = user.pendingTotpSecret;
    delete user.pendingTotpSecret;
    user.totpEnabled = true;
    user.totpRecoveryCodeHashes = recoveryCodes.map(hashRecoveryCode);
    user.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);

    return {
      user: toPublicUser(user),
      recoveryCodes
    };
  });
}

export async function disableTotp(
  dataDir: string,
  userId: string,
  input: { currentPassword?: string; code: string }
): Promise<PublicUser> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    if (!user.totpEnabled || !user.totpSecret) {
      return toPublicUser(user);
    }
    if (!user.ssoOnly) {
      const pwdOk = await verifyPassword(input.currentPassword || '', user.passwordHash);
      if (!pwdOk) {
        throw new AuthError(401, 'INVALID_CREDENTIALS', '当前密码不正确');
      }
    }
    if (!verifyAndConsumeTotpOrRecovery(user, input.code || '')) {
      throw new AuthError(400, 'INVALID_2FA_CODE', '验证码或恢复码不正确');
    }

    user.totpEnabled = false;
    delete user.totpSecret;
    delete user.pendingTotpSecret;
    delete user.totpRecoveryCodeHashes;
    user.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);

    return toPublicUser(user);
  });
}

export async function loginOrProvisionOidcUser(
  dataDir: string,
  claims: {
    issuer: string;
    sub: string;
    username: string;
    displayName: string;
    email?: string;
    isAdminGroup?: boolean;
  },
  opts: { autoProvision: boolean; defaultRole: UserRole }
): Promise<{ user: PublicUser; created: boolean }> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    let target = users.find((u) =>
      u.oidcIdentities?.some((id) => id.issuer === claims.issuer && id.sub === claims.sub)
    );

    if (!target) {
      const cleanName = claims.username.toLowerCase();
      target = users.find((u) => u.username === cleanName);
      if (target) {
        if (!target.oidcIdentities) target.oidcIdentities = [];
        target.oidcIdentities.push({
          issuer: claims.issuer,
          sub: claims.sub,
          ...(claims.email ? { email: claims.email } : {})
        });
        target.updatedAt = new Date().toISOString();
        await writeUsersRaw(dataDir, users);
      }
    }

    if (target) {
      if (target.disabled) {
        throw new AuthError(403, 'USER_DISABLED', '该账号已被管理员禁用');
      }
      return { user: toPublicUser(target), created: false };
    }

    const isFirstUser = users.length === 0;
    if (!isFirstUser && !opts.autoProvision) {
      throw new AuthError(
        403,
        'OIDC_USER_NOT_PROVISIONED',
        '服务端已关闭 SSO 自动建号，请联系管理员先为您创建对应账号'
      );
    }

    // Ensure unique username
    let candidate = claims.username.toLowerCase();
    if (!USERNAME_RE.test(candidate)) {
      candidate = `sso_${randomBytes(4).toString('hex')}`;
    }
    const existingNames = new Set(users.map((u) => u.username));
    while (existingNames.has(candidate)) {
      candidate = `${claims.username.slice(0, 22)}_${randomBytes(2).toString('hex')}`;
    }

    const nowIso = new Date().toISOString();
    const role: UserRole =
      isFirstUser || claims.isAdminGroup || opts.defaultRole === 'admin' ? 'admin' : 'member';
    const randomPass = randomBytes(32).toString('hex');
    const rec: StoredUserRecord = {
      id: `usr_${randomBytes(8).toString('hex')}`,
      username: candidate,
      displayName: normalizeDisplayName(claims.displayName, candidate),
      role,
      disabled: false,
      permissions: { ...DEFAULT_USER_PERMISSIONS },
      quotaBytes: null,
      passwordHash: await hashPassword(randomPass),
      ssoOnly: true,
      oidcIdentities: [
        {
          issuer: claims.issuer,
          sub: claims.sub,
          ...(claims.email ? { email: claims.email } : {})
        }
      ],
      createdAt: nowIso,
      updatedAt: nowIso
    };
    users.push(rec);
    await writeUsersRaw(dataDir, users);
    return { user: toPublicUser(rec), created: true };
  });
}

export async function issueSessionOrChallengeForUserId(
  dataDir: string,
  userId: string,
  deviceName = 'MindFlowy SSO'
): Promise<LoginResult> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    if (user.disabled) {
      throw new AuthError(403, 'USER_DISABLED', '该账号已被管理员禁用');
    }
    if (user.totpEnabled && user.totpSecret) {
      return issueTwoFactorChallenge(user);
    }
    const session = await issueSessionUnlocked(dataDir, user.id, deviceName);
    return {
      user: toPublicUser(user),
      token: session.token,
      expiresAt: session.expiresAt
    };
  });
}

export async function registerUser(
  dataDir: string,
  input: {
    username: string;
    password: string;
    displayName?: string;
    deviceName?: string;
    inviteCode?: string;
    allowOpenRegistration?: boolean;
  }
): Promise<AuthSessionResult> {
  const username = normalizeUsername(input.username);
  validatePassword(input.password);
  const displayName = normalizeDisplayName(input.displayName, username);
  const cleanInvite = (input.inviteCode || '').trim().toUpperCase();

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    if (users.length === 0) {
      throw new AuthError(409, 'SETUP_REQUIRED', '请先初始化管理员账号');
    }
    if (users.some((u) => u.username === username)) {
      throw new AuthError(409, 'USERNAME_EXISTS', '该用户名已被占用');
    }

    let assignedRole: UserRole = 'member';
    let assignedPermissions: UserPermissions = { ...DEFAULT_USER_PERMISSIONS };
    let assignedQuota: number | null = null;
    let matchedInvite: InviteRecord | null = null;
    let allInvites: InviteRecord[] = [];

    if (cleanInvite) {
      allInvites = await readInvitesRaw(dataDir);
      matchedInvite =
        allInvites.find((inv) => inv.code.toUpperCase() === cleanInvite) || null;
      if (!matchedInvite || matchedInvite.revoked) {
        throw new AuthError(400, 'INVALID_INVITE', '邀请码无效或已被撤销');
      }
      if (matchedInvite.expiresAt && Date.parse(matchedInvite.expiresAt) <= Date.now()) {
        throw new AuthError(400, 'INVITE_EXPIRED', '邀请码已过期');
      }
      if (matchedInvite.usedCount >= matchedInvite.maxUses) {
        throw new AuthError(400, 'INVITE_EXHAUSTED', '邀请码使用次数已达上限');
      }
      assignedRole = matchedInvite.role === 'admin' ? 'admin' : 'member';
      assignedPermissions = normalizeUserPermissions(matchedInvite.permissions);
      assignedQuota = normalizeQuotaBytes(matchedInvite.quotaBytes);
    } else if (input.allowOpenRegistration === false) {
      throw new AuthError(
        403,
        'REGISTRATION_DISABLED',
        '当前服务端已关闭公开注册，请凭管理员邀请码注册'
      );
    }

    const nowIso = new Date().toISOString();
    const passwordHash = await hashPassword(input.password);
    const rec: StoredUserRecord = {
      id: `usr_${randomBytes(8).toString('hex')}`,
      username,
      displayName,
      role: assignedRole,
      disabled: false,
      permissions: assignedPermissions,
      quotaBytes: assignedQuota,
      passwordHash,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    users.push(rec);
    await writeUsersRaw(dataDir, users);

    if (matchedInvite) {
      matchedInvite.usedCount += 1;
      await writeInvitesRaw(dataDir, allInvites);
    }

    const session = await issueSessionUnlocked(dataDir, rec.id, input.deviceName);
    return {
      user: toPublicUser(rec),
      token: session.token,
      expiresAt: session.expiresAt
    };
  });
}

export async function revokeSession(dataDir: string, token: string): Promise<boolean> {
  const targetHash = hashSessionToken(token);
  return withAuthLock(dataDir, async () => {
    const sessions = await readSessionsRaw(dataDir);
    const next = sessions.filter((s) => s.tokenHash !== targetHash);
    if (next.length === sessions.length) return false;
    await writeSessionsRaw(dataDir, next);
    return true;
  });
}

export async function changeUserPassword(
  dataDir: string,
  userId: string,
  input: { currentPassword: string; newPassword: string; keepTokenHash?: string }
): Promise<void> {
  validatePassword(input.newPassword);
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    const ok = await verifyPassword(input.currentPassword || '', user.passwordHash);
    if (!ok) {
      throw new AuthError(401, 'INVALID_CREDENTIALS', '当前密码不正确');
    }
    user.passwordHash = await hashPassword(input.newPassword);
    user.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);

    const sessions = await readSessionsRaw(dataDir);
    const nextSessions = sessions.filter(
      (s) => s.userId !== userId || (input.keepTokenHash && s.tokenHash === input.keepTokenHash)
    );
    await writeSessionsRaw(dataDir, nextSessions);
  });
}

export async function listUsers(dataDir: string): Promise<PublicUser[]> {
  const users = await readUsersRaw(dataDir);
  return users.map(toPublicUser);
}

export async function listDirectoryUsers(
  dataDir: string,
  query?: string
): Promise<DirectoryUser[]> {
  const users = await readUsersRaw(dataDir);
  const q = (query || '').trim().toLowerCase();
  return users
    .filter((u) => !u.disabled)
    .filter(
      (u) =>
        !q ||
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q)
    )
    .map((u) => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName
    }));
}

export async function findUserByUsernameOrId(
  dataDir: string,
  identifier: string
): Promise<PublicUser | null> {
  const clean = identifier.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();
  const users = await readUsersRaw(dataDir);
  const match = users.find((u) => u.id === clean || u.username.toLowerCase() === lower);
  return match ? toPublicUser(match) : null;
}

export async function updateOwnProfile(
  dataDir: string,
  userId: string,
  input: { displayName?: string }
): Promise<PublicUser> {
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const user = users.find((u) => u.id === userId);
    if (!user) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    if (input.displayName !== undefined) {
      user.displayName = normalizeDisplayName(input.displayName, user.username);
    }
    user.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);
    return toPublicUser(user);
  });
}

export async function listUserSessions(
  dataDir: string,
  userId: string,
  currentTokenHash?: string
): Promise<PublicSessionInfo[]> {
  const nowMs = Date.now();
  const sessions = pruneExpiredSessions(await readSessionsRaw(dataDir), nowMs);
  return sessions
    .filter((s) => s.userId === userId)
    .sort((a, b) => b.lastUsedAt.localeCompare(a.lastUsedAt))
    .map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      createdAt: s.createdAt,
      lastUsedAt: s.lastUsedAt,
      expiresAt: s.expiresAt,
      isCurrent: Boolean(currentTokenHash && s.tokenHash === currentTokenHash)
    }));
}

export async function revokeSessionById(
  dataDir: string,
  userId: string,
  sessionId: string
): Promise<boolean> {
  return withAuthLock(dataDir, async () => {
    const sessions = await readSessionsRaw(dataDir);
    const next = sessions.filter((s) => !(s.userId === userId && s.id === sessionId));
    if (next.length === sessions.length) return false;
    await writeSessionsRaw(dataDir, next);
    return true;
  });
}

export async function revokeOtherSessions(
  dataDir: string,
  userId: string,
  keepTokenHash?: string
): Promise<number> {
  return withAuthLock(dataDir, async () => {
    const sessions = await readSessionsRaw(dataDir);
    let revokedCount = 0;
    const next = sessions.filter((s) => {
      if (s.userId !== userId) return true;
      if (keepTokenHash && s.tokenHash === keepTokenHash) return true;
      revokedCount += 1;
      return false;
    });
    if (revokedCount > 0) {
      await writeSessionsRaw(dataDir, next);
    }
    return revokedCount;
  });
}

export async function listInvites(dataDir: string): Promise<InviteRecord[]> {
  const invites = await readInvitesRaw(dataDir);
  return invites
    .map((inv) => ({
      ...inv,
      permissions: normalizeUserPermissions(inv.permissions),
      quotaBytes: normalizeQuotaBytes(inv.quotaBytes)
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function createInviteCode(
  dataDir: string,
  actor: Pick<PublicUser, 'id' | 'username'>,
  input: {
    role?: UserRole;
    permissions?: Partial<UserPermissions>;
    quotaBytes?: number | null;
    maxUses?: number;
    expiresInHours?: number;
    note?: string;
  }
): Promise<InviteRecord> {
  return withAuthLock(dataDir, async () => {
    const invites = await readInvitesRaw(dataDir);
    const existingCodes = new Set(invites.map((i) => i.code.toUpperCase()));
    let code = generateInviteCodeString();
    while (existingCodes.has(code)) {
      code = generateInviteCodeString();
    }

    const now = new Date();
    const maxUses = Number.isFinite(input.maxUses)
      ? Math.max(1, Math.min(500, Math.floor(input.maxUses!)))
      : 1;
    const expiresAt =
      input.expiresInHours && Number.isFinite(input.expiresInHours) && input.expiresInHours > 0
        ? new Date(now.getTime() + input.expiresInHours * 3_600_000).toISOString()
        : undefined;
    const note = (input.note || '').trim().slice(0, 80) || undefined;

    const record: InviteRecord = {
      id: `inv_${randomBytes(6).toString('hex')}`,
      code,
      role: input.role === 'admin' ? 'admin' : 'member',
      permissions: normalizeUserPermissions(input.permissions),
      quotaBytes: normalizeQuotaBytes(input.quotaBytes),
      maxUses,
      usedCount: 0,
      ...(note ? { note } : {}),
      createdByUserId: actor.id,
      createdByUsername: actor.username,
      createdAt: now.toISOString(),
      ...(expiresAt ? { expiresAt } : {}),
      revoked: false
    };

    invites.unshift(record);
    await writeInvitesRaw(dataDir, invites.slice(0, 200));
    return record;
  });
}

export async function revokeInviteCode(dataDir: string, inviteId: string): Promise<boolean> {
  return withAuthLock(dataDir, async () => {
    const invites = await readInvitesRaw(dataDir);
    const target = invites.find((i) => i.id === inviteId);
    if (!target) return false;
    target.revoked = true;
    await writeInvitesRaw(dataDir, invites);
    return true;
  });
}

export async function createUserByAdmin(
  dataDir: string,
  input: {
    username: string;
    password: string;
    displayName?: string;
    role?: UserRole;
    permissions?: Partial<UserPermissions>;
    quotaBytes?: number | null;
  }
): Promise<PublicUser> {
  const username = normalizeUsername(input.username);
  validatePassword(input.password);
  const displayName = normalizeDisplayName(input.displayName, username);
  const role: UserRole = input.role === 'admin' ? 'admin' : 'member';
  const permissions = normalizeUserPermissions(input.permissions);
  const quotaBytes = normalizeQuotaBytes(input.quotaBytes);

  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    if (users.some((u) => u.username === username)) {
      throw new AuthError(409, 'USERNAME_EXISTS', '该用户名已被占用');
    }
    const nowIso = new Date().toISOString();
    const rec: StoredUserRecord = {
      id: `usr_${randomBytes(8).toString('hex')}`,
      username,
      displayName,
      role,
      disabled: false,
      permissions,
      quotaBytes,
      passwordHash: await hashPassword(input.password),
      createdAt: nowIso,
      updatedAt: nowIso
    };
    users.push(rec);
    await writeUsersRaw(dataDir, users);
    return toPublicUser(rec);
  });
}

export async function updateUserByAdmin(
  dataDir: string,
  targetUserId: string,
  patch: {
    displayName?: string;
    role?: UserRole;
    disabled?: boolean;
    newPassword?: string;
    permissions?: Partial<UserPermissions>;
    quotaBytes?: number | null;
    resetTotp?: boolean;
  }
): Promise<PublicUser> {
  if (patch.newPassword !== undefined) {
    validatePassword(patch.newPassword);
  }
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const target = users.find((u) => u.id === targetUserId);
    if (!target) {
      throw new AuthError(404, 'USER_NOT_FOUND', '用户不存在');
    }

    const nextRole = patch.role ?? target.role;
    const nextDisabled = patch.disabled ?? target.disabled;
    const activeAdminsAfter = users.filter((u) => {
      const r = u.id === target.id ? nextRole : u.role;
      const d = u.id === target.id ? nextDisabled : u.disabled;
      return r === 'admin' && !d;
    }).length;

    if (activeAdminsAfter === 0) {
      throw new AuthError(400, 'LAST_ADMIN_PROTECTED', '至少需要保留一位启用的管理员账号');
    }

    if (patch.displayName !== undefined) {
      target.displayName = normalizeDisplayName(patch.displayName, target.username);
    }
    if (patch.permissions !== undefined) {
      const currentPerms = normalizeUserPermissions(target.permissions);
      target.permissions = normalizeUserPermissions(patch.permissions, currentPerms);
    }
    if (patch.quotaBytes !== undefined) {
      target.quotaBytes = normalizeQuotaBytes(patch.quotaBytes);
    }
    target.role = nextRole;
    target.disabled = nextDisabled;
    let shouldRevokeSessions = Boolean(nextDisabled);
    if (patch.newPassword !== undefined) {
      target.passwordHash = await hashPassword(patch.newPassword);
      target.ssoOnly = false;
      shouldRevokeSessions = true;
    }
    if (patch.resetTotp) {
      target.totpEnabled = false;
      delete target.totpSecret;
      delete target.pendingTotpSecret;
      delete target.totpRecoveryCodeHashes;
      shouldRevokeSessions = true;
    }
    target.updatedAt = new Date().toISOString();
    await writeUsersRaw(dataDir, users);

    if (shouldRevokeSessions) {
      const sessions = await readSessionsRaw(dataDir);
      await writeSessionsRaw(
        dataDir,
        sessions.filter((s) => s.userId !== target.id)
      );
    }

    return toPublicUser(target);
  });
}

export async function deleteUserByAdmin(
  dataDir: string,
  targetUserId: string,
  actingUserId: string
): Promise<boolean> {
  if (targetUserId === actingUserId) {
    throw new AuthError(400, 'CANNOT_DELETE_SELF', '不能删除当前登录的管理员账号');
  }
  return withAuthLock(dataDir, async () => {
    const users = await readUsersRaw(dataDir);
    const target = users.find((u) => u.id === targetUserId);
    if (!target) return false;

    const remainingActiveAdmins = users.filter(
      (u) => u.id !== targetUserId && u.role === 'admin' && !u.disabled
    ).length;
    if (remainingActiveAdmins === 0) {
      throw new AuthError(400, 'LAST_ADMIN_PROTECTED', '至少需要保留一位启用的管理员账号');
    }

    await writeUsersRaw(
      dataDir,
      users.filter((u) => u.id !== targetUserId)
    );
    const sessions = await readSessionsRaw(dataDir);
    await writeSessionsRaw(
      dataDir,
      sessions.filter((s) => s.userId !== targetUserId)
    );
    return true;
  });
}
