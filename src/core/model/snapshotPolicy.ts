export interface AutoSnapshotCheckInput {
  dirty: boolean;
  lastSnapshotAt?: number | string | null;
  intervalMinutes: number;
  currentHash: string;
  lastHash?: string | null;
  nowMs?: number;
}

export interface SnapshotPolicyEntry {
  id: string;
  createdAt: string;
  source?: 'manual' | 'auto';
}

/**
 * Deterministic, pure TypeScript content hash (dual 32-bit FNV/Murmur mix + length)
 * suitable for Node.js and browser runtimes without crypto/DOM dependencies.
 */
export function computeSimpleContentHash(xml: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < xml.length; i += 1) {
    const ch = xml.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + ((i & 0xff) << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const p1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const p2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${p1}${p2}-${xml.length.toString(16)}`;
}

function parseTimestampMs(value?: number | string | null): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Determines whether an automatic scheduled snapshot should be taken now.
 * Rejects when not dirty, auto-snapshots disabled (intervalMinutes <= 0),
 * content hash matches lastHash, or elapsed interval has not been reached.
 */
export function shouldTakeAutoSnapshot(input: AutoSnapshotCheckInput): boolean {
  if (!input.dirty) return false;
  if (!Number.isFinite(input.intervalMinutes) || input.intervalMinutes <= 0) return false;
  if (!input.currentHash) return false;
  if (input.lastHash && input.currentHash === input.lastHash) return false;

  const nowMs =
    typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const lastMs = parseTimestampMs(input.lastSnapshotAt);
  if (lastMs === null) return true;

  const requiredElapsedMs = input.intervalMinutes * 60_000;
  return nowMs - lastMs >= requiredElapsedMs;
}

function compareCreatedAtDesc(a: SnapshotPolicyEntry, b: SnapshotPolicyEntry): number {
  const ta = Date.parse(a.createdAt);
  const tb = Date.parse(b.createdAt);
  if (Number.isFinite(ta) && Number.isFinite(tb) && tb !== ta) {
    return tb - ta;
  }
  return b.createdAt.localeCompare(a.createdAt);
}

/**
 * Enforces the snapshot retention cap (`maxCount`), retaining manual snapshots
 * preferentially while pruning the oldest auto snapshots first.
 * Output is ordered newest-first by `createdAt`.
 */
export function pruneVersionSnapshots<T extends SnapshotPolicyEntry>(
  snapshots: readonly T[],
  maxCount: number
): T[] {
  const cap = Number.isFinite(maxCount) ? Math.max(0, Math.floor(maxCount)) : 0;
  if (cap === 0 || snapshots.length === 0) return [];

  const sorted = [...snapshots].sort(compareCreatedAtDesc);
  if (sorted.length <= cap) return sorted;

  const manual: T[] = [];
  const auto: T[] = [];
  for (const snap of sorted) {
    if (snap.source === 'auto') {
      auto.push(snap);
    } else {
      manual.push(snap);
    }
  }

  if (manual.length >= cap) {
    return manual.slice(0, cap);
  }

  const remainingAutoSlots = cap - manual.length;
  const kept = [...manual, ...auto.slice(0, remainingAutoSlots)];
  return kept.sort(compareCreatedAtDesc);
}
