import { describe, expect, it, vi } from 'vitest';
import { migrateLegacyAIModelStorage, useAIStore } from '../src/store/useAIStore';
import {
  buildTopicContext,
  collectTranslatableTopics,
  serializeSheetOutline
} from '../src/core/ai/contextSerializer';
import { hasAICredentials, isAIConfigReady } from '../src/core/ai/client';
import {
  AI_PROVIDER_PRESETS,
  buildModelsListRequest,
  buildProviderRequest,
  DEFAULT_AI_CONFIG,
  extractModelIdsFromResponse,
  extractNonStreamText,
  normalizeBaseUrl,
  parseAnthropicSSELine,
  parseOpenAISSELine,
  parseSSELine
} from '../src/core/ai/providers';
import {
  convertAINodesToTopics,
  countAINodes,
  parseAIGeneratedMap,
  parseAIGeneratedSubtopics,
  parseAITranslationMap,
  stripReasoningBlocks
} from '../src/core/ai/treeParser';
import { createDefaultSheet, createTopic } from '../src/core/model/factory';

describe('AI Providers, Request Builder & SSE Parsers', () => {
  it('exposes presets for OpenAI, Claude, Gemini, DeepSeek, OpenRouter, Ollama, and Custom', () => {
    const ids = AI_PROVIDER_PRESETS.map((p) => p.id);
    expect(ids).toEqual([
      'openai',
      'anthropic',
      'gemini',
      'deepseek',
      'openrouter',
      'ollama',
      'custom'
    ]);
  });

  it('validates and normalizes base URLs strictly to http/https', () => {
    expect(normalizeBaseUrl('https://api.openai.com/v1///')).toBe('https://api.openai.com/v1');
    expect(() => normalizeBaseUrl('file:///etc/passwd')).toThrow(/Unsupported protocol/);
    expect(() => normalizeBaseUrl('not-a-url')).toThrow(/Invalid AI Base URL/);
  });

  it('builds OpenAI, OpenRouter, Ollama, and Anthropic requests accurately', () => {
    const openaiReq = buildProviderRequest(
      {
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1/',
        apiKey: 'sk-test',
        model: 'gpt-4o-mini',
        temperature: 0.5
      },
      [
        { role: 'system', content: 'You are helpful' },
        { role: 'user', content: 'Hi' }
      ],
      true
    );
    expect(openaiReq.url).toBe('https://api.openai.com/v1/chat/completions');
    expect(openaiReq.headers.Authorization).toBe('Bearer sk-test');
    expect(openaiReq.body.stream).toBe(true);

    const openrouterReq = buildProviderRequest(
      {
        protocol: 'openai',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'or-key',
        model: 'openai/gpt-4o-mini',
        temperature: 0.7
      },
      [{ role: 'user', content: 'Hello' }],
      false
    );
    expect(openrouterReq.headers['HTTP-Referer']).toBe('https://mindflowy.app');
    expect(openrouterReq.headers['X-Title']).toBe('MindFlowy');

    const claudeReq = buildProviderRequest(
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ant-key',
        model: 'claude-sonnet-4-20250514',
        temperature: 1.6
      },
      [
        { role: 'system', content: 'Sys prompt' },
        { role: 'user', content: 'Make map' }
      ],
      true,
      { maxTokens: 2048 }
    );
    expect(claudeReq.url).toBe('https://api.anthropic.com/v1/messages');
    expect(claudeReq.headers['x-api-key']).toBe('ant-key');
    expect(claudeReq.headers['anthropic-version']).toBe('2023-06-01');
    expect(claudeReq.body.system).toBe('Sys prompt');
    expect(claudeReq.body.temperature).toBe(1);
    expect(claudeReq.body.max_tokens).toBe(2048);
    expect(Array.isArray(claudeReq.body.messages)).toBe(true);
    expect((claudeReq.body.messages as Array<{ role: string }>).length).toBe(1);
  });

  it('parses OpenAI & Anthropic SSE lines and non-stream responses', () => {
    expect(parseOpenAISSELine('')).toBeNull();
    expect(parseOpenAISSELine(': ping')).toBeNull();
    expect(parseOpenAISSELine('data: {"choices":[{"delta":{"content":"Hello"}}]}')).toEqual({
      delta: 'Hello'
    });
    expect(parseOpenAISSELine('data: [DONE]')).toEqual({ done: true });
    expect(parseOpenAISSELine('data: {"error":{"message":"Quota exceeded"}}')).toEqual({
      error: 'Quota exceeded'
    });

    expect(parseAnthropicSSELine('event: content_block_delta')).toBeNull();
    expect(
      parseSSELine(
        'anthropic',
        'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"World"}}'
      )
    ).toEqual({ delta: 'World' });
    expect(parseSSELine('anthropic', 'data: {"type":"message_stop"}')).toEqual({ done: true });

    expect(
      extractNonStreamText('openai', { choices: [{ message: { content: 'OpenAI OK' } }] })
    ).toBe('OpenAI OK');
    expect(extractNonStreamText('anthropic', { content: [{ text: 'Claude OK' }] })).toBe(
      'Claude OK'
    );
  });

  it('starts with an empty model name, requires explicit model input, and builds model-list requests', () => {
    expect(DEFAULT_AI_CONFIG.model).toBe('');
    for (const preset of AI_PROVIDER_PRESETS) {
      expect('defaultModels' in preset).toBe(false);
    }

    expect(() =>
      buildProviderRequest(
        {
          protocol: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          model: '   ',
          temperature: 0.7
        },
        [{ role: 'user', content: 'hi' }],
        false
      )
    ).toThrow(/model name is required/i);

    expect(
      buildModelsListRequest({
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-test'
      })
    ).toEqual({
      url: 'https://api.openai.com/v1/models',
      headers: { Authorization: 'Bearer sk-test' }
    });

    expect(
      buildModelsListRequest({
        protocol: 'openai',
        baseUrl: 'https://example.com',
        apiKey: 'sk-test'
      }).url
    ).toBe('https://example.com/v1/models');

    expect(
      buildModelsListRequest({
        protocol: 'openai',
        baseUrl: 'https://example.com/v1/chat/completions',
        apiKey: 'sk-test'
      }).url
    ).toBe('https://example.com/v1/models');

    expect(
      buildModelsListRequest({
        protocol: 'openai',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        apiKey: 'gem-key'
      }).url
    ).toBe('https://generativelanguage.googleapis.com/v1beta/openai/models');

    const openrouterModelsReq = buildModelsListRequest({
      protocol: 'openai',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: 'or-key'
    });
    expect(openrouterModelsReq.url).toBe('https://openrouter.ai/api/v1/models');
    expect(openrouterModelsReq.headers['HTTP-Referer']).toBe('https://mindflowy.app');

    expect(
      buildModelsListRequest({
        protocol: 'openai',
        baseUrl: 'http://localhost:11434/v1',
        apiKey: ''
      })
    ).toEqual({
      url: 'http://localhost:11434/v1/models',
      headers: {},
      fallbackUrl: 'http://localhost:11434/api/tags'
    });

    expect(
      buildModelsListRequest({
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ant-key'
      })
    ).toEqual({
      url: 'https://api.anthropic.com/v1/models',
      headers: {
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        'x-api-key': 'ant-key'
      }
    });

    expect(
      buildModelsListRequest({
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com/v1/messages',
        apiKey: 'ant-key'
      }).url
    ).toBe('https://api.anthropic.com/v1/models');
  });

  it('extracts, deduplicates, and sorts model IDs across OpenAI, Anthropic, Ollama, and arrays', () => {
    expect(
      extractModelIdsFromResponse({
        data: [{ id: 'gpt-4o' }, { id: ' gpt-4o-mini ' }, { id: 'gpt-4o' }, { id: '' }]
      })
    ).toEqual(['gpt-4o', 'gpt-4o-mini']);

    expect(
      extractModelIdsFromResponse({
        models: [{ name: 'qwen2.5:7b' }, { model: 'llama3.2' }, { name: 'qwen2.5:7b' }]
      })
    ).toEqual(['llama3.2', 'qwen2.5:7b']);

    expect(extractModelIdsFromResponse(['b-model', { id: 'a-model' }, 'b-model'])).toEqual([
      'a-model',
      'b-model'
    ]);
  });

  it('distinguishes credentials readiness from full config readiness with model name', () => {
    const missingKey = { ...DEFAULT_AI_CONFIG };
    expect(hasAICredentials(missingKey)).toBe(false);
    expect(isAIConfigReady(missingKey)).toBe(false);

    const hasKeyNoModel = { ...DEFAULT_AI_CONFIG, apiKey: 'sk-123', model: '' };
    expect(hasAICredentials(hasKeyNoModel)).toBe(true);
    expect(isAIConfigReady(hasKeyNoModel)).toBe(false);

    const complete = { ...DEFAULT_AI_CONFIG, apiKey: 'sk-123', model: 'gpt-4.1-mini' };
    expect(isAIConfigReady(complete)).toBe(true);

    const ollamaNoModel = {
      ...DEFAULT_AI_CONFIG,
      provider: 'ollama' as const,
      baseUrl: 'http://localhost:11434/v1',
      model: ''
    };
    expect(hasAICredentials(ollamaNoModel)).toBe(true);
    expect(isAIConfigReady(ollamaNoModel)).toBe(false);
    expect(isAIConfigReady({ ...ollamaNoModel, model: 'qwen2.5:7b' })).toBe(true);

    expect(isAIConfigReady({ ...DEFAULT_AI_CONFIG, useServerManagedKey: true })).toBe(true);
  });
});

describe('AI Tree Parser & Marker Validation', () => {
  it('strips reasoning blocks including unclosed trailing tags', () => {
    expect(stripReasoningBlocks('<think>internal thought</think>\n{"a":1}')).toBe('{"a":1}');
    expect(stripReasoningBlocks('Hello <think>never finished')).toBe('Hello');
  });

  it('parses fenced JSON maps inside reasoning output and validates built-in markers', () => {
    const raw = `
<think>Let me design the roadmap carefully.</think>
Here is the structured map:
\`\`\`json
{
  "rootTitle": "Product Launch Q4",
  "structure": "logic-right",
  "nodes": [
    {
      "title": "Engineering",
      "markers": ["priority-1", "invalid-fake-marker"],
      "labels": ["core"],
      "note": "Track milestones weekly",
      "children": [
        { "title": "Beta Release", "markers": ["task-half"] }
      ]
    },
    { "title": "Marketing" }
  ]
}
\`\`\`
`;
    const parsed = parseAIGeneratedMap(raw, 'Fallback');
    expect(parsed).not.toBeNull();
    expect(parsed?.rootTitle).toBe('Product Launch Q4');
    expect(parsed?.structure).toBe('logic-right');
    expect(parsed?.nodes.length).toBe(2);
    expect(countAINodes(parsed!.nodes)).toBe(3);

    const topics = convertAINodesToTopics(parsed!.nodes);
    expect(topics[0].markers).toEqual(['priority-1']);
    expect(topics[0].labels).toEqual(['core']);
    expect(topics[0].notes?.plain).toBe('Track milestones weekly');
    expect(topics[0].children.attached[0].markers).toEqual(['task-half']);
  });

  it('falls back cleanly to Markdown headings and lists', () => {
    const md = `
# Weekly Plan
- Design Review
  - Update Figma Tokens
- Backend QA
`;
    const map = parseAIGeneratedMap(md, 'Default');
    expect(map?.rootTitle).toBe('Weekly Plan');
    expect(map?.nodes.map((n) => n.title)).toEqual(['Design Review', 'Backend QA']);
    expect(map?.nodes[0].children?.[0].title).toBe('Update Figma Tokens');

    const subs = parseAIGeneratedSubtopics('- Idea A\n  - Detail A1\n- Idea B');
    expect(subs.length).toBe(2);
    expect(subs[0].children?.[0].title).toBe('Detail A1');
  });

  it('parses translation JSON payloads in array, wrapped items, or map form', () => {
    expect(
      parseAITranslationMap('[{"id":"t1","title":"Overview","note":"Summary text"}]')
    ).toEqual({
      t1: { title: 'Overview', note: 'Summary text' }
    });
    expect(
      parseAITranslationMap('```json\n{"items":[{"id":"t2","title":"Architecture"}]}\n```')
    ).toEqual({
      t2: { title: 'Architecture' }
    });
    expect(parseAITranslationMap('{"t3":"Pricing"}')).toEqual({
      t3: { title: 'Pricing' }
    });
  });
});

describe('AI Context Serializer', () => {
  it('serializes sheet outline, builds targeted topic context, and collects translatable nodes', () => {
    const sheet = createDefaultSheet('Roadmap', 'mind-map', 'sky-minimal');
    const b1 = sheet.rootTopic.children.attached[0];
    b1.title = 'Platform';
    b1.labels = ['v2'];
    b1.notes = { plain: 'Multi-region setup' };
    const sub = createTopic('Edge Cache');
    b1.children.attached.push(sub);
    sheet.rootTopic.children.detached = [createTopic('Floating Idea')];

    const outline = serializeSheetOutline(sheet, 2000);
    expect(outline).toContain('- Platform {v2} [Note: Multi-region setup]');
    expect(outline).toContain('  - Edge Cache');

    const truncated = serializeSheetOutline(sheet, 30);
    expect(truncated).toContain('truncated');

    const ctx = buildTopicContext(sheet, sub.id);
    expect(ctx.ancestorPath).toEqual(['中心主题', 'Platform']);
    expect(ctx.formattedPromptContext).toContain('Selected Topic: "Edge Cache"');

    const branchItems = collectTranslatableTopics(sheet.rootTopic, b1.id, 'branch');
    expect(branchItems.map((i) => i.title)).toEqual(['Platform', 'Edge Cache']);

    const sheetItems = collectTranslatableTopics(sheet.rootTopic, b1.id, 'sheet');
    expect(sheetItems.map((i) => i.title)).toContain('Floating Idea');
  });
});

describe('useAIStore Model Selection & API Fetching', () => {
  it('never injects sample model names when switching providers and preserves per-provider input', () => {
    const store = useAIStore.getState();
    store.selectProvider('openai');
    expect(useAIStore.getState().config.model).toBe('');

    store.updateConfig({ model: 'custom-openai-id', apiKey: 'sk-openai' });
    store.selectProvider('deepseek');
    expect(useAIStore.getState().config.model).toBe('');
    expect(useAIStore.getState().config.baseUrl).toBe('https://api.deepseek.com/v1');

    store.selectProvider('openai');
    expect(useAIStore.getState().config.model).toBe('custom-openai-id');
  });

  it('fetches models via API without auto-filling arbitrary defaults', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(
          JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }] }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
    );
    try {
      const store = useAIStore.getState();
      store.selectProvider('deepseek');
      store.updateConfig({ apiKey: 'sk-ds', model: '' });

      const res1 = await store.fetchModels();
      expect(res1.ok).toBe(true);
      expect(res1.models).toEqual(['deepseek-chat', 'deepseek-reasoner']);
      expect(useAIStore.getState().fetchedModels).toEqual(['deepseek-chat', 'deepseek-reasoner']);
      expect(useAIStore.getState().config.model).toBe('');

      // Existing manual model should not be overwritten by subsequent fetch
      useAIStore.getState().updateConfig({ model: 'manual-ds-model' });
      const res2 = await useAIStore.getState().fetchModels();
      expect(res2.ok).toBe(true);
      expect(useAIStore.getState().config.model).toBe('manual-ds-model');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('migrates legacy auto-filled model values out of localStorage once while preserving manual choices', () => {
    const backing = new Map<string, string>();
    backing.set(
      'mf_ai_config_v1',
      JSON.stringify({ provider: 'openai', model: 'gpt-4o-mini', apiKey: 'sk-test' })
    );
    backing.set(
      'mf_ai_provider_cache_v1',
      JSON.stringify({
        openai: { protocol: 'openai', baseUrl: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4o-mini' },
        anthropic: { protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: '', model: 'claude-sonnet-4-20250514' },
        custom: { protocol: 'openai', baseUrl: 'https://my.proxy/v1', apiKey: '', model: 'my-custom-model' }
      })
    );

    const mockStorage = {
      getItem: (k: string) => backing.get(k) ?? null,
      setItem: (k: string, v: string) => {
        backing.set(k, v);
      },
      removeItem: (k: string) => {
        backing.delete(k);
      },
      clear: () => backing.clear(),
      key: (i: number) => Array.from(backing.keys())[i] ?? null,
      get length() {
        return backing.size;
      }
    };

    const hadProp = Object.prototype.hasOwnProperty.call(globalThis, 'localStorage');
    const prevDescriptor = hadProp ? Object.getOwnPropertyDescriptor(globalThis, 'localStorage') : undefined;
    Object.defineProperty(globalThis, 'localStorage', {
      value: mockStorage,
      configurable: true,
      writable: true
    });

    try {
      migrateLegacyAIModelStorage();

      const migratedCfg = JSON.parse(backing.get('mf_ai_config_v1') || '{}') as { model: string };
      expect(migratedCfg.model).toBe('');

      const migratedCache = JSON.parse(backing.get('mf_ai_provider_cache_v1') || '{}') as Record<
        string,
        { model: string }
      >;
      expect(migratedCache.openai.model).toBe('');
      expect(migratedCache.anthropic.model).toBe('');
      expect(migratedCache.custom.model).toBe('my-custom-model');
      expect(backing.get('mf_ai_model_migration_v2')).toBe('1');

      // Re-running migration does not clear explicit user choice even if identical to legacy name
      backing.set('mf_ai_config_v1', JSON.stringify({ provider: 'openai', model: 'gpt-4o-mini' }));
      migrateLegacyAIModelStorage();
      const keptCfg = JSON.parse(backing.get('mf_ai_config_v1') || '{}') as { model: string };
      expect(keptCfg.model).toBe('gpt-4o-mini');
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      }
    }
  });
});
