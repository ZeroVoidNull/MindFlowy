import React from 'react';
import { ArrowLeft, FolderOpen, Puzzle } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { getPlatformAdapter } from '../../platform';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { useModalWindowContext } from '../common/ModalWindowContext';
import { SwitchControl } from '../common/SwitchControl';

export const PluginManagerModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const modalStack = useUIStore((s) => s.modalStack);
  const closeModal = useUIStore((s) => s.closeModal);
  const platformKind = useUIStore((s) => s.platformKind);

  const plugins = usePluginStore((s) => s.plugins);
  const togglePlugin = usePluginStore((s) => s.togglePlugin);

  const { isStandaloneWindow } = useModalWindowContext();

  if (activeModal !== 'pluginManager') return null;

  const cameFromSettings = !isStandaloneWindow && modalStack[modalStack.length - 1] === 'settings';

  const getPluginMeta = (id: string, name: string, description: string) => {
    if (id === 'mindflowy.stats-widget') {
      return { name: t('plugins.stats.name'), description: t('plugins.stats.desc') };
    }
    if (id === 'mindflowy.mermaid-exporter') {
      return { name: t('plugins.mermaid.name'), description: t('plugins.mermaid.desc') };
    }
    return { name, description };
  };

  return (
    <ModalShell
      modalId="pluginManager"
      ariaLabel={t('plugins.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 520, height: 420 }}
      maxWidthClass="max-w-2xl"
      heightClass="max-h-[84vh]"
    >
      <ModalHeader
        icon={<Puzzle size={16} />}
        title={t('plugins.title')}
        subtitle={t('plugins.subtitle')}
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

      <div className="flex-1 overflow-y-auto p-5 space-y-3">
        {plugins.map((entry) => {
          const m = entry.manifest;
          const localized = getPluginMeta(m.id, m.name, m.description);
          return (
            <div
              key={m.id}
              className="p-3.5 rounded-card border flex items-start justify-between gap-4"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[13px] font-semibold">{localized.name}</span>
                  <span
                    className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip"
                    style={{ background: 'var(--wb-surface)', color: 'var(--wb-text-muted)' }}
                  >
                    v{m.version}
                  </span>
                  <span
                    className="text-[10.5px] px-1.5 py-[1px] rounded-chip"
                    style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                  >
                    {m.isBuiltin ? t('plugins.builtin') : t('plugins.external')}
                  </span>
                </div>
                <p className="text-[12.5px]" style={{ color: 'var(--wb-text-secondary)' }}>
                  {localized.description}
                </p>
                {m.permissions && m.permissions.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {m.permissions.map((p) => (
                      <span
                        key={p}
                        className="text-[10.5px] font-mono px-1.5 py-[1px] rounded-chip border"
                        style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-muted)' }}
                      >
                        {p}
                      </span>
                    ))}
                  </div>
                )}
                {entry.error && (
                  <div className="text-[12px]" style={{ color: 'var(--wb-danger)' }}>
                    {t('plugins.error', { err: entry.error })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0 pt-0.5">
                <span className="text-[12px] font-medium" style={{ color: 'var(--wb-text-secondary)' }}>
                  {entry.enabled ? t('common.enabled') : t('common.disabled')}
                </span>
                <SwitchControl
                  size="sm"
                  checked={entry.enabled}
                  onChange={() => void togglePlugin(m.id)}
                  ariaLabel={localized.name}
                />
              </div>
            </div>
          );
        })}

        <div className="p-3.5 rounded-card border space-y-2" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="text-[12.5px] font-semibold">{t('plugins.devTitle')}</div>
          <pre
            className="text-[11.5px] font-mono p-3 rounded-ctl overflow-x-auto leading-relaxed"
            style={{ background: 'var(--wb-well)', color: 'var(--wb-text-secondary)' }}
          >
{`export default {
  manifest: { id: 'acme.my-plugin', name: 'My Plugin', version: '1.0.0' },
  activate(ctx) {
    ctx.codecs.registerExporter({ id: 'json', name: 'JSON', ext: '.json', ... });
    ctx.ui.registerToolbarAction({ id: 'run', label: 'Action', onClick: () => ... });
    ctx.renderer.registerNodeBadge((topic) => ({ text: 'AI', bgColor: '#007aff' }));
  }
};`}
          </pre>
        </div>
      </div>

      <ModalFooter>
        {platformKind === 'electron' ? (
          <button
            onClick={() => void getPlatformAdapter().openPluginsDirectory?.()}
            className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
          >
            <FolderOpen size={14} /> {t('plugins.openDir')}
          </button>
        ) : (
          <span className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
            {t('plugins.serverHint')}
          </span>
        )}
        <button
          onClick={closeModal}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
        >
          {cameFromSettings ? t('common.backToSettings') : t('common.done')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
