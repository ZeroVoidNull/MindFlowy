import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i += 1) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(raw: string): Buffer {
  const clean = raw.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error('非法的 Base32 密钥字符');
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(numBytes = 20): string {
  return base32Encode(randomBytes(numBytes));
}

export function generateTotpCode(
  secretBase32: string,
  opts: { timestampMs?: number; periodSec?: number; digits?: number } = {}
): string {
  const periodSec = opts.periodSec ?? 30;
  const digits = opts.digits ?? 6;
  const timestampMs = opts.timestampMs ?? Date.now();
  const counter = Math.floor(timestampMs / 1000 / periodSec);

  const counterBuf = Buffer.alloc(8);
  const high = Math.floor(counter / 0x100000000);
  const low = counter >>> 0;
  counterBuf.writeUInt32BE(high, 0);
  counterBuf.writeUInt32BE(low, 4);

  const key = base32Decode(secretBase32);
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function verifyTotpCode(
  secretBase32: string,
  inputCode: string,
  opts: { window?: number; timestampMs?: number; periodSec?: number; digits?: number } = {}
): boolean {
  const digits = opts.digits ?? 6;
  const periodSec = opts.periodSec ?? 30;
  const window = opts.window ?? 1;
  const timestampMs = opts.timestampMs ?? Date.now();
  const clean = (inputCode || '').replace(/[\s-]/g, '');
  if (!new RegExp(`^\\d{${digits}}$`).test(clean)) return false;

  const providedBuf = Buffer.from(clean, 'utf8');
  for (let delta = -window; delta <= window; delta += 1) {
    const candidate = generateTotpCode(secretBase32, {
      timestampMs: timestampMs + delta * periodSec * 1000,
      periodSec,
      digits
    });
    const candBuf = Buffer.from(candidate, 'utf8');
    if (candBuf.length === providedBuf.length && timingSafeEqual(candBuf, providedBuf)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(params: {
  issuer: string;
  accountName: string;
  secret: string;
}): string {
  const issuer = params.issuer.trim() || 'MindFlowy';
  const account = params.accountName.trim() || 'user';
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const qs = new URLSearchParams({
    secret: params.secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${label}?${qs.toString()}`;
}

export function generateRecoveryCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let c = 0; c < count; c += 1) {
    const bytes = randomBytes(8);
    let raw = '';
    for (let i = 0; i < 8; i += 1) {
      raw += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(raw: string): string {
  const clean = normalizeRecoveryCode(raw);
  return createHash('sha256').update(`mf-recovery:${clean}`).digest('hex');
}
