import type { AIConfig, AIProtocol, AIProviderId, AIProviderPreset } from './types';

export const AI_PROVIDER_PRESETS: AIProviderPreset[] = [
  {
    id: 'openai',
    name: 'OpenAI',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    description: 'OpenAI API'
  },
  {
    id: 'anthropic',
    name: 'Claude (Anthropic)',
    protocol: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com',
    requiresApiKey: true,
    description: 'Anthropic Messages API'
  },
  {
    id: 'gemini',
    name: 'Google Gemini',
    protocol: 'openai',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    requiresApiKey: true,
    description: 'Gemini OpenAI-compatible'
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    requiresApiKey: true,
    description: 'DeepSeek API'
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    protocol: 'openai',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    requiresApiKey: true,
    description: 'Multi-model gateway'
  },
  {
    id: 'ollama',
    name: 'Ollama (Local)',
    protocol: 'openai',
    defaultBaseUrl: 'http://localhost:11434/v1',
    requiresApiKey: false,
    description: 'Local offline LLM'
  },
  {
    id: 'custom',
    name: 'Custom Compatible',
    protocol: 'openai',
    defaultBaseUrl: 'https://api.openai.com/v1',
    requiresApiKey: true,
    description: 'OpenAI / Anthropic compatible'
  }
];

export const DEFAULT_AI_CONFIG: AIConfig = {
  provider: 'openai',
  protocol: 'openai',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: '',
  temperature: 0.7,
  outputLanguage: 'auto-ui',
  useServerManagedKey: false
};

export function getProviderPreset(id: AIProviderId): AIProviderPreset {
  return AI_PROVIDER_PRESETS.find((p) => p.id === id) || AI_PROVIDER_PRESETS[0];
}

export function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Invalid AI Base URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol: ${parsed.protocol}`);
  }
  return trimmed;
}

export interface BuiltAIRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

export function buildProviderRequest(
  config: Pick<AIConfig, 'protocol' | 'baseUrl' | 'apiKey' | 'model' | 'temperature'>,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  stream: boolean,
  options?: { maxTokens?: number }
): BuiltAIRequest {
  const cleanBase = normalizeBaseUrl(config.baseUrl);
  const apiKey = (config.apiKey || '').trim();
  const model = (config.model || '').trim();
  if (!model) {
    throw new Error('AI model name is required');
  }
  const temperature = Number.isFinite(config.temperature)
    ? Math.max(0, Math.min(2, config.temperature))
    : 0.7;

  if (config.protocol === 'anthropic') {
    let url = cleanBase;
    if (!cleanBase.endsWith('/messages')) {
      url = cleanBase.endsWith('/v1') ? `${cleanBase}/messages` : `${cleanBase}/v1/messages`;
    }

    const systemParts: string[] = [];
    const chatMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [];
    for (const m of messages) {
      if (m.role === 'system') {
        if (m.content.trim()) systemParts.push(m.content);
      } else {
        chatMessages.push({ role: m.role, content: m.content });
      }
    }
    if (chatMessages.length === 0) {
      chatMessages.push({ role: 'user', content: 'Hello' });
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }

    const body: Record<string, unknown> = {
      model,
      max_tokens: options?.maxTokens ?? 4096,
      temperature: Math.min(1, temperature),
      stream,
      messages: chatMessages
    };
    if (systemParts.length > 0) {
      body.system = systemParts.join('\n\n');
    }

    return { url, headers, body };
  }

  // OpenAI-compatible protocol
  const parsed = new URL(cleanBase);
  let url = cleanBase;
  if (!cleanBase.endsWith('/chat/completions')) {
    if (parsed.pathname === '/' || parsed.pathname === '') {
      url = `${cleanBase}/v1/chat/completions`;
    } else {
      url = `${cleanBase}/chat/completions`;
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json'
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (cleanBase.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://mindflowy.app';
    headers['X-Title'] = 'MindFlowy';
  }

  const body: Record<string, unknown> = {
    model,
    messages: messages.map((m) => ({ role: m.role, content: m.content })),
    temperature,
    stream
  };
  if (options?.maxTokens) {
    body.max_tokens = options.maxTokens;
  }

  return { url, headers, body };
}

export interface BuiltAIModelsRequest {
  url: string;
  headers: Record<string, string>;
  fallbackUrl?: string;
}

export function buildModelsListRequest(
  config: Pick<AIConfig, 'protocol' | 'baseUrl' | 'apiKey'>
): BuiltAIModelsRequest {
  const cleanBase = normalizeBaseUrl(config.baseUrl);
  const apiKey = (config.apiKey || '').trim();

  if (config.protocol === 'anthropic') {
    let url = cleanBase;
    if (cleanBase.endsWith('/messages')) {
      url = `${cleanBase.slice(0, -'/messages'.length)}/models`;
    } else if (!cleanBase.endsWith('/models')) {
      url = cleanBase.endsWith('/v1') ? `${cleanBase}/models` : `${cleanBase}/v1/models`;
    }

    const headers: Record<string, string> = {
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
    }
    return { url, headers };
  }

  // OpenAI-compatible protocol
  const strippedBase = cleanBase.endsWith('/chat/completions')
    ? cleanBase.slice(0, -'/chat/completions'.length)
    : cleanBase;
  const parsed = new URL(strippedBase);

  let url = strippedBase;
  if (!strippedBase.endsWith('/models')) {
    if (parsed.pathname === '/' || parsed.pathname === '') {
      url = `${strippedBase}/v1/models`;
    } else {
      url = `${strippedBase}/models`;
    }
  }

  const headers: Record<string, string> = {};
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  if (cleanBase.includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://mindflowy.app';
    headers['X-Title'] = 'MindFlowy';
  }

  const isLocalHost =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '::1';
  const fallbackUrl =
    isLocalHost || parsed.port === '11434' ? `${parsed.origin}/api/tags` : undefined;

  return fallbackUrl ? { url, headers, fallbackUrl } : { url, headers };
}

export function extractModelIdsFromResponse(json: unknown): string[] {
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

export interface SSEParseResult {
  delta?: string;
  done?: boolean;
  error?: string;
}

export function parseOpenAISSELine(rawLine: string): SSEParseResult | null {
  const line = rawLine.trim();
  if (!line || line.startsWith(':')) return null;
  const data = line.startsWith('data:') ? line.slice(5).trim() : line;
  if (!data) return null;
  if (data === '[DONE]') return { done: true };
  try {
    const parsed = JSON.parse(data) as {
      error?: { message?: string };
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
        finish_reason?: string | null;
      }>;
    };
    if (parsed.error?.message) {
      return { error: parsed.error.message };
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

export function parseAnthropicSSELine(rawLine: string): SSEParseResult | null {
  const line = rawLine.trim();
  if (!line || line.startsWith(':') || line.startsWith('event:')) return null;
  const data = line.startsWith('data:') ? line.slice(5).trim() : line;
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as {
      type?: string;
      delta?: { type?: string; text?: string };
      error?: { message?: string };
    };
    if (parsed.type === 'error' || parsed.error) {
      return { error: parsed.error?.message || 'Anthropic stream error' };
    }
    if (parsed.type === 'content_block_delta' && typeof parsed.delta?.text === 'string') {
      return { delta: parsed.delta.text };
    }
    if (parsed.type === 'message_stop') {
      return { done: true };
    }
    return null;
  } catch {
    return null;
  }
}

export function parseSSELine(protocol: AIProtocol, rawLine: string): SSEParseResult | null {
  return protocol === 'anthropic'
    ? parseAnthropicSSELine(rawLine)
    : parseOpenAISSELine(rawLine);
}

export function extractNonStreamText(protocol: AIProtocol, json: unknown): string {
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
