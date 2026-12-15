import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  findUserByUsernameOrId,
  listUsers,
  normalizeQuotaBytes,
  type PublicUser
} from './auth';
import { deleteUserSpace, ensureDataDirs, getSpaceUsageStats } from './storage';

export type TeamSpaceRole = 'owner' | 'admin' | 'editor' | 'viewer';

export interface TeamSpaceMember {
  userId: string;
  role: TeamSpaceRole;
  addedAt: string;
  addedByUserId: string;
}

export interface TeamSpaceRecord {
  id: string;
  name: string;
  description?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  quotaBytes: number | null;
  members: TeamSpaceMember[];
}

export interface PublicTeamSpaceMember extends TeamSpaceMember {
  username: string;
  displayName: string;
  disabled: boolean;
}

export interface PublicTeamSpace {
  id: string;
  name: string;
  description?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  quotaBytes: number | null;
  myRole: TeamSpaceRole | 'system-admin';
  canWrite: boolean;
  canManageMembers: boolean;
  canDeleteSpace: boolean;
  memberCount: number;
  members: PublicTeamSpaceMember[];
  spaceUsage: { fileCount: number; totalBytes: number };
}

export interface TeamSpaceAccessInfo {
  space: TeamSpaceRecord;
  role: TeamSpaceRole;
  canWrite: boolean;
  canManageMembers: boolean;
  canDeleteSpace: boolean;
}

export class SpaceError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'SpaceError';
    this.status = status;
    this.code = code;
  }
}

const TEAM_SPACE_ID_RE = /^team_[a-f0-9]{12,24}$/;
const VALID_ROLES = new Set<TeamSpaceRole>(['owner', 'admin', 'editor', 'viewer']);
const ROLE_RANK: Record<TeamSpaceRole, number> = {
  owner: 4,
  admin: 3,
  editor: 2,
  viewer: 1
};

const spaceDirLocks = new Map<string, Promise<unknown>>();

function withSpacesLock<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dataDir);
  const prev = spaceDirLocks.get(key) || Promise.resolve();
  const result = prev.then(fn);
  const tail = result.then(
    () => undefined,
    () => undefined
  );
  spaceDirLocks.set(key, tail);
  void tail.then(() => {
    if (spaceDirLocks.get(key) === tail) {
      spaceDirLocks.delete(key);
    }
  });
  return result;
}

function getSpacesFilePath(dataDir: string): string {
  return path.join(dataDir, 'auth', 'spaces.json');
}

async function atomicWriteJson(targetPath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.${randomBytes(4).toString('hex')}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2), 'utf8');
  await rename(tmp, targetPath);
}

async function readSpacesRaw(dataDir: string): Promise<TeamSpaceRecord[]> {
  try {
    const raw = await readFile(getSpacesFilePath(dataDir), 'utf8');
    const parsed = JSON.parse(raw) as TeamSpaceRecord[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSpacesRaw(dataDir: string, spaces: TeamSpaceRecord[]): Promise<void> {
  await atomicWriteJson(getSpacesFilePath(dataDir), spaces);
}

export function isTeamSpaceId(spaceId?: string | null): boolean {
  return Boolean(spaceId && TEAM_SPACE_ID_RE.test(spaceId));
}

function normalizeSpaceName(raw: string): string {
  const clean = (raw || '').trim().slice(0, 64);
  if (!clean) {
    throw new SpaceError(400, 'INVALID_SPACE_NAME', '共享空间名称不能为空');
  }
  return clean;
}

function normalizeSpaceDescription(raw?: string): string | undefined {
  const clean = (raw || '').trim().slice(0, 240);
  return clean || undefined;
}

function normalizeRole(raw: unknown): TeamSpaceRole {
  if (typeof raw === 'string' && VALID_ROLES.has(raw as TeamSpaceRole)) {
    return raw as TeamSpaceRole;
  }
  throw new SpaceError(400, 'INVALID_SPACE_ROLE', '非法的空间协作者角色');
}

async function enrichTeamSpace(
  dataDir: string,
  space: TeamSpaceRecord,
  actor: PublicUser,
  userMap: Map<string, PublicUser>
): Promise<PublicTeamSpace> {
  const memberRec = space.members.find((m) => m.userId === actor.id);
  const myRole: TeamSpaceRole | 'system-admin' = memberRec
    ? memberRec.role
    : 'system-admin';
  const isOwner = memberRec?.role === 'owner';
  const isSpaceAdmin = memberRec?.role === 'admin';
  const isSystemAdmin = actor.role === 'admin';

  const canWrite =
    memberRec !== undefined ? memberRec.role !== 'viewer' : false;
  const canManageMembers = isOwner || isSpaceAdmin || isSystemAdmin;
  const canDeleteSpace = isOwner || isSystemAdmin;

  const members: PublicTeamSpaceMember[] = space.members
    .map((m) => {
      const u = userMap.get(m.userId);
      return {
        ...m,
        username: u?.username || m.userId,
        displayName: u?.displayName || u?.username || m.userId,
        disabled: Boolean(u?.disabled)
      };
    })
    .sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role] || a.addedAt.localeCompare(b.addedAt));

  const spaceUsage = await getSpaceUsageStats(dataDir, space.id);

  return {
    id: space.id,
    name: space.name,
    ...(space.description ? { description: space.description } : {}),
    createdByUserId: space.createdByUserId,
    createdAt: space.createdAt,
    updatedAt: space.updatedAt,
    quotaBytes: normalizeQuotaBytes(space.quotaBytes),
    myRole,
    canWrite,
    canManageMembers,
    canDeleteSpace,
    memberCount: members.length,
    members,
    spaceUsage
  };
}

export async function getTeamSpaceAccess(
  dataDir: string,
  spaceId: string,
  user: PublicUser
): Promise<TeamSpaceAccessInfo> {
  if (!isTeamSpaceId(spaceId)) {
    throw new SpaceError(400, 'INVALID_SPACE_ID', '非法的团队空间标识');
  }
  const spaces = await readSpacesRaw(dataDir);
  const space = spaces.find((s) => s.id === spaceId);
  if (!space) {
    throw new SpaceError(404, 'SPACE_NOT_FOUND', '团队共享空间不存在');
  }
  const member = space.members.find((m) => m.userId === user.id);
  if (!member) {
    throw new SpaceError(403, 'SPACE_FORBIDDEN', '您不是该团队共享空间的成员，无权访问');
  }
  return {
    space,
    role: member.role,
    canWrite: member.role !== 'viewer',
    canManageMembers: member.role === 'owner' || member.role === 'admin' || user.role === 'admin',
    canDeleteSpace: member.role === 'owner' || user.role === 'admin'
  };
}

export async function listTeamSpacesForUser(
  dataDir: string,
  actor: PublicUser,
  opts: { includeAllForAdmin?: boolean } = {}
): Promise<PublicTeamSpace[]> {
  const [spaces, users] = await Promise.all([readSpacesRaw(dataDir), listUsers(dataDir)]);
  const userMap = new Map(users.map((u) => [u.id, u]));
  const visible =
    opts.includeAllForAdmin && actor.role === 'admin'
      ? spaces
      : spaces.filter((s) => s.members.some((m) => m.userId === actor.id));

  const enriched = await Promise.all(
    visible.map((s) => enrichTeamSpace(dataDir, s, actor, userMap))
  );
  return enriched.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function createTeamSpace(
  dataDir: string,
  actor: PublicUser,
  input: { name: string; description?: string; quotaBytes?: number | null }
): Promise<PublicTeamSpace> {
  const name = normalizeSpaceName(input.name);
  const description = normalizeSpaceDescription(input.description);
  const quotaBytes =
    actor.role === 'admin' ? normalizeQuotaBytes(input.quotaBytes) : null;

  const created = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const nowIso = new Date().toISOString();
    const record: TeamSpaceRecord = {
      id: `team_${randomBytes(6).toString('hex')}`,
      name,
      ...(description ? { description } : {}),
      createdByUserId: actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
      quotaBytes,
      members: [
        {
          userId: actor.id,
          role: 'owner',
          addedAt: nowIso,
          addedByUserId: actor.id
        }
      ]
    };
    spaces.push(record);
    await writeSpacesRaw(dataDir, spaces);
    await ensureDataDirs(dataDir, record.id);
    return record;
  });

  const users = await listUsers(dataDir);
  return enrichTeamSpace(dataDir, created, actor, new Map(users.map((u) => [u.id, u])));
}

export async function updateTeamSpace(
  dataDir: string,
  spaceId: string,
  actor: PublicUser,
  patch: { name?: string; description?: string; quotaBytes?: number | null }
): Promise<PublicTeamSpace> {
  const updated = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) {
      throw new SpaceError(404, 'SPACE_NOT_FOUND', '团队共享空间不存在');
    }
    const member = space.members.find((m) => m.userId === actor.id);
    const isSystemAdmin = actor.role === 'admin';
    if (!isSystemAdmin && (!member || (member.role !== 'owner' && member.role !== 'admin'))) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者或管理员可修改空间信息');
    }

    if (patch.name !== undefined) {
      space.name = normalizeSpaceName(patch.name);
    }
    if (patch.description !== undefined) {
      const desc = normalizeSpaceDescription(patch.description);
      if (desc) space.description = desc;
      else delete space.description;
    }
    if (patch.quotaBytes !== undefined) {
      if (!isSystemAdmin && member?.role !== 'owner') {
        throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者或系统管理员可调整空间配额');
      }
      space.quotaBytes = normalizeQuotaBytes(patch.quotaBytes);
    }
    space.updatedAt = new Date().toISOString();
    await writeSpacesRaw(dataDir, spaces);
    return space;
  });

  const users = await listUsers(dataDir);
  return enrichTeamSpace(dataDir, updated, actor, new Map(users.map((u) => [u.id, u])));
}

export async function deleteTeamSpace(
  dataDir: string,
  spaceId: string,
  actor: PublicUser
): Promise<boolean> {
  const deleted = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) return false;

    const member = space.members.find((m) => m.userId === actor.id);
    if (actor.role !== 'admin' && member?.role !== 'owner') {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者或系统管理员可删除共享空间');
    }

    await writeSpacesRaw(
      dataDir,
      spaces.filter((s) => s.id !== spaceId)
    );
    return true;
  });

  if (deleted) {
    await deleteUserSpace(dataDir, spaceId).catch(() => {});
  }
  return deleted;
}

export async function addTeamSpaceMember(
  dataDir: string,
  spaceId: string,
  actor: PublicUser,
  input: { usernameOrUserId: string; role: TeamSpaceRole }
): Promise<PublicTeamSpace> {
  const role = normalizeRole(input.role);
  if (role === 'owner') {
    throw new SpaceError(400, 'INVALID_SPACE_ROLE', '请先添加为成员，再通过角色修改转让空间所有权');
  }

  const targetUser = await findUserByUsernameOrId(dataDir, input.usernameOrUserId);
  if (!targetUser) {
    throw new SpaceError(404, 'USER_NOT_FOUND', '未找到对应的用户账号');
  }
  if (targetUser.disabled) {
    throw new SpaceError(400, 'USER_DISABLED', '该用户账号已被禁用，无法加入共享空间');
  }

  const updated = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) {
      throw new SpaceError(404, 'SPACE_NOT_FOUND', '团队共享空间不存在');
    }

    const actorMember = space.members.find((m) => m.userId === actor.id);
    const isSystemAdmin = actor.role === 'admin';
    const isOwner = actorMember?.role === 'owner';
    const isSpaceAdmin = actorMember?.role === 'admin';

    if (!isSystemAdmin && !isOwner && !isSpaceAdmin) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '您没有权限管理该空间的协作者');
    }
    if (role === 'admin' && !isOwner && !isSystemAdmin) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者可指派空间管理员');
    }

    if (space.members.some((m) => m.userId === targetUser.id)) {
      throw new SpaceError(409, 'MEMBER_EXISTS', '该用户已是共享空间成员');
    }

    const nowIso = new Date().toISOString();
    space.members.push({
      userId: targetUser.id,
      role,
      addedAt: nowIso,
      addedByUserId: actor.id
    });
    space.updatedAt = nowIso;
    await writeSpacesRaw(dataDir, spaces);
    return space;
  });

  const users = await listUsers(dataDir);
  return enrichTeamSpace(dataDir, updated, actor, new Map(users.map((u) => [u.id, u])));
}

export async function updateTeamSpaceMemberRole(
  dataDir: string,
  spaceId: string,
  actor: PublicUser,
  targetUserId: string,
  nextRoleRaw: TeamSpaceRole
): Promise<PublicTeamSpace> {
  const nextRole = normalizeRole(nextRoleRaw);

  const updated = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) {
      throw new SpaceError(404, 'SPACE_NOT_FOUND', '团队共享空间不存在');
    }

    const targetMember = space.members.find((m) => m.userId === targetUserId);
    if (!targetMember) {
      throw new SpaceError(404, 'MEMBER_NOT_FOUND', '该用户不是空间成员');
    }

    const actorMember = space.members.find((m) => m.userId === actor.id);
    const isSystemAdmin = actor.role === 'admin';
    const isOwner = actorMember?.role === 'owner';
    const isSpaceAdmin = actorMember?.role === 'admin';

    if (!isSystemAdmin && !isOwner && !isSpaceAdmin) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '您没有权限修改协作者角色');
    }
    if (
      !isSystemAdmin &&
      !isOwner &&
      (targetMember.role === 'owner' || targetMember.role === 'admin' || nextRole === 'owner' || nextRole === 'admin')
    ) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者可调整所有者或管理员角色');
    }

    if (nextRole === 'owner') {
      // Ownership transfer: demote previous owner(s) to admin if transferring from another owner
      if (!isOwner && !isSystemAdmin) {
        throw new SpaceError(403, 'SPACE_FORBIDDEN', '仅空间所有者可转让空间所有权');
      }
      for (const m of space.members) {
        if (m.role === 'owner' && m.userId !== targetUserId) {
          m.role = 'admin';
        }
      }
      targetMember.role = 'owner';
    } else {
      if (targetMember.role === 'owner') {
        const otherOwners = space.members.filter(
          (m) => m.role === 'owner' && m.userId !== targetUserId
        ).length;
        if (otherOwners === 0) {
          throw new SpaceError(400, 'LAST_OWNER_PROTECTED', '空间至少需要保留一位所有者，请先转让所有权');
        }
      }
      targetMember.role = nextRole;
    }

    space.updatedAt = new Date().toISOString();
    await writeSpacesRaw(dataDir, spaces);
    return space;
  });

  const users = await listUsers(dataDir);
  return enrichTeamSpace(dataDir, updated, actor, new Map(users.map((u) => [u.id, u])));
}

export async function removeTeamSpaceMember(
  dataDir: string,
  spaceId: string,
  actor: PublicUser,
  targetUserId: string
): Promise<PublicTeamSpace> {
  const updated = await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    const space = spaces.find((s) => s.id === spaceId);
    if (!space) {
      throw new SpaceError(404, 'SPACE_NOT_FOUND', '团队共享空间不存在');
    }

    const targetMember = space.members.find((m) => m.userId === targetUserId);
    if (!targetMember) {
      throw new SpaceError(404, 'MEMBER_NOT_FOUND', '该用户不是空间成员');
    }

    const isSelfLeave = targetUserId === actor.id;
    const actorMember = space.members.find((m) => m.userId === actor.id);
    const isSystemAdmin = actor.role === 'admin';
    const isOwner = actorMember?.role === 'owner';
    const isSpaceAdmin = actorMember?.role === 'admin';

    if (!isSelfLeave && !isSystemAdmin && !isOwner && !isSpaceAdmin) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '您没有权限移除该成员');
    }
    if (!isSelfLeave && !isSystemAdmin && !isOwner && (targetMember.role === 'owner' || targetMember.role === 'admin')) {
      throw new SpaceError(403, 'SPACE_FORBIDDEN', '空间管理员不能移除所有者或其他管理员');
    }

    if (targetMember.role === 'owner') {
      const otherOwners = space.members.filter(
        (m) => m.role === 'owner' && m.userId !== targetUserId
      ).length;
      if (otherOwners === 0) {
        throw new SpaceError(
          400,
          'LAST_OWNER_PROTECTED',
          '空间所有者不能直接退出，请先转让所有权或删除空间'
        );
      }
    }

    space.members = space.members.filter((m) => m.userId !== targetUserId);
    space.updatedAt = new Date().toISOString();
    await writeSpacesRaw(dataDir, spaces);
    return space;
  });

  const users = await listUsers(dataDir);
  return enrichTeamSpace(dataDir, updated, actor, new Map(users.map((u) => [u.id, u])));
}

/** Called when an admin deletes a user account to keep team space rosters clean. */
export async function removeUserFromAllTeamSpaces(
  dataDir: string,
  deletedUserId: string
): Promise<void> {
  await withSpacesLock(dataDir, async () => {
    const spaces = await readSpacesRaw(dataDir);
    let dirty = false;
    const nowIso = new Date().toISOString();

    for (const space of spaces) {
      const idx = space.members.findIndex((m) => m.userId === deletedUserId);
      if (idx === -1) continue;
      const wasOwner = space.members[idx].role === 'owner';
      space.members.splice(idx, 1);
      if (wasOwner && space.members.length > 0 && !space.members.some((m) => m.role === 'owner')) {
        const sorted = [...space.members].sort((a, b) => ROLE_RANK[b.role] - ROLE_RANK[a.role]);
        sorted[0].role = 'owner';
      }
      space.updatedAt = nowIso;
      dirty = true;
    }

    if (dirty) {
      await writeSpacesRaw(dataDir, spaces);
    }
  });
}
