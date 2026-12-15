import React, { useEffect, useMemo, useState } from 'react';
import { Cloud, FileText, LayoutTemplate, Plus, Trash2 } from 'lucide-react';
import { getLocalizedTemplateMeta, useI18n } from '../../core/i18n';
import { exportToFreeMindMM, importFromFreeMindMM } from '../../core/io/freemindIO';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { createWorkbookFromTemplate, TEMPLATE_LIST } from '../../core/model/factory';
import { getAllThemes } from '../../core/themes/presets';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalHeader, ModalShell } from '../common/ModalShell';
import { StructureMiniSvg } from '../common/StructureMiniSvg';

export const TemplateModal: React.FC = () => {
  const { locale, t, formatDate } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const platformKind = useUIStore((s) => s.platformKind);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const showToast = useUIStore((s) => s.showToast);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const dirty = useWorkbookStore((s) => s.dirty);
  const loadWorkbook = useWorkbookStore((s) => s.loadWorkbook);

  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);

  const userTemplates = useRemoteServerStore((s) => s.userTemplates);
  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const refreshUserTemplates = useRemoteServerStore((s) => s.refreshUserTemplates);
  const saveUserTemplate = useRemoteServerStore((s) => s.saveUserTemplate);
  const readUserTemplateXml = useRemoteServerStore((s) => s.readUserTemplateXml);
  const deleteUserTemplate = useRemoteServerStore((s) => s.deleteUserTemplate);

  const [newTplName, setNewTplName] = useState('');
  const [savingTpl, setSavingTpl] = useState(false);

  const themes = useMemo(() => getAllThemes(), []);
  const canSaveCustomTemplate =
    platformKind === 'electron' ||
    (platformKind === 'server' && connectionStatus === 'connected');

  useEffect(() => {
    if (activeModal === 'templates') {
      setNewTplName(docTitle || '');
      void refreshUserTemplates();
    }
  }, [activeModal, docTitle, refreshUserTemplates]);

  if (activeModal !== 'templates') return null;

  const handleSaveCurrentAsTemplate = async () => {
    const clean = newTplName.trim() || docTitle || t('defaults.untitledMap');
    setSavingTpl(true);
    try {
      const availableCustomGroups = mergeMarkerGroups(
        workbook.embeddedCustomMarkers || [],
        userGroups,
        pluginGroups
      );
      const xml = exportToFreeMindMM(workbook, {
        includeHook: true,
        availableCustomGroups
      });
      const ok = await saveUserTemplate(clean, xml);
      if (ok) {
        showToast(t('templates.savedToast', { name: clean }));
      }
    } finally {
      setSavingTpl(false);
    }
  };

  const handleOpenCustomTemplate = async (name: string, title: string) => {
    requestWithDirtyGuard(dirty, t('unsaved.actionFromTemplate', { name: title }), async () => {
      const xml = await readUserTemplateXml(name);
      if (!xml) return;
      const wb = importFromFreeMindMM(xml);
      wb.filePath = undefined;
      loadWorkbook(wb, title);
      closeAllModals();
      showToast(t('toasts.createdFromTemplate', { name: title }));
    });
  };

  return (
    <ModalShell
      modalId="templates"
      ariaLabel={t('templates.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 580, height: 440 }}
      maxWidthClass="max-w-3xl"
      heightClass="max-h-[84vh]"
    >
      <ModalHeader
        icon={<LayoutTemplate size={16} />}
        title={t('templates.title')}
        subtitle={t('templates.subtitle')}
        onClose={closeModal}
      />

      <div className="p-5 overflow-y-auto space-y-5">
        {canSaveCustomTemplate && (
          <div
            className="p-3.5 rounded-card border space-y-3"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold">
                {t('templates.myTemplates', { count: userTemplates.length })}
              </span>
              <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
                <input
                  value={newTplName}
                  onChange={(e) => setNewTplName(e.target.value)}
                  placeholder={t('templates.saveCurrentPrompt')}
                  className="wb-input h-8 px-2.5 text-[12.5px] w-44 sm:w-52"
                />
                <button
                  type="button"
                  disabled={savingTpl}
                  onClick={() => void handleSaveCurrentAsTemplate()}
                  className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                >
                  <Plus size={13} />
                  <span>{t('templates.saveCurrentBtn')}</span>
                </button>
              </div>
            </div>

            {userTemplates.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {userTemplates.map((tpl) => (
                  <div
                    key={tpl.name}
                    onClick={() => void handleOpenCustomTemplate(tpl.name, tpl.title)}
                    className="wb-card wb-card-interactive px-3 py-2.5 rounded-ctl flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {tpl.source === 'remote' || tpl.source === 'synced' ? (
                        <Cloud size={15} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
                      ) : (
                        <FileText size={15} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold truncate">{tpl.title}</div>
                        <div className="text-[11px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
                          {tpl.source === 'synced'
                            ? t('templates.sourceSynced')
                            : tpl.source === 'remote'
                              ? t('templates.sourceRemote')
                              : t('templates.sourceLocal')}{' '}
                          · {formatDate(tpl.updatedAt)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async (e) => {
                        e.stopPropagation();
                        await deleteUserTemplate(tpl.name);
                        showToast(t('templates.deletedToast', { name: tpl.title }));
                      }}
                      className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center shrink-0"
                      style={{ color: 'var(--wb-danger)' }}
                      title={t('common.delete')}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {TEMPLATE_LIST.map((tpl) => {
            const theme = themes.find((th) => th.id === tpl.themeId) || themes[0];
            const meta = getLocalizedTemplateMeta(tpl, locale);
            return (
              <button
                key={tpl.id}
                onClick={() => {
                  requestWithDirtyGuard(
                    dirty,
                    t('unsaved.actionFromTemplate', { name: meta.name }),
                    () => {
                      const wb = createWorkbookFromTemplate(tpl.id);
                      loadWorkbook(wb, meta.name);
                      closeAllModals();
                      showToast(t('toasts.createdFromTemplate', { name: meta.name }));
                    }
                  );
                }}
                className="wb-card wb-card-interactive p-3.5 rounded-card text-left flex items-center gap-3 cursor-pointer"
                style={{ background: 'var(--wb-well)' }}
              >
                <div
                  className="w-24 h-16 rounded-ctl border flex items-center justify-center shrink-0 relative overflow-hidden"
                  style={{
                    background: theme.backgroundColor,
                    borderColor: 'var(--wb-border)'
                  }}
                >
                  <StructureMiniSvg
                    structure={tpl.structure}
                    accent={theme.root.fill}
                    width={72}
                    height={44}
                  />
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold truncate">{meta.name}</span>
                    <span
                      className="text-[10.5px] px-1.5 py-[1px] rounded-chip font-medium shrink-0"
                      style={{
                        background: 'var(--wb-accent-soft)',
                        color: 'var(--wb-accent)'
                      }}
                    >
                      {meta.badge}
                    </span>
                  </div>
                  <p
                    className="text-[12px] leading-relaxed line-clamp-2"
                    style={{ color: 'var(--wb-text-secondary)' }}
                  >
                    {meta.description}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
};
