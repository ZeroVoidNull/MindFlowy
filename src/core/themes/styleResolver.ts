import type { ResolvedNodeStyle, Sheet, ThemeConfig, ThemeLevelStyle, Topic } from '../model/types';
import { getThemeById } from './presets';

export function isColorDark(hex?: string): boolean {
  if (!hex || !hex.startsWith('#')) return false;
  const clean =
    hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
  if (clean.length < 7) return false;
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return false;
  return r * 0.299 + g * 0.587 + b * 0.114 < 150;
}

function adaptLevelForDark(
  level: ThemeLevelStyle,
  role: 'root' | 'mainBranch' | 'subTopic' | 'floatingTopic' | 'summaryTopic',
  surface: {
    mainFill: string;
    subFill: string;
    floatFill: string;
    sumFill: string;
    mainStroke: string;
    subStroke: string;
    textPrimary: string;
    textSecondary: string;
    rootFill?: string;
    rootStroke?: string;
  }
): ThemeLevelStyle {
  const isTransparent = level.fill === 'transparent' || level.shape === 'underline' || level.shape === 'none';

  if (role === 'root') {
    const rootFill = surface.rootFill || (isColorDark(level.fill) ? level.fill : '#2563eb');
    return {
      ...level,
      fill: rootFill,
      stroke: surface.rootStroke || (isColorDark(level.stroke) ? '#60a5fa' : level.stroke),
      strokeWidth: Math.max(level.strokeWidth, surface.rootStroke ? 1.5 : level.strokeWidth),
      textColor: '#ffffff'
    };
  }

  if (role === 'mainBranch') {
    return {
      ...level,
      fill: isTransparent ? 'transparent' : surface.mainFill,
      stroke: isColorDark(level.stroke) ? surface.mainStroke : level.stroke,
      textColor: surface.textPrimary
    };
  }

  if (role === 'subTopic') {
    return {
      ...level,
      fill: isTransparent ? 'transparent' : surface.subFill,
      stroke: surface.subStroke,
      textColor: surface.textSecondary
    };
  }

  if (role === 'floatingTopic') {
    return {
      ...level,
      fill: isTransparent ? 'transparent' : surface.floatFill,
      stroke: isColorDark(level.stroke) ? surface.mainStroke : level.stroke,
      textColor: surface.textPrimary
    };
  }

  return {
    ...level,
    fill: isTransparent ? 'transparent' : surface.sumFill,
    stroke: isColorDark(level.stroke) ? surface.mainStroke : level.stroke,
    textColor: surface.textPrimary
  };
}

/**
 * Smart Dark Canvas Adaptation:
 * Transforms any light theme into a high-contrast, glare-free dark canvas theme
 * while preserving the theme's branch palette, personality, and node shapes.
 * Native dark themes (`isDarkCanvas === true`) are returned unchanged.
 */
export function adaptThemeForDarkMode(theme: ThemeConfig): ThemeConfig {
  if (theme.isDarkCanvas) return theme;

  const isWarm = theme.id === 'warm-amber' || theme.id === 'vintage-craft';
  const isForest = theme.id === 'forest-mint';
  const isMorandi = theme.id === 'morandi-mist';
  const isInk = theme.id === 'academic-ink';

  const backgroundColor = isInk
    ? '#101114'
    : isWarm
      ? '#15120f'
      : isForest
        ? '#0c1512'
        : isMorandi
          ? '#131518'
          : '#111318';

  const surface = isInk
    ? {
        mainFill: '#18181b',
        subFill: '#141417',
        floatFill: '#202024',
        sumFill: '#1d1d21',
        mainStroke: '#a1a1aa',
        subStroke: '#52525b',
        textPrimary: '#f4f4f5',
        textSecondary: '#e4e4e7',
        rootFill: '#27272a',
        rootStroke: '#71717a'
      }
    : isWarm
      ? {
          mainFill: '#231d17',
          subFill: '#1b1612',
          floatFill: '#2c2217',
          sumFill: '#271f17',
          mainStroke: '#d97706',
          subStroke: '#5c4a3a',
          textPrimary: '#faf5ef',
          textSecondary: '#e7ddd0'
        }
      : isForest
        ? {
            mainFill: '#13231d',
            subFill: '#0f1c17',
            floatFill: '#162b23',
            sumFill: '#14261f',
            mainStroke: '#34d399',
            subStroke: '#285243',
            textPrimary: '#ecfdf5',
            textSecondary: '#d1fae5'
          }
        : isMorandi
          ? {
              mainFill: '#1e2126',
              subFill: '#181a1f',
              floatFill: '#242830',
              sumFill: '#21242b',
              mainStroke: '#94a3b8',
              subStroke: '#475569',
              textPrimary: '#f1f5f9',
              textSecondary: '#cbd5e1'
            }
          : {
              mainFill: '#1c1f26',
              subFill: '#171a20',
              floatFill: '#172554',
              sumFill: '#1f232c',
              mainStroke: '#60a5fa',
              subStroke: '#334155',
              textPrimary: '#f8fafc',
              textSecondary: '#e2e8f0'
            };

  const palette = isInk
    ? ['#e4e4e7', '#a1a1aa', '#d4d4d8', '#9ca3af', '#f4f4f5', '#71717a']
    : theme.palette.map((c) => (isColorDark(c) ? '#93c5fd' : c));

  return {
    ...theme,
    isDarkCanvas: true,
    backgroundColor,
    palette,
    root: adaptLevelForDark(theme.root, 'root', surface),
    mainBranch: adaptLevelForDark(theme.mainBranch, 'mainBranch', surface),
    subTopic: adaptLevelForDark(theme.subTopic, 'subTopic', surface),
    floatingTopic: adaptLevelForDark(theme.floatingTopic, 'floatingTopic', surface),
    summaryTopic: adaptLevelForDark(theme.summaryTopic, 'summaryTopic', surface),
    boundaryFill: isInk ? 'rgba(244, 244, 245, 0.06)' : 'rgba(96, 165, 250, 0.10)',
    boundaryStroke: isColorDark(theme.boundaryStroke) ? surface.mainStroke : theme.boundaryStroke,
    relationshipStroke: isColorDark(theme.relationshipStroke) ? '#fbbf24' : theme.relationshipStroke
  };
}

export function resolveSheetTheme(
  sheet: Sheet,
  opts?: { adaptDark?: boolean }
): ThemeConfig {
  const base = getThemeById(sheet.themeId);
  const merged = sheet.themeOverrides
    ? {
        ...base,
        ...sheet.themeOverrides
      }
    : base;
  if (opts?.adaptDark && !sheet.backgroundColor) {
    return adaptThemeForDarkMode(merged);
  }
  return merged;
}

export function resolveTopicStyle(
  topic: Topic,
  depth: number,
  branchIndex: number,
  sheet: Sheet,
  opts: { isDetached?: boolean; isSummary?: boolean; adaptDark?: boolean } = {}
): ResolvedNodeStyle {
  const theme = resolveSheetTheme(sheet, { adaptDark: opts.adaptDark });
  const palette = theme.palette.length > 0 ? theme.palette : ['#2563eb'];
  const branchColor =
    sheet.rainbowBranches !== false
      ? palette[Math.abs(branchIndex) % palette.length]
      : palette[0];

  const levelTheme = opts.isDetached
    ? theme.floatingTopic
    : opts.isSummary
      ? theme.summaryTopic
      : depth === 0
        ? theme.root
        : depth === 1
          ? theme.mainBranch
          : theme.subTopic;

  const custom = topic.style || {};

  const fill = custom.fill ?? levelTheme.fill;
  const stroke =
    custom.stroke ??
    (depth === 1 && !opts.isDetached && !opts.isSummary ? branchColor : levelTheme.stroke);

  const effectiveShape = custom.shape ?? sheet.nodeShape ?? levelTheme.shape;
  const isCanvasDark = sheet.backgroundColor
    ? isColorDark(sheet.backgroundColor)
    : Boolean(theme.isDarkCanvas);

  let textColor = custom.textColor;
  if (!textColor) {
    if (effectiveShape === 'underline' || effectiveShape === 'none') {
      if (isCanvasDark) {
        textColor = isColorDark(levelTheme.textColor) ? '#e2e8f0' : levelTheme.textColor;
      } else {
        textColor = isColorDark(levelTheme.textColor) ? levelTheme.textColor : '#0f172a';
      }
    } else if (custom.fill && custom.fill !== 'transparent') {
      textColor = isColorDark(custom.fill) ? '#ffffff' : '#0f172a';
    } else {
      textColor = levelTheme.textColor;
    }
  }

  return {
    shape: effectiveShape,
    fill,
    stroke,
    strokeWidth: custom.strokeWidth ?? levelTheme.strokeWidth,
    strokeDasharray: custom.strokeDasharray,
    textColor,
    fontFamily:
      custom.fontFamily ??
      '-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Microsoft YaHei", sans-serif',
    fontSize: custom.fontSize ?? levelTheme.fontSize,
    fontWeight: custom.fontWeight ?? levelTheme.fontWeight,
    fontStyle: custom.fontStyle ?? 'normal',
    textDecoration: custom.textDecoration ?? 'none',
    textAlign: custom.textAlign ?? 'left',
    lineStyle: custom.lineStyle ?? sheet.lineStyle ?? levelTheme.lineStyle,
    lineColor: custom.lineColor ?? (depth === 0 ? theme.root.fill : branchColor),
    lineWidth: custom.lineWidth ?? levelTheme.lineWidth,
    paddingX: custom.paddingX ?? levelTheme.paddingX,
    paddingY: custom.paddingY ?? levelTheme.paddingY,
    maxWidth: custom.maxWidth,
    branchColor
  };
}
