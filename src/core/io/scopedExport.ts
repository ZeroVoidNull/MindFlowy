import JSZip from 'jszip';
import type { CustomMarkerDef, CustomMarkerGroup, Sheet, Topic, Workbook } from '../model/types';
import { buildDrilledSheet } from '../model/treeUtils';
import type { RegisteredExporter } from './codecRegistry';

export type ExportScope = 'sheet' | 'branch' | 'all-sheets-zip';

export const BRANCH_EXPORT_SUPPORTED_FORMATS = new Set<string>([
  'png',
  'svg',
  'md',
  'html',
  'docx',
  'pptx',
  'opml',
  'csv',
  'ics',
  'txt',
  'pdf'
]);

export const BATCH_ZIP_SUPPORTED_FORMATS = new Set<string>([
  'png',
  'svg',
  'md',
  'html',
  'txt',
  'csv',
  'ics',
  'opml'
]);

export function supportsBranchExport(exporterId: string): boolean {
  return BRANCH_EXPORT_SUPPORTED_FORMATS.has(exporterId);
}

export function supportsBatchZipExport(exporterId: string, sheetCount: number): boolean {
  return sheetCount > 1 && BATCH_ZIP_SUPPORTED_FORMATS.has(exporterId);
}

export interface ScopedExportSheetResult {
  sheet: Sheet;
  isScopedBranch: boolean;
  rootTopicTitle: string;
}

/**
 * Produces a clean temporary Sheet rooted at `targetTopicId` (selected or drilled topic)
 * by reusing `buildDrilledSheet`. Falls back to the full sheet when `targetTopicId` is
 * null, missing, or already the sheet root.
 */
export function buildScopedExportSheet(
  sheet: Sheet,
  targetTopicId?: string | null
): ScopedExportSheetResult {
  const { effectiveSheet, isDrilled } = buildDrilledSheet(sheet, targetTopicId ?? null);
  if (!isDrilled) {
    return {
      sheet,
      isScopedBranch: false,
      rootTopicTitle: sheet.rootTopic.title
    };
  }

  const cleanRoot: Topic = { ...effectiveSheet.rootTopic };
  delete cleanRoot.position;
  delete cleanRoot.side;

  const scopedSheet: Sheet = {
    ...effectiveSheet,
    title: cleanRoot.title || sheet.title,
    rootTopic: cleanRoot
  };

  return {
    sheet: scopedSheet,
    isScopedBranch: true,
    rootTopicTitle: scopedSheet.rootTopic.title
  };
}

const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * Sanitizes an arbitrary sheet or topic title into a cross-platform safe file name stem
 * (preserving Unicode letters such as CJK while stripping path separators and control chars).
 */
export function sanitizeExportFileName(name: string, fallback = 'sheet'): string {
  const cleaned = String(name ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\-\s]+|[.\-\s]+$/g, '')
    .slice(0, 80)
    .trim();

  if (!cleaned) return fallback;
  if (WINDOWS_RESERVED_NAME_RE.test(cleaned)) {
    return `_${cleaned}`;
  }
  return cleaned;
}

/**
 * Generates ordered, collision-free file names for each sheet in a batch export archive.
 */
export function buildBatchSheetFileNames(
  sheets: readonly Pick<Sheet, 'id' | 'title'>[],
  ext: string
): string[] {
  const normalizedExt = ext.startsWith('.') ? ext : `.${ext}`;
  const padWidth = Math.max(2, String(sheets.length).length);
  const used = new Set<string>();

  return sheets.map((sheet, index) => {
    const prefix = String(index + 1).padStart(padWidth, '0');
    const stem = sanitizeExportFileName(sheet.title, `sheet-${index + 1}`);
    let candidate = `${prefix}-${stem}${normalizedExt}`;
    let dup = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${prefix}-${stem}-${dup}${normalizedExt}`;
      dup += 1;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

export interface BatchExportManifestEntry {
  index: number;
  sheetId: string;
  sheetTitle: string;
  fileName: string;
  format: string;
  byteLength: number;
}

export interface BatchExportManifest {
  generator: 'MindFlowy';
  exportedAt: string;
  docTitle: string;
  format: string;
  ext: string;
  sheetCount: number;
  files: BatchExportManifestEntry[];
}

export interface BatchZipExportOptions {
  exporter: Pick<RegisteredExporter, 'id' | 'ext' | 'export'>;
  docTitle?: string;
  customMarkers?: CustomMarkerDef[];
  customGroups?: CustomMarkerGroup[];
  exporterOptions?: Record<string, unknown>;
}

export interface BatchZipExportResult {
  bytes: Uint8Array;
  manifest: BatchExportManifest;
  fileNames: string[];
}

/**
 * Exports every sheet of a workbook through the given exporter and packages the results
 * together with a JSON `manifest.json` into a single DEFLATE-compressed `.zip` archive.
 */
export async function exportAllSheetsAsZip(
  workbook: Workbook,
  options: BatchZipExportOptions
): Promise<BatchZipExportResult> {
  const {
    exporter,
    docTitle = workbook.sheets[0]?.title || 'MindFlowy',
    customMarkers = [],
    customGroups = [],
    exporterOptions
  } = options;

  const normalizedExt = exporter.ext.startsWith('.') ? exporter.ext : `.${exporter.ext}`;
  const fileNames = buildBatchSheetFileNames(workbook.sheets, normalizedExt);
  const zip = new JSZip();
  const encoder = new TextEncoder();
  const files: BatchExportManifestEntry[] = [];

  for (let i = 0; i < workbook.sheets.length; i += 1) {
    const sheet = workbook.sheets[i];
    const fileName = fileNames[i];
    const data = await exporter.export(workbook, sheet, {
      customMarkers,
      customGroups,
      options: exporterOptions
    });
    const byteLength =
      typeof data === 'string' ? encoder.encode(data).byteLength : data.byteLength;

    zip.file(fileName, data);
    files.push({
      index: i + 1,
      sheetId: sheet.id,
      sheetTitle: sheet.title,
      fileName,
      format: exporter.id,
      byteLength
    });
  }

  const manifest: BatchExportManifest = {
    generator: 'MindFlowy',
    exportedAt: new Date().toISOString(),
    docTitle,
    format: exporter.id,
    ext: normalizedExt,
    sheetCount: workbook.sheets.length,
    files
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 }
  });

  return {
    bytes,
    manifest,
    fileNames
  };
}
