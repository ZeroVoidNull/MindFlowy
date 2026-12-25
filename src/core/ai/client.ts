import { getActiveRemoteClient, getPlatformAdapter } from '../../platform';
import { t } from '../i18n';
import {
  buildModelsListRequest,
  buildProviderRequest,
  extractModelIdsFromResponse,
  extractNonStreamText,
  getProviderPreset,
  normalizeBaseUrl,
  parseSSELine,
  validateAIMessages
} from './providers';
import type {
  AIChatMessage,
  AIConfig,
  AIModelsResult,
  AIStreamCallbacks,
  AITestResult,
  ServerAIConfigInfo
} from './types';

function isLocalEndpoint(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1';
  } catch {
    return false;
  }
}

export function hasAICredentials(config: AIConfig): boolean {
  if (config.useServerManagedKey) return true;
  const preset = getProviderPreset(config.provider);
  if (!preset.requiresApiKey) return true;
  if (config.provider === 'custom' && isLocalEndpoint(config.baseUrl)) return true;
  return Boolean(config.apiKey.trim());
}

export function isAIConfigReady(config: AIConfig): boolean {
  return (
    hasAICredentials(config) &&
    (Boolean(config.useServerManagedKey) || Boolean(config.model.trim()))
  );
}

function formatHttpError(status: number, bodyText: string): string {
  if (status === 401 || status === 403) {
    return t('ai.errUnauthorized');
  }
  if (status === 429) {
    return t('ai.errRateLimit');
  }
  try {
    const json = JSON.parse(bodyText) as { error?: { message?: string } | string; message?: string };
    const msg =
      typeof json.error === 'string'
        ? json.error
        : json.error?.message || json.message;
    if (msg) return `HTTP ${status}: ${msg}`;
  } catch {
    // ignore JSON parse failure
  }
  return `HTTP ${status}${bodyText ? `: ${bodyText.slice(0, 200)}` : ''}`;
}

export async function fetchServerAIConfig(): Promise<ServerAIConfigInfo | null> {
  const remoteClient = getActiveRemoteClient();
  if (remoteClient) {
    try {
      return (await remoteClient.getAIConfig()) as ServerAIConfigInfo;
    } catch {
      return null;
    }
  }
  const adapter = getPlatformAdapter();
  if (adapter.kind !== 'server') return null;
  try {
    const token = adapter.getAccessToken?.() || '';
    const res = await fetch('/api/ai/config', {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerAIConfigInfo;
  } catch {
    return null;
  }
}

export async function streamAIChat(
  config: AIConfig,
  messages: AIChatMessage[],
  callbacks: AIStreamCallbacks,
  signal?: AbortSignal
): Promise<string> {
  if (!hasAICredentials(config)) {
    const err = new Error(t('ai.errMissingKey'));
    callbacks.onError?.(err);
    throw err;
  }
  if (!config.useServerManagedKey && !config.model.trim()) {
    const err = new Error(t('ai.errMissingModel'));
    callbacks.onError?.(err);
    throw err;
  }

  try {
    validateAIMessages(messages);
  } catch (err) {
    const wrapped = err instanceof Error ? err : new Error(String(err));
    callbacks.onError?.(wrapped);
    throw wrapped;
  }

  let cleanBase: string;
  try {
    cleanBase = normalizeBaseUrl(config.baseUrl);
  } catch {
    const err = new Error(t('ai.errInvalidUrl', { url: config.baseUrl }));
    callbacks.onError?.(err);
    throw err;
  }

  const normalizedConfig: AIConfig = { ...config, baseUrl: cleanBase };

  // 1. Electron Desktop: Server-Managed AI Proxy OR Direct Native IPC Stream
  const electronApi = typeof window !== 'undefined' ? window.electronAPI : undefined;
  const activeRemote = getActiveRemoteClient();
  const useDesktopServerAi = Boolean(
    electronApi?.remoteAiChatStream &&
      electronApi?.onAiStreamEvent &&
      normalizedConfig.useServerManagedKey &&
      activeRemote?.serverId
  );

  if (useDesktopServerAi && electronApi?.remoteAiChatStream && electronApi.onAiStreamEvent && activeRemote?.serverId) {
    const requestId = `rai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    let accumulated = '';
    const serverId = activeRemote.serverId;

    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      let unsubscribe = () => {};
      const cleanup = () => {
        unsubscribe();
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        void electronApi.remoteAiChatAbort?.(requestId);
        if (!settled) {
          settled = true;
          cleanup();
          const err = new Error(t('ai.errAborted'));
          callbacks.onError?.(err);
          reject(err);
        }
      };

      if (signal?.aborted) {
        const err = new Error(t('ai.errAborted'));
        callbacks.onError?.(err);
        reject(err);
        return;
      }

      unsubscribe = electronApi.onAiStreamEvent!((ev) => {
        if (ev.requestId !== requestId || settled) return;
        if (ev.type === 'delta' && ev.chunk) {
          accumulated += ev.chunk;
          callbacks.onDelta(ev.chunk, accumulated);
        } else if (ev.type === 'done') {
          settled = true;
          cleanup();
          const finalText = accumulated || ev.fullText || '';
          callbacks.onDone?.(finalText);
          resolve(finalText);
        } else if (ev.type === 'error') {
          settled = true;
          cleanup();
          const err = new Error(ev.error || 'AI stream error');
          callbacks.onError?.(err);
          reject(err);
        }
      });

      signal?.addEventListener('abort', onAbort, { once: true });

      electronApi
        .remoteAiChatStream!(requestId, {
          serverId,
          config: normalizedConfig as unknown as Record<string, unknown>,
          messages,
          protocol: normalizedConfig.protocol
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            cleanup();
            const e = err instanceof Error ? err : new Error(String(err));
            callbacks.onError?.(e);
            reject(e);
          }
        });
    });
  }

  const startStream = electronApi?.aiChatStream;
  const subscribeStream = electronApi?.onAiStreamEvent;
  if (startStream && subscribeStream) {
    const requestId = `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const built = buildProviderRequest(normalizedConfig, messages, true);
    let accumulated = '';

    return await new Promise<string>((resolve, reject) => {
      let settled = false;
      let unsubscribe = () => {};
      const cleanup = () => {
        unsubscribe();
        signal?.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        void electronApi?.aiChatAbort?.(requestId);
        if (!settled) {
          settled = true;
          cleanup();
          const err = new Error(t('ai.errAborted'));
          callbacks.onError?.(err);
          reject(err);
        }
      };

      if (signal?.aborted) {
        const err = new Error(t('ai.errAborted'));
        callbacks.onError?.(err);
        reject(err);
        return;
      }

      unsubscribe = subscribeStream((ev) => {
        if (ev.requestId !== requestId || settled) return;
        if (ev.type === 'delta' && ev.chunk) {
          accumulated += ev.chunk;
          callbacks.onDelta(ev.chunk, accumulated);
        } else if (ev.type === 'done') {
          settled = true;
          cleanup();
          const finalText = accumulated || ev.fullText || '';
          callbacks.onDone?.(finalText);
          resolve(finalText);
        } else if (ev.type === 'error') {
          settled = true;
          cleanup();
          const err = new Error(ev.error || 'AI stream error');
          callbacks.onError?.(err);
          reject(err);
        }
      });

      signal?.addEventListener('abort', onAbort, { once: true });

      startStream(requestId, {
        url: built.url,
        headers: built.headers,
        body: built.body,
        protocol: normalizedConfig.protocol
      }).catch((err) => {
        if (!settled) {
          settled = true;
          cleanup();
          const e = err instanceof Error ? err : new Error(String(err));
          callbacks.onError?.(e);
          reject(e);
        }
      });
    });
  }

  // 2. Self-Hosted Server Proxy OR Browser Direct Fetch
  const adapter = getPlatformAdapter();
  const useServerProxy = adapter.kind === 'server';

  let fetchUrl: string;
  let fetchHeaders: Record<string, string>;
  let fetchBody: string;

  if (useServerProxy) {
    const token = adapter.getAccessToken?.() || '';
    fetchUrl = '/api/ai/chat';
    fetchHeaders = {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    };
    fetchBody = JSON.stringify({
      config: normalizedConfig,
      messages,
      stream: true
    });
  } else {
    const built = buildProviderRequest(normalizedConfig, messages, true);
    fetchUrl = built.url;
    fetchHeaders = built.headers;
    fetchBody = JSON.stringify(built.body);
  }

  let res: Response;
  try {
    res = await fetch(fetchUrl, {
      method: 'POST',
      headers: fetchHeaders,
      body: fetchBody,
      signal
    });
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const wrapped = new Error(isAbort ? t('ai.errAborted') : err instanceof Error ? err.message : String(err));
    callbacks.onError?.(wrapped);
    throw wrapped;
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err = new Error(formatHttpError(res.status, errText));
    callbacks.onError?.(err);
    throw err;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json') || !res.body) {
    const json = await res.json();
    const text = extractNonStreamText(normalizedConfig.protocol, json);
    if (text) {
      callbacks.onDelta(text, text);
    }
    callbacks.onDone?.(text);
    return text;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let accumulated = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const line of lines) {
        const parsed = parseSSELine(normalizedConfig.protocol, line);
        if (!parsed) continue;
        if (parsed.error) {
          throw new Error(parsed.error);
        }
        if (parsed.delta) {
          accumulated += parsed.delta;
          callbacks.onDelta(parsed.delta, accumulated);
        }
      }
    }
    if (buffer.trim()) {
      const parsed = parseSSELine(normalizedConfig.protocol, buffer);
      if (parsed?.error) throw new Error(parsed.error);
      if (parsed?.delta) {
        accumulated += parsed.delta;
        callbacks.onDelta(parsed.delta, accumulated);
      }
    }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    const wrapped = new Error(isAbort ? t('ai.errAborted') : err instanceof Error ? err.message : String(err));
    callbacks.onError?.(wrapped);
    throw wrapped;
  }

  callbacks.onDone?.(accumulated);
  return accumulated;
}

export async function testAIConnection(config: AIConfig): Promise<AITestResult> {
  const start = Date.now();
  if (!hasAICredentials(config)) {
    return { ok: false, latencyMs: 0, error: t('ai.errMissingKey') };
  }
  if (!config.useServerManagedKey && !config.model.trim()) {
    return { ok: false, latencyMs: 0, error: t('ai.errMissingModel') };
  }

  let cleanBase: string;
  try {
    cleanBase = normalizeBaseUrl(config.baseUrl);
  } catch {
    return { ok: false, latencyMs: 0, error: t('ai.errInvalidUrl', { url: config.baseUrl }) };
  }

  const normalizedConfig: AIConfig = { ...config, baseUrl: cleanBase };
  const pingMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'user', content: 'Reply with "OK".' }
  ];

  const activeRemoteForTest = getActiveRemoteClient();
  if (normalizedConfig.useServerManagedKey && activeRemoteForTest) {
    try {
      return await activeRemoteForTest.testAIConnection(
        normalizedConfig as unknown as Record<string, unknown>
      );
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  if (typeof window !== 'undefined' && window.electronAPI?.aiTestConnection) {
    const built = buildProviderRequest(normalizedConfig, pingMessages, false, { maxTokens: 16 });
    return await window.electronAPI.aiTestConnection({
      url: built.url,
      headers: built.headers,
      body: built.body,
      protocol: normalizedConfig.protocol
    });
  }

  const adapter = getPlatformAdapter();
  if (adapter.kind === 'server') {
    const token = adapter.getAccessToken?.() || '';
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ config: normalizedConfig })
      });
      return (await res.json()) as AITestResult;
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  try {
    const built = buildProviderRequest(normalizedConfig, pingMessages, false, { maxTokens: 16 });
    const res = await fetch(built.url, {
      method: 'POST',
      headers: built.headers,
      body: JSON.stringify(built.body)
    });
    const latencyMs = Date.now() - start;
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, latencyMs, error: formatHttpError(res.status, text) };
    }
    return { ok: true, latencyMs };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function fetchAvailableModels(config: AIConfig): Promise<AIModelsResult> {
  if (!hasAICredentials(config)) {
    return { ok: false, models: [], error: t('ai.errMissingKey') };
  }

  let cleanBase: string;
  try {
    cleanBase = normalizeBaseUrl(config.baseUrl);
  } catch {
    return { ok: false, models: [], error: t('ai.errInvalidUrl', { url: config.baseUrl }) };
  }

  const normalizedConfig: AIConfig = { ...config, baseUrl: cleanBase };
  const built = buildModelsListRequest(normalizedConfig);

  const activeRemoteForModels = getActiveRemoteClient();
  if (normalizedConfig.useServerManagedKey && activeRemoteForModels) {
    try {
      return await activeRemoteForModels.listAIModels(
        normalizedConfig as unknown as Record<string, unknown>
      );
    } catch (err) {
      return {
        ok: false,
        models: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  if (typeof window !== 'undefined' && window.electronAPI?.aiListModels) {
    return await window.electronAPI.aiListModels(built);
  }

  const adapter = getPlatformAdapter();
  if (adapter.kind === 'server') {
    const token = adapter.getAccessToken?.() || '';
    try {
      const res = await fetch('/api/ai/models', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        body: JSON.stringify({ config: normalizedConfig })
      });
      const text = await res.text().catch(() => '');
      try {
        const parsed = JSON.parse(text) as Partial<AIModelsResult>;
        if (typeof parsed.ok === 'boolean') {
          return {
            ok: parsed.ok,
            models: Array.isArray(parsed.models) ? parsed.models : [],
            ...(parsed.error ? { error: parsed.error } : {})
          };
        }
      } catch {
        // fallback to HTTP error below
      }
      return {
        ok: false,
        models: [],
        error: formatHttpError(res.status, text)
      };
    } catch (err) {
      return {
        ok: false,
        models: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  try {
    let res = await fetch(built.url, {
      method: 'GET',
      headers: built.headers
    });
    if (!res.ok && built.fallbackUrl) {
      res = await fetch(built.fallbackUrl, {
        method: 'GET',
        headers: built.headers
      });
    }
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { ok: false, models: [], error: formatHttpError(res.status, text) };
    }
    const json = await res.json();
    return { ok: true, models: extractModelIdsFromResponse(json) };
  } catch (err) {
    return {
      ok: false,
      models: [],
      error: err instanceof Error ? err.message : String(err)
    };
  }
}
