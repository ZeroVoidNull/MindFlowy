import type { CustomMarkerDef, CustomMarkerGroup, Sheet, WatermarkConfig, Workbook } from '../model/types';
import { computeSheetLayout } from '../layout/engine';
import { encryptMindFlowyEnvelope } from './cryptoIO';
import { exportToDocx } from './docxExporter';
import { exportToFreeMindMM, importFromFreeMindMM } from './freemindIO';
import { exportToInteractiveHTML } from './htmlExporter';
import { exportSheetToICS } from './icsExporter';
import { exportLayoutToSVG, exportSVGToPNGBytes } from './imageExporter';
import {
  exportToJsonCanvas,
  importFromJsonCanvas,
  isJsonCanvasText
} from './jsonCanvasIO';
import { exportToMarkdown, importFromMarkdown } from './markdownIO';
import { importFromMermaidMindmap, isMermaidMindmapText } from './mermaidImporter';
import { importFromMindManager } from './mmapImporter';
import { exportToOPML, importFromOPML } from './opmlIO';
import { exportToPptx } from './pptxExporter';
import { exportToCSV, exportToTXT } from './textTableExporter';
import { exportToXMind } from './xmindExporter';
import { importFromXMind } from './xmindImporter';

export interface RegisteredExporter {
  id: string;
  name: string;
  ext: string;
  badge?: string;
  category: 'mindmap' | 'image' | 'document' | 'plugin';
  description: string;
  mimeType: string;
  isBinary: boolean;
  pluginId?: string;
  export: (
    workbook: Workbook,
    sheet: Sheet,
    ctx: {
      customMarkers: CustomMarkerDef[];
      customGroups: CustomMarkerGroup[];
      options?: Record<string, unknown>;
    }
  ) => Promise<string | Uint8Array> | string | Uint8Array;
}

export interface RegisteredImporter {
  id: string;
  extensions: string[];
  pluginId?: string;
  import: (data: Uint8Array | string, fileName: string) => Promise<Workbook> | Workbook;
}

export const BUILTIN_EXPORTERS: RegisteredExporter[] = [
  {
    id: 'mm',
    name: 'FreeMind (.mm)',
    ext: '.mm',
    badge: '默认',
    category: 'mindmap',
    description: 'UTF-8 XML 通用格式，兼容 FreeMind、XMind 等主流导图工具；支持可选写入多画布与自定义标记扩展元数据。',
    mimeType: 'application/xml;charset=utf-8',
    isBinary: false,
    export: (wb, _sheet, ctx) =>
      exportToFreeMindMM(wb, {
        includeHook: ctx.options?.mmIncludeHook !== false,
        availableCustomGroups: ctx.customGroups
      })
  },
  {
    id: 'xmind',
    name: 'XMind (.xmind)',
    ext: '.xmind',
    badge: 'ZEN 兼容',
    category: 'mindmap',
    description: '标准 XMind ZEN 格式归档包，包含多画布结构、内嵌媒体资源与自定义标记定义。',
    mimeType: 'application/vnd.xmind.workbook',
    isBinary: true,
    export: (wb, _sheet, ctx) => exportToXMind(wb, ctx.customGroups)
  },
  {
    id: 'opml',
    name: 'OPML 大纲 (.opml)',
    ext: '.opml',
    category: 'mindmap',
    description: '标准 XML 大纲交换格式，用于常见大纲编辑与笔记软件导入。',
    mimeType: 'application/xml;charset=utf-8',
    isBinary: false,
    export: (wb, sheet) => exportToOPML(wb, sheet)
  },
  {
    id: 'canvas',
    name: 'Obsidian Canvas (.canvas)',
    ext: '.canvas',
    badge: 'JSON 1.0',
    category: 'mindmap',
    description: '标准 JSON Canvas 1.0 无限画布格式，兼容 Obsidian Canvas 并保留节点位置、分组与连线。',
    mimeType: 'application/json;charset=utf-8',
    isBinary: false,
    export: (wb, sheet, ctx) =>
      exportToJsonCanvas(wb, sheet, {
        customMarkers: ctx.customMarkers,
        adaptDarkCanvas: Boolean(ctx.options?.adaptDarkCanvas)
      })
  },
  {
    id: 'png',
    name: 'PNG 位图 (.png)',
    ext: '.png',
    badge: '位图',
    category: 'image',
    description: '支持 1x / 2x / 3x 缩放倍率与透明背景设置，适用于文档插图与演示稿。',
    mimeType: 'image/png',
    isBinary: true,
    export: async (wb, sheet, ctx) => {
      const adaptDarkCanvas = Boolean(ctx.options?.adaptDarkCanvas);
      const layout = computeSheetLayout(sheet, { customMarkers: ctx.customMarkers, adaptDarkCanvas });
      const svg = exportLayoutToSVG(sheet, layout, {
        transparent: Boolean(ctx.options?.pngTransparent),
        padding: Number(ctx.options?.padding ?? 28),
        resources: wb.resources,
        customMarkers: ctx.customMarkers,
        adaptDarkCanvas,
        watermark: ctx.options?.watermark as WatermarkConfig | undefined
      });
      return exportSVGToPNGBytes(svg, Number(ctx.options?.pngScale ?? 2));
    }
  },
  {
    id: 'svg',
    name: 'SVG 矢量图 (.svg)',
    ext: '.svg',
    badge: '矢量',
    category: 'image',
    description: '标准矢量图形格式，适用于高分辨率缩放查看及矢量编辑软件二次处理。',
    mimeType: 'image/svg+xml;charset=utf-8',
    isBinary: false,
    export: (wb, sheet, ctx) => {
      const adaptDarkCanvas = Boolean(ctx.options?.adaptDarkCanvas);
      const layout = computeSheetLayout(sheet, { customMarkers: ctx.customMarkers, adaptDarkCanvas });
      return exportLayoutToSVG(sheet, layout, {
        transparent: Boolean(ctx.options?.svgTransparent),
        padding: Number(ctx.options?.padding ?? 24),
        resources: wb.resources,
        customMarkers: ctx.customMarkers,
        adaptDarkCanvas,
        watermark: ctx.options?.watermark as WatermarkConfig | undefined
      });
    }
  },
  {
    id: 'pdf',
    name: 'PDF 文档 (.pdf)',
    ext: '.pdf',
    badge: '打印',
    category: 'image',
    description: '桌面端调用原生 PDF 打印输出，浏览器端调用系统打印服务导出可选文本的 PDF。',
    mimeType: 'application/pdf',
    isBinary: true,
    export: () => new Uint8Array() // Handled natively via PlatformAdapter.exportPDF()
  },
  {
    id: 'md',
    name: 'Markdown (.md)',
    ext: '.md',
    badge: '文本',
    category: 'document',
    description: '标准 Markdown 文档格式，支持标题层级或缩进列表输出并保留备注与标签。',
    mimeType: 'text/markdown;charset=utf-8',
    isBinary: false,
    export: (wb, sheet, ctx) =>
      exportToMarkdown(wb, { mode: (ctx.options?.mdMode as 'heading' | 'list') || 'heading' }, sheet)
  },
  {
    id: 'pptx',
    name: 'PowerPoint 演示文稿 (.pptx)',
    ext: '.pptx',
    badge: '演示',
    category: 'document',
    description: '基于演说模式自动分页生成标准 OpenXML 幻灯片，包含封面、目录、分支要点与演讲者备注。',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    isBinary: true,
    export: (wb, sheet) => exportToPptx(wb, sheet)
  },
  {
    id: 'mfenc',
    name: '加密导图包 (.mfenc)',
    ext: '.mfenc',
    badge: 'AES-256',
    category: 'mindmap',
    description: '使用 Web Crypto PBKDF2 + AES-256-GCM 端到端密码加密保存完整导图与扩展元数据。',
    mimeType: 'application/json;charset=utf-8',
    isBinary: false,
    export: async (wb, _sheet, ctx) => {
      const password = String(ctx.options?.encryptPassword || '');
      const hint = typeof ctx.options?.encryptHint === 'string' ? ctx.options.encryptHint : undefined;
      const xml = exportToFreeMindMM(wb, {
        includeHook: true,
        availableCustomGroups: ctx.customGroups
      });
      return encryptMindFlowyEnvelope(xml, password, hint);
    }
  },
  {
    id: 'docx',
    name: 'Word 文档 (.docx)',
    ext: '.docx',
    category: 'document',
    description: '基于 OpenXML 生成 Word 文档，包含多级标题、备注正文及首页导图图像。',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    isBinary: true,
    export: async (wb, sheet, ctx) => {
      let pngBytes: Uint8Array | undefined;
      if (typeof document !== 'undefined') {
        try {
          const layout = computeSheetLayout(sheet, { customMarkers: ctx.customMarkers });
          const svg = exportLayoutToSVG(sheet, layout, {
            resources: wb.resources,
            customMarkers: ctx.customMarkers
          });
          pngBytes = await exportSVGToPNGBytes(svg, 2);
        } catch {
          pngBytes = undefined;
        }
      }
      return exportToDocx(wb, { pngBytes, sheet });
    }
  },
  {
    id: 'html',
    name: '独立交互网页 (.html)',
    ext: '.html',
    badge: '单文件',
    category: 'document',
    description: '生成单文件 HTML 页面，支持在浏览器中直接查看缩放画布与大纲视图。',
    mimeType: 'text/html;charset=utf-8',
    isBinary: false,
    export: (wb, sheet, ctx) => exportToInteractiveHTML(wb, ctx.customMarkers, sheet)
  },
  {
    id: 'csv',
    name: 'CSV 表格 (.csv)',
    ext: '.csv',
    badge: 'UTF-8 BOM',
    category: 'document',
    description: '导出含 UTF-8 BOM 的表格文件，包含节点层级、路径、标题、标记、标签与备注字段。',
    mimeType: 'text/csv;charset=utf-8',
    isBinary: false,
    export: (wb, sheet) => exportToCSV(wb, sheet)
  },
  {
    id: 'ics',
    name: 'iCalendar 日历 (.ics)',
    ext: '.ics',
    badge: 'RFC 5545',
    category: 'document',
    description: '标准 RFC 5545 日历文件，导出已排期的任务与里程碑，兼容 Apple 日历、Google Calendar 与 Outlook。',
    mimeType: 'text/calendar;charset=utf-8',
    isBinary: false,
    export: (_wb, sheet) => exportSheetToICS(sheet)
  },
  {
    id: 'txt',
    name: '纯文本大纲 (.txt)',
    ext: '.txt',
    category: 'document',
    description: '输出缩进层级纯文本内容，便于复制到邮件或纯文本编辑器。',
    mimeType: 'text/plain;charset=utf-8',
    isBinary: false,
    export: (wb, sheet) => exportToTXT(wb, sheet)
  }
];

class CodecRegistry {
  private pluginExporters = new Map<string, RegisteredExporter>();
  private pluginImporters = new Map<string, RegisteredImporter>();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private notify(): void {
    for (const fn of this.listeners) fn();
  }

  registerExporter(exp: RegisteredExporter): () => void {
    this.pluginExporters.set(exp.id, exp);
    this.notify();
    return () => {
      this.pluginExporters.delete(exp.id);
      this.notify();
    };
  }

  registerImporter(imp: RegisteredImporter): () => void {
    this.pluginImporters.set(imp.id, imp);
    this.notify();
    return () => {
      this.pluginImporters.delete(imp.id);
      this.notify();
    };
  }

  getAllExporters(): RegisteredExporter[] {
    return [...BUILTIN_EXPORTERS, ...this.pluginExporters.values()];
  }

  getExporter(id: string): RegisteredExporter | undefined {
    return BUILTIN_EXPORTERS.find((e) => e.id === id) || this.pluginExporters.get(id);
  }

  async importFile(data: Uint8Array | string, fileName: string): Promise<Workbook> {
    const lower = fileName.toLowerCase();
    const ext = lower.includes('.') ? `.${lower.split('.').pop()}` : '';

    for (const imp of this.pluginImporters.values()) {
      if (imp.extensions.some((e) => e.toLowerCase() === ext)) {
        return imp.import(data, fileName);
      }
    }

    if (ext === '.xmind') {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      return importFromXMind(bytes, fileName);
    }
    if (ext === '.mmap') {
      const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
      return importFromMindManager(bytes, fileName);
    }

    const text = typeof data === 'string' ? data : new TextDecoder().decode(data);
    if (ext === '.mmd' || ext === '.mermaid' || isMermaidMindmapText(text)) {
      return importFromMermaidMindmap(text, fileName);
    }
    if (ext === '.mm' || ext === '.xml') {
      return importFromFreeMindMM(text, fileName);
    }
    if (ext === '.opml') {
      return importFromOPML(text, fileName);
    }
    if (ext === '.canvas') {
      return importFromJsonCanvas(text, fileName);
    }
    if (ext === '.md' || ext === '.markdown' || ext === '.txt') {
      return importFromMarkdown(text, fileName);
    }

    // Fallback sniffing
    if (typeof data !== 'string' && data[0] === 0x50 && data[1] === 0x4b) {
      try {
        return await importFromXMind(data, fileName);
      } catch {
        return importFromMindManager(data, fileName);
      }
    }
    if (isJsonCanvasText(text)) {
      return importFromJsonCanvas(text, fileName);
    }
    if (text.trimStart().startsWith('<map')) {
      return importFromFreeMindMM(text, fileName);
    }
    if (text.trimStart().startsWith('<opml') || text.includes('<opml')) {
      return importFromOPML(text, fileName);
    }
    return importFromMarkdown(text, fileName);
  }
}

export const codecRegistry = new CodecRegistry();
