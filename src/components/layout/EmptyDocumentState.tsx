import React from 'react';
import {
  Clock,
  FilePlus2,
  FileText,
  FolderOpen,
  LayoutGrid,
  LayoutTemplate,
  Sparkles
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { createEmptyWorkbook } from '../../core/model/factory';
import { formatShortcutLabel } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { BrandLogo } from '../common/BrandLogo';

export const EmptyDocumentState: React.FC = () => {
  const { t } = useI18n();
  const workbench = useUIStore((s) => s.workbench);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const openModal = useUIStore((s) => s.openModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);

  const loadWorkbook = useWorkbookStore((s) => s.loadWorkbook);
  const openWorkbookFromPicker = useWorkbookStore((s) => s.openWorkbookFromPicker);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);

  const recentFiles = useWorkspaceStore((s) => s.recentFiles);

  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);

  const handleNewBlank = () => {
    loadWorkbook(
      createEmptyWorkbook(t('defaults.centralTopic')),
      t('defaults.untitledMap')
    );
    closeAllModals();
  };

  const handleOpenLocal = async () => {
    const ok = await openWorkbookFromPicker();
    if (ok) closeAllModals();
  };

  return (
    <div
      className="absolute inset-0 pt-[52px] flex items-center justify-center p-6 mf-view-enter select-none"
      style={{ background: 'var(--wb-bg)' }}
    >
      <div className="w-full max-w-lg text-center space-y-6">
        <div className="flex flex-col items-center gap-3">
          <BrandLogo size={48} variant={workbench} framed />
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold tracking-tight" style={{ color: 'var(--wb-text)' }}>
              {t('emptyDoc.title')}
            </h2>
            <p className="text-[13px]" style={{ color: 'var(--wb-text-muted)' }}>
              {t('emptyDoc.subtitle')}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleNewBlank}
            className="wb-primary-btn h-11 px-4 rounded-card text-[13px] font-medium flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FilePlus2 size={16} className="shrink-0" />
              <span className="truncate">{t('titlebar.menuNewBlank')}</span>
            </span>
            <span className="wb-shortcut text-[11.5px] opacity-80 shrink-0">{fmtKey('Mod+N')}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleOpenLocal()}
            className="wb-secondary-btn h-11 px-4 rounded-card text-[13px] font-medium flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FolderOpen size={16} className="shrink-0 opacity-75" />
              <span className="truncate">{t('titlebar.menuOpenLocal')}</span>
            </span>
            <span className="wb-shortcut text-[11.5px] shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
              {fmtKey('Mod+O')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openModal('home', { inline: true })}
            className="wb-secondary-btn h-10 px-4 rounded-card text-[13px] font-medium flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 min-w-0">
              <LayoutGrid size={15} className="shrink-0 opacity-75" />
              <span className="truncate">{t('titlebar.menuHome')}</span>
            </span>
            <span className="wb-shortcut text-[11.5px] shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
              {fmtKey('Mod+Shift+H')}
            </span>
          </button>

          <button
            type="button"
            onClick={() => openModal('templates')}
            className="wb-secondary-btn h-10 px-4 rounded-card text-[13px] font-medium flex items-center justify-between gap-2"
          >
            <span className="flex items-center gap-2 min-w-0">
              <LayoutTemplate size={15} className="shrink-0 opacity-75" />
              <span className="truncate">{t('titlebar.menuNewTemplate')}</span>
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => openModal('aiGenerate')}
          className="wb-btn w-full h-10 px-4 rounded-card border text-[13px] font-medium flex items-center justify-center gap-2"
          style={{
            borderColor: 'var(--wb-accent-border)',
            background: 'var(--wb-accent-soft)',
            color: 'var(--wb-accent)'
          }}
        >
          <Sparkles size={15} />
          <span>{t('titlebar.menuAiGenerate')}</span>
          <span className="wb-shortcut text-[11.5px] opacity-75">{fmtKey('Mod+Shift+G')}</span>
        </button>

        {recentFiles.length > 0 && (
          <div
            className="wb-card rounded-card p-3 text-left space-y-1.5"
          >
            <div
              className="px-1.5 py-0.5 text-[11.5px] font-semibold flex items-center gap-1.5"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              <Clock size={12.5} />
              <span>{t('titlebar.recentFiles')}</span>
            </div>
            <div className="space-y-0.5">
              {recentFiles.slice(0, 5).map((rf) => {
                const name = rf.split(/[/\\]/).pop() || rf;
                return (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => void openWorkspaceFile(rf)}
                    className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between gap-2 text-left"
                    title={rf}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FileText size={14} className="shrink-0 opacity-65" />
                      <span className="truncate font-medium">{name}</span>
                    </span>
                    <span
                      className="text-[11px] truncate max-w-[180px]"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {rf}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
