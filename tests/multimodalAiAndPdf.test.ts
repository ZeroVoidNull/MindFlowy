import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { streamAIChat } from '../src/core/ai/client';
import { buildGenerateFromImageMessages } from '../src/core/ai/prompts';
import {
  ALLOWED_AI_IMAGE_MIME_TYPES,
  buildProviderRequest,
  DEFAULT_AI_CONFIG,
  estimateBase64DecodedBytes,
  isAllowedAIImageMimeType,
  MAX_AI_IMAGE_BYTES,
  validateAIImageAttachment
} from '../src/core/ai/providers';
import type { AIChatMessage } from '../src/core/ai/types';
import { extractTextFromPdfBytes } from '../src/core/io/pdfTextExtractor';
import { buildUpstreamRequest } from '../server/aiProxy';
import { useAIStore } from '../src/store/useAIStore';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function buildSyntheticPdf(opts: {
  streams: Array<{ dictExtra?: string; data: Uint8Array | string }>;
  pageCount?: number;
}): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const pushStr = (s: string) => chunks.push(encoder.encode(s));

  pushStr('%PDF-1.4\n');
  const pages = opts.pageCount ?? 1;
  pushStr(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  pushStr(`2 0 obj\n<< /Type /Pages /Count ${pages} /Kids [3 0 R] >>\nendobj\n`);
  for (let p = 0; p < pages; p++) {
    pushStr(`${3 + p} 0 obj\n<< /Type /Page /Parent 2 0 R >>\nendobj\n`);
  }

  let objId = 3 + pages;
  for (const s of opts.streams) {
    const rawBytes = typeof s.data === 'string' ? encoder.encode(s.data) : s.data;
    const extra = s.dictExtra ? ` ${s.dictExtra}` : '';
    pushStr(`${objId} 0 obj\n<< /Length ${rawBytes.length}${extra} >>\nstream\n`);
    chunks.push(rawBytes);
    pushStr('\nendstream\nendobj\n');
    objId++;
  }

  pushStr('%%EOF\n');

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

describe('Multimodal AI Message Protocol & Serialization', () => {
  it('serializes OpenAI multimodal content parts into text + image_url data URIs', () => {
    const messages: AIChatMessage[] = [
      { role: 'system', content: 'Return JSON only.' },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Convert this whiteboard into a mind map.' },
          { type: 'image', mimeType: 'image/png', base64: TINY_PNG_BASE64 }
        ]
      }
    ];

    const req = buildProviderRequest(
      {
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-vision',
        model: 'gpt-4o',
        temperature: 0.4
      },
      messages,
      true
    );

    expect(req.url).toBe('https://api.openai.com/v1/chat/completions');
    const serializedMessages = req.body.messages as Array<{ role: string; content: unknown }>;
    expect(serializedMessages[0]).toEqual({ role: 'system', content: 'Return JSON only.' });
    expect(serializedMessages[1]).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Convert this whiteboard into a mind map.' },
        {
          type: 'image_url',
          image_url: { url: `data:image/png;base64,${TINY_PNG_BASE64}` }
        }
      ]
    });
  });

  it('serializes Anthropic multimodal content parts into text + base64 image source blocks', () => {
    const messages: AIChatMessage[] = [
      { role: 'system', content: [{ type: 'text', text: 'System multimodal prompt' }] },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this slide.' },
          { type: 'image', mimeType: 'image/webp', base64: TINY_PNG_BASE64 }
        ]
      }
    ];

    const req = buildProviderRequest(
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ant-vision',
        model: 'claude-sonnet-4-20250514',
        temperature: 0.5
      },
      messages,
      true
    );

    expect(req.url).toBe('https://api.anthropic.com/v1/messages');
    expect(req.body.system).toBe('System multimodal prompt');
    expect(req.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Read this slide.' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/webp',
              data: TINY_PNG_BASE64
            }
          }
        ]
      }
    ]);
  });

  it('maintains 100% backwards compatibility for plain string messages across OpenAI, Anthropic, and Server Proxy', () => {
    const stringMessages: AIChatMessage[] = [
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello world' }
    ];

    const openaiReq = buildProviderRequest(
      {
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-1',
        model: 'gpt-4o-mini',
        temperature: 0.7
      },
      stringMessages,
      false
    );
    expect(openaiReq.body.messages).toEqual([
      { role: 'system', content: 'Be brief.' },
      { role: 'user', content: 'Hello world' }
    ]);

    const anthropicReq = buildProviderRequest(
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ant-1',
        model: 'claude-sonnet-4-20250514',
        temperature: 0.7
      },
      stringMessages,
      false
    );
    expect(anthropicReq.body.system).toBe('Be brief.');
    expect(anthropicReq.body.messages).toEqual([{ role: 'user', content: 'Hello world' }]);

    const proxyOpenAI = buildUpstreamRequest(
      {
        protocol: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'sk-1',
        model: 'gpt-4o',
        temperature: 0.5
      },
      [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe diagram' },
            { type: 'image', mimeType: 'image/jpeg', base64: TINY_PNG_BASE64 }
          ]
        }
      ],
      true
    );
    expect(proxyOpenAI.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe diagram' },
          { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${TINY_PNG_BASE64}` } }
        ]
      }
    ]);

    const proxyAnthropic = buildUpstreamRequest(
      {
        protocol: 'anthropic',
        baseUrl: 'https://api.anthropic.com',
        apiKey: 'ant-1',
        model: 'claude-sonnet-4-20250514',
        temperature: 0.5
      },
      [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'Describe diagram' },
            { type: 'image', mimeType: 'image/gif', base64: TINY_PNG_BASE64 }
          ]
        }
      ],
      true
    );
    expect(proxyAnthropic.body.messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Describe diagram' },
          {
            type: 'image',
            source: {
              type: 'base64',
              media_type: 'image/gif',
              data: TINY_PNG_BASE64
            }
          }
        ]
      }
    ]);
  });

  it('validates allowed image MIME types and enforces the 8MB image size guard', async () => {
    expect(ALLOWED_AI_IMAGE_MIME_TYPES).toEqual([
      'image/png',
      'image/jpeg',
      'image/webp',
      'image/gif'
    ]);
    expect(isAllowedAIImageMimeType('image/png')).toBe(true);
    expect(isAllowedAIImageMimeType('image/svg+xml')).toBe(false);
    expect(isAllowedAIImageMimeType('application/pdf')).toBe(false);

    const valid = validateAIImageAttachment({
      mimeType: 'IMAGE/PNG',
      base64: TINY_PNG_BASE64
    });
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.mimeType).toBe('image/png');
      expect(valid.byteLength).toBe(estimateBase64DecodedBytes(TINY_PNG_BASE64));
    }

    const badMime = validateAIImageAttachment({
      mimeType: 'image/svg+xml',
      base64: TINY_PNG_BASE64
    });
    expect(badMime.ok).toBe(false);

    const badBase64 = validateAIImageAttachment({
      mimeType: 'image/png',
      base64: '!!!not-base64!!!'
    });
    expect(badBase64.ok).toBe(false);

    // Oversized image (> 8MB decoded)
    const oversizedBase64 = 'A'.repeat(Math.ceil(((MAX_AI_IMAGE_BYTES + 1024) * 4) / 3));
    const tooLarge = validateAIImageAttachment({
      mimeType: 'image/png',
      base64: oversizedBase64
    });
    expect(tooLarge.ok).toBe(false);

    expect(() =>
      buildProviderRequest(
        {
          protocol: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-test',
          model: 'gpt-4o',
          temperature: 0.7
        },
        [
          {
            role: 'user',
            content: [{ type: 'image', mimeType: 'image/svg+xml', base64: TINY_PNG_BASE64 }]
          }
        ],
        false
      )
    ).toThrow(/Unsupported image MIME type/i);

    expect(() =>
      buildUpstreamRequest(
        {
          protocol: 'anthropic',
          baseUrl: 'https://api.anthropic.com',
          apiKey: 'ant-test',
          model: 'claude-sonnet-4-20250514',
          temperature: 0.7
        },
        [
          {
            role: 'user',
            content: [{ type: 'image', mimeType: 'image/png', base64: oversizedBase64 }]
          }
        ],
        false
      )
    ).toThrow(/maximum allowed size/i);

    // streamAIChat rejects invalid image before issuing fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      await expect(
        streamAIChat(
          { ...DEFAULT_AI_CONFIG, apiKey: 'sk-test', model: 'gpt-4o' },
          [
            {
              role: 'user',
              content: [{ type: 'image', mimeType: 'image/bmp', base64: TINY_PNG_BASE64 }]
            }
          ],
          { onDelta: () => {} }
        )
      ).rejects.toThrow(/Unsupported image MIME type/i);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Vision Prompts & useAIStore Multimodal Generation', () => {
  it('builds multimodal vision prompt messages with optional hint, structure, depth, and language', () => {
    const msgs = buildGenerateFromImageMessages({
      image: { mimeType: 'image/png', base64: TINY_PNG_BASE64 },
      hint: 'Focus on backend architecture blocks',
      structure: 'logic-right',
      depth: 4,
      outputLanguage: 'en'
    });

    expect(msgs.length).toBe(2);
    expect(msgs[0].role).toBe('system');
    expect(typeof msgs[0].content).toBe('string');
    const sys = msgs[0].content as string;
    expect(sys).toContain('4 levels deep');
    expect(sys).toContain('Set "structure" to "logic-right"');
    expect(sys).toContain('English');

    expect(msgs[1].role).toBe('user');
    expect(Array.isArray(msgs[1].content)).toBe(true);
    const parts = msgs[1].content as Array<Record<string, unknown>>;
    expect(parts.length).toBe(2);
    expect(parts[0].type).toBe('text');
    expect(String(parts[0].text)).toContain('Focus on backend architecture blocks');
    expect(parts[1]).toEqual({
      type: 'image',
      mimeType: 'image/png',
      base64: TINY_PNG_BASE64
    });

    const msgsNoHint = buildGenerateFromImageMessages({
      image: { mimeType: 'image/jpeg', base64: TINY_PNG_BASE64 },
      structure: 'auto',
      depth: 2,
      outputLanguage: 'zh-CN'
    });
    expect(msgsNoHint[0].content).toContain('Simplified Chinese');
    expect((msgsNoHint[1].content as Array<{ text?: string }>)[0].text).not.toContain(
      'Additional user guidance'
    );
  });

  it('runs runGenerateMindMap in image mode and sends multimodal OpenAI payload', async () => {
    let capturedBody: Record<string, unknown> | null = null;
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  rootTitle: 'Whiteboard Architecture',
                  structure: 'logic-right',
                  nodes: [
                    { title: 'API Gateway', children: [{ title: 'Auth Middleware' }] },
                    { title: 'Worker Queue' }
                  ]
                })
              }
            }
          ]
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    });

    try {
      const store = useAIStore.getState();
      store.selectProvider('openai');
      store.updateConfig({ apiKey: 'sk-vision-test', model: 'gpt-4o', outputLanguage: 'en' });

      const result = await store.runGenerateMindMap('Extract services', {
        mode: 'image',
        structure: 'auto',
        depth: 3,
        image: { mimeType: 'image/png', base64: TINY_PNG_BASE64 }
      });

      expect(result).not.toBeNull();
      expect(result?.rootTitle).toBe('Whiteboard Architecture');
      expect(result?.nodes.map((n) => n.title)).toEqual(['API Gateway', 'Worker Queue']);
      expect(capturedBody).not.toBeNull();
      const sentMessages = (capturedBody as unknown as { messages: Array<{ content: unknown }> })
        .messages;
      expect(Array.isArray(sentMessages[1].content)).toBe(true);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('Zero-Dependency Pure TS PDF Text Extractor', () => {
  it('extracts text from uncompressed BT...ET blocks across Tj, TJ, quote, and double-quote operators', async () => {
    const content = [
      'BT',
      '/F1 12 Tf',
      '72 720 Td',
      '(Quarterly Product Roadmap) Tj',
      '0 -18 Td',
      '[(Milestones) -220 (and) -220 (Deliverables)] TJ',
      '(Launch Alpha in Q2) \'',
      '0 0 (Scale Enterprise in Q3) "',
      'ET'
    ].join('\n');

    const pdf = buildSyntheticPdf({ streams: [{ data: content }], pageCount: 2 });
    const res = await extractTextFromPdfBytes(pdf);

    expect(res.pageCount).toBe(2);
    expect(res.isLikelyScanned).toBe(false);
    expect(res.text).toContain('Quarterly Product Roadmap');
    expect(res.text).toContain('Milestones and Deliverables');
    expect(res.text).toContain('Launch Alpha in Q2');
    expect(res.text).toContain('Scale Enterprise in Q3');
  });

  it('decompresses /FlateDecode streams using opts.inflate (Node zlib.inflateSync) and native DecompressionStream fallback', async () => {
    const content = 'BT /F1 12 Tf (Compressed Architecture Overview for MindFlowy) Tj ET';
    const deflated = new Uint8Array(deflateSync(Buffer.from(content, 'utf8')));
    const pdf = buildSyntheticPdf({
      streams: [{ dictExtra: '/Filter /FlateDecode', data: deflated }],
      pageCount: 1
    });

    const withZlib = await extractTextFromPdfBytes(pdf, {
      inflate: (data) => new Uint8Array(inflateSync(data))
    });
    expect(withZlib.isLikelyScanned).toBe(false);
    expect(withZlib.pageCount).toBe(1);
    expect(withZlib.text).toBe('Compressed Architecture Overview for MindFlowy');

    // Also verify built-in DecompressionStream fallback works without passing opts.inflate
    const withNative = await extractTextFromPdfBytes(pdf);
    expect(withNative.isLikelyScanned).toBe(false);
    expect(withNative.text).toBe('Compressed Architecture Overview for MindFlowy');
  });

  it('decodes literal escape sequences, octal codes, ASCII hex, UTF-16BE hex strings, and ToUnicode CMap', async () => {
    const cmapStream = [
      'begincmap',
      '2 beginbfchar',
      '<0001> <4E2D>',
      '<0002> <6587>',
      'endbfchar',
      'endcmap'
    ].join('\n');

    const content = [
      'BT',
      '(Escaped \\(parens\\) & \\\\slash\\\\ and octal \\101\\102\\103) Tj',
      'T*',
      '<48656C6C6F20486578> Tj',
      'T*',
      '<FEFF601D7EF45BFC56FE> Tj',
      'T*',
      '<00010002> Tj',
      'ET'
    ].join('\n');

    const pdf = buildSyntheticPdf({
      streams: [{ data: cmapStream }, { data: content }],
      pageCount: 1
    });

    const res = await extractTextFromPdfBytes(pdf);
    expect(res.isLikelyScanned).toBe(false);
    expect(res.text).toContain('Escaped (parens) & \\slash\\ and octal ABC');
    expect(res.text).toContain('Hello Hex');
    expect(res.text).toContain('思维导图');
    expect(res.text).toContain('中文');
  });

  it('detects scanned / image-only / empty PDFs and enforces maxChars truncation', async () => {
    // Scanned PDF with only an image stream and no text blocks
    const scannedPdf = buildSyntheticPdf({
      streams: [
        {
          dictExtra: '/Subtype /Image /Filter /DCTDecode',
          data: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
        }
      ],
      pageCount: 3
    });
    const scannedRes = await extractTextFromPdfBytes(scannedPdf);
    expect(scannedRes.pageCount).toBe(3);
    expect(scannedRes.text).toBe('');
    expect(scannedRes.isLikelyScanned).toBe(true);

    // Non-PDF bytes handled safely
    const nonPdfRes = await extractTextFromPdfBytes(new TextEncoder().encode('plain text'));
    expect(nonPdfRes).toEqual({ text: '', pageCount: 0, isLikelyScanned: true });

    // maxChars truncation
    const longContent = `BT (${'MindFlowy Knowledge Graph '.repeat(20)}) Tj ET`;
    const longPdf = buildSyntheticPdf({ streams: [{ data: longContent }], pageCount: 1 });
    const truncated = await extractTextFromPdfBytes(longPdf, { maxChars: 40 });
    expect(truncated.text.length).toBeLessThanOrEqual(40);
    expect(truncated.isLikelyScanned).toBe(false);
  });
});
