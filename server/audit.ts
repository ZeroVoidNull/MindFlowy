import { randomBytes } from 'node:crypto';
import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

export type AuditAction =
  | 'auth.setup'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.login_2fa'
  | 'auth.login_oidc'
  | 'auth.register'
  | 'auth.logout'
  | 'auth.password_changed'
  | 'auth.profile_updated'
  | 'auth.2fa_enabled'
  | 'auth.2fa_disabled'
  | 'auth.session_revoked'
  | 'admin.user_created'
  | 'admin.user_updated'
  | 'admin.user_deleted'
  | 'admin.invite_created'
  | 'admin.invite_revoked'
  | 'admin.oidc_updated'
  | 'space.created'
  | 'space.updated'
  | 'space.deleted'
  | 'space.member_added'
  | 'space.member_updated'
  | 'space.member_removed'
  | 'share.created'
  | 'share.updated'
  | 'share.deleted'
  | 'trash.moved'
  | 'trash.restored'
  | 'trash.deleted'
  | 'trash.emptied';

export type AuditTargetType =
  | 'user'
  | 'session'
  | 'invite'
  | 'space'
  | 'share'
  | 'oidc'
  | 'security'
  | 'trash';

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  action: AuditAction;
  actorUserId?: string;
  actorUsername?: string;
  actorIp?: string;
  targetType?: AuditTargetType;
  targetId?: string;
  targetLabel?: string;
  status: 'success' | 'failure';
  details?: string;
}

const MAX_AUDIT_LINES = 5000;
const TRIM_TO_LINES = 3500;
const auditWriteCounters = new Map<string, number>();

function getAuditLogPath(dataDir: string): string {
  return path.join(dataDir, 'auth', 'audit.jsonl');
}

export async function appendAuditLog(
  dataDir: string,
  input: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<AuditLogEntry> {
  const entry: AuditLogEntry = {
    id: `aud_${randomBytes(6).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...input
  };
  try {
    const filePath = getAuditLogPath(dataDir);
    await mkdir(path.dirname(filePath), { recursive: true });
    await appendFile(filePath, `${JSON.stringify(entry)}\n`, 'utf8');

    const key = path.resolve(dataDir);
    const count = (auditWriteCounters.get(key) || 0) + 1;
    auditWriteCounters.set(key, count);
    if (count % 200 === 0) {
      void trimAuditLogIfNeeded(filePath).catch(() => {});
    }
  } catch {
    // audit logging must never break primary request flow
  }
  return entry;
}

async function trimAuditLogIfNeeded(filePath: string): Promise<void> {
  const raw = await readFile(filePath, 'utf8');
  const lines = raw.split('\n').filter(Boolean);
  if (lines.length <= MAX_AUDIT_LINES) return;
  const kept = lines.slice(-TRIM_TO_LINES).join('\n') + '\n';
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmp, kept, 'utf8');
  await rename(tmp, filePath);
}

export async function queryAuditLogs(
  dataDir: string,
  filters: {
    action?: string;
    actor?: string;
    status?: 'success' | 'failure';
    query?: string;
    limit?: number;
  } = {}
): Promise<{ entries: AuditLogEntry[]; total: number }> {
  const filePath = getAuditLogPath(dataDir);
  let raw = '';
  try {
    raw = await readFile(filePath, 'utf8');
  } catch {
    return { entries: [], total: 0 };
  }

  const all: AuditLogEntry[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      all.push(JSON.parse(trimmed) as AuditLogEntry);
    } catch {
      // ignore corrupted line
    }
  }

  const actionFilter = (filters.action || '').trim().toLowerCase();
  const actorFilter = (filters.actor || '').trim().toLowerCase();
  const qFilter = (filters.query || '').trim().toLowerCase();

  const filtered = all
    .reverse() // newest first
    .filter((e) => {
      if (actionFilter && !e.action.toLowerCase().includes(actionFilter)) return false;
      if (filters.status && e.status !== filters.status) return false;
      if (actorFilter && !(e.actorUsername || '').toLowerCase().includes(actorFilter)) return false;
      if (qFilter) {
        const hay = [
          e.action,
          e.actorUsername,
          e.actorIp,
          e.targetLabel,
          e.targetId,
          e.details
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(qFilter)) return false;
      }
      return true;
    });

  const limit = Math.max(1, Math.min(500, filters.limit ?? 100));
  return {
    entries: filtered.slice(0, limit),
    total: filtered.length
  };
}
