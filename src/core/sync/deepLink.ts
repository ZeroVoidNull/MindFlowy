export type MindFlowyDeepLinkTarget =
  | {
      action: 'open';
      serverUrl?: string;
      spaceId?: string;
      filePath?: string;
      topicId?: string;
    }
  | {
      action: 'sso';
      serverUrl?: string;
      ticket: string;
    };

const SAFE_SPACE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

function sanitizeSpaceId(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim();
  return SAFE_SPACE_ID_RE.test(clean) ? clean : undefined;
}

function sanitizeRelPath(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!clean || clean.includes('\0')) return undefined;
  const segs = clean.split('/');
  for (const s of segs) {
    if (!s || s === '.' || s === '..' || s.includes('..')) return undefined;
  }
  return clean;
}

function sanitizeHttpUrl(raw: string | null): string | undefined {
  if (!raw) return undefined;
  try {
    const u = new URL(raw.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
    return u.origin + u.pathname.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

export function buildMindFlowyDeepLink(params: {
  serverUrl?: string;
  spaceId?: string;
  filePath?: string;
  topicId?: string;
}): string {
  const qs = new URLSearchParams();
  const cleanServer = sanitizeHttpUrl(params.serverUrl || null);
  const cleanSpace = sanitizeSpaceId(params.spaceId || null);
  const cleanPath = sanitizeRelPath(params.filePath || null);
  const cleanTopic = params.topicId?.trim();
  if (cleanServer) qs.set('server', cleanServer);
  if (cleanSpace) qs.set('space', cleanSpace);
  if (cleanPath) qs.set('path', cleanPath);
  if (cleanTopic) qs.set('topic', cleanTopic);
  const query = qs.toString();
  return query ? `mindflowy://open?${query}` : 'mindflowy://open';
}

export function parseMindFlowyDeepLink(rawUrl: string): MindFlowyDeepLinkTarget | null {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== 'mindflowy:') return null;
    const hostAction = (u.hostname || u.pathname.replace(/^\/+/, '')).toLowerCase();

    if (hostAction === 'sso') {
      const ticket = u.searchParams.get('ticket')?.trim();
      if (!ticket) return null;
      const serverUrl = sanitizeHttpUrl(u.searchParams.get('server'));
      return {
        action: 'sso',
        ...(serverUrl ? { serverUrl } : {}),
        ticket
      };
    }

    if (hostAction !== 'open') return null;

    const serverUrl = sanitizeHttpUrl(u.searchParams.get('server'));
    const spaceId = sanitizeSpaceId(u.searchParams.get('space'));
    const filePath = sanitizeRelPath(u.searchParams.get('path'));
    const topicId = u.searchParams.get('topic')?.trim() || undefined;

    return {
      action: 'open',
      ...(serverUrl ? { serverUrl } : {}),
      ...(spaceId ? { spaceId } : {}),
      ...(filePath ? { filePath } : {}),
      ...(topicId ? { topicId } : {})
    };
  } catch {
    return null;
  }
}

export function parseWebSsoTicket(search: string): string | null {
  try {
    const qs = new URLSearchParams(search);
    const ticket = qs.get('mf_sso_ticket')?.trim();
    return ticket || null;
  } catch {
    return null;
  }
}

export function buildSelfHostedWebUrl(
  serverUrl: string,
  params?: { spaceId?: string; filePath?: string; topicId?: string }
): string | null {
  const cleanServer = sanitizeHttpUrl(serverUrl);
  if (!cleanServer) return null;
  const u = new URL(`${cleanServer}/`);
  const cleanSpace = sanitizeSpaceId(params?.spaceId || null);
  const cleanPath = sanitizeRelPath(params?.filePath || null);
  const cleanTopic = params?.topicId?.trim();
  if (cleanSpace) u.searchParams.set('mf_space', cleanSpace);
  if (cleanPath) u.searchParams.set('mf_open', cleanPath);
  if (cleanTopic) u.searchParams.set('mf_topic', cleanTopic);
  return u.toString();
}

export function parseWebQueryOpenParams(
  search: string
): { spaceId?: string; filePath?: string; topicId?: string } | null {
  try {
    const qs = new URLSearchParams(search);
    const spaceId = sanitizeSpaceId(qs.get('mf_space'));
    const filePath = sanitizeRelPath(qs.get('mf_open'));
    const topicId = qs.get('mf_topic')?.trim() || undefined;
    if (!spaceId && !filePath && !topicId) return null;
    return {
      ...(spaceId ? { spaceId } : {}),
      ...(filePath ? { filePath } : {}),
      ...(topicId ? { topicId } : {})
    };
  } catch {
    return null;
  }
}
