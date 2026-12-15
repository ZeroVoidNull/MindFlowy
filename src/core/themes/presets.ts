import type { ThemeConfig } from '../model/types';

export const BUILTIN_THEMES: ThemeConfig[] = [
  {
    id: 'sky-minimal',
    name: '浅蓝极简',
    description: '高对比浅色风格，适合常规梳理与演示',
    backgroundColor: '#f8f9fb',
    palette: ['#2563eb', '#0284c7', '#059669', '#d97706', '#e11d48', '#475569'],
    root: {
      shape: 'rounded-rect', fill: '#2563eb', stroke: '#2563eb', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#2563eb', strokeWidth: 1.8,
      textColor: '#0f172a', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#cbd5e1', strokeWidth: 1.2,
      textColor: '#1e293b', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#eff6ff', stroke: '#3b82f6', strokeWidth: 1.5,
      textColor: '#1e3a8a', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#f1f5f9', stroke: '#64748b', strokeWidth: 1.4,
      textColor: '#0f172a', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(37, 99, 235, 0.07)',
    boundaryStroke: '#3b82f6',
    relationshipStroke: '#f59e0b'
  },
  {
    id: 'midnight-stars',
    name: '深邃靛蓝',
    description: '低亮度深色背景，适用于暗色工作环境',
    isDarkCanvas: true,
    backgroundColor: '#0b0e17',
    palette: ['#818cf8', '#38bdf8', '#34d399', '#fbbf24', '#f472b6', '#a78bfa'],
    root: {
      shape: 'rounded-rect', fill: '#6366f1', stroke: '#818cf8', strokeWidth: 1.5,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#1b2232', stroke: '#818cf8', strokeWidth: 1.8,
      textColor: '#f8fafc', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#161c2a', stroke: '#334155', strokeWidth: 1.2,
      textColor: '#e2e8f0', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#1e1b4b', stroke: '#818cf8', strokeWidth: 1.5,
      textColor: '#e0e7ff', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#1e293b', stroke: '#94a3b8', strokeWidth: 1.4,
      textColor: '#f1f5f9', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(129, 140, 248, 0.10)',
    boundaryStroke: '#818cf8',
    relationshipStroke: '#fbbf24'
  },
  {
    id: 'classic-blue',
    name: '经典商务蓝',
    description: '规范折线与钴蓝色系，适用于企业架构文档',
    backgroundColor: '#f7f9fc',
    palette: ['#2563eb', '#0284c7', '#0f766e', '#4f46e5', '#1d4ed8', '#0369a1'],
    root: {
      shape: 'rounded-rect', fill: '#1d4ed8', stroke: '#1e40af', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'rounded-elbow', lineWidth: 2.5, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#eff6ff', stroke: '#3b82f6', strokeWidth: 1.6,
      textColor: '#1e3a8a', fontSize: 15, fontWeight: 'bold', lineStyle: 'rounded-elbow', lineWidth: 1.6, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'underline', fill: 'transparent', stroke: '#93c5fd', strokeWidth: 1.5,
      textColor: '#1e293b', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'rounded-elbow', lineWidth: 1.4, paddingX: 11, paddingY: 7
    },
    floatingTopic: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#2563eb', strokeWidth: 1.5,
      textColor: '#1e3a8a', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#dbeafe', stroke: '#3b82f6', strokeWidth: 1.4,
      textColor: '#1e3a8a', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(59, 130, 246, 0.08)',
    boundaryStroke: '#3b82f6',
    relationshipStroke: '#f97316'
  },
  {
    id: 'warm-amber',
    name: '暖色米杏',
    description: '暖色调纸面背景与琥珀配色，适合长文本阅读笔记',
    backgroundColor: '#fcf8f2',
    palette: ['#d97706', '#ea580c', '#059669', '#0284c7', '#be185d', '#7c3aed'],
    root: {
      shape: 'rounded-rect', fill: '#d97706', stroke: '#b45309', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#fffdf9', stroke: '#d97706', strokeWidth: 1.7,
      textColor: '#292524', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#fffdf9', stroke: '#e7d5be', strokeWidth: 1.2,
      textColor: '#44403c', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#fef3c7', stroke: '#d97706', strokeWidth: 1.5,
      textColor: '#78350f', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#fef3c7', stroke: '#b45309', strokeWidth: 1.4,
      textColor: '#78350f', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(217, 119, 6, 0.08)',
    boundaryStroke: '#d97706',
    relationshipStroke: '#0284c7'
  },
  {
    id: 'forest-mint',
    name: '柔和青绿',
    description: '淡绿背景配合翡翠色系，视觉对比柔和',
    backgroundColor: '#f2f9f6',
    palette: ['#059669', '#0d9488', '#0284c7', '#65a30d', '#d97706', '#0891b2'],
    root: {
      shape: 'capsule', fill: '#059669', stroke: '#047857', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 26, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#10b981', strokeWidth: 1.7,
      textColor: '#064e3b', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#bae6d5', strokeWidth: 1.2,
      textColor: '#065f46', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#d1fae5', stroke: '#059669', strokeWidth: 1.5,
      textColor: '#064e3b', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#ecfdf5', stroke: '#059669', strokeWidth: 1.4,
      textColor: '#064e3b', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(5, 150, 105, 0.07)',
    boundaryStroke: '#059669',
    relationshipStroke: '#f59e0b'
  },
  {
    id: 'rainbow-craft',
    name: '鲜明多色',
    description: '高区分度多分支色彩，便于识别并联层级',
    backgroundColor: '#faf8ff',
    palette: ['#ef4444', '#f97316', '#10b981', '#06b6d4', '#3b82f6', '#ec4899'],
    root: {
      shape: 'capsule', fill: '#7c3aed', stroke: '#6d28d9', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3.2, paddingX: 26, paddingY: 14
    },
    mainBranch: {
      shape: 'capsule', fill: '#ffffff', stroke: '#7c3aed', strokeWidth: 2,
      textColor: '#1e1b4b', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 2, paddingX: 17, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#ddd6fe', strokeWidth: 1.2,
      textColor: '#312e81', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.6, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#f3e8ff', stroke: '#9333ea', strokeWidth: 1.5,
      textColor: '#581c87', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#ede9fe', stroke: '#7c3aed', strokeWidth: 1.4,
      textColor: '#4c1d95', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(124, 58, 237, 0.08)',
    boundaryStroke: '#7c3aed',
    relationshipStroke: '#ec4899'
  },
  {
    id: 'morandi-mist',
    name: '灰调素雅',
    description: '低饱和灰调配色，适合逻辑梳理与结构分析',
    backgroundColor: '#f5f4f0',
    palette: ['#6b7f82', '#8c7a6b', '#7b8b6f', '#8e7c93', '#a68272', '#5f738c'],
    root: {
      shape: 'rounded-rect', fill: '#475569', stroke: '#334155', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 2.5, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#6b7f82', strokeWidth: 1.6,
      textColor: '#334155', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.6, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#ffffff', stroke: '#d6d3cd', strokeWidth: 1.2,
      textColor: '#475569', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'rounded-rect', fill: '#e7e5e0', stroke: '#64748b', strokeWidth: 1.4,
      textColor: '#1e293b', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#e2e8f0', stroke: '#64748b', strokeWidth: 1.4,
      textColor: '#334155', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(100, 116, 139, 0.08)',
    boundaryStroke: '#64748b',
    relationshipStroke: '#a68272'
  },
  {
    id: 'cyber-indigo',
    name: '深色高对比',
    description: '深色画布配合青紫高对比边框',
    isDarkCanvas: true,
    backgroundColor: '#090d16',
    palette: ['#06b6d4', '#a855f7', '#ec4899', '#22d3ee', '#3b82f6', '#10b981'],
    root: {
      shape: 'rounded-rect', fill: '#0891b2', stroke: '#22d3ee', strokeWidth: 2,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 2.5, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#111827', stroke: '#06b6d4', strokeWidth: 1.8,
      textColor: '#f0fdfa', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#161f33', stroke: '#1e3a5f', strokeWidth: 1.2,
      textColor: '#cbd5e1', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#164e63', stroke: '#22d3ee', strokeWidth: 1.5,
      textColor: '#ecfeff', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#1e1b4b', stroke: '#a855f7', strokeWidth: 1.4,
      textColor: '#f3e8ff', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(6, 182, 212, 0.10)',
    boundaryStroke: '#22d3ee',
    relationshipStroke: '#ec4899'
  },
  {
    id: 'vintage-craft',
    name: '复古棕褐',
    description: '暖棕底色与细线框组合，适合文本整理与归档',
    backgroundColor: '#f5efe6',
    palette: ['#8d5524', '#a0522d', '#556b2f', '#8b0000', '#483d8b', '#b8860b'],
    root: {
      shape: 'rounded-rect', fill: '#7c4d2b', stroke: '#5c371c', strokeWidth: 0,
      textColor: '#fffaf0', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#fffaf3', stroke: '#8d5524', strokeWidth: 1.7,
      textColor: '#3e2723', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.7, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'underline', fill: 'transparent', stroke: '#c8b6a6', strokeWidth: 1.5,
      textColor: '#4e342e', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 11, paddingY: 7
    },
    floatingTopic: {
      shape: 'rounded-rect', fill: '#efe5d8', stroke: '#8d5524', strokeWidth: 1.4,
      textColor: '#3e2723', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#efe5d8', stroke: '#7c4d2b', strokeWidth: 1.4,
      textColor: '#3e2723', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(141, 85, 36, 0.08)',
    boundaryStroke: '#8d5524',
    relationshipStroke: '#8b0000'
  },
  {
    id: 'academic-ink',
    name: '黑白极简',
    description: '纯白画布与直角灰阶框线，适合学术排版与打印',
    backgroundColor: '#ffffff',
    palette: ['#18181b', '#3f3f46', '#52525b', '#27272a', '#71717a', '#09090b'],
    root: {
      shape: 'rect', fill: '#18181b', stroke: '#18181b', strokeWidth: 0,
      textColor: '#ffffff', fontSize: 19, fontWeight: 'bold', lineStyle: 'polyline', lineWidth: 2, paddingX: 24, paddingY: 13
    },
    mainBranch: {
      shape: 'rect', fill: '#ffffff', stroke: '#18181b', strokeWidth: 1.6,
      textColor: '#18181b', fontSize: 15, fontWeight: 'bold', lineStyle: 'rounded-elbow', lineWidth: 1.5, paddingX: 15, paddingY: 9
    },
    subTopic: {
      shape: 'underline', fill: 'transparent', stroke: '#a1a1aa', strokeWidth: 1.2,
      textColor: '#27272a', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'rounded-elbow', lineWidth: 1.2, paddingX: 11, paddingY: 7
    },
    floatingTopic: {
      shape: 'rect', fill: '#f4f4f5', stroke: '#3f3f46', strokeWidth: 1.4,
      textColor: '#18181b', fontSize: 14, fontWeight: 'bold', lineStyle: 'polyline', lineWidth: 1.4, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rect', fill: '#f4f4f5', stroke: '#18181b', strokeWidth: 1.4,
      textColor: '#18181b', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'polyline', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(24, 24, 27, 0.05)',
    boundaryStroke: '#3f3f46',
    relationshipStroke: '#dc2626'
  },
  {
    id: 'nord-frost',
    name: '北欧霜夜',
    description: '冷调石板深蓝灰配色，长时间暗光阅读护眼舒适',
    isDarkCanvas: true,
    backgroundColor: '#131720',
    palette: ['#88c0d0', '#81a1c1', '#a3be8c', '#ebcb8b', '#b48ead', '#5e81ac'],
    root: {
      shape: 'rounded-rect', fill: '#5e81ac', stroke: '#88c0d0', strokeWidth: 1.5,
      textColor: '#eceff4', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 2.8, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#1e2430', stroke: '#88c0d0', strokeWidth: 1.6,
      textColor: '#eceff4', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#191f2a', stroke: '#3b4252', strokeWidth: 1.2,
      textColor: '#d8dee9', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#242b38', stroke: '#81a1c1', strokeWidth: 1.4,
      textColor: '#eceff4', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#222836', stroke: '#88c0d0', strokeWidth: 1.4,
      textColor: '#eceff4', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(136, 192, 208, 0.09)',
    boundaryStroke: '#88c0d0',
    relationshipStroke: '#ebcb8b'
  },
  {
    id: 'obsidian-gold',
    name: '曜石暗金',
    description: '沉稳曜石深底配琥珀金点缀，适合高阶汇报展示',
    isDarkCanvas: true,
    backgroundColor: '#0e0d0c',
    palette: ['#eab308', '#f59e0b', '#fbbf24', '#38bdf8', '#34d399', '#fb7185'],
    root: {
      shape: 'rounded-rect', fill: '#b45309', stroke: '#f59e0b', strokeWidth: 1.6,
      textColor: '#fffbeb', fontSize: 19, fontWeight: 'bold', lineStyle: 'curve-tapered', lineWidth: 3, paddingX: 24, paddingY: 14
    },
    mainBranch: {
      shape: 'rounded-rect', fill: '#1c1917', stroke: '#f59e0b', strokeWidth: 1.7,
      textColor: '#fef3c7', fontSize: 15, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.8, paddingX: 16, paddingY: 10
    },
    subTopic: {
      shape: 'rounded-rect', fill: '#161412', stroke: '#44403c', strokeWidth: 1.2,
      textColor: '#e7e5e4', fontSize: 13.5, fontWeight: 'normal', lineStyle: 'bezier', lineWidth: 1.5, paddingX: 13, paddingY: 8
    },
    floatingTopic: {
      shape: 'capsule', fill: '#292218', stroke: '#eab308', strokeWidth: 1.4,
      textColor: '#fef3c7', fontSize: 14, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 15, paddingY: 9
    },
    summaryTopic: {
      shape: 'rounded-rect', fill: '#26201a', stroke: '#f59e0b', strokeWidth: 1.4,
      textColor: '#fef3c7', fontSize: 13.5, fontWeight: 'bold', lineStyle: 'bezier', lineWidth: 1.4, paddingX: 13, paddingY: 8
    },
    boundaryFill: 'rgba(245, 158, 11, 0.09)',
    boundaryStroke: '#f59e0b',
    relationshipStroke: '#38bdf8'
  }
];

const USER_THEMES_STORAGE_KEY = 'mf_user_themes_v1';
const pluginThemes = new Map<string, ThemeConfig>();
const userThemes = new Map<string, ThemeConfig>();
let userThemesLoaded = false;

function ensureUserThemesLoaded(): void {
  if (userThemesLoaded) return;
  userThemesLoaded = true;
  try {
    if (typeof localStorage === 'undefined') return;
    const raw = localStorage.getItem(USER_THEMES_STORAGE_KEY);
    if (!raw) return;
    const arr = JSON.parse(raw) as ThemeConfig[];
    if (Array.isArray(arr)) {
      for (const th of arr) {
        if (th && typeof th.id === 'string' && th.root && th.mainBranch) {
          userThemes.set(th.id, th);
        }
      }
    }
  } catch {
    // ignore corrupted local storage
  }
}

function persistUserThemes(): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(USER_THEMES_STORAGE_KEY, JSON.stringify(Array.from(userThemes.values())));
  } catch {
    // ignore storage quota errors
  }
}

export function saveUserTheme(theme: ThemeConfig): void {
  ensureUserThemesLoaded();
  userThemes.set(theme.id, structuredClone(theme));
  persistUserThemes();
}

export function deleteUserTheme(themeId: string): boolean {
  ensureUserThemesLoaded();
  const existed = userThemes.delete(themeId);
  if (existed) persistUserThemes();
  return existed;
}

export function getUserThemes(): ThemeConfig[] {
  ensureUserThemesLoaded();
  return Array.from(userThemes.values());
}

export function replaceUserThemes(themes: ThemeConfig[]): void {
  ensureUserThemesLoaded();
  userThemes.clear();
  for (const th of themes) {
    if (th && typeof th.id === 'string' && th.root && th.mainBranch) {
      userThemes.set(th.id, structuredClone(th));
    }
  }
  persistUserThemes();
}

export function mergeUserThemeLists(
  primary: ThemeConfig[],
  secondary: ThemeConfig[]
): ThemeConfig[] {
  const map = new Map<string, ThemeConfig>();
  for (const th of secondary) {
    if (th && typeof th.id === 'string' && th.root && th.mainBranch) {
      map.set(th.id, structuredClone(th));
    }
  }
  for (const th of primary) {
    if (th && typeof th.id === 'string' && th.root && th.mainBranch) {
      map.set(th.id, structuredClone(th));
    }
  }
  return Array.from(map.values());
}

export function isUserTheme(themeId: string): boolean {
  ensureUserThemesLoaded();
  return userThemes.has(themeId);
}

export function registerDynamicTheme(theme: ThemeConfig): void {
  pluginThemes.set(theme.id, theme);
}

export function unregisterDynamicTheme(themeId: string): void {
  pluginThemes.delete(themeId);
}

export function getAllThemes(): ThemeConfig[] {
  ensureUserThemesLoaded();
  return [...BUILTIN_THEMES, ...userThemes.values(), ...pluginThemes.values()];
}

export function getThemeById(themeId: string): ThemeConfig {
  ensureUserThemesLoaded();
  return (
    BUILTIN_THEMES.find((t) => t.id === themeId) ||
    userThemes.get(themeId) ||
    pluginThemes.get(themeId) ||
    BUILTIN_THEMES[0]
  );
}
