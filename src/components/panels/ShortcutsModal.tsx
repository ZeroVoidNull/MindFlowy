import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Keyboard, RotateCcw, Search, X } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../core/i18n';
import {
  DEFAULT_SHORTCUT_DEFINITIONS,
  findShortcutConflicts,
  getEffectiveShortcutSpec,
  keyboardEventToShortcutSpec,
  type ShortcutActionId,
  type ShortcutCategory
} from '../../core/ui/shortcutRegistry';
import { formatShortcutLabel } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { ModalHeader, ModalShell } from '../common/ModalShell';
import { useModalWindowContext } from '../common/ModalWindowContext';
import { ShortcutKeys } from '../common/ShortcutKeys';

type FilterCategory = 'all' | ShortcutCategory | 'gestures';

const CATEGORY_ORDER: ShortcutCategory[] = [
  'navigation',
  'editing',
  'view',
  'workspace',
  'ai'
];

const CATEGORY_LABEL_KEYS: Record<ShortcutCategory, TranslationKey> = {
  navigation: 'shortcuts.catNavigation',
  editing: 'shortcuts.catEditing',
  view: 'shortcuts.catView',
  workspace: 'shortcuts.catWorkspace',
  ai: 'shortcuts.catAi'
};

const REFERENCE_SHORTCUT_DEFS: Array<[TranslationKey, TranslationKey | null, string | null]> = [
  ['shortcuts.cycleView', null, 'Mod+Shift+O'],
  ['shortcuts.drillDown', null, 'Mod+Shift+D'],
  ['shortcuts.filterBar', null, 'Mod+Shift+L'],
  ['shortcuts.formatPainter', null, 'Mod+Alt+C / Mod+Alt+V'],
  ['shortcuts.toggleHome', null, 'Mod+Shift+H'],
  ['shortcuts.aiGenerate', null, 'Mod+Shift+G'],
  ['shortcuts.insertSiblingBefore', null, 'Shift+Enter'],
  ['shortcuts.editNode', 'shortcuts.editNodeKeys', null],
  ['shortcuts.newline', 'shortcuts.newlineKeys', null],
  ['shortcuts.reorder', null, 'Alt+↑ / Alt+↓'],
  ['shortcuts.delete', null, 'DeleteKey'],
  ['shortcuts.foldToLevel', null, 'Mod+Alt+1–5'],
  ['shortcuts.navigate', null, '↑ ↓ ← →'],
  ['shortcuts.boundary', null, 'Mod+B'],
  ['shortcuts.summary', null, 'Mod+]'],
  ['shortcuts.relationship', null, 'Mod+L'],
  ['shortcuts.selectAll', null, 'Mod+A'],
  ['shortcuts.undoRedo', null, 'Mod+Z / Mod+Redo'],
  ['shortcuts.marquee', 'shortcuts.marqueeKeys', null],
  ['shortcuts.panCanvas', 'shortcuts.panCanvasKeys', null],
  ['shortcuts.contextMenu', 'shortcuts.contextMenuKeys', null],
  ['shortcuts.zoom', 'shortcuts.zoomKeys', null],
  ['shortcuts.horizScroll', 'shortcuts.horizScrollKeys', null],
  ['shortcuts.touchPinchZoom', 'shortcuts.touchPinchZoomKeys', null],
  ['shortcuts.touchPanCanvas', 'shortcuts.touchPanCanvasKeys', null],
  ['shortcuts.touchLongPress', 'shortcuts.touchLongPressKeys', null]
];

export const ShortcutsModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const modalStack = useUIStore((s) => s.modalStack);
  const closeModal = useUIStore((s) => s.closeModal);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const platformKind = useUIStore((s) => s.platformKind);
  const wheelMode = useUIStore((s) => s.wheelMode);
  const canvasLeftDragMode = useUIStore((s) => s.canvasLeftDragMode);
  const canvasMiddleDragMode = useUIStore((s) => s.canvasMiddleDragMode);
  const canvasRightClickMode = useUIStore((s) => s.canvasRightClickMode);
  const customShortcuts = useUIStore((s) => s.customShortcuts);
  const setCustomShortcut = useUIStore((s) => s.setCustomShortcut);
  const resetCustomShortcut = useUIStore((s) => s.resetCustomShortcut);
  const resetAllCustomShortcuts = useUIStore((s) => s.resetAllCustomShortcuts);
  const showToast = useUIStore((s) => s.showToast);

  const [recordingActionId, setRecordingActionId] = useState<ShortcutActionId | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('all');

  const { isStandaloneWindow } = useModalWindowContext();

  // Exit recording state if modal closes
  useEffect(() => {
    if (activeModal !== 'shortcuts') {
      setRecordingActionId(null);
    }
  }, [activeModal]);

  // Capture-phase keydown listener while recording a custom shortcut
  useEffect(() => {
    if (!recordingActionId || activeModal !== 'shortcuts') return;

    const onCaptureKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (e.key === 'Escape' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        setRecordingActionId(null);
        return;
      }

      if (
        (e.key === 'Backspace' || e.key === 'Delete') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey
      ) {
        resetCustomShortcut(recordingActionId);
        setRecordingActionId(null);
        return;
      }

      const spec = keyboardEventToShortcutSpec(e, osPlatform);
      if (!spec) return;
      setCustomShortcut(recordingActionId, spec);
      setRecordingActionId(null);
    };

    window.addEventListener('keydown', onCaptureKeyDown, true);
    return () => window.removeEventListener('keydown', onCaptureKeyDown, true);
  }, [activeModal, osPlatform, recordingActionId, resetCustomShortcut, setCustomShortcut]);

  const conflicts = useMemo(
    () => findShortcutConflicts(customShortcuts),
    [customShortcuts]
  );

  const customizedCount = Object.keys(customShortcuts).length;

  const resolveDynamicReferenceKeys = (
    labelKey: TranslationKey,
    keysKey: TranslationKey | null,
    rawKeys: string | null
  ): string => {
    if (labelKey === 'shortcuts.marquee') {
      if (canvasLeftDragMode === 'marquee') return t('shortcuts.marqueeKeys');
      if (canvasLeftDragMode === 'pan-longpress') return t('shortcuts.marqueeKeysLongPress');
      return t('shortcuts.marqueeKeysShift');
    }
    if (labelKey === 'shortcuts.panCanvas') {
      const parts = [
        canvasLeftDragMode !== 'marquee' ? t('shortcuts.panCanvasKeysLeft') : null,
        canvasMiddleDragMode === 'pan' ? t('shortcuts.panCanvasKeys') : null,
        canvasRightClickMode === 'pan-or-menu' ? t('shortcuts.panCanvasKeysRight') : null
      ].filter(Boolean);
      return parts.length > 0 ? parts.join(' / ') : '—';
    }
    if (labelKey === 'shortcuts.contextMenu') {
      if (canvasRightClickMode === 'pan-or-menu') return t('shortcuts.contextMenuKeysPanOrMenu');
      if (canvasRightClickMode === 'native') return t('shortcuts.contextMenuKeysNative');
      return t('shortcuts.contextMenuKeys');
    }
    if (labelKey === 'shortcuts.zoom') {
      return wheelMode === 'zoom' ? t('shortcuts.zoomKeys') : t('shortcuts.zoomKeysModOnly');
    }
    return keysKey ? t(keysKey) : rawKeys || '';
  };

  const queryLower = searchQuery.trim().toLowerCase();

  const groupedEditable = useMemo(() => {
    const groups: Array<{
      category: ShortcutCategory;
      title: string;
      items: typeof DEFAULT_SHORTCUT_DEFINITIONS[number][];
    }> = [];

    for (const cat of CATEGORY_ORDER) {
      if (activeCategory !== 'all' && activeCategory !== cat) continue;
      const catTitle = t(CATEGORY_LABEL_KEYS[cat]);
      const items = DEFAULT_SHORTCUT_DEFINITIONS.filter((def) => {
        if (def.category !== cat) return false;
        if (!queryLower) return true;
        const label = t(def.labelKey).toLowerCase();
        const effectiveSpec = getEffectiveShortcutSpec(def.id, customShortcuts);
        const formatted = formatShortcutLabel(effectiveSpec, osPlatform).toLowerCase();
        return (
          label.includes(queryLower) ||
          catTitle.toLowerCase().includes(queryLower) ||
          effectiveSpec.toLowerCase().includes(queryLower) ||
          formatted.includes(queryLower)
        );
      });
      if (items.length > 0) {
        groups.push({ category: cat, title: catTitle, items });
      }
    }
    return groups;
  }, [activeCategory, customShortcuts, osPlatform, queryLower, t]);

  const filteredReference = useMemo(() => {
    if (activeCategory !== 'all' && activeCategory !== 'gestures') return [];
    const catTitle = t('shortcuts.catGestures').toLowerCase();
    return REFERENCE_SHORTCUT_DEFS.filter(([labelKey, keysKey, rawKeys]) => {
      if (!queryLower) return true;
      const label = t(labelKey).toLowerCase();
      const keysText = resolveDynamicReferenceKeys(labelKey, keysKey, rawKeys);
      const formatted = formatShortcutLabel(keysText, osPlatform).toLowerCase();
      return (
        label.includes(queryLower) ||
        catTitle.includes(queryLower) ||
        keysText.toLowerCase().includes(queryLower) ||
        formatted.includes(queryLower)
      );
    });
  }, [
    activeCategory,
    canvasLeftDragMode,
    canvasMiddleDragMode,
    canvasRightClickMode,
    osPlatform,
    queryLower,
    t,
    wheelMode
  ]);

  if (activeModal !== 'shortcuts') return null;

  const cameFromSettings = !isStandaloneWindow && modalStack[modalStack.length - 1] === 'settings';
  const totalMatches =
    groupedEditable.reduce((acc, g) => acc + g.items.length, 0) + filteredReference.length;

  return (
    <ModalShell
      modalId="shortcuts"
      ariaLabel={t('shortcuts.title')}
      onClose={() => {
        setRecordingActionId(null);
        closeModal();
      }}
      resizable
      minSize={{ width: 540, height: 460 }}
      maxWidthClass="max-w-3xl"
      heightClass="max-h-[85vh]"
    >
      <ModalHeader
        icon={<Keyboard size={16} />}
        title={t('shortcuts.title')}
        onClose={() => {
          setRecordingActionId(null);
          closeModal();
        }}
        leading={
          cameFromSettings ? (
            <button
              onClick={() => {
                setRecordingActionId(null);
                closeModal();
              }}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1 shrink-0"
            >
              <ArrowLeft size={13} />
              <span>{t('common.backToSettings')}</span>
            </button>
          ) : undefined
        }
      />

      {/* Search, Category Filter & Status Bar */}
      <div
        className="px-4 pt-3 pb-2.5 border-b flex flex-col gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search
              size={14}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--wb-text-muted)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('shortcuts.searchPlaceholder')}
              className="w-full h-8 pl-8 pr-7 rounded-ctl text-[12.5px] outline-none border transition-colors"
              style={{
                background: 'var(--wb-well)',
                borderColor: 'var(--wb-border)',
                color: 'var(--wb-text)'
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded hover:opacity-80"
                style={{ color: 'var(--wb-text-muted)' }}
                aria-label={t('common.close')}
              >
                <X size={13} />
              </button>
            )}
          </div>
          {conflicts.size > 0 && (
            <span
              className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-ctl text-[12px] font-medium shrink-0 border"
              style={{
                background: 'rgba(239, 68, 68, 0.12)',
                borderColor: 'rgba(239, 68, 68, 0.35)',
                color: '#ef4444'
              }}
            >
              <AlertTriangle size={13} />
              <span>{t('shortcuts.conflictWarning', { count: conflicts.size })}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(
            [
              ['all', 'shortcuts.catAll'],
              ['navigation', 'shortcuts.catNavigation'],
              ['editing', 'shortcuts.catEditing'],
              ['view', 'shortcuts.catView'],
              ['workspace', 'shortcuts.catWorkspace'],
              ['ai', 'shortcuts.catAi'],
              ['gestures', 'shortcuts.catGestures']
            ] as Array<[FilterCategory, TranslationKey]>
          ).map(([catId, labelKey]) => {
            const selected = activeCategory === catId;
            return (
              <button
                key={catId}
                type="button"
                onClick={() => setActiveCategory(catId)}
                className="px-2.5 py-1 rounded-full text-[11.5px] font-medium transition-colors border"
                style={{
                  background: selected ? 'var(--wb-accent)' : 'var(--wb-well)',
                  borderColor: selected ? 'var(--wb-accent)' : 'var(--wb-border)',
                  color: selected ? '#ffffff' : 'var(--wb-text-secondary)'
                }}
              >
                {t(labelKey)}
              </button>
            );
          })}
        </div>

        <div
          className="text-[11.5px] leading-snug"
          style={{ color: recordingActionId ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
        >
          {recordingActionId ? t('shortcuts.recordingHelp') : t('shortcuts.clickToEdit')}
        </div>
      </div>

      {/* Shortcuts List */}
      <div className="p-4 overflow-y-auto flex-1 space-y-4">
        {totalMatches === 0 && (
          <div
            className="py-10 text-center text-[13px]"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('shortcuts.noResults')}
          </div>
        )}

        {groupedEditable.map((group) => (
          <section key={group.category} className="space-y-2">
            <h3
              className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {group.title}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {group.items.map((def) => {
                const isRecording = recordingActionId === def.id;
                const isCustomized = Boolean(customShortcuts[def.id]);
                const effectiveSpec =
                  !isCustomized && def.id === 'closeDoc' && platformKind !== 'electron'
                    ? 'Mod+Shift+W'
                    : getEffectiveShortcutSpec(def.id, customShortcuts);
                const conflictIds = conflicts.get(
                  getEffectiveShortcutSpec(def.id, customShortcuts)
                );
                const otherConflicts = conflictIds
                  ? conflictIds.filter((id) => id !== def.id)
                  : [];
                const hasConflict = otherConflicts.length > 0;
                const conflictTitle = hasConflict
                  ? t('shortcuts.conflictWith', {
                      actions: otherConflicts
                        .map((id) => {
                          const found = DEFAULT_SHORTCUT_DEFINITIONS.find((d) => d.id === id);
                          return found ? t(found.labelKey) : id;
                        })
                        .join(', ')
                    })
                  : undefined;

                return (
                  <div
                    key={def.id}
                    className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2 text-[12.5px] transition-colors"
                    style={{
                      borderColor: isRecording
                        ? 'var(--wb-accent)'
                        : hasConflict
                          ? 'rgba(239, 68, 68, 0.55)'
                          : 'var(--wb-border)',
                      background: isRecording
                        ? 'rgba(0, 122, 255, 0.08)'
                        : 'var(--wb-well)'
                    }}
                  >
                    <div className="min-w-0 flex items-center gap-1.5">
                      <span className="truncate leading-snug">{t(def.labelKey)}</span>
                      {hasConflict && (
                        <span
                          title={conflictTitle}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10.5px] font-medium shrink-0"
                          style={{
                            background: 'rgba(239, 68, 68, 0.14)',
                            color: '#ef4444'
                          }}
                        >
                          <AlertTriangle size={11} />
                          <span>{t('shortcuts.conflictBadge')}</span>
                        </span>
                      )}
                      {isCustomized && !hasConflict && (
                        <span
                          className="px-1.5 py-0.5 rounded text-[10px] font-medium shrink-0"
                          style={{
                            background: 'rgba(0, 122, 255, 0.12)',
                            color: 'var(--wb-accent)'
                          }}
                        >
                          {t('shortcuts.customizedBadge')}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isCustomized && !isRecording && (
                        <button
                          type="button"
                          onClick={() => resetCustomShortcut(def.id)}
                          title={t('shortcuts.resetOne')}
                          aria-label={`${t('shortcuts.resetOne')}: ${t(def.labelKey)}`}
                          className="wb-btn p-1 rounded transition-colors"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          <RotateCcw size={12} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setRecordingActionId(isRecording ? null : def.id)
                        }
                        title={
                          isRecording
                            ? t('shortcuts.recordingHelp')
                            : t('shortcuts.clickToEdit')
                        }
                        className="px-1.5 py-0.5 rounded-ctl border transition-colors cursor-pointer"
                        style={{
                          borderColor: isRecording
                            ? 'var(--wb-accent)'
                            : 'transparent',
                          background: isRecording
                            ? 'var(--wb-surface)'
                            : 'transparent'
                        }}
                      >
                        {isRecording ? (
                          <span
                            className="text-[11.5px] font-medium px-1"
                            style={{ color: 'var(--wb-accent)' }}
                          >
                            {t('shortcuts.recordingHint')}
                          </span>
                        ) : (
                          <ShortcutKeys
                            spec={effectiveSpec}
                            osPlatform={osPlatform}
                          />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {filteredReference.length > 0 && (
          <section className="space-y-2">
            <h3
              className="text-[11px] font-semibold uppercase tracking-wider px-0.5"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {t('shortcuts.catGestures')}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {filteredReference.map(([labelKey, keysKey, rawKeys]) => {
                const label = t(labelKey);
                const keysText = resolveDynamicReferenceKeys(labelKey, keysKey, rawKeys);
                return (
                  <div
                    key={labelKey}
                    className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2.5 text-[12.5px]"
                    style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                  >
                    <span className="min-w-0 leading-snug">{label}</span>
                    <ShortcutKeys
                      spec={keysText}
                      osPlatform={osPlatform}
                      className="shrink-0 max-w-[58%]"
                    />
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* Footer with Reset All Defaults */}
      <div
        className="px-4 py-2.5 border-t flex items-center justify-between gap-3 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <span className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
          {recordingActionId ? t('shortcuts.recordingHelp') : t('shortcuts.clickToEdit')}
        </span>
        <button
          type="button"
          disabled={customizedCount === 0}
          onClick={() => {
            setRecordingActionId(null);
            resetAllCustomShortcuts();
            showToast(t('shortcuts.resetAllDone'));
          }}
          className="wb-secondary-btn h-7 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <RotateCcw size={12.5} />
          <span>{t('shortcuts.resetAll')}</span>
        </button>
      </div>
    </ModalShell>
  );
};
