import { create } from 'zustand';
import {
  fetchAvailableModels,
  fetchServerAIConfig,
  isAIConfigReady,
  streamAIChat,
  testAIConnection
} from '../core/ai/client';
import { broadcastWindowSync } from '../window/windowSync';
import { buildTopicContext, collectTranslatableTopics } from '../core/ai/contextSerializer';
import {
  buildActionItemsMessages,
  buildCopilotChatMessages,
  buildExpandTopicMessages,
  buildGenerateFromImageMessages,
  buildGenerateMapMessages,
  buildGenerateNoteMessages,
  buildRewriteTopicMessages,
  buildSummarizeBranchMessages,
  buildTranslateTopicsMessages
} from '../core/ai/prompts';
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_AI_CONFIG,
  getProviderPreset,
  validateAIImageAttachment
} from '../core/ai/providers';
import {
  applyProposalsToSheetInPlace,
  buildReorganizeMessages,
  parseReorganizeProposals,
  previewProposalsDiff,
  type AIReorganizeMode,
  type AIReorganizeProposal
} from '../core/ai/reorganize';
import {
  convertAINodesToTopics,
  countAINodes,
  parseAIGeneratedMap,
  parseAIGeneratedSubtopics,
  parseAITranslationMap,
  stripReasoningBlocks
} from '../core/ai/treeParser';
import type {
  AIActionType,
  AIConfig,
  AIGeneratedMapResult,
  AIGeneratedTopicNode,
  AIImageAttachment,
  AIMessage,
  AIModelsResult,
  AIProtocol,
  AIProviderId,
  AITestResult,
  ServerAIConfigInfo
} from '../core/ai/types';
import { t, type LocaleId } from '../core/i18n';
import { createDefaultSheet, createEmptyWorkbook, createTopic, makeId } from '../core/model/factory';
import { findTopicWithParent } from '../core/model/treeUtils';
import type { StructureType, Topic } from '../core/model/types';
import { useUIStore } from './useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from './useWorkbookStore';

const AI_CONFIG_KEY = 'mf_ai_config_v1';
const AI_PROVIDER_CACHE_KEY = 'mf_ai_provider_cache_v1';
const AI_MODEL_MIGRATION_KEY = 'mf_ai_model_migration_v2';

const LEGACY_AUTO_FILLED_MODELS = new Set([
  'gpt-4o-mini',
  'claude-sonnet-4-20250514',
  'gemini-2.5-flash',
  'deepseek-chat',
  'openai/gpt-4o-mini',
  'qwen2.5:7b'
]);

export function migrateLegacyAIModelStorage(): void {
  try {
    if (
      typeof localStorage === 'undefined' ||
      typeof localStorage.getItem !== 'function' ||
      typeof localStorage.setItem !== 'function'
    ) {
      return;
    }
    if (localStorage.getItem(AI_MODEL_MIGRATION_KEY)) return;

    const rawCfg = localStorage.getItem(AI_CONFIG_KEY);
    if (rawCfg) {
      const parsed = JSON.parse(rawCfg) as Record<string, unknown>;
      if (
        parsed &&
        typeof parsed.model === 'string' &&
        LEGACY_AUTO_FILLED_MODELS.has(parsed.model.trim())
      ) {
        parsed.model = '';
        localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(parsed));
      }
    }

    const rawCache = localStorage.getItem(AI_PROVIDER_CACHE_KEY);
    if (rawCache) {
      const cache = JSON.parse(rawCache) as Record<string, Record<string, unknown> | undefined>;
      if (cache && typeof cache === 'object') {
        let changed = false;
        for (const entry of Object.values(cache)) {
          if (
            entry &&
            typeof entry.model === 'string' &&
            LEGACY_AUTO_FILLED_MODELS.has(entry.model.trim())
          ) {
            entry.model = '';
            changed = true;
          }
        }
        if (changed) {
          localStorage.setItem(AI_PROVIDER_CACHE_KEY, JSON.stringify(cache));
        }
      }
    }

    localStorage.setItem(AI_MODEL_MIGRATION_KEY, '1');
  } catch {
    // ignore storage migration failures
  }
}

type ProviderCacheMap = Partial<
  Record<
    AIProviderId,
    {
      protocol: AIProtocol;
      baseUrl: string;
      apiKey: string;
      model: string;
    }
  >
>;

function readSavedConfig(): AIConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_AI_CONFIG };
    const raw = localStorage.getItem(AI_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AIConfig>;
    return {
      ...DEFAULT_AI_CONFIG,
      ...parsed
    };
  } catch {
    return { ...DEFAULT_AI_CONFIG };
  }
}

function writeSavedConfig(cfg: AIConfig): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_CONFIG_KEY, JSON.stringify(cfg));
    }
  } catch {
    // ignore
  }
}

function readProviderCache(): ProviderCacheMap {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(AI_PROVIDER_CACHE_KEY);
    return raw ? (JSON.parse(raw) as ProviderCacheMap) : {};
  } catch {
    return {};
  }
}

function writeProviderCache(cache: ProviderCacheMap): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_PROVIDER_CACHE_KEY, JSON.stringify(cache));
    }
  } catch {
    // ignore
  }
}

function upsertProviderCache(cache: ProviderCacheMap, cfg: AIConfig): ProviderCacheMap {
  return {
    ...cache,
    [cfg.provider]: {
      protocol: cfg.protocol,
      baseUrl: cfg.baseUrl,
      apiKey: cfg.apiKey,
      model: cfg.model
    }
  };
}

migrateLegacyAIModelStorage();

let activeController: AbortController | null = null;

interface AIStoreState {
  config: AIConfig;
  providerCache: ProviderCacheMap;
  serverAiInfo: ServerAIConfigInfo | null;
  messages: AIMessage[];
  isGenerating: boolean;
  streamingContent: string;
  activeAction: AIActionType | null;
  error: string | null;
  testResult: AITestResult | null;
  testing: boolean;
  fetchedModels: string[];
  fetchingModels: boolean;
  fetchModelsError: string | null;
  hasFetchedModels: boolean;

  genDraftRaw: string;
  genDraftParsed: AIGeneratedMapResult | null;
  genLoading: boolean;
  genError: string | null;

  reorgMode: AIReorganizeMode;
  reorgProposals: AIReorganizeProposal[];
  reorgSelectedIds: string[];
  reorgSheetId: string | null;
  reorgLoading: boolean;
  reorgRaw: string;
  reorgError: string | null;
  reorgHasAnalyzed: boolean;

  updateConfig: (patch: Partial<AIConfig>) => void;
  selectProvider: (providerId: AIProviderId) => void;
  applySyncedConfig: (
    config: AIConfig,
    providerCache: ProviderCacheMap
  ) => void;
  loadServerAIConfig: () => Promise<void>;
  testConnection: () => Promise<AITestResult>;
  fetchModels: () => Promise<AIModelsResult>;
  abortActiveRequest: () => void;
  clearMessages: () => void;

  runExpandTopic: (topicId: string, opts?: { depth?: 1 | 2 }) => Promise<void>;
  runExtractActionItems: (topicId: string) => Promise<void>;
  runGenerateNote: (topicId: string) => Promise<void>;
  runSummarizeBranch: (topicId: string) => Promise<void>;
  runRewriteTopic: (
    topicId: string,
    tone?: 'concise' | 'professional' | 'actionable'
  ) => Promise<void>;
  runTranslate: (
    topicId: string,
    scope: 'branch' | 'sheet',
    targetLang: LocaleId
  ) => Promise<void>;
  runGenerateMindMap: (
    input: string,
    opts: {
      mode: 'topic' | 'text' | 'image';
      structure: StructureType | 'auto';
      depth: 2 | 3 | 4;
      image?: AIImageAttachment;
    }
  ) => Promise<AIGeneratedMapResult | null>;
  applyGeneratedMap: (
    result: AIGeneratedMapResult,
    target: 'new-sheet' | 'new-workbook' | 'replace-sheet'
  ) => void;
  sendChatMessage: (text: string, scope: 'selected' | 'sheet') => Promise<void>;
  applyNodesAsChildren: (topicId: string, nodes: AIGeneratedTopicNode[]) => void;
  applyNodesAsNewSheet: (
    title: string,
    nodes: AIGeneratedTopicNode[],
    structure?: StructureType
  ) => void;

  setReorgMode: (mode: AIReorganizeMode) => void;
  toggleReorgProposal: (id: string) => void;
  selectAllReorgProposals: () => void;
  deselectAllReorgProposals: () => void;
  clearReorgProposals: () => void;
  runReorganizeSheet: (mode?: AIReorganizeMode) => Promise<AIReorganizeProposal[]>;
  applySelectedReorganizeProposals: (selectedIds?: readonly string[]) => number;
}

function getActiveContext(topicId?: string) {
  const wbState = useWorkbookStore.getState();
  const sheet = getActiveSheetFromWorkbook(wbState.workbook);
  const resolvedId = topicId || wbState.selectedTopicIds[0] || sheet.rootTopic.id;
  return {
    wbState,
    sheet,
    topicId: resolvedId,
    ctx: buildTopicContext(sheet, resolvedId)
  };
}

export const useAIStore = create<AIStoreState>((set, get) => ({
  config: readSavedConfig(),
  providerCache: readProviderCache(),
  serverAiInfo: null,
  messages: [],
  isGenerating: false,
  streamingContent: '',
  activeAction: null,
  error: null,
  testResult: null,
  testing: false,
  fetchedModels: [],
  fetchingModels: false,
  fetchModelsError: null,
  hasFetchedModels: false,

  genDraftRaw: '',
  genDraftParsed: null,
  genLoading: false,
  genError: null,

  reorgMode: 'reorganize-floating',
  reorgProposals: [],
  reorgSelectedIds: [],
  reorgSheetId: null,
  reorgLoading: false,
  reorgRaw: '',
  reorgError: null,
  reorgHasAnalyzed: false,

  updateConfig: (patch) => {
    const prev = get().config;
    const next: AIConfig = { ...prev, ...patch };
    const nextCache = upsertProviderCache(get().providerCache, next);
    writeSavedConfig(next);
    writeProviderCache(nextCache);
    const shouldResetFetched =
      ('baseUrl' in patch && patch.baseUrl !== prev.baseUrl) ||
      ('protocol' in patch && patch.protocol !== prev.protocol) ||
      ('useServerManagedKey' in patch && patch.useServerManagedKey !== prev.useServerManagedKey) ||
      ('provider' in patch && patch.provider !== prev.provider);
    set({
      config: next,
      providerCache: nextCache,
      testResult: null,
      error: null,
      fetchModelsError: null,
      ...(shouldResetFetched ? { fetchedModels: [], hasFetchedModels: false } : {})
    });
    broadcastWindowSync({ domain: 'ai-config', config: next, providerCache: nextCache });
  },

  selectProvider: (providerId) => {
    const cur = get().config;
    const curCache = upsertProviderCache(get().providerCache, cur);
    const preset = getProviderPreset(providerId);
    const cached = curCache[providerId];
    const next: AIConfig = {
      ...cur,
      provider: providerId,
      protocol: cached?.protocol || preset.protocol,
      baseUrl: cached?.baseUrl || preset.defaultBaseUrl,
      apiKey: cached?.apiKey ?? '',
      model: cached?.model ?? '',
      useServerManagedKey: false
    };
    writeSavedConfig(next);
    writeProviderCache(curCache);
    set({
      config: next,
      providerCache: curCache,
      testResult: null,
      error: null,
      fetchedModels: [],
      fetchModelsError: null,
      hasFetchedModels: false
    });
    broadcastWindowSync({ domain: 'ai-config', config: next, providerCache: curCache });
  },

  applySyncedConfig: (config, providerCache) => {
    writeSavedConfig(config);
    writeProviderCache(providerCache);
    set({
      config,
      providerCache,
      testResult: null,
      error: null,
      fetchModelsError: null
    });
  },

  loadServerAIConfig: async () => {
    const info = await fetchServerAIConfig();
    if (!info) {
      set({ serverAiInfo: null });
      return;
    }
    set({ serverAiInfo: info });
    const hasLocalSaved =
      typeof localStorage !== 'undefined' && localStorage.getItem(AI_CONFIG_KEY) !== null;
    if (info.serverManagedAvailable && !hasLocalSaved && !get().config.apiKey.trim()) {
      const matchedPreset = AI_PROVIDER_PRESETS.find((p) => p.id === info.provider);
      const next: AIConfig = {
        ...get().config,
        provider: matchedPreset ? matchedPreset.id : get().config.provider,
        protocol: info.protocol || get().config.protocol,
        baseUrl: info.baseUrl || get().config.baseUrl,
        model: info.model || get().config.model,
        useServerManagedKey: true
      };
      set({ config: next });
    }
  },

  testConnection: async () => {
    set({ testing: true, testResult: null });
    const res = await testAIConnection(get().config);
    set({ testing: false, testResult: res });
    return res;
  },

  fetchModels: async () => {
    set({ fetchingModels: true, fetchModelsError: null });
    const res = await fetchAvailableModels(get().config);
    if (res.ok) {
      set({
        fetchingModels: false,
        fetchedModels: res.models,
        fetchModelsError: null,
        hasFetchedModels: true
      });
    } else {
      set({
        fetchingModels: false,
        fetchModelsError: res.error || 'Error',
        hasFetchedModels: false
      });
    }
    return res;
  },

  abortActiveRequest: () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    set({
      isGenerating: false,
      genLoading: false,
      reorgLoading: false,
      activeAction: null,
      streamingContent: ''
    });
  },

  clearMessages: () => set({ messages: [], error: null, streamingContent: '' }),

  runExpandTopic: async (topicId, opts) => {
    const depth = opts?.depth ?? 1;
    const action: AIActionType = depth === 2 ? 'deep-breakdown' : 'expand';
    const { config } = get();
    const { ctx } = getActiveContext(topicId);

    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: action, error: null, streamingContent: '' });

    try {
      const msgs = buildExpandTopicMessages(ctx, { depth, outputLanguage: config.outputLanguage });
      const raw = await streamAIChat(
        config,
        msgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );
      const nodes = parseAIGeneratedSubtopics(raw);
      if (nodes.length === 0) {
        throw new Error(t('ai.errParseFailed'));
      }
      const createdTopics = convertAINodesToTopics(nodes);
      const reason = depth === 2 ? t('mutations.aiDeepBreakdown') : t('mutations.aiExpand');
      useWorkbookStore.getState().mutate(reason, (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, ctx.targetTopic.id);
        if (!found) return;
        found.topic.folded = false;
        found.topic.children.attached.push(...createdTopics);
      });
      useUIStore.getState().requestFocusNode(ctx.targetTopic.id);
      useUIStore.getState().showToast(t('toasts.aiExpanded', { count: countAINodes(nodes) }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runExtractActionItems: async (topicId) => {
    const { config } = get();
    const { ctx } = getActiveContext(topicId);
    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: 'action-items', error: null, streamingContent: '' });

    try {
      const msgs = buildActionItemsMessages(ctx, config.outputLanguage);
      const raw = await streamAIChat(
        config,
        msgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );
      const nodes = parseAIGeneratedSubtopics(raw);
      if (nodes.length === 0) {
        throw new Error(t('ai.errParseFailed'));
      }
      const createdTopics = convertAINodesToTopics(nodes);
      useWorkbookStore.getState().mutate(t('mutations.aiActionItems'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, ctx.targetTopic.id);
        if (!found) return;
        found.topic.folded = false;
        found.topic.children.attached.push(...createdTopics);
      });
      useUIStore.getState().showToast(t('toasts.aiExpanded', { count: countAINodes(nodes) }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runGenerateNote: async (topicId) => {
    const { config } = get();
    const { ctx } = getActiveContext(topicId);
    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: 'note', error: null, streamingContent: '' });

    try {
      const msgs = buildGenerateNoteMessages(ctx, config.outputLanguage);
      const raw = await streamAIChat(
        config,
        msgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );
      const clean = stripReasoningBlocks(raw).replace(/^["']|["']$/g, '').trim();
      if (!clean) throw new Error(t('ai.errParseFailed'));
      useWorkbookStore.getState().mutate(t('mutations.aiNote'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, ctx.targetTopic.id);
        if (found) found.topic.notes = { plain: clean };
      });
      useUIStore.getState().showToast(t('toasts.aiNoteGenerated'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runSummarizeBranch: async (topicId) => {
    const { config } = get();
    const { ctx } = getActiveContext(topicId);
    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: 'summary', error: null, streamingContent: '' });

    try {
      const msgs = buildSummarizeBranchMessages(ctx, config.outputLanguage);
      const raw = await streamAIChat(
        config,
        msgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );
      const clean = stripReasoningBlocks(raw)
        .replace(/^["'「『]|["'」』]$/g, '')
        .split(/\r?\n/)[0]
        .trim();
      if (!clean) throw new Error(t('ai.errParseFailed'));

      useWorkbookStore.getState().mutate(t('mutations.aiSummary'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, ctx.targetTopic.id);
        if (!found) return;
        if (found.topic.children.attached.length > 0) {
          const sumTopic = createTopic(clean);
          if (!found.topic.children.summary) found.topic.children.summary = [];
          if (!found.topic.summaries) found.topic.summaries = [];
          if (found.topic.summaries.length > 0) {
            const firstSum = found.topic.summaries[0];
            const existingSumTopic = found.topic.children.summary.find(
              (s) => s.id === firstSum.topicId
            );
            if (existingSumTopic) {
              existingSumTopic.title = clean;
              return;
            }
          }
          found.topic.children.summary.push(sumTopic);
          found.topic.summaries.push({
            id: makeId('sum'),
            range: [0, found.topic.children.attached.length - 1],
            topicId: sumTopic.id
          });
        } else if (found.parent && found.container === 'attached') {
          const sumTopic = createTopic(clean);
          if (!found.parent.children.summary) found.parent.children.summary = [];
          if (!found.parent.summaries) found.parent.summaries = [];
          found.parent.children.summary.push(sumTopic);
          found.parent.summaries.push({
            id: makeId('sum'),
            range: [found.index, found.index],
            topicId: sumTopic.id
          });
        } else {
          found.topic.notes = { plain: clean };
        }
      });
      useUIStore.getState().showToast(t('toasts.aiSummaryGenerated'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runRewriteTopic: async (topicId, tone = 'concise') => {
    const { config } = get();
    const { ctx } = getActiveContext(topicId);
    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: 'rewrite', error: null, streamingContent: '' });

    try {
      const msgs = buildRewriteTopicMessages(ctx, tone, config.outputLanguage);
      const raw = await streamAIChat(
        config,
        msgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );
      const clean = stripReasoningBlocks(raw)
        .replace(/^["'「『]|["'」』]$/g, '')
        .split(/\r?\n/)[0]
        .trim();
      if (!clean) throw new Error(t('ai.errParseFailed'));
      useWorkbookStore.getState().mutate(t('mutations.aiRewrite'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const found = findTopicWithParent(ds.rootTopic, ctx.targetTopic.id);
        if (found) found.topic.title = clean;
      });
      useUIStore.getState().showToast(t('toasts.aiRewritten'));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runTranslate: async (topicId, scope, targetLang) => {
    const { config } = get();
    const { sheet, topicId: resolvedId } = getActiveContext(topicId);
    const items = collectTranslatableTopics(sheet.rootTopic, resolvedId, scope);
    if (items.length === 0) return;

    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({ isGenerating: true, activeAction: 'translate', error: null, streamingContent: '' });

    try {
      const mergedTranslations: Record<string, { title?: string; note?: string }> = {};
      const chunkSize = 35;
      for (let i = 0; i < items.length; i += chunkSize) {
        const batch = items.slice(i, i + chunkSize);
        const msgs = buildTranslateTopicsMessages(batch, targetLang);
        const raw = await streamAIChat(
          config,
          msgs,
          { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
          controller.signal
        );
        const parsed = parseAITranslationMap(raw);
        Object.assign(mergedTranslations, parsed);
      }

      const translatedIds = Object.keys(mergedTranslations);
      if (translatedIds.length === 0) {
        throw new Error(t('ai.errParseFailed'));
      }

      useWorkbookStore.getState().mutate(t('mutations.aiTranslate'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        const applyTree = (node: Topic) => {
          const tr = mergedTranslations[node.id];
          if (tr) {
            if (tr.title) node.title = tr.title;
            if (tr.note) node.notes = { plain: tr.note };
          }
          for (const c of node.children?.attached || []) applyTree(c);
          for (const s of node.children?.summary || []) applyTree(s);
          for (const d of node.children?.detached || []) applyTree(d);
        };
        applyTree(ds.rootTopic);
      });
      useUIStore.getState().showToast(t('toasts.aiTranslated', { count: translatedIds.length }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
        useUIStore.getState().showToast(msg);
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  runGenerateMindMap: async (input, opts) => {
    const cleanInput = input.trim();
    if (opts.mode === 'image') {
      if (!opts.image) return null;
      const check = validateAIImageAttachment(opts.image);
      if (!check.ok) {
        set({ genError: check.error });
        return null;
      }
    } else if (!cleanInput) {
      return null;
    }

    const { config } = get();
    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;
    set({
      genLoading: true,
      genError: null,
      genDraftRaw: '',
      genDraftParsed: null
    });

    const fallbackTitle = cleanInput.split(/\r?\n/)[0].slice(0, 28) || t('defaults.centralTopic');

    try {
      const msgs =
        opts.mode === 'image' && opts.image
          ? buildGenerateFromImageMessages({
              image: opts.image,
              hint: cleanInput || undefined,
              structure: opts.structure,
              depth: opts.depth,
              outputLanguage: config.outputLanguage
            })
          : buildGenerateMapMessages({
              mode: opts.mode === 'text' ? 'text' : 'topic',
              input: cleanInput,
              structure: opts.structure,
              depth: opts.depth,
              outputLanguage: config.outputLanguage
            });
      const raw = await streamAIChat(
        config,
        msgs,
        {
          onDelta: (_chunk, acc) => {
            const liveParsed = parseAIGeneratedMap(acc, fallbackTitle);
            set({
              genDraftRaw: acc,
              ...(liveParsed ? { genDraftParsed: liveParsed } : {})
            });
          }
        },
        controller.signal
      );

      const finalParsed = parseAIGeneratedMap(raw, fallbackTitle);
      if (!finalParsed || finalParsed.nodes.length === 0) {
        throw new Error(t('ai.errParseFailed'));
      }
      if (opts.structure !== 'auto') {
        finalParsed.structure = opts.structure;
      }
      set({ genDraftRaw: raw, genDraftParsed: finalParsed });
      return finalParsed;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ genError: msg });
      }
      return null;
    } finally {
      if (activeController === controller) activeController = null;
      set({ genLoading: false });
    }
  },

  applyGeneratedMap: (result, target) => {
    const childTopics = convertAINodesToTopics(result.nodes);
    const structure: StructureType = result.structure || 'mind-map';
    const rootTitle = result.rootTitle || t('defaults.centralTopic');

    if (target === 'new-workbook') {
      const wb = createEmptyWorkbook(rootTitle);
      wb.sheets[0].title = rootTitle.slice(0, 24);
      wb.sheets[0].rootTopic.structure = structure;
      wb.sheets[0].rootTopic.children.attached = childTopics;
      useWorkbookStore.getState().loadWorkbook(wb, rootTitle.slice(0, 32));
      useWorkbookStore.setState({ dirty: true });
      useUIStore.getState().requestFocusNode(wb.sheets[0].rootTopic.id);
    } else if (target === 'new-sheet') {
      const newSheet = createDefaultSheet(rootTitle.slice(0, 24), structure);
      newSheet.rootTopic.title = rootTitle;
      newSheet.rootTopic.children.attached = childTopics;
      useWorkbookStore.getState().mutate(t('mutations.aiGenerate'), (draft) => {
        draft.sheets.push(newSheet);
        draft.activeSheetId = newSheet.id;
      });
      useWorkbookStore.setState({ selectedTopicIds: [newSheet.rootTopic.id] });
      useUIStore.getState().requestFocusNode(newSheet.rootTopic.id);
    } else {
      let rootId = '';
      useWorkbookStore.getState().mutate(t('mutations.aiGenerate'), (draft) => {
        const ds = getActiveSheetFromWorkbook(draft);
        ds.rootTopic.title = rootTitle;
        ds.rootTopic.structure = structure;
        ds.rootTopic.folded = false;
        ds.rootTopic.children.attached = childTopics;
        ds.rootTopic.boundaries = [];
        ds.rootTopic.summaries = [];
        ds.relationships = [];
        rootId = ds.rootTopic.id;
      });
      if (rootId) {
        useWorkbookStore.setState({ selectedTopicIds: [rootId] });
        useUIStore.getState().requestFocusNode(rootId);
      }
    }

    useUIStore.getState().closeAllModals();
    useUIStore.getState().showToast(t('toasts.aiMapApplied'));
  },

  sendChatMessage: async (text, scope) => {
    const clean = text.trim();
    if (!clean) return;
    const { config, messages } = get();
    const { ctx } = getActiveContext();

    const userMsg: AIMessage = {
      id: makeId('aim'),
      role: 'user',
      content: clean,
      createdAt: Date.now(),
      action: 'chat'
    };

    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;

    set({
      messages: [...messages, userMsg],
      isGenerating: true,
      activeAction: 'chat',
      error: null,
      streamingContent: ''
    });

    try {
      const history = messages
        .filter((m): m is AIMessage & { role: 'user' | 'assistant' } => m.role !== 'system')
        .map((m) => ({ role: m.role, content: m.content }));
      const promptMsgs = buildCopilotChatMessages({
        history,
        userPrompt: clean,
        ctx,
        scope,
        outputLanguage: config.outputLanguage
      });
      const raw = await streamAIChat(
        config,
        promptMsgs,
        { onDelta: (_chunk, acc) => set({ streamingContent: acc }) },
        controller.signal
      );

      const cleanReply = stripReasoningBlocks(raw) || raw;
      const parsedNodes = parseAIGeneratedSubtopics(cleanReply);
      const hasStructuredNodes =
        parsedNodes.length >= 2 || (parsedNodes.length === 1 && Boolean(parsedNodes[0].children?.length));

      const assistantMsg: AIMessage = {
        id: makeId('aim'),
        role: 'assistant',
        content: cleanReply,
        createdAt: Date.now(),
        action: 'chat',
        ...(hasStructuredNodes ? { parsedNodes, parsedTitle: ctx.targetTopic.title } : {})
      };

      set((s) => ({
        messages: [...s.messages, assistantMsg],
        streamingContent: ''
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ error: msg });
      }
    } finally {
      if (activeController === controller) activeController = null;
      set({ isGenerating: false, activeAction: null, streamingContent: '' });
    }
  },

  applyNodesAsChildren: (topicId, nodes) => {
    if (!nodes || nodes.length === 0) return;
    const topics = convertAINodesToTopics(nodes);
    useWorkbookStore.getState().mutate(t('mutations.aiApply'), (draft) => {
      const ds = getActiveSheetFromWorkbook(draft);
      const found = findTopicWithParent(ds.rootTopic, topicId);
      if (!found) return;
      found.topic.folded = false;
      found.topic.children.attached.push(...topics);
    });
    useUIStore.getState().requestFocusNode(topicId);
    useUIStore.getState().showToast(t('toasts.aiInserted'));
  },

  applyNodesAsNewSheet: (title, nodes, structure = 'mind-map') => {
    if (!nodes || nodes.length === 0) return;
    const cleanTitle = title.slice(0, 24) || t('defaults.centralTopic');
    const sheet = createDefaultSheet(cleanTitle, structure);
    sheet.rootTopic.title = title || t('defaults.centralTopic');
    sheet.rootTopic.children.attached = convertAINodesToTopics(nodes);
    useWorkbookStore.getState().mutate(t('mutations.aiApply'), (draft) => {
      draft.sheets.push(sheet);
      draft.activeSheetId = sheet.id;
    });
    useWorkbookStore.setState({ selectedTopicIds: [sheet.rootTopic.id] });
    useUIStore.getState().requestFocusNode(sheet.rootTopic.id);
    useUIStore.getState().showToast(t('toasts.aiSheetCreated'));
  },

  setReorgMode: (mode) => set({ reorgMode: mode, reorgError: null }),

  toggleReorgProposal: (id) =>
    set((s) => {
      const exists = s.reorgSelectedIds.includes(id);
      return {
        reorgSelectedIds: exists
          ? s.reorgSelectedIds.filter((x) => x !== id)
          : [...s.reorgSelectedIds, id]
      };
    }),

  selectAllReorgProposals: () =>
    set((s) => ({
      reorgSelectedIds: s.reorgProposals.map((p) => p.id)
    })),

  deselectAllReorgProposals: () => set({ reorgSelectedIds: [] }),

  clearReorgProposals: () =>
    set({
      reorgProposals: [],
      reorgSelectedIds: [],
      reorgSheetId: null,
      reorgRaw: '',
      reorgError: null,
      reorgHasAnalyzed: false
    }),

  runReorganizeSheet: async (mode) => {
    const effectiveMode = mode ?? get().reorgMode;
    const { config } = get();
    const wbState = useWorkbookStore.getState();
    const sheet = getActiveSheetFromWorkbook(wbState.workbook);

    get().abortActiveRequest();
    const controller = new AbortController();
    activeController = controller;

    set({
      reorgMode: effectiveMode,
      reorgLoading: true,
      reorgError: null,
      reorgRaw: '',
      reorgProposals: [],
      reorgSelectedIds: [],
      reorgSheetId: sheet.id,
      reorgHasAnalyzed: false,
      activeAction: 'reorganize'
    });

    try {
      const msgs = buildReorganizeMessages(sheet, effectiveMode, config.outputLanguage);
      const raw = await streamAIChat(
        config,
        msgs,
        {
          onDelta: (_chunk, acc) => {
            set({ reorgRaw: acc });
          }
        },
        controller.signal
      );

      const latestSheet =
        useWorkbookStore.getState().workbook.sheets.find((s) => s.id === sheet.id) ||
        getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      const proposals = parseReorganizeProposals(raw, latestSheet);

      set({
        reorgRaw: raw,
        reorgProposals: proposals,
        reorgSelectedIds: proposals.map((p) => p.id),
        reorgSheetId: latestSheet.id,
        reorgHasAnalyzed: true
      });
      return proposals;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg !== t('ai.errAborted')) {
        set({ reorgError: msg });
      }
      return [];
    } finally {
      if (activeController === controller) activeController = null;
      set({ reorgLoading: false, activeAction: null });
    }
  },

  applySelectedReorganizeProposals: (selectedIds) => {
    const state = get();
    const effectiveIds = selectedIds ? Array.from(selectedIds) : state.reorgSelectedIds;
    if (effectiveIds.length === 0 || state.reorgProposals.length === 0) return 0;

    const wbState = useWorkbookStore.getState();
    const targetSheet =
      wbState.workbook.sheets.find((s) => s.id === state.reorgSheetId) ||
      getActiveSheetFromWorkbook(wbState.workbook);

    const preview = previewProposalsDiff(
      wbState.workbook,
      targetSheet.id,
      state.reorgProposals,
      effectiveIds
    );
    if (preview.appliedCount === 0) return 0;

    let appliedCount = 0;
    useWorkbookStore.getState().mutate(t('mutations.aiReorganize'), (draft) => {
      const ds =
        draft.sheets.find((s) => s.id === targetSheet.id) ||
        getActiveSheetFromWorkbook(draft);
      appliedCount = applyProposalsToSheetInPlace(ds, state.reorgProposals, effectiveIds);
    });

    if (appliedCount > 0) {
      set({
        reorgProposals: [],
        reorgSelectedIds: [],
        reorgRaw: '',
        reorgError: null,
        reorgHasAnalyzed: false
      });
      useUIStore.getState().closeAllModals();
      useUIStore.getState().showToast(t('toasts.aiReorgApplied', { count: appliedCount }));
    }

    return appliedCount;
  }
}));

export { isAIConfigReady };
