/**
 * End-to-end document encryption using Web Crypto API (PBKDF2-SHA256 + AES-256-GCM).
 * Works natively in Electron, modern Browsers, and Node.js 20+ with zero external dependencies.
 */

export interface EncryptedMindFlowyEnvelope {
  format: 'mindflowy-encrypted-v1';
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
  hint?: string;
}

const DEFAULT_ITERATIONS = 120_000;

function getSubtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error('当前运行环境不支持 Web Crypto 加密接口');
  }
  return c.subtle;
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<CryptoKey> {
  const subtle = getSubtle();
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isEncryptedMindFlowyEnvelope(raw: string): boolean {
  const trimmed = (raw || '').trimStart();
  if (!trimmed.startsWith('{')) return false;
  return trimmed.includes('"mindflowy-encrypted-v1"');
}

export async function encryptMindFlowyEnvelope(
  plainXmlOrJson: string,
  password: string,
  hint?: string
): Promise<string> {
  if (!password || password.length < 1) {
    throw new Error('加密密码不能为空');
  }
  const subtle = getSubtle();
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  globalThis.crypto.getRandomValues(salt);
  globalThis.crypto.getRandomValues(iv);

  const key = await deriveAesKey(password, salt, DEFAULT_ITERATIONS);
  const encoded = new TextEncoder().encode(plainXmlOrJson);
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    encoded
  );

  const envelope: EncryptedMindFlowyEnvelope = {
    format: 'mindflowy-encrypted-v1',
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encryptedBuf)),
    ...(hint && hint.trim() ? { hint: hint.trim() } : {})
  };
  return JSON.stringify(envelope, null, 2);
}

export async function decryptMindFlowyEnvelope(
  rawEnvelope: string,
  password: string
): Promise<string> {
  const parsed = JSON.parse(rawEnvelope) as Partial<EncryptedMindFlowyEnvelope>;
  if (parsed.format !== 'mindflowy-encrypted-v1' || !parsed.salt || !parsed.iv || !parsed.ciphertext) {
    throw new Error('无效的加密导图格式');
  }
  const subtle = getSubtle();
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const cipher = base64ToBytes(parsed.ciphertext);
  const key = await deriveAesKey(password, salt, parsed.iterations || DEFAULT_ITERATIONS);

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      cipher as unknown as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('密码错误或文件已损坏');
  }
}
