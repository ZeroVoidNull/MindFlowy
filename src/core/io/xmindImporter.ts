import JSZip from 'jszip';
import type { Workbook } from '../model/types';
import { parseXMind8Zip } from './xmind8XmlParser';
import { parseXMindZenZip } from './xmindZenParser';

export async function importFromXMind(
  bytes: Uint8Array | ArrayBuffer,
  filePath?: string
): Promise<Workbook> {
  const zip = await JSZip.loadAsync(bytes);
  if (zip.file('content.json')) {
    return parseXMindZenZip(zip, filePath);
  }
  if (zip.file('content.xml')) {
    return parseXMind8Zip(zip, filePath);
  }
  throw new Error('无法识别的 .xmind 文件格式（缺少 content.json 或 content.xml）');
}
