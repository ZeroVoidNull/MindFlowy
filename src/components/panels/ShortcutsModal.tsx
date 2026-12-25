import React from 'react';
import { ArrowLeft, Keyboard } from 'lucide-react';
import { useI18n, type TranslationKey } from '../../core/i18n';
import { useUIStore } from '../../store/useUIStore';
import { ModalHeader, ModalShell } from '../common/ModalShell';
import { useModalWindowContext } from '../common/ModalWindowContext';
import { ShortcutKeys } from '../common/ShortcutKeys';

const SHORTCUT_DEFS: Array<[TranslationKey, TranslationKey | null, string | null]> = [
  ['shortcuts.commandPalette', null, 'Mod+K'],
  ['shortcuts.quickSwitch', null, 'Mod+P'],
  ['shortcuts.pitchMode', null, 'F5'],
  ['shortcuts.zenMode', null, 'Mod+Shift+F'],
  ['shortcuts.cycleView', null, 'Mod+Shift+O'],
  ['shortcuts.drillDown', null, 'Mod+Shift+D'],
  ['shortcuts.filterBar', null, 'Mod+Shift+L'],
  ['shortcuts.formatPainter', null, 'Mod+Alt+C / Mod+Alt+V'],
  ['shortcuts.toggleSidebar', null, 'Mod+\\'],
  ['shortcuts.toggleHome', null, 'Mod+Shift+H'],
  ['shortcuts.aiAssistant', null, 'Mod+J'],
  ['shortcuts.aiGenerate', null, 'Mod+Shift+G'],
  ['shortcuts.insertChild', null, 'Tab'],
  ['shortcuts.insertSibling', null, 'Enter'],
  ['shortcuts.insertSiblingBefore', null, 'Shift+Enter'],
  ['shortcuts.insertParent', null, 'Mod+Enter'],
  ['shortcuts.editNode', 'shortcuts.editNodeKeys', null],
  ['shortcuts.newline', 'shortcuts.newlineKeys', null],
  ['shortcuts.reorder', null, 'Alt+↑ / Alt+↓'],
  ['shortcuts.delete', null, 'DeleteKey'],
  ['shortcuts.fold', null, '/'],
  ['shortcuts.foldToLevel', null, 'Mod+Alt+1–5'],
  ['shortcuts.navigate', null, '↑ ↓ ← →'],
  ['shortcuts.boundary', null, 'Mod+B'],
  ['shortcuts.summary', null, 'Mod+]'],
  ['shortcuts.relationship', null, 'Mod+L'],
  ['shortcuts.marquee', 'shortcuts.marqueeKeys', null],
  ['shortcuts.panCanvas', 'shortcuts.panCanvasKeys', null],
  ['shortcuts.selectAll', null, 'Mod+A'],
  ['shortcuts.contextMenu', 'shortcuts.contextMenuKeys', null],
  ['shortcuts.undoRedo', null, 'Mod+Z / Mod+Redo'],
  ['shortcuts.search', null, 'Mod+F'],
  ['shortcuts.fitReset', null, 'Mod+1 / Mod+0'],
  ['shortcuts.zoom', 'shortcuts.zoomKeys', null],
  ['shortcuts.horizScroll', 'shortcuts.horizScrollKeys', null],
  ['shortcuts.saveOpen', null, 'Mod+S / Mod+O'],
  ['shortcuts.switchDocTab', null, 'Mod+Shift+[ / Mod+Shift+]'],
  ['shortcuts.closeDoc', null, 'Mod+W'],
  ['shortcuts.settings', null, 'Mod+,']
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

  const { isStandaloneWindow } = useModalWindowContext();

  if (activeModal !== 'shortcuts') return null;

  const cameFromSettings = !isStandaloneWindow && modalStack[modalStack.length - 1] === 'settings';

  const resolveDynamicKeys = (labelKey: TranslationKey, keysKey: TranslationKey | null, rawKeys: string | null): string => {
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
    if (labelKey === 'shortcuts.closeDoc') {
      return platformKind === 'electron' ? 'Mod+W' : 'Mod+Shift+W';
    }
    return keysKey ? t(keysKey) : rawKeys || '';
  };

  return (
    <ModalShell
      modalId="shortcuts"
      ariaLabel={t('shortcuts.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 520, height: 420 }}
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[82vh]"
    >
      <ModalHeader
        icon={<Keyboard size={16} />}
        title={t('shortcuts.title')}
        onClose={closeModal}
        leading={
          cameFromSettings ? (
            <button
              onClick={closeModal}
              className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1 shrink-0"
            >
              <ArrowLeft size={13} />
              <span>{t('common.backToSettings')}</span>
            </button>
          ) : undefined
        }
      />

      <div className="p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
        {SHORTCUT_DEFS.map(([labelKey, keysKey, rawKeys]) => {
          const label = t(labelKey);
          const keysText = resolveDynamicKeys(labelKey, keysKey, rawKeys);
          return (
            <div
              key={labelKey}
              className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2.5 text-[12.5px]"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <span className="min-w-0 leading-snug">{label}</span>
              <ShortcutKeys spec={keysText} osPlatform={osPlatform} className="shrink-0 max-w-[58%]" />
            </div>
          );
        })}
      </div>
    </ModalShell>
  );
};
