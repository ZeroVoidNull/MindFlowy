import { getLocalizedMarkerBadgeLabel } from '../i18n/markerLocale';
import type { LocaleId } from '../i18n/types';
import type { BuiltinMarkerGroup, BuiltinMarkerItem } from '../model/types';

function escapeXmlSimple(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function estimateBadgeUnits(text: string): number {
  let units = 0;
  for (const ch of text) {
    units += /[\u0020-\u007E]/.test(ch) ? 0.62 : 1;
  }
  return units;
}

function circleTextSvg(bg: string, label: string, fs = 10): string {
  return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="${bg}"/><text x="9" y="12.4" text-anchor="middle" fill="#fff" font-size="${fs}" font-weight="700" font-family="-apple-system, sans-serif">${escapeXmlSimple(label)}</text></svg>`;
}

function taskSvg(pct: number, paused = false): string {
  const bg = '#10b981';
  if (paused) {
    return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="#f59e0b"/><rect x="6" y="5.5" width="2.2" height="7" rx="0.8" fill="#fff"/><rect x="9.8" y="5.5" width="2.2" height="7" rx="0.8" fill="#fff"/></svg>`;
  }
  if (pct >= 100) {
    return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="${bg}"/><path d="M5.3 9.2l2.4 2.4 5-5" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  if (pct <= 0) {
    return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="7" fill="none" stroke="${bg}" stroke-opacity="0.3" stroke-width="2.2"/><circle cx="9" cy="9" r="2.2" fill="${bg}"/></svg>`;
  }
  const r = 6.8;
  const circ = 2 * Math.PI * r;
  const dash = ((pct / 100) * circ).toFixed(2);
  return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="${r}" fill="none" stroke="${bg}" stroke-opacity="0.24" stroke-width="2.4"/><circle cx="9" cy="9" r="${r}" fill="none" stroke="${bg}" stroke-width="2.4" stroke-dasharray="${dash} ${circ.toFixed(2)}" transform="rotate(-90 9 9)"/></svg>`;
}

function flagSvg(color: string): string {
  return `<svg viewBox="0 0 18 18" width="18" height="18"><path d="M4 2.5v13" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/><path d="M4.5 2.8h9.5l-2.2 3.5 2.2 3.5H4.5z" fill="${color}"/></svg>`;
}

function starSvg(color: string): string {
  return `<svg viewBox="0 0 18 18" width="18" height="18"><path d="M9 1.6l2.25 4.55 5.02.73-3.63 3.54.86 5L9 13.06l-4.5 2.36.86-5L1.73 6.88l5.02-.73z" fill="${color}"/></svg>`;
}

function peopleSvg(color: string): string {
  return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="6" r="3" fill="${color}"/><path d="M3.5 15.2c.6-2.7 2.8-4.2 5.5-4.2s4.9 1.5 5.5 4.2" fill="${color}"/></svg>`;
}

function smileySvg(kind: 'smile' | 'laugh' | 'angry' | 'cry' | 'surprise' | 'boring'): string {
  const faceColor = kind === 'angry' ? '#ef4444' : kind === 'cry' ? '#38bdf8' : kind === 'boring' ? '#94a3b8' : '#facc15';
  const mouth: Record<typeof kind, string> = {
    smile: '<path d="M6 10.6c.9 1.4 2 2 3 2s2.1-.6 3-2" fill="none" stroke="#1e293b" stroke-width="1.4" stroke-linecap="round"/>',
    laugh: '<path d="M5.5 10.2h7c-.4 2-1.8 3.2-3.5 3.2s-3.1-1.2-3.5-3.2z" fill="#1e293b"/>',
    angry: '<path d="M6 12.6c.9-1.1 2-1.6 3-1.6s2.1.5 3 1.6" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>',
    cry: '<path d="M6.2 12.4c.8-1 1.8-1.4 2.8-1.4s2 .4 2.8 1.4" fill="none" stroke="#0f172a" stroke-width="1.4" stroke-linecap="round"/><circle cx="12.5" cy="10.2" r="1.1" fill="#0284c7"/>',
    surprise: '<circle cx="9" cy="12" r="1.7" fill="#1e293b"/>',
    boring: '<line x1="6" y1="11.6" x2="12" y2="11.6" stroke="#1e293b" stroke-width="1.4" stroke-linecap="round"/>'
  };
  const eyeColor = kind === 'angry' ? '#fff' : '#1e293b';
  return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="${faceColor}"/><circle cx="6.5" cy="7.2" r="1" fill="${eyeColor}"/><circle cx="11.5" cy="7.2" r="1" fill="${eyeColor}"/>${mouth[kind]}</svg>`;
}

function arrowSvg(angle: number | 'refresh'): string {
  if (angle === 'refresh') {
    return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="#0ea5e9"/><path d="M12.5 8.2a3.8 3.8 0 1 0 0 3.2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M12.5 5.4v2.8H9.7" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }
  return `<svg viewBox="0 0 18 18" width="18" height="18"><circle cx="9" cy="9" r="8" fill="#3b82f6"/><g transform="rotate(${angle} 9 9)"><path d="M9 13V5M5.8 8.2L9 5l3.2 3.2" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}

function pillBadgeSvg(bg: string, text: string, width = 22, height = 18): string {
  const scale = height / 18;
  const fs = (8.5 * scale).toFixed(2);
  const ty = (height * 0.678).toFixed(2);
  const rx = (4.5 * scale).toFixed(2);
  return `<svg viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect x="0.5" y="1" width="${width - 1}" height="${height - 2}" rx="${rx}" fill="${bg}"/><text x="${width / 2}" y="${ty}" text-anchor="middle" fill="#fff" font-size="${fs}" font-weight="700" font-family="-apple-system, BlinkMacSystemFont, PingFang SC, sans-serif">${escapeXmlSimple(text)}</text></svg>`;
}

export function renderBuiltinMarkerSvg(
  item: BuiltinMarkerItem,
  locale?: LocaleId,
  height = 18
): { svg: string; width: number } {
  if (item.groupId === 'calendar') {
    const label = getLocalizedMarkerBadgeLabel(item.id, item.name, locale);
    const bg = item.id.startsWith('month-') ? '#4f46e5' : '#0ea5e9';
    const scale = height / 18;
    const minBaseW = item.id.startsWith('month-') ? 24 : 22;
    const units = estimateBadgeUnits(label);
    const width = Math.max(
      Math.round(minBaseW * scale),
      Math.ceil((units * 8.6 + 7) * scale)
    );
    return {
      width,
      svg: pillBadgeSvg(bg, label, width, height)
    };
  }
  return {
    svg: item.svg,
    width: item.width ?? height
  };
}

const PRIORITY_COLORS = ['#ef4444', '#f97316', '#eab308', '#3b82f6', '#8b5cf6', '#06b6d4', '#10b981', '#ec4899', '#64748b'];

const COLOR_VARIANTS: Array<{ key: string; name: string; hex: string; fmSuffix: string }> = [
  { key: 'red', name: '红色', hex: '#ef4444', fmSuffix: '' },
  { key: 'orange', name: '橙色', hex: '#f97316', fmSuffix: '-orange' },
  { key: 'dark-blue', name: '深蓝', hex: '#1d4ed8', fmSuffix: '-dark-blue' },
  { key: 'purple', name: '紫色', hex: '#8b5cf6', fmSuffix: '-purple' },
  { key: 'green', name: '绿色', hex: '#10b981', fmSuffix: '-green' },
  { key: 'blue', name: '蓝色', hex: '#3b82f6', fmSuffix: '-blue' },
  { key: 'gray', name: '灰色', hex: '#64748b', fmSuffix: '-gray' }
];

export const BUILTIN_MARKER_GROUPS: BuiltinMarkerGroup[] = [
  {
    id: 'priority',
    name: '优先级',
    selectionMode: 'single',
    items: Array.from({ length: 9 }, (_, i) => {
      const n = i + 1;
      return {
        id: `priority-${n}`,
        xmindId: `priority-${n}`,
        groupId: 'priority',
        name: `优先级 ${n}`,
        freeMindIcon: `full-${n}`,
        svg: circleTextSvg(PRIORITY_COLORS[i], String(n))
      };
    })
  },
  {
    id: 'task',
    name: '任务进度',
    selectionMode: 'single',
    items: [
      { id: 'task-start', xmindId: 'task-start', groupId: 'task', name: '未开始 (0%)', freeMindIcon: 'hourglass', svg: taskSvg(0) },
      { id: 'task-oct', xmindId: 'task-oct', groupId: 'task', name: '八分之一 (12%)', svg: taskSvg(12.5) },
      { id: 'task-quarter', xmindId: 'task-quarter', groupId: 'task', name: '四分之一 (25%)', svg: taskSvg(25) },
      { id: 'task-3oct', xmindId: 'task-3oct', groupId: 'task', name: '八分之三 (37%)', svg: taskSvg(37.5) },
      { id: 'task-half', xmindId: 'task-half', groupId: 'task', name: '进行中 (50%)', svg: taskSvg(50) },
      { id: 'task-5oct', xmindId: 'task-5oct', groupId: 'task', name: '八分之五 (62%)', svg: taskSvg(62.5) },
      { id: 'task-3quar', xmindId: 'task-3quar', groupId: 'task', name: '四分之三 (75%)', svg: taskSvg(75) },
      { id: 'task-7oct', xmindId: 'task-7oct', groupId: 'task', name: '八分之七 (87%)', svg: taskSvg(87.5) },
      { id: 'task-done', xmindId: 'task-done', groupId: 'task', name: '已完成 (100%)', freeMindIcon: 'button_ok', svg: taskSvg(100) },
      { id: 'task-pause', xmindId: 'task-pause', groupId: 'task', name: '已暂停', svg: taskSvg(0, true) }
    ]
  },
  {
    id: 'flag',
    name: '旗帜',
    selectionMode: 'single',
    items: COLOR_VARIANTS.map((c) => ({
      id: `flag-${c.key}`,
      xmindId: `flag-${c.key}`,
      groupId: 'flag',
      name: `${c.name}旗帜`,
      freeMindIcon: c.key === 'red' ? 'flag' : `flag${c.fmSuffix}`,
      svg: flagSvg(c.hex)
    }))
  },
  {
    id: 'star',
    name: '星星',
    selectionMode: 'single',
    items: COLOR_VARIANTS.map((c) => ({
      id: `star-${c.key}`,
      xmindId: `star-${c.key}`,
      groupId: 'star',
      name: `${c.name}星星`,
      freeMindIcon: c.key === 'orange' ? 'bookmark' : undefined,
      svg: starSvg(c.hex)
    }))
  },
  {
    id: 'smiley',
    name: '表情',
    selectionMode: 'single',
    items: [
      { id: 'smiley-smile', xmindId: 'smiley-smile', groupId: 'smiley', name: '微笑', freeMindIcon: 'ksmiletris', svg: smileySvg('smile') },
      { id: 'smiley-laugh', xmindId: 'smiley-laugh', groupId: 'smiley', name: '大笑', svg: smileySvg('laugh') },
      { id: 'smiley-angry', xmindId: 'smiley-angry', groupId: 'smiley', name: '生气', svg: smileySvg('angry') },
      { id: 'smiley-cry', xmindId: 'smiley-cry', groupId: 'smiley', name: '伤心', svg: smileySvg('cry') },
      { id: 'smiley-surprise', xmindId: 'smiley-surprise', groupId: 'smiley', name: '惊讶', svg: smileySvg('surprise') },
      { id: 'smiley-boring', xmindId: 'smiley-boring', groupId: 'smiley', name: '无聊', svg: smileySvg('boring') }
    ]
  },
  {
    id: 'people',
    name: '人物',
    selectionMode: 'single',
    items: COLOR_VARIANTS.map((c) => ({
      id: `people-${c.key}`,
      xmindId: `people-${c.key}`,
      groupId: 'people',
      name: `${c.name}人物`,
      freeMindIcon: c.key === 'blue' ? 'family' : undefined,
      svg: peopleSvg(c.hex)
    }))
  },
  {
    id: 'arrow',
    name: '箭头',
    selectionMode: 'single',
    items: [
      { id: 'arrow-up', xmindId: 'arrow-up', groupId: 'arrow', name: '向上', freeMindIcon: 'up', svg: arrowSvg(0) },
      { id: 'arrow-up-right', xmindId: 'arrow-up-right', groupId: 'arrow', name: '右上', svg: arrowSvg(45) },
      { id: 'arrow-right', xmindId: 'arrow-right', groupId: 'arrow', name: '向右', freeMindIcon: 'forward', svg: arrowSvg(90) },
      { id: 'arrow-down-right', xmindId: 'arrow-down-right', groupId: 'arrow', name: '右下', svg: arrowSvg(135) },
      { id: 'arrow-down', xmindId: 'arrow-down', groupId: 'arrow', name: '向下', freeMindIcon: 'down', svg: arrowSvg(180) },
      { id: 'arrow-down-left', xmindId: 'arrow-down-left', groupId: 'arrow', name: '左下', svg: arrowSvg(225) },
      { id: 'arrow-left', xmindId: 'arrow-left', groupId: 'arrow', name: '向左', freeMindIcon: 'back', svg: arrowSvg(270) },
      { id: 'arrow-up-left', xmindId: 'arrow-up-left', groupId: 'arrow', name: '左上', svg: arrowSvg(315) },
      { id: 'arrow-refresh', xmindId: 'arrow-refresh', groupId: 'arrow', name: '循环', svg: arrowSvg('refresh') }
    ]
  },
  {
    id: 'symbol',
    name: '常用符号',
    selectionMode: 'multiple',
    items: [
      { id: 'symbol-plus', xmindId: 'symbol-plus', groupId: 'symbol', name: '加号', freeMindIcon: 'yes', svg: circleTextSvg('#10b981', '+', 12) },
      { id: 'symbol-minus', xmindId: 'symbol-minus', groupId: 'symbol', name: '减号', freeMindIcon: 'no', svg: circleTextSvg('#ef4444', '−', 12) },
      { id: 'symbol-question', xmindId: 'symbol-question', groupId: 'symbol', name: '疑问', freeMindIcon: 'help', svg: circleTextSvg('#6366f1', '?') },
      { id: 'symbol-exclam', xmindId: 'symbol-exclam', groupId: 'symbol', name: '感叹', freeMindIcon: 'messagebox_warning', svg: circleTextSvg('#f59e0b', '!') },
      { id: 'symbol-info', xmindId: 'symbol-info', groupId: 'symbol', name: '信息', freeMindIcon: 'info', svg: circleTextSvg('#0ea5e9', 'i') },
      { id: 'symbol-wrong', xmindId: 'symbol-wrong', groupId: 'symbol', name: '错误', freeMindIcon: 'button_cancel', svg: circleTextSvg('#ef4444', '✕', 9.5) },
      { id: 'symbol-right', xmindId: 'symbol-right', groupId: 'symbol', name: '正确', svg: circleTextSvg('#10b981', '✓', 10) },
      { id: 'symbol-pause', xmindId: 'symbol-pause', groupId: 'symbol', name: '暂停', svg: circleTextSvg('#f59e0b', '‖', 9.5) },
      { id: 'symbol-attention', xmindId: 'symbol-attention', groupId: 'symbol', name: '注意', freeMindIcon: 'idea', svg: circleTextSvg('#eab308', '★', 10) }
    ]
  },
  {
    id: 'calendar',
    name: '月份与星期',
    selectionMode: 'single',
    items: [
      ...[
        ['jan', '1月'], ['feb', '2月'], ['mar', '3月'], ['apr', '4月'],
        ['may', '5月'], ['jun', '6月'], ['jul', '7月'], ['aug', '8月'],
        ['sep', '9月'], ['oct', '10月'], ['nov', '11月'], ['dec', '12月']
      ].map(([k, label]) => ({
        id: `month-${k}`,
        xmindId: `month-${k}`,
        groupId: 'calendar',
        name: label,
        width: 24,
        svg: pillBadgeSvg('#4f46e5', label, 24)
      })),
      ...[
        ['sun', '日'], ['mon', '一'], ['tue', '二'], ['wed', '三'],
        ['thu', '四'], ['fri', '五'], ['sat', '六']
      ].map(([k, label]) => ({
        id: `week-${k}`,
        xmindId: `week-${k}`,
        groupId: 'calendar',
        name: `周${label}`,
        width: 22,
        svg: pillBadgeSvg('#0ea5e9', `周${label}`, 22)
      }))
    ]
  }
];

export const BUILTIN_MARKER_MAP: Map<string, BuiltinMarkerItem> = new Map(
  BUILTIN_MARKER_GROUPS.flatMap((g) => g.items.map((item) => [item.id, item]))
);

export const FREEMIND_TO_XMIND_ICON: Record<string, string> = {};
for (const group of BUILTIN_MARKER_GROUPS) {
  for (const item of group.items) {
    if (item.freeMindIcon) {
      FREEMIND_TO_XMIND_ICON[item.freeMindIcon] = item.id;
    }
  }
}
FREEMIND_TO_XMIND_ICON['full-0'] = 'priority-1';
FREEMIND_TO_XMIND_ICON['kaddressbook'] = 'people-blue';
FREEMIND_TO_XMIND_ICON['bell'] = 'symbol-attention';
