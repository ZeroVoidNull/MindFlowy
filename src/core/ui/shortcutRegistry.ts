import type { TranslationKey } from '../i18n';

export type ShortcutCategory = 'navigation' | 'editing' | 'view' | 'workspace' | 'ai';

export type ShortcutActionId =
  | 'quickSwitcher'
  | 'commandPalette'
  | 'search'
  | 'newDoc'
  | 'saveDoc'
  | 'closeDoc'
  | 'zenMode'
  | 'pitchMode'
  | 'toggleWorkspace'
  | 'toggleAiPanel'
  | 'viewMindmap'
  | 'viewOutline'
  | 'viewSplit'
  | 'viewGantt'
  | 'viewKanban'
  | 'fitView'
  | 'zoomIn'
  | 'zoomOut'
  | 'zoomReset'
  | 'addChild'
  | 'addSibling'
  | 'addParent'
  | 'addFloating'
  | 'toggleFold'
  | 'settings'
  | 'shortcuts'
  | 'prevDocTab'
  | 'nextDocTab';

export interface ShortcutDefinition {
  id: ShortcutActionId;
  category: ShortcutCategory;
  defaultSpec: string;
  labelKey: TranslationKey;
  scope: 'global' | 'canvas';
}

export interface ShortcutKeyboardEventLike {
  key: string;
  code?: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  getModifierState?: (keyArg: 'AltGraph') => boolean;
}

export interface ParsedShortcutSpec {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export const DEFAULT_SHORTCUT_DEFINITIONS: readonly ShortcutDefinition[] = [
  // Navigation
  {
    id: 'commandPalette',
    category: 'navigation',
    defaultSpec: 'Mod+K',
    labelKey: 'shortcuts.commandPalette',
    scope: 'global'
  },
  {
    id: 'quickSwitcher',
    category: 'navigation',
    defaultSpec: 'Mod+P',
    labelKey: 'shortcuts.quickSwitch',
    scope: 'global'
  },
  {
    id: 'search',
    category: 'navigation',
    defaultSpec: 'Mod+F',
    labelKey: 'shortcuts.search',
    scope: 'canvas'
  },
  {
    id: 'prevDocTab',
    category: 'navigation',
    defaultSpec: 'Mod+Shift+[',
    labelKey: 'shortcuts.prevDocTab',
    scope: 'global'
  },
  {
    id: 'nextDocTab',
    category: 'navigation',
    defaultSpec: 'Mod+Shift+]',
    labelKey: 'shortcuts.nextDocTab',
    scope: 'global'
  },

  // Editing
  {
    id: 'addChild',
    category: 'editing',
    defaultSpec: 'Tab',
    labelKey: 'shortcuts.insertChild',
    scope: 'canvas'
  },
  {
    id: 'addSibling',
    category: 'editing',
    defaultSpec: 'Enter',
    labelKey: 'shortcuts.insertSibling',
    scope: 'canvas'
  },
  {
    id: 'addParent',
    category: 'editing',
    defaultSpec: 'Mod+Enter',
    labelKey: 'shortcuts.insertParent',
    scope: 'canvas'
  },
  {
    id: 'addFloating',
    category: 'editing',
    defaultSpec: 'Mod+Shift+Enter',
    labelKey: 'shortcuts.addFloating',
    scope: 'canvas'
  },
  {
    id: 'toggleFold',
    category: 'editing',
    defaultSpec: '/',
    labelKey: 'shortcuts.fold',
    scope: 'canvas'
  },

  // View
  {
    id: 'zenMode',
    category: 'view',
    defaultSpec: 'Mod+Shift+F',
    labelKey: 'shortcuts.zenMode',
    scope: 'global'
  },
  {
    id: 'pitchMode',
    category: 'view',
    defaultSpec: 'F5',
    labelKey: 'shortcuts.pitchMode',
    scope: 'global'
  },
  {
    id: 'viewMindmap',
    category: 'view',
    defaultSpec: 'Alt+1',
    labelKey: 'shortcuts.viewMindmap',
    scope: 'global'
  },
  {
    id: 'viewSplit',
    category: 'view',
    defaultSpec: 'Alt+2',
    labelKey: 'shortcuts.viewSplit',
    scope: 'global'
  },
  {
    id: 'viewOutline',
    category: 'view',
    defaultSpec: 'Alt+3',
    labelKey: 'shortcuts.viewOutline',
    scope: 'global'
  },
  {
    id: 'viewGantt',
    category: 'view',
    defaultSpec: 'Alt+4',
    labelKey: 'shortcuts.viewGantt',
    scope: 'global'
  },
  {
    id: 'viewKanban',
    category: 'view',
    defaultSpec: 'Alt+5',
    labelKey: 'shortcuts.viewKanban',
    scope: 'global'
  },
  {
    id: 'fitView',
    category: 'view',
    defaultSpec: 'Mod+1',
    labelKey: 'shortcuts.fitView',
    scope: 'canvas'
  },
  {
    id: 'zoomIn',
    category: 'view',
    defaultSpec: 'Mod+=',
    labelKey: 'shortcuts.zoomIn',
    scope: 'canvas'
  },
  {
    id: 'zoomOut',
    category: 'view',
    defaultSpec: 'Mod+-',
    labelKey: 'shortcuts.zoomOut',
    scope: 'canvas'
  },
  {
    id: 'zoomReset',
    category: 'view',
    defaultSpec: 'Mod+0',
    labelKey: 'shortcuts.zoomReset',
    scope: 'canvas'
  },

  // Workspace
  {
    id: 'newDoc',
    category: 'workspace',
    defaultSpec: 'Mod+N',
    labelKey: 'shortcuts.newDoc',
    scope: 'global'
  },
  {
    id: 'saveDoc',
    category: 'workspace',
    defaultSpec: 'Mod+S',
    labelKey: 'shortcuts.saveDoc',
    scope: 'global'
  },
  {
    id: 'closeDoc',
    category: 'workspace',
    defaultSpec: 'Mod+W',
    labelKey: 'shortcuts.closeDoc',
    scope: 'global'
  },
  {
    id: 'toggleWorkspace',
    category: 'workspace',
    defaultSpec: 'Mod+\\',
    labelKey: 'shortcuts.toggleSidebar',
    scope: 'global'
  },
  {
    id: 'settings',
    category: 'workspace',
    defaultSpec: 'Mod+,',
    labelKey: 'shortcuts.settings',
    scope: 'global'
  },
  {
    id: 'shortcuts',
    category: 'workspace',
    defaultSpec: 'Mod+/',
    labelKey: 'shortcuts.openShortcuts',
    scope: 'global'
  },

  // AI
  {
    id: 'toggleAiPanel',
    category: 'ai',
    defaultSpec: 'Mod+J',
    labelKey: 'shortcuts.aiAssistant',
    scope: 'global'
  }
] as const;

const DEFINITION_MAP: Record<ShortcutActionId, ShortcutDefinition> = DEFAULT_SHORTCUT_DEFINITIONS.reduce(
  (acc, def) => {
    acc[def.id] = def;
    return acc;
  },
  {} as Record<ShortcutActionId, ShortcutDefinition>
);

export function getShortcutDefinition(actionId: ShortcutActionId): ShortcutDefinition {
  return DEFINITION_MAP[actionId];
}

export function isShortcutActionId(value: string): value is ShortcutActionId {
  return Object.prototype.hasOwnProperty.call(DEFINITION_MAP, value);
}

const BARE_MODIFIER_KEYS = new Set([
  'Control',
  'Shift',
  'Alt',
  'Meta',
  'AltGraph',
  'OS',
  'Super',
  'Hyper',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Dead',
  'Process',
  'Unidentified'
]);

const CODE_TO_CANONICAL_KEY: Record<string, string> = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlBackslash: '\\',
  Slash: '/',
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  NumpadAdd: '=',
  NumpadSubtract: '-',
  Space: 'Space',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Escape: 'Escape',
  ArrowUp: 'ArrowUp',
  ArrowDown: 'ArrowDown',
  ArrowLeft: 'ArrowLeft',
  ArrowRight: 'ArrowRight',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown'
};

const SHIFTED_PUNCTUATION_BASE: Record<string, string> = {
  '{': '[',
  '}': ']',
  '|': '\\',
  '?': '/',
  '<': ',',
  '>': '.',
  ':': ';',
  '"': "'",
  '~': '`',
  '_': '-',
  '+': '='
};

function resolveOS(osPlatform: string): 'darwin' | 'win32' | 'linux' {
  if (osPlatform === 'darwin' || osPlatform === 'win32' || osPlatform === 'linux') {
    return osPlatform;
  }
  if (typeof navigator !== 'undefined') {
    const uaDataPlatform = (
      navigator as Navigator & { userAgentData?: { platform?: string } }
    ).userAgentData?.platform;
    const probe = `${uaDataPlatform || ''} ${navigator.platform || ''} ${navigator.userAgent || ''}`;
    if (/Mac|iPhone|iPad|iPod|Darwin/i.test(probe)) return 'darwin';
    if (/Linux|X11|CrOS/i.test(probe) && !/Android/i.test(probe)) return 'linux';
  }
  return 'win32';
}

function codeToCanonicalKey(code?: string): string | null {
  if (!code) return null;
  if (CODE_TO_CANONICAL_KEY[code]) return CODE_TO_CANONICAL_KEY[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return code.slice(6);
  if (/^F(?:[1-9]|1[0-2])$/.test(code)) return code;
  return null;
}

function canonicalizeKeyToken(rawKey: string, hasShift = false): string {
  if (rawKey === ' ') return 'Space';
  const trimmed = rawKey.trim();
  if (!trimmed) return '';

  const lower = trimmed.toLowerCase();
  if (lower === 'enter' || lower === 'return' || trimmed === '↩') return 'Enter';
  if (lower === 'tab' || trimmed === '⇥') return 'Tab';
  if (lower === 'escape' || lower === 'esc' || trimmed === '⎋') return 'Escape';
  if (lower === 'space' || lower === 'spacebar') return 'Space';
  if (lower === 'backspace' || trimmed === '⌫') return 'Backspace';
  if (lower === 'delete' || lower === 'del' || trimmed === '⌦') return 'Delete';
  if (lower === 'arrowup' || lower === 'up' || trimmed === '↑') return 'ArrowUp';
  if (lower === 'arrowdown' || lower === 'down' || trimmed === '↓') return 'ArrowDown';
  if (lower === 'arrowleft' || lower === 'left' || trimmed === '←') return 'ArrowLeft';
  if (lower === 'arrowright' || lower === 'right' || trimmed === '→') return 'ArrowRight';
  if (lower === 'home') return 'Home';
  if (lower === 'end') return 'End';
  if (lower === 'pageup') return 'PageUp';
  if (lower === 'pagedown') return 'PageDown';

  if (/^f(?:[1-9]|1[0-2])$/.test(lower)) {
    return lower.toUpperCase();
  }

  if (/^[a-z]$/i.test(trimmed)) {
    return trimmed.toUpperCase();
  }

  if (/^[0-9]$/.test(trimmed)) {
    return trimmed;
  }

  if (hasShift && SHIFTED_PUNCTUATION_BASE[trimmed]) {
    return SHIFTED_PUNCTUATION_BASE[trimmed];
  }

  if (trimmed.length === 1) {
    return trimmed;
  }

  return trimmed;
}

function splitSpecTokens(spec: string): string[] {
  const trimmed = spec.trim();
  if (!trimmed) return [];
  if (trimmed === '+') return ['+'];

  const tokens: string[] = [];
  let buf = '';
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch === '+') {
      if (buf.trim().length > 0) {
        tokens.push(buf.trim());
        buf = '';
      } else if (i === trimmed.length - 1 || tokens.length > 0) {
        buf += ch;
      }
    } else {
      buf += ch;
    }
  }
  if (buf.trim().length > 0) {
    tokens.push(buf.trim());
  }
  return tokens;
}

/**
 * Parses a shortcut spec into canonical components or returns null if invalid.
 */
export function parseShortcutSpec(spec: string): ParsedShortcutSpec | null {
  const tokens = splitSpecTokens(spec);
  if (tokens.length === 0) return null;

  let mod = false;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let rawMainKey = '';

  for (const tok of tokens) {
    const lower = tok.toLowerCase();
    if (lower === 'mod' || lower === 'cmd' || lower === 'command' || lower === 'meta' || tok === '⌘') {
      mod = true;
    } else if (lower === 'ctrl' || lower === 'control' || tok === '⌃') {
      ctrl = true;
    } else if (lower === 'alt' || lower === 'option' || lower === 'opt' || tok === '⌥') {
      alt = true;
    } else if (lower === 'shift' || tok === '⇧') {
      shift = true;
    } else {
      rawMainKey = tok;
    }
  }

  if (!rawMainKey) return null;
  const key = canonicalizeKeyToken(rawMainKey, shift);
  if (!key) return null;

  return { mod, ctrl, alt, shift, key };
}

/**
 * Normalizes a shortcut spec into canonical modifier order: `Mod+Ctrl+Alt+Shift+<Key>`.
 * Returns an empty string if the input does not specify a valid non-modifier key.
 */
export function normalizeShortcutSpec(spec: string): string {
  const parsed = parseShortcutSpec(spec);
  if (!parsed) return '';

  const parts: string[] = [];
  if (parsed.mod) parts.push('Mod');
  if (parsed.ctrl) parts.push('Ctrl');
  if (parsed.alt) parts.push('Alt');
  if (parsed.shift) parts.push('Shift');
  parts.push(parsed.key);
  return parts.join('+');
}

/**
 * Captures a real KeyboardEvent into a portable normalized shortcut spec (e.g. `Mod+Shift+P`).
 * Returns `null` for bare modifier presses or bare `Escape` (cancel recording).
 */
export function keyboardEventToShortcutSpec(
  e: ShortcutKeyboardEventLike,
  osPlatform: string
): string | null {
  if (!e.key || BARE_MODIFIER_KEYS.has(e.key)) {
    return null;
  }

  // Ignore AltGr synthesized Ctrl+Alt on European keyboard layouts
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) {
    return null;
  }

  const os = resolveOS(osPlatform);
  const hasMod = os === 'darwin' ? e.metaKey : e.ctrlKey;
  const hasCtrl = os === 'darwin' ? e.ctrlKey : false;
  const hasAlt = e.altKey;
  const hasShift = e.shiftKey;

  // Bare Escape cancels recording mode
  if (e.key === 'Escape' && !hasMod && !hasCtrl && !hasAlt && !hasShift) {
    return null;
  }

  // On Windows/Linux, ignore Super/Windows key combos
  if (os !== 'darwin' && e.metaKey) {
    return null;
  }

  const codeKey = codeToCanonicalKey(e.code);
  let mainKey: string;

  // Prefer physical key code when Alt is held (macOS Option emits dead/accented chars like ç, √, ¡)
  // or when Shift transforms punctuation (e.g. Shift+[ -> {)
  if (codeKey && (hasAlt || (hasShift && SHIFTED_PUNCTUATION_BASE[e.key]))) {
    mainKey = codeKey;
  } else {
    const keyToken = canonicalizeKeyToken(e.key, hasShift);
    if (keyToken && (/^[A-Z0-9]$/.test(keyToken) || keyToken.length > 1 || /^[\x21-\x7E]$/.test(keyToken))) {
      mainKey = keyToken;
    } else if (codeKey) {
      mainKey = codeKey;
    } else {
      return null;
    }
  }

  const parts: string[] = [];
  if (hasMod) parts.push('Mod');
  if (hasCtrl) parts.push('Ctrl');
  if (hasAlt) parts.push('Alt');
  if (hasShift) parts.push('Shift');
  parts.push(mainKey);

  const normalized = normalizeShortcutSpec(parts.join('+'));
  return normalized || null;
}

/**
 * Returns the effective normalized shortcut spec for an action, honoring any valid user override.
 */
export function getEffectiveShortcutSpec(
  actionId: ShortcutActionId,
  overrides?: Record<string, string>
): string {
  const overrideRaw = overrides?.[actionId];
  if (typeof overrideRaw === 'string' && overrideRaw.trim().length > 0) {
    const normalizedOverride = normalizeShortcutSpec(overrideRaw);
    if (normalizedOverride) return normalizedOverride;
  }
  const def = DEFINITION_MAP[actionId];
  return def ? normalizeShortcutSpec(def.defaultSpec) : '';
}

/**
 * Returns whether a shortcut spec requires a primary/control/alt modifier or function key
 * (used to avoid intercepting plain typing inside text inputs).
 */
export function isSafeInTextInputShortcut(spec: string): boolean {
  const parsed = parseShortcutSpec(spec);
  if (!parsed) return false;
  if (parsed.mod || parsed.ctrl || parsed.alt) return true;
  return /^F(?:[1-9]|1[0-2])$/.test(parsed.key);
}

/**
 * Checks whether a KeyboardEvent matches the resolved shortcut (default or custom override)
 * for `actionId` on `osPlatform`.
 */
export function matchesResolvedShortcut(
  e: ShortcutKeyboardEventLike,
  actionId: ShortcutActionId,
  overrides: Record<string, string> | undefined,
  osPlatform: string
): boolean {
  if (typeof e.getModifierState === 'function' && e.getModifierState('AltGraph')) {
    return false;
  }

  const effectiveSpec = getEffectiveShortcutSpec(actionId, overrides);
  const parsed = parseShortcutSpec(effectiveSpec);
  if (!parsed) return false;

  const os = resolveOS(osPlatform);
  if (os === 'darwin') {
    if (e.metaKey !== parsed.mod) return false;
    if (e.ctrlKey !== parsed.ctrl) return false;
    if (e.altKey !== parsed.alt) return false;
    if (e.shiftKey !== parsed.shift) return false;
  } else {
    if (e.metaKey) return false;
    const expectCtrl = parsed.mod || parsed.ctrl;
    if (e.ctrlKey !== expectCtrl) return false;
    if (e.altKey !== parsed.alt) return false;
    if (e.shiftKey !== parsed.shift) return false;
  }

  const eventKeyCanonical = canonicalizeKeyToken(e.key, e.shiftKey);
  if (eventKeyCanonical === parsed.key) {
    return true;
  }

  const codeCanonical = codeToCanonicalKey(e.code);
  if (codeCanonical && codeCanonical === parsed.key) {
    return true;
  }

  // Ergonomic plus/minus parity for zoom shortcuts (unshifted '+' key or numpad)
  if (parsed.key === '=' && (e.key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd')) {
    return true;
  }
  if (parsed.key === '-' && (e.code === 'Minus' || e.code === 'NumpadSubtract')) {
    return true;
  }

  return false;
}

/**
 * Detects any shortcut collisions where two or more registered actions resolve
 * to the exact same normalized shortcut combo.
 */
export function findShortcutConflicts(
  overrides?: Record<string, string>
): Map<string, ShortcutActionId[]> {
  const bySpec = new Map<string, ShortcutActionId[]>();
  for (const def of DEFAULT_SHORTCUT_DEFINITIONS) {
    const spec = getEffectiveShortcutSpec(def.id, overrides);
    if (!spec) continue;
    const existing = bySpec.get(spec);
    if (existing) {
      existing.push(def.id);
    } else {
      bySpec.set(spec, [def.id]);
    }
  }

  const conflicts = new Map<string, ShortcutActionId[]>();
  for (const [spec, actionIds] of bySpec.entries()) {
    if (actionIds.length > 1) {
      conflicts.set(spec, actionIds);
    }
  }
  return conflicts;
}
