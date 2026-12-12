import type { NumberingFormat, Topic, Workbook } from './types';
import { walkTopics } from './treeUtils';

function toRoman(num: number): string {
  const vals: Array<[number, string]> = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I']
  ];
  let n = Math.max(1, Math.floor(num));
  let res = '';
  for (const [v, s] of vals) {
    while (n >= v) {
      res += s;
      n -= v;
    }
  }
  return res;
}

function toAlpha(num: number, lower = false): string {
  let n = Math.max(1, Math.floor(num));
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode((lower ? 97 : 65) + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

/**
 * Computes non-intrusive hierarchy numbering prefixes for all attached topics under `root`.
 */
export function buildTopicNumberingMap(
  root: Topic,
  format: NumberingFormat | undefined
): Map<string, string> {
  const map = new Map<string, string>();
  if (!format || format === 'none') return map;

  const visit = (parent: Topic, indices: number[]) => {
    const children = parent.children?.attached || [];
    children.forEach((child, idx) => {
      const next = [...indices, idx + 1];
      let prefix = '';
      if (format === 'decimal') {
        prefix = next.length === 1 ? `${next[0]}.` : next.join('.');
      } else if (format === 'roman') {
        const d = next.length;
        const n = next[d - 1];
        prefix =
          d === 1
            ? `${toRoman(n)}.`
            : d === 2
              ? `${toAlpha(n, false)}.`
              : d === 3
                ? `${n}.`
                : `${toAlpha(n, true)})`;
      } else if (format === 'alpha') {
        const d = next.length;
        const n = next[d - 1];
        prefix = d === 1 ? `${toAlpha(n, false)}.` : d === 2 ? `${toAlpha(n, true)}.` : `${n}.`;
      }
      if (prefix) map.set(child.id, prefix);
      visit(child, next);
    });
  };

  visit(root, []);
  return map;
}

export interface BacklinkHit {
  sheetId: string;
  sheetTitle: string;
  topicId: string;
  topicTitle: string;
}

/**
 * Finds every topic across all sheets in the workbook that links to `targetTopicId`.
 */
export function findTopicBacklinks(workbook: Workbook, targetTopicId: string): BacklinkHit[] {
  const hits: BacklinkHit[] = [];
  for (const sheet of workbook.sheets) {
    walkTopics(sheet.rootTopic, (topic) => {
      if (!topic.topicLinkId) return;
      const linkedId = topic.topicLinkId.includes('#')
        ? topic.topicLinkId.split('#')[1]
        : topic.topicLinkId;
      if (linkedId === targetTopicId) {
        hits.push({
          sheetId: sheet.id,
          sheetTitle: sheet.title,
          topicId: topic.id,
          topicTitle: topic.title
        });
      }
    });
  }
  return hits;
}
