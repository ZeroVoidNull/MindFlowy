import { ipcMain, type BrowserWindow } from 'electron';

type AIProtocol = 'openai' | 'anthropic';

interface AIStreamPayload {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
  protocol: AIProtocol;
}

interface AIModelsPayload {
  url: string;
  headers: Record<string, string>;
  fallbackUrl?: string;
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

const activeRequests = new Map<string, AbortController>();

function assertHttpUrl(raw: string): URL {
  const u = new URL(raw);
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${u.protocol}`);
  }
  return u;
}

function parseSSEChunkLine(
  protocol: AIProtocol,
  rawLine: string
): { delta?: string; done?: boolean; error?: string } | null {
  const line = rawLine.trim();
  if (!line || line.startsWith(':') || line.startsWith('event:')) return null;
  const data = line.startsWith('data:') ? line.slice(5).trim() : line;
  if (!data) return null;
  if (data === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(data) as {
      type?: string;
      delta?: { type?: string; text?: string };
      error?: { message?: string } | string;
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
        finish_reason?: string | null;
      }>;
    };
    if (protocol === 'anthropic') {
      if (parsed.type === 'error' || parsed.error) {
        const msg =
          typeof parsed.error === 'string'
            ? parsed.error
            : parsed.error?.message || 'Anthropic stream error';
        return { error: msg };
      }
      if (parsed.type === 'content_block_delta' && typeof parsed.delta?.text === 'string') {
        return { delta: parsed.delta.text };
      }
      if (parsed.type === 'message_stop') {
        return { done: true };
      }
      return null;
    }

    if (parsed.error) {
      const msg =
        typeof parsed.error === 'string'
          ? parsed.error
          : parsed.error?.message || 'OpenAI stream error';
      return { error: msg };
    }
    const choice = parsed.choices?.[0];
    const delta = choice?.delta?.content ?? choice?.message?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      return { delta };
    }
    if (choice?.finish_reason) {
      return { done: true };
    }
    return null;
  } catch {
    return null;
  }
}

function extractNonStreamText(protocol: AIProtocol, json: unknown): string {
  if (!json || typeof json !== 'object') return '';
  const obj = json as Record<string, unknown>;
  if (protocol === 'anthropic') {
    const content = obj.content;
    if (Array.isArray(content)) {
      return content
        .map((c) =>
          c && typeof c === 'object' && 'text' in c ? String((c as { text: unknown }).text || '') : ''
        )
        .join('');
    }
    return '';
  }
  const choices = obj.choices;
  if (Array.isArray(choices) && choices[0] && typeof choices[0] === 'object') {
    const first = choices[0] as { message?: { content?: unknown }; text?: unknown };
    if (typeof first.message?.content === 'string') return first.message.content;
    if (typeof first.text === 'string') return first.text;
  }
  return '';
}

function formatHttpError(status: number, bodyText: string): string {
  try {
    const json = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    const msg =
      typeof json.error === 'string'
        ? json.error
        : json.error?.message || json.message;
    if (msg) return `HTTP ${status}: ${msg}`;
  } catch {
    // ignore
  }
  return `HTTP ${status}${bodyText ? `: ${bodyText.slice(0, 200)}` : ''}`;
}

export function registerAIHandlers(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('ai:chat-stream', async (evt, requestId: string, payload: AIStreamPayload) => {
    const sendEvent = (evPayload: {
      requestId: string;
      type: 'delta' | 'done' | 'error';
      chunk?: string;
      fullText?: string;
      error?: string;
    }) => {
      if (!evt.sender.isDestroyed()) {
        evt.sender.send('ai:stream-event', evPayload);
        return;
      }
      const win = getWin();
      if (win && !win.isDestroyed()) {
        win.webContents.send('ai:stream-event', evPayload);
      }
    };
    const controller = new AbortController();
    activeRequests.set(requestId, controller);
    let accumulated = '';

    try {
      assertHttpUrl(payload.url);
      const res = await fetch(payload.url, {
        method: 'POST',
        headers: payload.headers,
        body: JSON.stringify(payload.body),
        signal: controller.signal
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        sendEvent({
          requestId,
          type: 'error',
          error: formatHttpError(res.status, errText)
        });
        return;
      }

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json') || !res.body) {
        const json = await res.json();
        const text = extractNonStreamText(payload.protocol, json);
        if (text) {
          sendEvent({ requestId, type: 'delta', chunk: text });
        }
        sendEvent({ requestId, type: 'done', fullText: text });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const parsed = parseSSEChunkLine(payload.protocol, line);
          if (!parsed) continue;
          if (parsed.error) {
            sendEvent({ requestId, type: 'error', error: parsed.error });
            return;
          }
          if (parsed.delta) {
            accumulated += parsed.delta;
            sendEvent({ requestId, type: 'delta', chunk: parsed.delta });
          }
        }
      }

      if (buffer.trim()) {
        const parsed = parseSSEChunkLine(payload.protocol, buffer);
        if (parsed?.error) {
          sendEvent({ requestId, type: 'error', error: parsed.error });
          return;
        }
        if (parsed?.delta) {
          accumulated += parsed.delta;
          sendEvent({ requestId, type: 'delta', chunk: parsed.delta });
        }
      }

      sendEvent({ requestId, type: 'done', fullText: accumulated });
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      sendEvent({
        requestId,
        type: 'error',
        error: isAbort ? 'Aborted' : err instanceof Error ? err.message : String(err)
      });
    } finally {
      activeRequests.delete(requestId);
    }
  });

  ipcMain.handle('ai:chat-abort', (_evt, requestId: string) => {
    const controller = activeRequests.get(requestId);
    if (controller) {
      controller.abort();
      activeRequests.delete(requestId);
    }
  });

  ipcMain.handle('ai:test-connection', async (_evt, payload: AIStreamPayload) => {
    const start = Date.now();
    try {
      assertHttpUrl(payload.url);
      const res = await fetch(payload.url, {
        method: 'POST',
        headers: payload.headers,
        body: JSON.stringify(payload.body)
      });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, latencyMs, error: formatHttpError(res.status, errText) };
      }
      return { ok: true, latencyMs };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });

  ipcMain.handle('ai:list-models', async (_evt, payload: AIModelsPayload) => {
    try {
      assertHttpUrl(payload.url);
      if (payload.fallbackUrl) {
        assertHttpUrl(payload.fallbackUrl);
      }
      let res = await fetch(payload.url, {
        method: 'GET',
        headers: payload.headers
      });
      if (!res.ok && payload.fallbackUrl) {
        res = await fetch(payload.fallbackUrl, {
          method: 'GET',
          headers: payload.headers
        });
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { ok: false, models: [], error: formatHttpError(res.status, errText) };
      }
      const json = await res.json();
      return { ok: true, models: extractModelIds(json) };
    } catch (err) {
      return {
        ok: false,
        models: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }
  });
}
