import { createHash, randomBytes } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
export const DEFAULT_MAX_WS_PAYLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

export const WS_OPCODE = {
  CONTINUATION: 0x0,
  TEXT: 0x1,
  BINARY: 0x2,
  CLOSE: 0x8,
  PING: 0x9,
  PONG: 0xa
} as const;

export interface EncodeWsFrameOptions {
  opcode?: number;
  fin?: boolean;
  mask?: boolean;
  maskKey?: Buffer;
}

export interface DecodedWsFrame {
  fin: boolean;
  opcode: number;
  masked: boolean;
  payload: Buffer;
}

export interface DecodeWsFramesResult {
  frames: DecodedWsFrame[];
  remainder: Buffer;
  error?: { code: number; reason: string };
}

export interface WsConnection {
  readonly id: string;
  readonly isOpen: boolean;
  send(data: string): void;
  sendBinary(data: Buffer): void;
  ping(payload?: Buffer): void;
  close(code?: number, reason?: string): void;
  onMessage(handler: (data: string) => void): () => void;
  onBinaryMessage?(handler: (data: Buffer) => void): () => void;
  onClose(handler: (code: number, reason: string) => void): () => void;
  onError(handler: (err: Error) => void): () => void;
}

export interface WebSocketUpgradeOptions {
  maxPayloadBytes?: number;
}

/**
 * Computes the RFC 6455 Sec-WebSocket-Accept header value from a client key.
 */
export function computeWebSocketAcceptKey(secWebSocketKey: string): string {
  return createHash('sha1')
    .update(secWebSocketKey.trim() + WS_MAGIC_GUID, 'utf8')
    .digest('base64');
}

/**
 * Encodes a single RFC 6455 WebSocket frame.
 * Supports 7-bit, 16-bit, and 64-bit payload lengths as well as optional masking.
 */
export function encodeWsFrame(
  payload: string | Buffer,
  options: EncodeWsFrameOptions = {}
): Buffer {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const opcode = (options.opcode ?? WS_OPCODE.TEXT) & 0x0f;
  const fin = options.fin !== false;
  const mask = Boolean(options.mask);
  const len = data.length;

  let headerLen = 2;
  if (len >= 126 && len <= 65535) {
    headerLen += 2;
  } else if (len > 65535) {
    headerLen += 8;
  }
  if (mask) {
    headerLen += 4;
  }

  const out = Buffer.allocUnsafe(headerLen + len);
  out[0] = (fin ? 0x80 : 0x00) | opcode;

  let offset = 2;
  const maskBit = mask ? 0x80 : 0x00;

  if (len < 126) {
    out[1] = maskBit | len;
  } else if (len <= 65535) {
    out[1] = maskBit | 126;
    out.writeUInt16BE(len, 2);
    offset = 4;
  } else {
    out[1] = maskBit | 127;
    out.writeBigUInt64BE(BigInt(len), 2);
    offset = 10;
  }

  if (mask) {
    const maskKey =
      options.maskKey && options.maskKey.length === 4 ? options.maskKey : randomBytes(4);
    maskKey.copy(out, offset, 0, 4);
    offset += 4;
    for (let i = 0; i < len; i++) {
      out[offset + i] = data[i] ^ maskKey[i & 3];
    }
  } else {
    data.copy(out, offset);
  }

  return out;
}

/**
 * Encodes an RFC 6455 CLOSE frame payload (2-byte big-endian status code + optional UTF-8 reason).
 */
export function encodeWsCloseFrame(
  code = 1000,
  reason = '',
  options: { mask?: boolean; maskKey?: Buffer } = {}
): Buffer {
  const reasonBuf = Buffer.from(reason, 'utf8').subarray(0, 123);
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return encodeWsFrame(payload, {
    opcode: WS_OPCODE.CLOSE,
    fin: true,
    mask: options.mask,
    maskKey: options.maskKey
  });
}

/**
 * Decodes zero or more complete RFC 6455 frames from a streaming TCP buffer.
 * Returns decoded frames plus any trailing incomplete bytes in `remainder`.
 */
export function decodeWsFrames(
  buffer: Buffer,
  maxPayloadBytes = DEFAULT_MAX_WS_PAYLOAD_BYTES
): DecodeWsFramesResult {
  const frames: DecodedWsFrame[] = [];
  let offset = 0;

  while (offset < buffer.length) {
    if (buffer.length - offset < 2) {
      break;
    }

    const b0 = buffer[offset];
    const b1 = buffer[offset + 1];
    const fin = (b0 & 0x80) !== 0;
    const rsv = b0 & 0x70;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let payloadLen = b1 & 0x7f;

    if (rsv !== 0) {
      return {
        frames,
        remainder: Buffer.alloc(0),
        error: { code: 1002, reason: 'Unsupported RSV bits' }
      };
    }

    let headerLen = 2;

    if (payloadLen === 126) {
      if (buffer.length - offset < 4) break;
      payloadLen = buffer.readUInt16BE(offset + 2);
      headerLen = 4;
    } else if (payloadLen === 127) {
      if (buffer.length - offset < 10) break;
      const bigLen = buffer.readBigUInt64BE(offset + 2);
      if (bigLen > BigInt(maxPayloadBytes) || bigLen > BigInt(Number.MAX_SAFE_INTEGER)) {
        return {
          frames,
          remainder: Buffer.alloc(0),
          error: { code: 1009, reason: 'Payload exceeds maximum allowed size' }
        };
      }
      payloadLen = Number(bigLen);
      headerLen = 10;
    }

    // DoS protection: reject oversized payload before buffering it
    if (payloadLen > maxPayloadBytes) {
      return {
        frames,
        remainder: Buffer.alloc(0),
        error: { code: 1009, reason: 'Payload exceeds maximum allowed size' }
      };
    }

    // Control frames must have payload <= 125 bytes and must not be fragmented
    const isControl = (opcode & 0x08) !== 0;
    if (isControl && (payloadLen > 125 || !fin)) {
      return {
        frames,
        remainder: Buffer.alloc(0),
        error: { code: 1002, reason: 'Invalid control frame' }
      };
    }

    const maskLen = masked ? 4 : 0;
    const totalFrameLen = headerLen + maskLen + payloadLen;
    if (buffer.length - offset < totalFrameLen) {
      break;
    }

    let payload: Buffer;
    const payloadStart = offset + headerLen + maskLen;
    if (masked) {
      const maskStart = offset + headerLen;
      const m0 = buffer[maskStart];
      const m1 = buffer[maskStart + 1];
      const m2 = buffer[maskStart + 2];
      const m3 = buffer[maskStart + 3];
      const maskBytes = [m0, m1, m2, m3];
      payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = buffer[payloadStart + i] ^ maskBytes[i & 3];
      }
    } else {
      payload = Buffer.from(buffer.subarray(payloadStart, payloadStart + payloadLen));
    }

    frames.push({ fin, opcode, masked, payload });
    offset += totalFrameLen;
  }

  const remainder =
    offset < buffer.length ? Buffer.from(buffer.subarray(offset)) : Buffer.alloc(0);

  return { frames, remainder };
}

/**
 * Completes an RFC 6455 HTTP/1.1 101 Switching Protocols upgrade on a Node socket
 * and returns a managed `WsConnection`.
 */
export function handleWebSocketUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  options: WebSocketUpgradeOptions = {}
): WsConnection | null {
  const upgradeHeader = String(req.headers.upgrade || '').toLowerCase();
  const secKey = typeof req.headers['sec-websocket-key'] === 'string' ? req.headers['sec-websocket-key'].trim() : '';

  if (upgradeHeader !== 'websocket' || !secKey) {
    socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return null;
  }

  const acceptKey = computeWebSocketAcceptKey(secKey);
  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '\r\n'
  ].join('\r\n');

  socket.write(responseHeaders);
  if ('setNoDelay' in socket && typeof (socket as { setNoDelay?: (v: boolean) => void }).setNoDelay === 'function') {
    (socket as { setNoDelay: (v: boolean) => void }).setNoDelay(true);
  }

  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_WS_PAYLOAD_BYTES;
  const connId = `ws_${randomBytes(6).toString('hex')}`;

  let open = true;
  let closingSent = false;
  let closedEmitted = false;
  let remainder: Buffer = Buffer.alloc(0);
  let fragOpcode: number | null = null;
  let fragChunks: Buffer[] = [];
  let fragTotalBytes = 0;

  const messageHandlers = new Set<(data: string) => void>();
  const binaryHandlers = new Set<(data: Buffer) => void>();
  const closeHandlers = new Set<(code: number, reason: string) => void>();
  const errorHandlers = new Set<(err: Error) => void>();

  const emitClose = (code: number, reason: string) => {
    if (closedEmitted) return;
    closedEmitted = true;
    open = false;
    for (const fn of closeHandlers) {
      try {
        fn(code, reason);
      } catch {
        // ignore listener errors
      }
    }
  };

  const emitError = (err: Error) => {
    for (const fn of errorHandlers) {
      try {
        fn(err);
      } catch {
        // ignore
      }
    }
  };

  const safeWrite = (buf: Buffer) => {
    if (!open || socket.destroyed || !socket.writable) return;
    try {
      socket.write(buf);
    } catch (err) {
      emitError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  const closeConnection = (code = 1000, reason = '') => {
    if (!open && closingSent) return;
    if (!closingSent && !socket.destroyed && socket.writable) {
      closingSent = true;
      try {
        socket.write(encodeWsCloseFrame(code, reason));
      } catch {
        // ignore
      }
    }
    open = false;
    try {
      socket.end();
    } catch {
      // ignore
    }
    emitClose(code, reason);
  };

  const deliverCompleteMessage = (opcode: number, payload: Buffer) => {
    if (opcode === WS_OPCODE.TEXT) {
      const text = payload.toString('utf8');
      for (const fn of messageHandlers) {
        try {
          fn(text);
        } catch {
          // ignore
        }
      }
    } else if (opcode === WS_OPCODE.BINARY) {
      for (const fn of binaryHandlers) {
        try {
          fn(payload);
        } catch {
          // ignore
        }
      }
    }
  };

  const processIncomingChunk = (chunk: Buffer) => {
    if (!open || chunk.length === 0) return;

    const combined = remainder.length > 0 ? Buffer.concat([remainder, chunk]) : chunk;
    const decoded = decodeWsFrames(combined, maxPayloadBytes);
    remainder = decoded.remainder;

    for (const frame of decoded.frames) {
      if (!open) break;

      // Control frames (may be interleaved inside fragmented data messages)
      if (frame.opcode === WS_OPCODE.PING) {
        safeWrite(encodeWsFrame(frame.payload, { opcode: WS_OPCODE.PONG, fin: true }));
        continue;
      }

      if (frame.opcode === WS_OPCODE.PONG) {
        continue;
      }

      if (frame.opcode === WS_OPCODE.CLOSE) {
        let code = 1000;
        let reason = '';
        if (frame.payload.length >= 2) {
          code = frame.payload.readUInt16BE(0);
          reason = frame.payload.subarray(2).toString('utf8');
        }
        closeConnection(code, reason);
        return;
      }

      // Data frames (TEXT, BINARY, CONTINUATION)
      if (frame.opcode === WS_OPCODE.CONTINUATION) {
        if (fragOpcode === null) {
          closeConnection(1002, 'Unexpected continuation frame');
          return;
        }
        fragTotalBytes += frame.payload.length;
        if (fragTotalBytes > maxPayloadBytes) {
          closeConnection(1009, 'Fragmented message exceeds maximum size');
          return;
        }
        fragChunks.push(frame.payload);
        if (frame.fin) {
          const fullPayload = Buffer.concat(fragChunks, fragTotalBytes);
          const op = fragOpcode;
          fragOpcode = null;
          fragChunks = [];
          fragTotalBytes = 0;
          deliverCompleteMessage(op, fullPayload);
        }
        continue;
      }

      if (frame.opcode === WS_OPCODE.TEXT || frame.opcode === WS_OPCODE.BINARY) {
        if (fragOpcode !== null) {
          closeConnection(1002, 'Interleaved data frame before previous message finished');
          return;
        }
        if (frame.fin) {
          deliverCompleteMessage(frame.opcode, frame.payload);
        } else {
          fragOpcode = frame.opcode;
          fragChunks = [frame.payload];
          fragTotalBytes = frame.payload.length;
        }
        continue;
      }

      closeConnection(1002, 'Unsupported opcode');
      return;
    }

    if (decoded.error) {
      closeConnection(decoded.error.code, decoded.error.reason);
    }
  };

  socket.on('data', (chunk: Buffer | string) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    processIncomingChunk(buf);
  });

  socket.on('close', () => {
    emitClose(1006, 'Socket closed');
  });

  socket.on('end', () => {
    emitClose(1000, 'Socket ended');
  });

  socket.on('error', (err) => {
    emitError(err);
    emitClose(1006, err.message || 'Socket error');
  });

  if (head && head.length > 0) {
    const initialHead = Buffer.from(head);
    queueMicrotask(() => {
      processIncomingChunk(initialHead);
    });
  }

  const connection: WsConnection = {
    get id() {
      return connId;
    },
    get isOpen() {
      return open;
    },
    send(data: string) {
      safeWrite(encodeWsFrame(data, { opcode: WS_OPCODE.TEXT, fin: true }));
    },
    sendBinary(data: Buffer) {
      safeWrite(encodeWsFrame(data, { opcode: WS_OPCODE.BINARY, fin: true }));
    },
    ping(payload?: Buffer) {
      safeWrite(encodeWsFrame(payload || Buffer.alloc(0), { opcode: WS_OPCODE.PING, fin: true }));
    },
    close(code = 1000, reason = '') {
      closeConnection(code, reason);
    },
    onMessage(handler) {
      messageHandlers.add(handler);
      return () => messageHandlers.delete(handler);
    },
    onBinaryMessage(handler) {
      binaryHandlers.add(handler);
      return () => binaryHandlers.delete(handler);
    },
    onClose(handler) {
      closeHandlers.add(handler);
      return () => closeHandlers.delete(handler);
    },
    onError(handler) {
      errorHandlers.add(handler);
      return () => errorHandlers.delete(handler);
    }
  };

  return connection;
}
