import type { MindmapBackend } from './backend';
import { MindmapNotFoundError, PathSecurityError } from './backend';
import {
  createMindFlowyToolRegistry,
  type MindFlowyToolRegistry
} from './tools';

export const JSON_RPC_ERRORS = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
  RESOURCE_NOT_FOUND: -32002
} as const;

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;
export const DEFAULT_PROTOCOL_VERSION = '2025-03-26';

export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: JsonRpcId;
  method: string;
  params?: unknown;
}

export interface JsonRpcErrorObject {
  code: number;
  message: string;
  data?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: JsonRpcId;
  result?: unknown;
  error?: JsonRpcErrorObject;
}

export type FramingMode = 'ndjson' | 'content-length';

export interface ParsedStdioFrame {
  framing: FramingMode;
  payload: string;
}

export interface McpServerOptions {
  backend: MindmapBackend;
  name?: string;
  version?: string;
}

export class JsonRpcError extends Error {
  readonly code: number;
  readonly data?: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = 'JsonRpcError';
    this.code = code;
    this.data = data;
  }
}

function makeErrorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown
): JsonRpcResponse {
  const err: JsonRpcErrorObject = { code, message };
  if (data !== undefined) err.data = data;
  return {
    jsonrpc: '2.0',
    id,
    error: err
  };
}

function makeResultResponse(id: JsonRpcId, result: unknown): JsonRpcResponse {
  return {
    jsonrpc: '2.0',
    id,
    result
  };
}

/**
 * MindFlowy MCP JSON-RPC 2.0 server router.
 * Implements initialize, notifications/initialized, ping, tools/list, tools/call,
 * resources/list, and resources/read.
 */
export class McpServer {
  private readonly registry: MindFlowyToolRegistry;
  private readonly serverName: string;
  private readonly serverVersion: string;
  private initialized = false;

  constructor(options: McpServerOptions) {
    this.registry = createMindFlowyToolRegistry(options.backend);
    this.serverName = options.name || 'mindflowy-mcp';
    this.serverVersion = options.version || '1.2.0';
  }

  get isInitialized(): boolean {
    return this.initialized;
  }

  async handleRawJson(jsonText: string): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch (err) {
      return makeErrorResponse(
        null,
        JSON_RPC_ERRORS.PARSE_ERROR,
        `Parse error: ${err instanceof Error ? err.message : String(err)}`
      );
    }

    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        return makeErrorResponse(null, JSON_RPC_ERRORS.INVALID_REQUEST, 'Empty JSON-RPC batch.');
      }
      const responses: JsonRpcResponse[] = [];
      for (const item of parsed) {
        const res = await this.handleMessage(item);
        if (res !== null) responses.push(res);
      }
      return responses.length > 0 ? responses : null;
    }

    return this.handleMessage(parsed);
  }

  async handleMessage(raw: unknown): Promise<JsonRpcResponse | null> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return makeErrorResponse(
        null,
        JSON_RPC_ERRORS.INVALID_REQUEST,
        'JSON-RPC request must be an object.'
      );
    }

    const msg = raw as Record<string, unknown>;
    const hasId = Object.prototype.hasOwnProperty.call(msg, 'id');
    const rawId = msg.id;
    const id: JsonRpcId =
      typeof rawId === 'string' || typeof rawId === 'number' || rawId === null ? rawId : null;

    if (msg.jsonrpc !== '2.0' || typeof msg.method !== 'string' || !msg.method) {
      return hasId
        ? makeErrorResponse(
            id,
            JSON_RPC_ERRORS.INVALID_REQUEST,
            'Invalid JSON-RPC 2.0 request: expected jsonrpc="2.0" and non-empty method.'
          )
        : makeErrorResponse(
            null,
            JSON_RPC_ERRORS.INVALID_REQUEST,
            'Invalid JSON-RPC 2.0 request: expected jsonrpc="2.0" and non-empty method.'
          );
    }

    const method = msg.method;
    const isNotification = !hasId;

    // Notifications must never return a JSON-RPC response
    if (isNotification) {
      if (method === 'notifications/initialized') {
        this.initialized = true;
      }
      return null;
    }

    try {
      const result = await this.dispatchMethod(method, msg.params);
      return makeResultResponse(id, result);
    } catch (err) {
      if (err instanceof JsonRpcError) {
        return makeErrorResponse(id, err.code, err.message, err.data);
      }
      if (err instanceof PathSecurityError) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.INVALID_PARAMS, err.message);
      }
      if (err instanceof MindmapNotFoundError) {
        return makeErrorResponse(id, JSON_RPC_ERRORS.RESOURCE_NOT_FOUND, err.message);
      }
      return makeErrorResponse(
        id,
        JSON_RPC_ERRORS.INTERNAL_ERROR,
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  private async dispatchMethod(method: string, params: unknown): Promise<unknown> {
    switch (method) {
      case 'initialize': {
        const p =
          params && typeof params === 'object' && !Array.isArray(params)
            ? (params as Record<string, unknown>)
            : {};
        const requestedVersion =
          typeof p.protocolVersion === 'string' ? p.protocolVersion : undefined;
        const protocolVersion =
          requestedVersion &&
          (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
            ? requestedVersion
            : DEFAULT_PROTOCOL_VERSION;

        return {
          protocolVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false }
          },
          serverInfo: {
            name: this.serverName,
            version: this.serverVersion
          }
        };
      }

      case 'notifications/initialized': {
        this.initialized = true;
        return {};
      }

      case 'ping': {
        return {};
      }

      case 'tools/list': {
        return {
          tools: this.registry.listTools()
        };
      }

      case 'tools/call': {
        if (!params || typeof params !== 'object' || Array.isArray(params)) {
          throw new JsonRpcError(
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'tools/call requires an object params payload with "name".'
          );
        }
        const p = params as Record<string, unknown>;
        const toolName = typeof p.name === 'string' ? p.name.trim() : '';
        if (!toolName) {
          throw new JsonRpcError(
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'tools/call requires a non-empty string "name".'
          );
        }
        if (!this.registry.hasTool(toolName)) {
          throw new JsonRpcError(
            JSON_RPC_ERRORS.INVALID_PARAMS,
            `Unknown tool: "${toolName}"`
          );
        }

        try {
          const data = await this.registry.callTool(toolName, p.arguments);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify(data, null, 2)
              }
            ],
            isError: false
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: message }, null, 2)
              }
            ],
            isError: true
          };
        }
      }

      case 'resources/list': {
        const resources = await this.registry.listResources();
        return { resources };
      }

      case 'resources/read': {
        if (!params || typeof params !== 'object' || Array.isArray(params)) {
          throw new JsonRpcError(
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'resources/read requires an object params payload with "uri".'
          );
        }
        const p = params as Record<string, unknown>;
        if (typeof p.uri !== 'string' || !p.uri.trim()) {
          throw new JsonRpcError(
            JSON_RPC_ERRORS.INVALID_PARAMS,
            'resources/read requires a non-empty string "uri".'
          );
        }
        const content = await this.registry.readResource(p.uri);
        return {
          contents: [content]
        };
      }

      default:
        throw new JsonRpcError(
          JSON_RPC_ERRORS.METHOD_NOT_FOUND,
          `Method not found: "${method}"`
        );
    }
  }
}

const MAX_FRAME_BYTES = 32 * 1024 * 1024; // 32 MB

/**
 * Streaming stdio frame parser supporting BOTH:
 * 1. Newline-delimited JSON-RPC (NDJSON, MCP 2025-03+ clients)
 * 2. `Content-Length: N\r\n\r\n<N bytes>` framed JSON-RPC messages
 */
export class StdioFramingParser {
  private buffer: Buffer = Buffer.alloc(0);

  push(chunk: Buffer | string): ParsedStdioFrame[] {
    const incoming = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (incoming.length === 0) return [];

    if (this.buffer.length + incoming.length > MAX_FRAME_BYTES) {
      this.buffer = Buffer.alloc(0);
      throw new Error('Incoming stdio frame exceeds 32 MB limit.');
    }

    this.buffer = this.buffer.length === 0 ? incoming : Buffer.concat([this.buffer, incoming]);
    const frames: ParsedStdioFrame[] = [];

    while (this.buffer.length > 0) {
      // Skip leading blank lines / whitespace between frames
      let offset = 0;
      while (
        offset < this.buffer.length &&
        (this.buffer[offset] === 0x0a || // \n
          this.buffer[offset] === 0x0d || // \r
          this.buffer[offset] === 0x20 || // space
          this.buffer[offset] === 0x09) // tab
      ) {
        offset++;
      }
      if (offset > 0) {
        this.buffer = this.buffer.subarray(offset);
      }
      if (this.buffer.length === 0) break;

      const firstByte = this.buffer[0];

      // Case 1: NDJSON line starting with `{` or `[`
      if (firstByte === 0x7b /* { */ || firstByte === 0x5b /* [ */) {
        const nlIdx = this.buffer.indexOf(0x0a);
        if (nlIdx === -1) {
          // Wait for newline
          break;
        }
        let lineEnd = nlIdx;
        if (lineEnd > 0 && this.buffer[lineEnd - 1] === 0x0d) {
          lineEnd -= 1;
        }
        const payload = this.buffer.subarray(0, lineEnd).toString('utf8');
        this.buffer = this.buffer.subarray(nlIdx + 1);
        if (payload.trim()) {
          frames.push({ framing: 'ndjson', payload });
        }
        continue;
      }

      // Case 2: Content-Length framed message (or other header block ending in \r\n\r\n or \n\n)
      const crlfSep = this.buffer.indexOf('\r\n\r\n');
      const lfSep = this.buffer.indexOf('\n\n');
      let headerEnd = -1;
      let sepLen = 0;

      if (crlfSep !== -1 && (lfSep === -1 || crlfSep < lfSep)) {
        headerEnd = crlfSep;
        sepLen = 4;
      } else if (lfSep !== -1) {
        headerEnd = lfSep;
        sepLen = 2;
      }

      // If no header separator yet, check if this is an invalid single-line garbage NDJSON frame
      if (headerEnd === -1) {
        const preview = this.buffer.subarray(0, Math.min(this.buffer.length, 64)).toString('utf8');
        const looksLikeHeader = /^content-/i.test(preview) || /^[a-z0-9-]+:/i.test(preview);
        if (!looksLikeHeader) {
          const nlIdx = this.buffer.indexOf(0x0a);
          if (nlIdx === -1) break;
          const payload = this.buffer.subarray(0, nlIdx).toString('utf8').trim();
          this.buffer = this.buffer.subarray(nlIdx + 1);
          if (payload) {
            frames.push({ framing: 'ndjson', payload });
          }
          continue;
        }
        // Wait for complete header block
        break;
      }

      const headerBlock = this.buffer.subarray(0, headerEnd).toString('utf8');
      const lengthMatch = headerBlock.match(/^content-length\s*:\s*(\d+)\s*$/im);
      if (!lengthMatch) {
        // Malformed header block: drop it and emit as invalid NDJSON payload so caller gets parse error
        const badPayload = headerBlock.trim();
        this.buffer = this.buffer.subarray(headerEnd + sepLen);
        if (badPayload) {
          frames.push({ framing: 'ndjson', payload: badPayload });
        }
        continue;
      }

      const contentLength = Number.parseInt(lengthMatch[1], 10);
      if (!Number.isFinite(contentLength) || contentLength < 0 || contentLength > MAX_FRAME_BYTES) {
        this.buffer = Buffer.alloc(0);
        throw new Error(`Invalid Content-Length header: ${lengthMatch[1]}`);
      }

      const bodyStart = headerEnd + sepLen;
      const bodyEnd = bodyStart + contentLength;
      if (this.buffer.length < bodyEnd) {
        // Wait for more bytes
        break;
      }

      const payload = this.buffer.subarray(bodyStart, bodyEnd).toString('utf8');
      this.buffer = this.buffer.subarray(bodyEnd);
      frames.push({ framing: 'content-length', payload });
    }

    return frames;
  }
}

export function formatStdioMessage(message: unknown, framing: FramingMode): Buffer {
  const json = JSON.stringify(message);
  if (framing === 'content-length') {
    const body = Buffer.from(json, 'utf8');
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'utf8');
    return Buffer.concat([header, body]);
  }
  return Buffer.from(`${json}\n`, 'utf8');
}

export interface StdioTransportOptions {
  input?: NodeJS.ReadableStream;
  output?: NodeJS.WritableStream;
  errorLog?: (line: string) => void;
}

export interface StdioTransportHandle {
  close: () => void;
  whenIdle: () => Promise<void>;
}

/**
 * Attaches an McpServer to stdio (or any Readable/Writable stream pair).
 * Strictly writes ONLY valid JSON-RPC frames to `output`; diagnostic errors go to `errorLog` (stderr).
 */
export function attachStdioTransport(
  server: McpServer,
  options: StdioTransportOptions = {}
): StdioTransportHandle {
  const input: NodeJS.ReadableStream = options.input ?? process.stdin;
  const output: NodeJS.WritableStream = options.output ?? process.stdout;
  const errorLog = options.errorLog ?? ((line: string) => process.stderr.write(`${line}\n`));

  const parser = new StdioFramingParser();
  let lastFraming: FramingMode = 'ndjson';
  let chain: Promise<void> = Promise.resolve();
  let closed = false;

  const enqueueFrame = (frame: ParsedStdioFrame) => {
    lastFraming = frame.framing;
    chain = chain.then(async () => {
      if (closed) return;
      try {
        const response = await server.handleRawJson(frame.payload);
        if (response !== null && !closed) {
          output.write(formatStdioMessage(response, frame.framing));
        }
      } catch (err) {
        errorLog(
          `[mindflowy-mcp] Unexpected error handling message: ${err instanceof Error ? err.message : String(err)}`
        );
        if (!closed) {
          const fallback = makeErrorResponse(
            null,
            JSON_RPC_ERRORS.INTERNAL_ERROR,
            err instanceof Error ? err.message : String(err)
          );
          output.write(formatStdioMessage(fallback, lastFraming));
        }
      }
    });
  };

  const onData = (chunk: Buffer | string) => {
    if (closed) return;
    try {
      const frames = parser.push(chunk);
      for (const frame of frames) {
        enqueueFrame(frame);
      }
    } catch (err) {
      errorLog(
        `[mindflowy-mcp] Transport framing error: ${err instanceof Error ? err.message : String(err)}`
      );
      const errResp = makeErrorResponse(
        null,
        JSON_RPC_ERRORS.PARSE_ERROR,
        err instanceof Error ? err.message : String(err)
      );
      output.write(formatStdioMessage(errResp, lastFraming));
    }
  };

  const onError = (err: Error) => {
    errorLog(`[mindflowy-mcp] Input stream error: ${err.message}`);
  };

  input.on('data', onData);
  input.on('error', onError);

  return {
    close() {
      if (closed) return;
      closed = true;
      input.off('data', onData);
      input.off('error', onError);
    },
    whenIdle() {
      return chain;
    }
  };
}
