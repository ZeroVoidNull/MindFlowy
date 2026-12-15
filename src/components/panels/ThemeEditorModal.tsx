import React, { useEffect, useState } from 'react';
import { Palette, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { makeId } from '../../core/model/factory';
import type { NodeShape, ThemeConfig } from '../../core/model/types';
import {
  deleteUserTheme,
  getThemeById,
  getUserThemes,
  saveUserTheme
} from '../../core/themes/presets';
import { isColorDark } from '../../core/themes/styleResolver';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

const SHAPE_OPTIONS: NodeShape[] = ['rounded-rect', 'capsule', 'rect', 'underline'];

export const ThemeEditorModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const setSheetConfig = useWorkbookStore((s) => s.setSheetConfig);

  const sheet = getActiveSheetFromWorkbook(workbook);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [bgColor, setBgColor] = useState('#f8fafc');
  const [rootFill, setRootFill] = useState('#2563eb');
  const [rootText, setRootText] = useState('#ffffff');
  const [branchFill, setBranchFill] = useState('#ffffff');
  const [branchText, setBranchText] = useState('#0f172a');
  const [branchShape, setBranchShape] = useState<NodeShape>('rounded-rect');
  const [palette, setPalette] = useState<string[]>([
    '#2563eb',
    '#10b981',
    '#f59e0b',
    '#ec4899',
    '#8b5cf6',
    '#0ea5e9'
  ]);
  const [editingThemeId, setEditingThemeId] = useState<string | null>(null);
  const [savedList, setSavedList] = useState<ThemeConfig[]>([]);

  useEffect(() => {
    if (activeModal === 'themeEditor') {
      const base = getThemeById(sheet.themeId);
      setEditingThemeId(null);
      setName(`${base.name} Custom`);
      setDescription(base.description);
      setBgColor(base.backgroundColor);
      setRootFill(base.root.fill);
      setRootText(base.root.textColor);
      setBranchFill(base.mainBranch.fill);
      setBranchText(base.mainBranch.textColor);
      setBranchShape(base.mainBranch.shape);
      setPalette([...base.palette.slice(0, 6)]);
      setSavedList(getUserThemes());
    }
  }, [activeModal, sheet.themeId]);

  if (activeModal !== 'themeEditor') return null;

  const loadForEdit = (th: ThemeConfig) => {
    setEditingThemeId(th.id);
    setName(th.name);
    setDescription(th.description);
    setBgColor(th.backgroundColor);
    setRootFill(th.root.fill);
    setRootText(th.root.textColor);
    setBranchFill(th.mainBranch.fill);
    setBranchText(th.mainBranch.textColor);
    setBranchShape(th.mainBranch.shape);
    setPalette([...th.palette.slice(0, 6)]);
  };

  const handleSaveAndApply = () => {
    const cleanName = name.trim() || t('themeEditor.untitledTheme');
    const base = getThemeById(sheet.themeId);
    const isDark = isColorDark(bgColor);
    const id = editingThemeId || `user-${makeId('th')}`;

    const customTheme: ThemeConfig = {
      ...structuredClone(base),
      id,
      name: cleanName,
      description: description.trim() || t('themeEditor.customDesc'),
      isDarkCanvas: isDark,
      backgroundColor: bgColor,
      palette: palette.length > 0 ? [...palette] : base.palette,
      root: {
        ...base.root,
        fill: rootFill,
        stroke: rootFill,
        textColor: rootText
      },
      mainBranch: {
        ...base.mainBranch,
        shape: branchShape,
        fill: branchFill,
        stroke: palette[0] || rootFill,
        textColor: branchText
      },
      subTopic: {
        ...base.subTopic,
        fill: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.85)',
        textColor: branchText,
        stroke: isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,23,42,0.16)'
      }
    };

    saveUserTheme(customTheme);
    const updatedThemes = getUserThemes();
    void useRemoteServerStore.getState().persistThemesAsset(updatedThemes);
    setSheetConfig({ themeId: customTheme.id, backgroundColor: undefined });
    setSavedList(updatedThemes);
    showToast(t('toasts.customThemeSaved', { name: cleanName }));
    closeModal();
  };

  return (
    <ModalShell
      modalId="themeEditor"
      ariaLabel={t('themeEditor.title')}
      onClose={closeModal}
      draggable
      resizable
      minSize={{ width: 540, height: 480 }}
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<Palette size={16} />}
        title={t('themeEditor.title')}
        subtitle={t('themeEditor.subtitle')}
        onClose={closeModal}
      />

      <div className="p-5 overflow-y-auto flex-1 space-y-4">
        {/* Live Mini Preview */}
        <div
          className="rounded-card border p-5 flex items-center justify-center gap-6 transition-colors"
          style={{ background: bgColor, borderColor: 'var(--wb-border)' }}
        >
          <div
            className="px-4 py-2 rounded-xl text-[14px] font-bold shadow-sm"
            style={{ background: rootFill, color: rootText }}
          >
            {name || t('defaults.centralTopic')}
          </div>
          <div className="space-y-2">
            {palette.slice(0, 3).map((col, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <span className="w-6 h-0.5 rounded-full" style={{ background: col }} />
                <div
                  className="px-3 py-1 text-[12px] font-semibold border"
                  style={{
                    background: branchFill,
                    color: branchText,
                    borderColor: col,
                    borderRadius:
                      branchShape === 'capsule'
                        ? '9999px'
                        : branchShape === 'rect'
                          ? '2px'
                          : '8px'
                  }}
                >
                  {t('defaults.subTopic')} {idx + 1}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Name & Description */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[12px] font-semibold block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('themeEditor.nameLabel')}
            </label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="wb-input w-full h-9 px-3 text-[13px]"
            />
          </div>
          <div>
            <label className="text-[12px] font-semibold block mb-1" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('themeEditor.descLabel')}
            </label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="wb-input w-full h-9 px-3 text-[13px]"
            />
          </div>
        </div>

        {/* Colors */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-[12px]">
          {(
            [
              { label: t('themeEditor.canvasBg'), val: bgColor, set: setBgColor },
              { label: t('themeEditor.rootFill'), val: rootFill, set: setRootFill },
              { label: t('themeEditor.rootText'), val: rootText, set: setRootText },
              { label: t('themeEditor.branchFill'), val: branchFill, set: setBranchFill },
              { label: t('themeEditor.branchText'), val: branchText, set: setBranchText }
            ] as const
          ).map((c) => (
            <label
              key={c.label}
              className="p-2 rounded-ctl border flex flex-col gap-1.5 cursor-pointer"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <span className="truncate font-medium" style={{ color: 'var(--wb-text-secondary)' }}>
                {c.label}
              </span>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={c.val}
                  onChange={(e) => c.set(e.target.value)}
                  className="w-6 h-6 rounded border-0 bg-transparent cursor-pointer"
                />
                <span className="font-mono text-[11px] uppercase">{c.val}</span>
              </div>
            </label>
          ))}
        </div>

        {/* Branch Shape */}
        <div>
          <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('themeEditor.branchShape')}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {SHAPE_OPTIONS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setBranchShape(sp)}
                className="wb-btn h-8 rounded-ctl border text-[12px] font-medium cursor-pointer"
                style={{
                  borderColor: branchShape === sp ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: branchShape === sp ? 'var(--wb-accent-soft)' : 'transparent',
                  color: branchShape === sp ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                }}
              >
                {sp}
              </button>
            ))}
          </div>
        </div>

        {/* Rainbow Palette */}
        <div>
          <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('themeEditor.paletteLabel')}
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            {palette.map((col, idx) => (
              <label
                key={idx}
                className="flex items-center gap-1.5 px-2 py-1 rounded-ctl border cursor-pointer"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
              >
                <input
                  type="color"
                  value={col}
                  onChange={(e) => {
                    const next = [...palette];
                    next[idx] = e.target.value;
                    setPalette(next);
                  }}
                  className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                />
                <span className="font-mono text-[11px]">{idx + 1}</span>
              </label>
            ))}
          </div>
        </div>

        {/* Existing User Themes */}
        {savedList.length > 0 && (
          <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="text-[12px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('themeEditor.savedThemes', { count: savedList.length })}
            </div>
            <div className="space-y-1.5">
              {savedList.map((th) => (
                <div
                  key={th.id}
                  className="px-3 py-2 rounded-ctl border flex items-center justify-between gap-2 text-[12.5px]"
                  style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                >
                  <button
                    type="button"
                    onClick={() => loadForEdit(th)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <span
                      className="w-4 h-4 rounded-full border shrink-0"
                      style={{ background: th.root.fill, borderColor: 'var(--wb-border)' }}
                    />
                    <span className="font-medium truncate">{th.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      deleteUserTheme(th.id);
                      const remaining = getUserThemes();
                      void useRemoteServerStore.getState().persistThemesAsset(remaining);
                      setSavedList(remaining);
                      showToast(t('toasts.customThemeDeleted'));
                    }}
                    className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
                    style={{ color: 'var(--wb-danger)' }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <ModalFooter>
        <button
          type="button"
          onClick={closeModal}
          className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px]"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={handleSaveAndApply}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
        >
          <Plus size={14} />
          <span>{t('themeEditor.saveApply')}</span>
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
