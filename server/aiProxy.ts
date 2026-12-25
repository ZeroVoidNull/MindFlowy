import type { IncomingMessage, ServerResponse } from 'node:http';

type AIProtocol = 'openai' | 'anthropic';

type ProxyMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; base64: string };

type ProxyMessageContent = string | ProxyMessageContentPart[];

interface ProxyChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: ProxyMessageContent;
}

const MAX_PROXY_CHAT_BODY_BYTES = 16 * 1024 * 1024; // 16 MB for multimodal requests
const MAX_PROXY_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB decoded image limit
const ALLOWED_PROXY_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif'
]);

interface ProxyConfigInput {
  provider?: string;
  protocol?: AIProtocol;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  temperature?: number;
  useServerManagedKey?: boolean;
}

interface ChatRequestPayload {
  config?: ProxyConfigInput;
  messages?: ProxyChatMessage[];
  stream?: boolean;
}

function estimateBase64Bytes(base64: string): number {
  const clean = base64.replace(/\s+/g, '');
  if (!clean) return 0;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function validateImagePart(part: { mimeType: string; base64: string }): {
  mimeType: string;
  base64: string;
} {
  const mimeType = String(part?.mimeType || '').trim().toLowerCase();
  if (!ALLOWED_PROXY_IMAGE_MIMES.has(mimeType)) {
    throw new Error(`Unsupported image MIME type: ${part?.mimeType || '(empty)'}`);
  }
  const cleanBase64 = String(part?.base64 || '').replace(/\s+/g, '');
  if (!cleanBase64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleanBase64)) {
    throw new Error('Invalid or empty base64 image payload');
  }
  const decodedBytes = estimateBase64Bytes(cleanBase64);
  if (decodedBytes <= 0 || decodedBytes > MAX_PROXY_IMAGE_BYTES) {
    throw new Error('Image attachment exceeds maximum allowed size (8 MB)');
  }
  return { mimeType, base64: cleanBase64 };
}

function extractTextFromContent(content: ProxyMessageContent): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((p): p is { type: 'text'; text: string } => Boolean(p && p.type === 'text'))
    .map((p) => String(p.text || ''))
    .join('\n');
}

function serializeProxyContent(
  protocol: AIProtocol,
  content: ProxyMessageContent
): string | Array<Record<string, unknown>> {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) {
    throw new Error('Invalid AI message content format');
  }
  return content.map((part) => {
    if (!part || typeof part !== 'object') {
      throw new Error('Invalid AI message content part');
    }
    if (part.type === 'text') {
      return { type: 'text', text: String(part.text || '') };
    }
    if (part.type === 'image') {
      const valid = validateImagePart(part);
      if (protocol === 'anthropic') {
        return {
          type: 'image',
          source: {
            type: 'base64',
            media_type: valid.mimeType,
            data: valid.base64
          }
        };
      }
      return {
        type: 'image_url',
        image_url: {
          url: `data:${valid.mimeType};base64,${valid.base64}`
        }
      };
    }
    throw new Error('Unsupported AI message content part type');
  });
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  });
  res.end(body);
}

async function readJsonBody<T>(req: IncomingMessage, maxBytes: number): Promise<T> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request body exceeds size limit');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return JSON.parse(text || '{}') as T;
}

function readServerAIEnv() {
  const apiKey = (process.env.MINDFLOWY_AI_API_KEY || '').trim();
  const provider = (process.env.MINDFLOWY_AI_PROVIDER || 'openai').trim();
  const protocol: AIProtocol =
    process.env.MINDFLOWY_AI_PROTOCOL === 'anthropic' ? 'anthropic' : 'openai';
  const baseUrl = (
    process.env.MINDFLOWY_AI_BASE_URL ||
    (protocol === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')
  ).trim();
  const model = (process.env.MINDFLOWY_AI_MODEL || '').trim();

  return {
    serverManagedAvailable: Boolean(apiKey),
    apiKey,
    provider,
    protocol,
    baseUrl,
    model
  };
}

export function buildUpstreamRequest(
  cfg: {
    protocol: AIProtocol;
    baseUrl: string;
    apiKey: string;
    model: string;
    temperature: number;
  },
  messages: ProxyChatMessage[],
  stream: boolean,
  maxTokens?: number
): { url: string; headers: Record<string, string>; body: Record<string, unknown> } {
  const cleanBase = cfg.baseUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(cleanBase);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  if (!cfg.model.trim()) {
    throw new Error('AI model name is required');
  }

  if (cfg.protocol === 'anthropic') {
    let url = cleanBase;
    if (!cleanBase.endsWith('/messages')) {
      url = cleanBase.endsWith('/v1') ? `${cleanBase}/messages` : `${cleanBase}/v1/messages`;
    }
    const systemParts: string[] = [];
    const chatMessages: Array<{
      role: 'user' | 'assistant';
      content: string | Array<Record<string, unknown>>;
    }> = [];
    for (const m of messages) {
      if (m.role === 'system') {
        const sysText = extractTextFromContent(m.content);
        if (sysText.trim()) systemParts.push(sysText);
      } else {
        chatMessages.push({
          role: m.role,
          content: serializeProxyContent('anthropic', m.content)
        });
      }
    }
    if (chatMessages.length === 0) {
      chatMessages.push({ role: 'user', content: 'Hello' });
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01'
    };
    if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
    const body: Record<string, unknown> = {
      model: cfg.model,
      max_tokens: maxTokens ?? 4096,
      temperature: Math.min(1, cfg.temperature),
      stream,
      messages: chatMessages
    };
    if (systemParts.length > 0) body.system = systemParts.join('\n\n');
    return { url, headers, body };
  }

  let url = cleanBase;
  if (!cleanBase.endsWith('/chat/completions')) {
    url =
      parsed.pathname === '/' || parsed.pathname === ''
        ? `${cleanBase}/v1/chat/completions`
        : `${cleanBase}/chat/completions`;
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: messages.map((m) => ({
      role: m.role,
      content: serializeProxyContent('openai', m.content)
    })),
    temperature: cfg.temperature,
    stream
  };
  if (maxTokens) body.max_tokens = maxTokens;
  return { url, headers, body };
}

function resolveEffectiveConfig(input: ProxyConfigInput = {}) {
  const env = readServerAIEnv();
  const useManaged = Boolean(input.useServerManagedKey && env.serverManagedAvailable);
  const protocol: AIProtocol = useManaged
    ? input.protocol || env.protocol
    : input.protocol === 'anthropic'
      ? 'anthropic'
      : 'openai';
  const baseUrl = useManaged ? input.baseUrl || env.baseUrl : input.baseUrl || env.baseUrl;
  const model = useManaged ? input.model || env.model : (input.model || '').trim();
  const apiKey = useManaged ? env.apiKey : (input.apiKey || '').trim();
  const temperature = Number.isFinite(input.temperature)
    ? Math.max(0, Math.min(2, Number(input.temperature)))
    : 0.7;

  return {
    useManaged,
    env,
    effective: { protocol, baseUrl, apiKey, model, temperature }
  };
}

function buildUpstreamModelsRequest(cfg: {
  protocol: AIProtocol;
  baseUrl: string;
  apiKey: string;
}): { url: string; headers: Record<string, string>; fallbackUrl?: string } {
  const cleanBase = cfg.baseUrl.trim().replace(/\/+$/, '');
  const parsed = new URL(cleanBase);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }

  if (cfg.protocol === 'anthropic') {
    let url = cleanBase;
    if (cleanBase.endsWith('/messages')) {
      url = `${cleanBase.slice(0, -'/messages'.length)}/models`;
    } else if (!cleanBase.endsWith('/models')) {
      url = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`;
    }
    const headers: Record<string, string> = {
      'anthropic-version': '2023-06-01'
    };
    if (cfg.apiKey) headers['x-api-key'] = cfg.apiKey;
    return { url, headers };
  }

  const strippedBase = cleanBase.endsWith('/chat/completions')
    ? cleanBase.slice(0, -'/chat/completions'.length)
    : cleanBase;
  const strippedUrl = new URL(strippedBase);

  let url = strippedBase;
  if (!strippedBase.endsWith('/models')) {
    url =
      strippedUrl.pathname === '/' || strippedUrl.pathname === ''
        ? `${strippedBase}/v1/models`
        : `${strippedBase}/models`;
  }

  const headers: Record<string, string> = {};
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const isLocalHost =
    strippedUrl.hostname === 'localhost' ||
    strippedUrl.hostname === '127.0.0.1' ||
    strippedUrl.hostname === '::1';
  const fallbackUrl =
    isLocalHost || strippedUrl.port === '11434' ? `${strippedUrl.origin}/api/tags` : undefined;

  return fallbackUrl ? { url, headers, fallbackUrl } : { url, headers };
}

function extractModelIds(json: unknown): string[] {
  const seen = new Set<string>();
  const addId = (val: unknown) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (trimmed) seen.add(trimmed);
    }
  };
  const collectItem = (item: unknown) => {
    if (typeof item === 'string') {
      addId(item);
      return;
    }
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    addId(obj.id ?? obj.name ?? obj.model);
  };

  if (Array.isArray(json)) {
    for (const item of json) collectItem(item);
  } else if (json && typeof json === 'object') {
    const obj = json as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      for (const item of obj.data) collectItem(item);
    }
    if (Array.isArray(obj.models)) {
      for (const item of obj.models) collectItem(item);
    }
  }

  return Array.from(seen).sort((a, b) => a.localeCompare(b));
}

export async function handleAIRoute(
  pathname: string,
  method: string,
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (pathname === '/api/ai/config' && method === 'GET') {
    const env = readServerAIEnv();
    sendJson(res, 200, {
      serverManagedAvailable: env.serverManagedAvailable,
      ...(env.serverManagedAvailable
        ? {
            provider: env.provider,
            baseUrl: env.baseUrl,
            model: env.model,
            protocol: env.protocol
          }
        : {})
    });
    return true;
  }

  if (pathname === '/api/ai/test' && method === 'POST') {
    const start = Date.now();
    try {
      const payload = await readJsonBody<{ config?: ProxyConfigInput }>(req, 1024 * 1024);
      const { effective } = resolveEffectiveConfig(payload.config);
      let built: ReturnType<typeof buildUpstreamRequest>;
      try {
        built = buildUpstreamRequest(
          effective,
          [{ role: 'user', content: 'Reply with "OK".' }],
          false,
          16
        );
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          latencyMs: Date.now() - start,
          error: err instanceof Error ? err.message : 'Invalid Base URL'
        });
        return true;
      }

      const upstream = await fetch(built.url, {
        method: 'POST',
        headers: built.headers,
        body: JSON.stringify(built.body)
      });
      const latencyMs = Date.now() - start;
      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        sendJson(res, 200, {
          ok: false,
          latencyMs,
          error: `HTTP ${upstream.status}${text ? `: ${text.slice(0, 180)}` : ''}`
        });
        return true;
      }
      sendJson(res, 200, { ok: true, latencyMs });
      return true;
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err)
      });
      return true;
    }
  }

  if (pathname === '/api/ai/models' && method === 'POST') {
    try {
      const payload = await readJsonBody<{ config?: ProxyConfigInput }>(req, 1024 * 1024);
      const { effective } = resolveEffectiveConfig(payload.config);
      let built: ReturnType<typeof buildUpstreamModelsRequest>;
      try {
        built = buildUpstreamModelsRequest(effective);
      } catch (err) {
        sendJson(res, 400, {
          ok: false,
          models: [],
          error: err instanceof Error ? err.message : 'Invalid Base URL'
        });
        return true;
      }

      let upstream = await fetch(built.url, {
        method: 'GET',
        headers: built.headers
      });
      if (!upstream.ok && built.fallbackUrl) {
        upstream = await fetch(built.fallbackUrl, {
          method: 'GET',
          headers: built.headers
        });
      }
      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        sendJson(res, 200, {
          ok: false,
          models: [],
          error: `HTTP ${upstream.status}${text ? `: ${text.slice(0, 180)}` : ''}`
        });
        return true;
      }
      const json = await upstream.json();
      sendJson(res, 200, { ok: true, models: extractModelIds(json) });
      return true;
    } catch (err) {
      sendJson(res, 500, {
        ok: false,
        models: [],
        error: err instanceof Error ? err.message : String(err)
      });
      return true;
    }
  }

  if (pathname === '/api/ai/chat' && method === 'POST') {
    let payload: ChatRequestPayload;
    try {
      payload = await readJsonBody<ChatRequestPayload>(req, MAX_PROXY_CHAT_BODY_BYTES);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid JSON payload' });
      return true;
    }

    const { effective } = resolveEffectiveConfig(payload.config);
    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const stream = payload.stream !== false;

    let built: ReturnType<typeof buildUpstreamRequest>;
    try {
      built = buildUpstreamRequest(effective, messages, stream);
    } catch (err) {
      sendJson(res, 400, { error: err instanceof Error ? err.message : 'Invalid AI Base URL' });
      return true;
    }

    const controller = new AbortController();
    const onClientClose = () => {
      if (!res.writableFinished) {
        controller.abort();
      }
    };
    if (typeof res.on === 'function') {
      res.on('close', onClientClose);
    }

    try {
      const upstream = await fetch(built.url, {
        method: 'POST',
        headers: built.headers,
        body: JSON.stringify(built.body),
        signal: controller.signal
      });

      const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8';
      if (!upstream.ok || !stream || !upstream.body) {
        const buf = Buffer.from(await upstream.arrayBuffer());
        res.writeHead(upstream.status, {
          'Content-Type': contentType,
          'Content-Length': buf.length
        });
        res.end(buf);
        return true;
      }

      res.writeHead(upstream.status, {
        'Content-Type': contentType.includes('text/event-stream')
          ? 'text/event-stream; charset=utf-8'
          : contentType,
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive'
      });

      const reader = upstream.body.getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.length > 0) {
          res.write(Buffer.from(value));
        }
      }
      res.end();
      return true;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      if (!res.headersSent) {
        sendJson(res, isAbort ? 499 : 502, {
          error: err instanceof Error ? err.message : 'Upstream AI request failed'
        });
      } else {
        res.end();
      }
      return true;
    } finally {
      if (typeof res.off === 'function') {
        res.off('close', onClientClose);
      }
    }
  }

  return false;
}
