import React, { useEffect, useMemo } from 'react';
import { ModalWindowContext } from '../components/common/ModalWindowContext';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import { CustomMarkerModal } from '../components/panels/CustomMarkerModal';
import { HomeDashboardModal } from '../components/panels/HomeDashboardModal';
import { LicensesModal } from '../components/panels/LicensesModal';
import { PluginManagerModal } from '../components/panels/PluginManagerModal';
import { SettingsModal } from '../components/panels/SettingsModal';
import { ShortcutsModal } from '../components/panels/ShortcutsModal';
import { TeamSpacesModal } from '../components/panels/TeamSpacesModal';
import { getLocaleMeta } from '../core/i18n';
import type { DetachableModalKind } from '../core/ui/panelLayout';
import { initPlatformAdapter } from '../platform';
import { useAIStore } from '../store/useAIStore';
import { useMarkerStore } from '../store/useMarkerStore';
import { usePluginStore } from '../store/usePluginStore';
import { useRemoteServerStore } from '../store/useRemoteServerStore';
import { useUIStore, type SettingsSectionId } from '../store/useUIStore';
import { useUpdateStore } from '../store/useUpdateStore';
import { useWorkbookStore } from '../store/useWorkbookStore';
import { useWorkspaceStore } from '../store/useWorkspaceStore';
import { broadcastWindowSync, type WindowSyncMessage } from './windowSync';

export interface ModalWindowAppProps {
  modalKind: DetachableModalKind;
  initialSection?: SettingsSectionId;
}

const VALID_SECTIONS = new Set<SettingsSectionId>([
  'appearance',
  'ai',
  'interaction',
  'storage',
  'account',
  'about'
]);

export const ModalWindowApp: React.FC<ModalWindowAppProps> = ({ modalKind, initialSection }) => {
  const appearanceMode = useUIStore((s) => s.appearanceMode);
  const workbench = useUIStore((s) => s.workbench);
  const glassStyle = useUIStore((s) => s.glassStyle);
  const resolvedLocale = useUIStore((s) => s.resolvedLocale);
  const toast = useUIStore((s) => s.toast);

  // Sync HTML attributes & native theme/locale
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.workbench = workbench;
    root.dataset.glass = glassStyle;
    root.style.colorScheme = workbench;
    root.lang = getLocaleMeta(resolvedLocale).htmlLang;
  }, [appearanceMode, glassStyle, resolvedLocale, workbench]);

  // Listen to OS prefers-color-scheme changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    useUIStore.getState().syncSystemAppearance(mq.matches);
    const onChange = (ev: MediaQueryListEvent) => {
      useUIStore.getState().syncSystemAppearance(ev.matches);
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Boot lightweight stores & cross-window IPC bindings
  useEffect(() => {
    const cleanups: Array<() => void> = [];
    cleanups.push(useUpdateStore.getState().initUpdateListener());

    useUIStore.setState({
      activeModal: modalKind,
      modalStack: [],
      ...(modalKind === 'settings' && initialSection && VALID_SECTIONS.has(initialSection)
        ? { settingsSection: initialSection }
        : {})
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        const active = document.activeElement;
        if (
          active instanceof HTMLInputElement ||
          active instanceof HTMLTextAreaElement ||
          active instanceof HTMLSelectElement
        ) {
          active.blur();
          return;
        }
        e.preventDefault();
        void window.electronAPI?.windowClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    cleanups.push(() => window.removeEventListener('keydown', onKeyDown));

    const boot = async () => {
      const adapter = await initPlatformAdapter();
      useUIStore.getState().setPlatformInfo(adapter.kind, adapter.osPlatform);

      if (modalKind === 'settings' || modalKind === 'home' || modalKind === 'markerStudio') {
        await useRemoteServerStore.getState().initRemoteState();
      }
      if (modalKind === 'markerStudio') {
        await useMarkerStore.getState().loadFromPlatform();
      }
      if (modalKind === 'pluginManager' || modalKind === 'settings') {
        await usePluginStore.getState().bootPlugins();
      }
      if (modalKind === 'home' || modalKind === 'settings') {
        await useWorkspaceStore.getState().refreshWorkspace();
      }
      if (modalKind === 'home') {
        broadcastWindowSync({ domain: 'doc-meta-request' });
      }

      const api = window.electronAPI;
      if (!api) return;

      void api.windowIsMaximized?.().then((max) => useUIStore.getState().setIsMaximized(max));
      void api.windowIsFullScreen?.().then((fs) => useUIStore.getState().setIsFullScreen(fs));

      cleanups.push(
        api.onMaximizedChanged((max) => useUIStore.getState().setIsMaximized(max)),
        ...(api.onFullScreenChanged
          ? [api.onFullScreenChanged((fs) => useUIStore.getState().setIsFullScreen(fs))]
          : []),
        ...(api.onModalWindowParams
          ? [
              api.onModalWindowParams((params) => {
                const sec = params?.section as SettingsSectionId | undefined;
                if (modalKind === 'settings' && sec && VALID_SECTIONS.has(sec)) {
                  useUIStore.getState().setSettingsSection(sec);
                }
              })
            ]
          : []),
        ...(api.onWindowSync
          ? [
              api.onWindowSync((raw) => {
                const msg = raw as WindowSyncMessage | null;
                if (!msg || typeof msg !== 'object') return;
                switch (msg.domain) {
                  case 'ui-prefs':
                    useUIStore.getState().applySyncedPreferences(msg.patch);
                    break;
                  case 'ai-config':
                    useAIStore.getState().applySyncedConfig(msg.config, msg.providerCache);
                    break;
                  case 'markers-reload':
                    if (modalKind === 'markerStudio') {
                      void useMarkerStore.getState().loadFromPlatform();
                    }
                    break;
                  case 'plugins-reload':
                    if (modalKind === 'pluginManager' || modalKind === 'settings') {
                      void usePluginStore.getState().syncPluginsFromStorage();
                    }
                    break;
                  case 'workspace-refresh':
                    if (modalKind === 'home' || modalKind === 'settings') {
                      void useWorkspaceStore.getState().refreshWorkspace();
                    }
                    break;
                  case 'remote-server-refresh':
                    if (modalKind === 'home' || modalKind === 'settings' || modalKind === 'markerStudio') {
                      void useRemoteServerStore.getState().initRemoteState().then(() => {
                        void useWorkspaceStore.getState().refreshWorkspace();
                      });
                    }
                    break;
                  case 'storage-policy-refresh':
                    if (modalKind === 'settings' || modalKind === 'home') {
                      void useRemoteServerStore.getState().refreshStoragePolicy();
                    }
                    break;
                  case 'doc-meta':
                    if (modalKind === 'home') {
                      useWorkbookStore.setState({
                        docTitle: msg.docTitle,
                        dirty: msg.dirty
                      });
                    }
                    break;
                  default:
                    break;
                }
              })
            ]
          : [])
      );
    };

    void boot();
    return () => cleanups.forEach((fn) => fn());
  }, [modalKind, initialSection]);

  const ctxValue = useMemo(
    () => ({
      isStandaloneWindow: true,
      standaloneModalKind: modalKind,
      requestClose: () => {
        void window.electronAPI?.windowClose();
      }
    }),
    [modalKind]
  );

  return (
    <ErrorBoundary>
      <ModalWindowContext.Provider value={ctxValue}>
        <div
          id="mindflowy-app"
          data-workbench={workbench}
          data-glass={glassStyle}
          className="h-screen w-screen overflow-hidden relative select-none"
          style={{ background: 'var(--wb-bg)', color: 'var(--wb-text)' }}
        >
          {modalKind === 'settings' && (
            <>
              <SettingsModal />
              <ModalWindowContext.Provider
                value={{
                  isStandaloneWindow: false,
                  standaloneModalKind: null,
                  requestClose: () => useUIStore.getState().closeModal()
                }}
              >
                <TeamSpacesModal />
              </ModalWindowContext.Provider>
            </>
          )}
          {modalKind === 'shortcuts' && <ShortcutsModal />}
          {modalKind === 'licenses' && <LicensesModal />}
          {modalKind === 'pluginManager' && <PluginManagerModal />}
          {modalKind === 'markerStudio' && <CustomMarkerModal />}
          {modalKind === 'home' && <HomeDashboardModal />}

          {toast && (
            <div className="wb-island pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-3.5 py-1.5 rounded-full text-[12.5px] font-medium flex items-center gap-2 mf-island-in">
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: 'var(--wb-success)' }}
              />
              <span>{toast}</span>
            </div>
          )}
        </div>
      </ModalWindowContext.Provider>
    </ErrorBoundary>
  );
};
