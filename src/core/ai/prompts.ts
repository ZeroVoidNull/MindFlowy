import { getCurrentLocale } from '../i18n';
import type { StructureType } from '../model/types';
import type { TopicContextBundle, TranslatableTopicItem } from './contextSerializer';
import type { AIChatMessage, AIOutputLanguage as OutLang } from './types';

export function resolveTargetLanguageInstruction(
  outputLanguage: OutLang,
  uiLocale = getCurrentLocale()
): string {
  if (outputLanguage === 'auto-map') {
    return 'Match the primary language used in the mind map or user input.';
  }
  const effective: string = outputLanguage === 'auto-ui' ? uiLocale : outputLanguage;
  switch (effective) {
    case 'zh-CN':
      return 'Write all topic titles, labels, and notes in Simplified Chinese (简体中文).';
    case 'zh-TW':
      return 'Write all topic titles, labels, and notes in Traditional Chinese (繁體中文).';
    case 'ja':
      return 'Write all topic titles, labels, and notes in natural Japanese (日本語).';
    case 'en':
    default:
      return 'Write all topic titles, labels, and notes in clear, concise English.';
  }
}

export function buildGenerateMapMessages(opts: {
  mode: 'topic' | 'text';
  input: string;
  structure?: StructureType | 'auto';
  depth: 2 | 3 | 4;
  outputLanguage: OutLang;
}): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(opts.outputLanguage);
  const structureHint =
    opts.structure && opts.structure !== 'auto'
      ? `Set "structure" to "${opts.structure}".`
      : 'Choose the most fitting "structure" from: "mind-map", "logic-right", "org-down", "fishbone-left", "timeline-horizontal", "tree-right", "quadrant", "matrix".';

  const system = [
    'You are an expert information architect and commercial mind mapping assistant.',
    langRule,
    `Generate a structured mind map tree up to ${opts.depth} levels deep below the root.`,
    structureHint,
    'Keep each topic title concise (2-10 words), clear, and scannable. Optionally include concise "note" or 1-2 short "labels" on key nodes.',
    'Return ONLY valid JSON matching this exact schema (no prose outside JSON):',
    '{"rootTitle":"...","structure":"mind-map","nodes":[{"title":"...","note":"optional","labels":["optional"],"children":[{"title":"...","children":[]}]}]}'
  ].join('\n');

  const user =
    opts.mode === 'text'
      ? `Distill the following text into a structured mind map:\n\n${opts.input.slice(0, 12000)}`
      : `Create a comprehensive, well-organized mind map for the following topic:\n\n${opts.input}`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildGenerateFromImageMessages(opts: {
  image: { mimeType: string; base64: string };
  hint?: string;
  structure?: StructureType | 'auto';
  depth: 2 | 3 | 4;
  outputLanguage: OutLang;
}): AIChatMessage[] {
  const langRule = resolveTargetLanguageInstruction(opts.outputLanguage);
  const structureHint =
    opts.structure && opts.structure !== 'auto'
      ? `Set "structure" to "${opts.structure}".`
      : 'Choose the most fitting "structure" from: "mind-map", "logic-right", "org-down", "fishbone-left", "timeline-horizontal", "tree-right", "quadrant", "matrix".';

  const system = [
    'You are an expert visual information architect and commercial mind mapping assistant.',
    langRule,
    'Carefully read all text, handwriting, whiteboard notes, diagrams, slides, tables, arrows, and visual hierarchy in the attached image.',
    `Organize the extracted concepts into a clean structured mind map tree up to ${opts.depth} levels deep below the root.`,
    structureHint,
    'Keep each topic title concise (2-10 words), clear, and scannable. Optionally include concise "note" or 1-2 short "labels" on key nodes.',
    'Return ONLY valid JSON matching this exact schema (no prose outside JSON):',
    '{"rootTitle":"...","structure":"mind-map","nodes":[{"title":"...","note":"optional","labels":["optional"],"children":[{"title":"...","children":[]}]}]}'
  ].join('\n');

  const trimmedHint = opts.hint?.trim();
  const userText = trimmedHint
    ? `Analyze this image (whiteboard, slide, diagram, or document) and convert its key structure and content into a mind map.\n\nAdditional user guidance:\n${trimmedHint.slice(0, 2000)}`
    : 'Analyze this image (whiteboard, slide, diagram, or document) and convert its key structure and content into a well-organized mind map.';

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        { type: 'text', text: userText },
        {
          type: 'image',
          mimeType: opts.image.mimeType,
          base64: opts.image.base64
        }
      ]
    }
  ];
}

export function buildExpandTopicMessages(
  ctx: TopicContextBundle,
  opts: { depth: 1 | 2; outputLanguage: OutLang }
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(opts.outputLanguage);
  const depthInstruction =
    opts.depth === 2
      ? 'Generate 4 to 6 key subtopics, each with 2 to 3 second-level child items.'
      : 'Generate 4 to 7 distinct, non-overlapping subtopics directly under the selected topic.';

  const system = [
    'You are an expert mind mapping assistant helping expand a topic logically without duplicating existing subtopics.',
    langRule,
    depthInstruction,
    'Keep titles concise and actionable.',
    'Return ONLY valid JSON matching: {"nodes":[{"title":"...","note":"optional","children":[{"title":"..."}]}]}'
  ].join('\n');

  const user = `Context:\n${ctx.formattedPromptContext}\n\nExpand the selected topic "${ctx.targetTopic.title}".`;

  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildActionItemsMessages(
  ctx: TopicContextBundle,
  outputLanguage: OutLang
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(outputLanguage);
  const system = [
    'You are a pragmatic project manager turning a mind map topic into concrete, verifiable action items.',
    langRule,
    'Generate 3 to 6 concrete action tasks. You may include valid marker IDs in "markers" from: "priority-1", "priority-2", "priority-3", "task-start".',
    'Return ONLY valid JSON matching: {"nodes":[{"title":"...","markers":["priority-1","task-start"],"note":"acceptance criteria or owner hint"}]}'
  ].join('\n');

  const user = `Context:\n${ctx.formattedPromptContext}\n\nExtract actionable next steps for "${ctx.targetTopic.title}".`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildGenerateNoteMessages(
  ctx: TopicContextBundle,
  outputLanguage: OutLang
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(outputLanguage);
  const system = [
    'You are a clear technical and business writer generating concise topic notes for a mind map.',
    langRule,
    'Write a crisp, high-signal explanation (3-5 bullet points or 2 short paragraphs, plain text, under 180 words). Output ONLY the note content without wrapping quotes.'
  ].join('\n');

  const user = `Context:\n${ctx.formattedPromptContext}\n\nWrite a helpful reference note for "${ctx.targetTopic.title}".`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildSummarizeBranchMessages(
  ctx: TopicContextBundle,
  outputLanguage: OutLang
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(outputLanguage);
  const system = [
    'You summarize a mind map branch into one crisp executive takeaway suitable for a Summary Brace label.',
    langRule,
    'Output ONLY a single short phrase (max 14 words / 24 CJK chars) without quotes or punctuation.'
  ].join('\n');

  const user = `Context:\n${ctx.formattedPromptContext}\n\nSummarize the selected topic "${ctx.targetTopic.title}" and its subtopics in one crisp summary label.`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildRewriteTopicMessages(
  ctx: TopicContextBundle,
  tone: 'concise' | 'professional' | 'actionable',
  outputLanguage: OutLang
): Array<{ role: 'system' | 'user'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(outputLanguage);
  const toneGuide =
    tone === 'professional'
      ? 'Refine into crisp executive / commercial terminology.'
      : tone === 'actionable'
        ? 'Rewrite starting with a strong action verb.'
        : 'Make it shorter, punchier, and easier to scan.';

  const system = [
    'You refine a single mind map topic title.',
    langRule,
    toneGuide,
    'Output ONLY the rewritten title text on a single line, with no quotes or explanation.'
  ].join('\n');

  const user = `Context:\n${ctx.formattedPromptContext}\n\nOriginal title: "${ctx.targetTopic.title}"`;
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildTranslateTopicsMessages(
  items: TranslatableTopicItem[],
  targetLang: 'zh-CN' | 'en' | 'zh-TW' | 'ja'
): Array<{ role: 'system' | 'user'; content: string }> {
  const targetName =
    targetLang === 'zh-CN'
      ? 'Simplified Chinese (简体中文)'
      : targetLang === 'zh-TW'
        ? 'Traditional Chinese (繁體中文)'
        : targetLang === 'ja'
          ? 'Japanese (日本語)'
          : 'English';

  const system = [
    `Translate each mind map topic's "title" (and "note" if present) accurately into ${targetName}.`,
    'Preserve every item "id" verbatim. Keep titles concise and natural for a mind map.',
    'Return ONLY a valid JSON array: [{"id":"...","title":"...","note":"optional"}]'
  ].join('\n');

  const user = JSON.stringify(items);
  return [
    { role: 'system', content: system },
    { role: 'user', content: user }
  ];
}

export function buildCopilotChatMessages(opts: {
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  userPrompt: string;
  ctx: TopicContextBundle;
  scope: 'selected' | 'sheet';
  outputLanguage: OutLang;
}): Array<{ role: 'system' | 'user' | 'assistant'; content: string }> {
  const langRule = resolveTargetLanguageInstruction(opts.outputLanguage);
  const system = [
    'You are MindFlowy AI Copilot, embedded inside a professional mind mapping workspace.',
    langRule,
    'Answer concisely using structured bullet points or nested Markdown lists so the user can directly insert your ideas into their mind map.',
    `Current focus mode: ${opts.scope === 'selected' ? `Selected topic "${opts.ctx.targetTopic.title}"` : `Full sheet "${opts.ctx.sheetTitle}"`}.`,
    '',
    'Mind Map Context:',
    opts.ctx.formattedPromptContext
  ].join('\n');

  const recentHistory = opts.history.slice(-10);
  return [
    { role: 'system', content: system },
    ...recentHistory,
    { role: 'user', content: opts.userPrompt }
  ];
}
