import type { StructureType } from '../model/types';

export type AIProviderId =
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'deepseek'
  | 'openrouter'
  | 'ollama'
  | 'custom';

export type AIProtocol = 'openai' | 'anthropic';

export type AIImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';

export interface AIImageAttachment {
  mimeType: string;
  base64: string;
}

export type AIMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; mimeType: string; base64: string };

export type AIMessageContent = string | AIMessageContentPart[];

export interface AIChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: AIMessageContent;
}

export type AIOutputLanguage = 'auto-ui' | 'auto-map' | 'zh-CN' | 'en' | 'zh-TW' | 'ja';

export interface AIProviderPreset {
  id: AIProviderId;
  name: string;
  protocol: AIProtocol;
  defaultBaseUrl: string;
  requiresApiKey: boolean;
  description: string;
}

export interface AIConfig {
  provider: AIProviderId;
  protocol: AIProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
  outputLanguage: AIOutputLanguage;
  useServerManagedKey?: boolean;
}

export type AIActionType =
  | 'chat'
  | 'generate-map'
  | 'expand'
  | 'deep-breakdown'
  | 'note'
  | 'summary'
  | 'rewrite'
  | 'action-items'
  | 'translate'
  | 'reorganize';

export interface AIGeneratedTopicNode {
  title: string;
  note?: string;
  markers?: string[];
  labels?: string[];
  children?: AIGeneratedTopicNode[];
}

export interface AIGeneratedMapResult {
  rootTitle: string;
  structure?: StructureType;
  nodes: AIGeneratedTopicNode[];
}

export interface AIMessage {
  id: string;
  role: 'system' | 'user' | 'assistant';
  content: string;
  createdAt: number;
  action?: AIActionType;
  parsedNodes?: AIGeneratedTopicNode[];
  parsedTitle?: string;
}

export interface AITestResult {
  ok: boolean;
  latencyMs: number;
  error?: string;
}

export interface AIModelsResult {
  ok: boolean;
  models: string[];
  error?: string;
}

export interface AIStreamCallbacks {
  onDelta: (chunk: string, accumulated: string) => void;
  onDone?: (fullText: string) => void;
  onError?: (err: Error) => void;
}

export interface ServerAIConfigInfo {
  serverManagedAvailable: boolean;
  provider?: string;
  baseUrl?: string;
  model?: string;
  protocol?: AIProtocol;
}
