import React, { useMemo } from 'react';
import { LayoutTemplate } from 'lucide-react';
import { getLocalizedTemplateMeta, useI18n } from '../../core/i18n';
import { createWorkbookFromTemplate, TEMPLATE_LIST } from '../../core/model/factory';
import { getAllThemes } from '../../core/themes/presets';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalHeader, ModalShell } from '../common/ModalShell';
import { StructureMiniSvg } from '../common/StructureMiniSvg';

export const TemplateModal: React.FC = () => {
  const { locale, t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const showToast = useUIStore((s) => s.showToast);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);

  const dirty = useWorkbookStore((s) => s.dirty);
  const loadWorkbook = useWorkbookStore((s) => s.loadWorkbook);

  const themes = useMemo(() => getAllThemes(), []);

  if (activeModal !== 'templates') return null;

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

      <div className="p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
        {TEMPLATE_LIST.map((tpl) => {
          const theme = themes.find((th) => th.id === tpl.themeId) || themes[0];
          const meta = getLocalizedTemplateMeta(tpl, locale);
          return (
            <button
              key={tpl.id}
              onClick={() => {
                requestWithDirtyGuard(dirty, t('unsaved.actionFromTemplate', { name: meta.name }), () => {
                  const wb = createWorkbookFromTemplate(tpl.id);
                  loadWorkbook(wb, meta.name);
                  closeAllModals();
                  showToast(t('toasts.createdFromTemplate', { name: meta.name }));
                });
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
                <StructureMiniSvg structure={tpl.structure} accent={theme.root.fill} width={72} height={44} />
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
    </ModalShell>
  );
};
