import React, { useEffect, useRef } from 'react';
import { MindMapCanvas } from './components/canvas/MindMapCanvas';
import { DocumentTabBar } from './components/layout/DocumentTabBar';
import { EmptyDocumentState } from './components/layout/EmptyDocumentState';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { LiveSyncBanner } from './components/layout/LiveSyncBanner';
import { SheetTabs } from './components/layout/SheetTabs';
import { TitleBar } from './components/layout/TitleBar';
import { Toolbar } from './components/layout/Toolbar';
import { WorkspaceSidebar } from './components/layout/WorkspaceSidebar';
import { ZenModeBar } from './components/layout/ZenModeBar';
import { OutlineView } from './components/outline/OutlineView';
import { PitchOverlay } from './components/pitch/PitchOverlay';
import { AIAssistantPanel } from './components/panels/AIAssistantPanel';
import { AIGenerateModal } from './components/panels/AIGenerateModal';
import { AIReorganizeModal } from './components/panels/AIReorganizeModal';
import { CommentCenterDrawer } from './components/panels/CommentCenterDrawer';
import { CommentPopover } from './components/panels/CommentPopover';
import { CustomMarkerModal } from './components/panels/CustomMarkerModal';
import { DecryptModal } from './components/panels/DecryptModal';
import { EquationModal } from './components/panels/EquationModal';
import { ExportModal } from './components/panels/ExportModal';
import { FilterBar } from './components/panels/FilterBar';
import { GitDiffModal } from './components/panels/GitDiffModal';
import { HomeDashboardModal } from './components/panels/HomeDashboardModal';
import { ImageModal } from './components/panels/ImageModal';
import { InspectorPanel } from './components/panels/InspectorPanel';
import { LicensesModal } from './components/panels/LicensesModal';
import { LinkPopover } from './components/panels/LinkPopover';
import { NotePopover } from './components/panels/NotePopover';
import { PluginManagerModal } from './components/panels/PluginManagerModal';
import { QuickSwitcherModal } from './components/panels/QuickSwitcherModal';
import { SearchReplaceBar } from './components/panels/SearchReplaceBar';
import { ServerFilesDrawer } from './components/panels/ServerFilesDrawer';
import { SettingsModal } from './components/panels/SettingsModal';
import { ShareModal } from './components/panels/ShareModal';
import { ShortcutsModal } from './components/panels/ShortcutsModal';
import { SyncConflictModal } from './components/panels/SyncConflictModal';
import { TeamSpacesModal } from './components/panels/TeamSpacesModal';
import { ThemeEditorModal } from './components/panels/ThemeEditorModal';
import { UnsavedGuardModal } from './components/panels/UnsavedGuardModal';
import { VersionHistoryModal } from './components/panels/VersionHistoryModal';
import { TemplateModal } from './components/welcome/TemplateModal';
import { GanttView } from './components/views/GanttView';
import { KanbanView } from './components/views/KanbanView';
import { getLocaleMeta, t } from './core/i18n';
import { exportToFreeMindMM } from './core/io/freemindIO';
import {
  createDefaultSheet,
  createEmptyWorkbook,
  createWorkbookFromTemplate
} from './core/model/factory';
import {
  computeSimpleContentHash,
  shouldTakeAutoSnapshot
} from './core/model/snapshotPolicy';
import {
  parseMindFlowyDeepLink,
  parseWebQueryOpenParams,
  parseWebSsoTicket
} from './core/sync/deepLink';
import { computeSplitLayoutGeometry, computeTopChromeOffset } from './core/ui/panelLayout';
import type { RemoteSyncEvent } from './platform/remoteServerClient';
import { useGlobalKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useWindowWidth } from './hooks/useWindowWidth';
import { initPlatformAdapter } from './platform';
import { useAIStore } from './store/useAIStore';
import { useCollabStore } from './store/useCollabStore';
import { useMarkerStore } from './store/useMarkerStore';
import { usePluginStore } from './store/usePluginStore';
import { useRemoteServerStore } from './store/useRemoteServerStore';
import { useUIStore, type ActiveModalKind } from './store/useUIStore';
import { useUpdateStore } from './store/useUpdateStore';
import {
  getActiveSheetFromWorkbook,
  subscribeLocalWorkbookMutation,
  useWorkbookStore
} from './store/useWorkbookStore';
import { useWorkspaceStore } from './store/useWorkspaceStore';
import { getPlatformAdapter } from './platform';
import { ServerPlatformAdapter } from './platform/serverAdapter';
import {
  broadcastWindowSync,
  type MainWindowAction,
  type WindowSyncMessage
} from './window/windowSync';

export const App: React.FC = () => {
  const appearanceMode = useUIStore((s) => s.appearanceMode);
  const workbench = useUIStore((s) => s.workbench);
  const glassStyle = useUIStore((s) => s.glassStyle);
  const resolvedLocale = useUIStore((s) => s.resolvedLocale);
  const viewMode = useUIStore((s) => s.viewMode);
  const zenMode = useUIStore((s) => s.zenMode);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const splitOutlineWidth = useUIStore((s) => s.splitOutlineWidth);
  const setSplitOutlineWidth = useUIStore((s) => s.setSplitOutlineWidth);
  const windowWidth = useWindowWidth();
  const splitGeom = computeSplitLayoutGeometry(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      splitOutlineWidth,
      zenMode
    },
    windowWidth
  );
  const toast = useUIStore((s) => s.toast);
  const openModalWindows = useUIStore((s) => s.openModalWindows);
  const platformKind = useUIStore((s) => s.platformKind);
  const accountFeaturesEnabled = useUIStore((s) => s.accountFeaturesEnabled);
  const tabs = useWorkbookStore((s) => s.tabs);
  const activeTabId = useWorkbookStore((s) => s.activeTabId);
  const autoSnapshotIntervalMin = useUIStore((s) => s.autoSnapshotIntervalMin);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const dirty = useWorkbookStore((s) => s.dirty);
  const workbookFilePath = useWorkbookStore((s) => s.workbook.filePath);
  const activeSheetId = useWorkbookStore((s) => s.workbook.activeSheetId);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const editingTopicId = useWorkbookStore((s) => s.editingTopicId);
  const docOrigin = useWorkbookStore((s) => s.docOrigin);
  const docTabBarOffset = computeTopChromeOffset(tabs.length >= 2, zenMode);
  const connectionStatus = useRemoteServerStore((s) => s.connectionStatus);
  const activeServerId = useRemoteServerStore((s) => s.activeServerId);
  const collabEnabled = useCollabStore((s) => s.enabled);
  const collabStatus = useCollabStore((s) => s.status);
  const appRef = useRef<HTMLDivElement | null>(null);
  const splitDragRef = useRef<{ startX: number; startW: number } | null>(null);
  const autoSnapshotStateRef = useRef<{
    docKey: string;
    lastSnapshotAt: number | null;
    lastHash: string | null;
  }>({ docKey: '', lastSnapshotAt: null, lastHash: null });

  useGlobalKeyboardShortcuts();

  // Manage Live SSE stream + server-managed AI discovery whenever connected (Desktop opt-in & Web)
  useEffect(() => {
    const remoteAllowed = platformKind !== 'electron' || accountFeaturesEnabled;
    if (!remoteAllowed) {
      useRemoteServerStore.getState().stopLiveSyncSubscription();
      if (useRemoteServerStore.getState().activeWorkspaceScope !== 'local') {
        useRemoteServerStore.getState().setActiveWorkspaceScope('local');
        void useWorkspaceStore.getState().refreshWorkspace();
      }
      void useAIStore.getState().loadServerAIConfig();
      return;
    }
    if (connectionStatus !== 'connected') {
      useRemoteServerStore.getState().stopLiveSyncSubscription();
      void useAIStore.getState().loadServerAIConfig();
      return;
    }

    useRemoteServerStore.getState().startLiveSyncSubscription();
    void useAIStore.getState().loadServerAIConfig();

    const handleSyncEvent = (ev: RemoteSyncEvent) => {
      const wb = useWorkbookStore.getState();
      useRemoteServerStore.getState().handleIncomingSyncEvent(ev, {
        openDocPath: wb.workbook.filePath,
        openDocScope: wb.docOrigin.scope,
        openDocSpaceId: wb.docOrigin.spaceId,
        openDocEtag: wb.docOrigin.etag,
        onWorkspaceChanged: () => {
          const rs = useRemoteServerStore.getState();
          if (rs.getAssetPolicy('mindmaps') === 'sync' && !rs.activeRemoteSpaceId) {
            void rs.runMindmapsBidirectionalSync().then(() => {
              void useWorkspaceStore.getState().refreshWorkspace();
            });
          } else {
            void useWorkspaceStore.getState().refreshWorkspace();
          }
        },
        onAssetChanged: (cat) => {
          if (cat === 'markers') void useMarkerStore.getState().loadFromPlatform();
          if (cat === 'themes') void useRemoteServerStore.getState().syncThemesAsset();
          if (cat === 'templates') void useRemoteServerStore.getState().refreshUserTemplates();
          if (cat === 'history') void useWorkspaceStore.getState().refreshSnapshots();
        }
      });
    };

    const onWebEvent = (evt: Event) => {
      const detail = (evt as CustomEvent<RemoteSyncEvent>).detail;
      if (detail) handleSyncEvent(detail);
    };
    window.addEventListener('mf:remote-event', onWebEvent);
    const unsubElectron = window.electronAPI?.onRemoteEvent?.((payload) => {
      if (payload?.event) handleSyncEvent(payload.event);
    });

    // Trigger initial mindmaps bidirectional sync when policy is 'sync'
    if (useRemoteServerStore.getState().getAssetPolicy('mindmaps') === 'sync') {
      void useRemoteServerStore.getState().runMindmapsBidirectionalSync().then(() => {
        void useWorkspaceStore.getState().refreshWorkspace();
      });
    }

    return () => {
      window.removeEventListener('mf:remote-event', onWebEvent);
      unsubElectron?.();
      useRemoteServerStore.getState().stopLiveSyncSubscription();
    };
  }, [connectionStatus, activeServerId, platformKind, accountFeaturesEnabled]);

  // Soft edit lock / presence heartbeats while editing a writable cloud document
  useEffect(() => {
    if (
      connectionStatus !== 'connected' ||
      !hasOpenDocument ||
      docOrigin.scope !== 'remote' ||
      docOrigin.readOnly ||
      !workbookFilePath
    ) {
      return;
    }
    const targetPath = workbookFilePath;
    const targetSpaceId = docOrigin.spaceId ?? null;
    void useRemoteServerStore.getState().sendPresenceHeartbeat(targetPath, true, targetSpaceId);
    const timer = setInterval(() => {
      void useRemoteServerStore.getState().sendPresenceHeartbeat(targetPath, true, targetSpaceId);
    }, 20_000);
    return () => {
      clearInterval(timer);
      void useRemoteServerStore.getState().sendPresenceHeartbeat(targetPath, false, targetSpaceId);
    };
  }, [connectionStatus, hasOpenDocument, docOrigin.scope, docOrigin.spaceId, docOrigin.readOnly, workbookFilePath]);

  // Real-Time CRDT WebSocket Collaboration session for remote server documents
  useEffect(() => {
    const collab = useCollabStore.getState();
    if (
      !collabEnabled ||
      connectionStatus !== 'connected' ||
      !hasOpenDocument ||
      docOrigin.scope !== 'remote' ||
      !workbookFilePath
    ) {
      if (collab.roomKey) {
        collab.leaveRoom();
      }
      return;
    }

    const remoteStore = useRemoteServerStore.getState();
    const adapter = getPlatformAdapter();
    let baseHttpUrl = '';
    let authToken = '';

    if (adapter instanceof ServerPlatformAdapter) {
      baseHttpUrl = typeof window !== 'undefined' ? window.location.origin : '';
      authToken = adapter.getAccessToken();
    } else {
      const profile = remoteStore.getActiveProfile();
      if (profile?.url) {
        baseHttpUrl = profile.url;
      }
    }

    if (!baseHttpUrl) {
      return;
    }

    let wsUrl = '';
    try {
      const parsed = new URL(baseHttpUrl);
      parsed.protocol = parsed.protocol === 'https:' ? 'wss:' : 'ws:';
      parsed.pathname = '/api/collab/ws';
      parsed.search = '';
      parsed.searchParams.set('filePath', workbookFilePath);
      if (docOrigin.spaceId) {
        parsed.searchParams.set('spaceId', docOrigin.spaceId);
      }
      if (docOrigin.readOnly) {
        parsed.searchParams.set('readOnly', '1');
      }
      if (authToken) {
        parsed.searchParams.set('token', authToken);
      }
      wsUrl = parsed.toString();
    } catch {
      return;
    }

    const curUser = remoteStore.currentUser;
    const displayName =
      curUser?.displayName || curUser?.username || t('collab.liveBadge');

    collab.joinDocumentRoom({
      wsUrl,
      spaceId: docOrigin.spaceId ?? null,
      filePath: workbookFilePath,
      displayName,
      userId: curUser?.id,
      initialWorkbook: useWorkbookStore.getState().workbook,
      onRemoteWorkbookApplied: (nextWb) => {
        useWorkbookStore.getState().applyRemoteCollabWorkbook(nextWb);
      }
    });

    const unsubMutation = subscribeLocalWorkbookMutation((prevWb, nextWb) => {
      useCollabStore.getState().broadcastLocalWorkbookChange(prevWb, nextWb);
    });

    return () => {
      unsubMutation();
      useCollabStore.getState().leaveRoom();
    };
  }, [
    collabEnabled,
    connectionStatus,
    activeServerId,
    hasOpenDocument,
    docOrigin.scope,
    docOrigin.spaceId,
    docOrigin.readOnly,
    workbookFilePath
  ]);

  // Broadcast live peer presence (active sheet, selected topic, editing topic)
  useEffect(() => {
    if (collabStatus !== 'connected') return;
    useCollabStore.getState().updateLocalPresence({
      activeSheetId,
      selectedTopicId: selectedTopicIds[0],
      editingTopicId: editingTopicId || undefined
    });
  }, [collabStatus, activeSheetId, selectedTopicIds, editingTopicId]);

  // Open Web handoff URL (?mf_open=<path>&mf_space=<spaceId>&mf_topic=<topicId>) once connected
  useEffect(() => {
    if (connectionStatus !== 'connected' || typeof window === 'undefined') return;
    if (window.electronAPI) return;
    const params = parseWebQueryOpenParams(window.location.search);
    if (!params?.filePath) return;
    const cleanUrl = `${window.location.pathname}${window.location.hash}`;
    window.history.replaceState({}, '', cleanUrl);
    if (params.spaceId) {
      useRemoteServerStore.getState().setActiveRemoteSpaceId(params.spaceId);
    }
    void useWorkbookStore
      .getState()
      .openWorkspaceFile(params.filePath, params.spaceId)
      .then((ok) => {
        if (ok && params.topicId) {
          useWorkbookStore.getState().revealAndSelectTopic(params.topicId);
          useUIStore.getState().requestFocusNode(params.topicId);
        }
      });
  }, [connectionStatus]);

  // Non-intrusive scheduled auto-snapshot timer (records 'auto' snapshot when dirty & content changed)
  useEffect(() => {
    if (!hasOpenDocument || autoSnapshotIntervalMin <= 0) return;

    const docKey = workbookFilePath || `${activeTabId || 'tab'}:${docTitle}`;
    if (autoSnapshotStateRef.current.docKey !== docKey) {
      const existingSnaps = useWorkspaceStore.getState().snapshots;
      const latestForDoc = existingSnaps.find(
        (s) =>
          (workbookFilePath && s.filePath === workbookFilePath) ||
          (!workbookFilePath && s.filePath === `${docTitle}.mm`)
      );
      autoSnapshotStateRef.current = {
        docKey,
        lastSnapshotAt: latestForDoc ? Date.parse(latestForDoc.createdAt) || Date.now() : Date.now(),
        lastHash: latestForDoc ? computeSimpleContentHash(latestForDoc.xmlContent) : null
      };
    }

    const tickMs = Math.min(60_000, Math.max(15_000, Math.floor((autoSnapshotIntervalMin * 60_000) / 4)));
    const timer = window.setInterval(() => {
      const wbState = useWorkbookStore.getState();
      const intervalMin = useUIStore.getState().autoSnapshotIntervalMin;
      if (!wbState.hasOpenDocument || !wbState.dirty || intervalMin <= 0) return;

      try {
        const mStore = useMarkerStore.getState();
        const customGroups = [
          ...(wbState.workbook.embeddedCustomMarkers || []),
          ...mStore.userGroups,
          ...mStore.pluginGroups
        ];
        const xml = exportToFreeMindMM(wbState.workbook, {
          includeHook: true,
          availableCustomGroups: customGroups
        });
        const currentHash = computeSimpleContentHash(xml);
        const nowMs = Date.now();
        const tracker = autoSnapshotStateRef.current;

        if (
          shouldTakeAutoSnapshot({
            dirty: wbState.dirty,
            lastSnapshotAt: tracker.lastSnapshotAt,
            intervalMinutes: intervalMin,
            currentHash,
            lastHash: tracker.lastHash,
            nowMs
          })
        ) {
          useWorkspaceStore
            .getState()
            .recordSnapshot(wbState.workbook, wbState.docTitle, xml, { source: 'auto' });
          tracker.lastSnapshotAt = nowMs;
          tracker.lastHash = currentHash;
        }
      } catch {
        // Auto-snapshot must never interrupt user editing
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [hasOpenDocument, autoSnapshotIntervalMin, activeTabId, workbookFilePath, docTitle]);

  // Keep independent Home window footer synced with current document title & dirty status
  useEffect(() => {
    if (openModalWindows.includes('home')) {
      broadcastWindowSync({ domain: 'doc-meta', docTitle, dirty });
    }
  }, [docTitle, dirty, openModalWindows]);

  // Listen to OS prefers-color-scheme changes for 'system' appearance mode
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

  // Sync HTML attributes, dynamic favicon, theme-color meta & Electron native theme/menu locale
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.workbench = workbench;
    root.dataset.glass = glassStyle;
    root.style.colorScheme = workbench;
    root.lang = getLocaleMeta(resolvedLocale).htmlLang;

    const iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (iconLink) {
      iconLink.href = './favicon-dark.svg';
    }

    let metaTheme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!metaTheme) {
      metaTheme = document.createElement('meta');
      metaTheme.name = 'theme-color';
      document.head.appendChild(metaTheme);
    }
    metaTheme.content = workbench === 'dark' ? '#141519' : '#f5f5f7';

    void window.electronAPI?.setAppearance?.(appearanceMode, workbench);
    void window.electronAPI?.setLocale?.(resolvedLocale);
  }, [appearanceMode, glassStyle, resolvedLocale, workbench]);

  useEffect(() => {
    const cleanupFns: Array<() => void> = [];
    cleanupFns.push(useUpdateStore.getState().initUpdateListener());

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (window.electronAPI) return; // Handled by Electron app:before-close + in-app UnsavedGuardModal
      if (useWorkbookStore.getState().hasAnyDirtyTabs()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    cleanupFns.push(() => window.removeEventListener('beforeunload', onBeforeUnload));

    let openedFromExternal = false;
    const webQueryOpen =
      typeof window !== 'undefined' && !window.electronAPI
        ? parseWebQueryOpenParams(window.location.search)
        : null;

    const boot = async () => {
      const adapter = await initPlatformAdapter();
      useUIStore.getState().setPlatformInfo(adapter.kind, adapter.osPlatform);

      // Wire Electron Menu & Lifecycle Events early so startup file/deep-link events are never missed
      const api = window.electronAPI;
      if (api) {
        const uiSnap = useUIStore.getState();
        void api.setAppearance?.(uiSnap.appearanceMode, uiSnap.workbench);
        void api.setLocale?.(uiSnap.resolvedLocale);
        void api.windowIsMaximized?.().then((max) => useUIStore.getState().setIsMaximized(max)).catch(() => {});
        void api.windowIsFullScreen?.().then((fs) => useUIStore.getState().setIsFullScreen(fs)).catch(() => {});
        void api
          .listOpenModalWindows?.()
          .then((modals) =>
            useUIStore.getState().setOpenModalWindows(modals as ActiveModalKind[])
          )
          .catch(() => useUIStore.getState().setOpenModalWindows([]));

        cleanupFns.push(
          api.onMaximizedChanged((max) => useUIStore.getState().setIsMaximized(max)),
          ...(api.onFullScreenChanged
            ? [api.onFullScreenChanged((fs) => useUIStore.getState().setIsFullScreen(fs))]
            : []),
          ...(api.onDeepLink
            ? [
                api.onDeepLink((rawUrl) => {
                  const target = parseMindFlowyDeepLink(rawUrl);
                  if (!target) return;
                  if (target.action !== 'sso') openedFromExternal = true;
                  void (async () => {
                    if (!useUIStore.getState().accountFeaturesEnabled) {
                      useUIStore.getState().setAccountFeaturesEnabled(true);
                    }
                    const remote = useRemoteServerStore.getState();

                    if (target.action === 'sso') {
                      const targetUrl =
                        target.serverUrl || remote.getActiveProfile()?.url || '';
                      if (!targetUrl) {
                        useUIStore.getState().openSettingsSection('account');
                        useUIStore.getState().showToast(t('liveSync.deepLinkServerNotFound'));
                        return;
                      }
                      const res = await remote.completeDesktopSsoExchange({
                        url: targetUrl,
                        ticket: target.ticket
                      });
                      if (res.ok) {
                        await Promise.all([
                          useMarkerStore.getState().loadFromPlatform(),
                          useWorkspaceStore.getState().refreshWorkspace(),
                          useWorkspaceStore.getState().refreshSnapshots()
                        ]);
                        useUIStore.getState().showToast(t('remote.connectedSuccess'));
                      } else if (res.requires2FA) {
                        useUIStore.getState().openSettingsSection('account');
                        useUIStore.getState().showToast(t('security.twoFactorPromptToast'));
                      } else {
                        useUIStore.getState().openSettingsSection('account');
                        useUIStore.getState().showToast(res.error || t('toasts.serverLoadFailed'));
                      }
                      return;
                    }

                    if (target.serverUrl) {
                      const normTarget = target.serverUrl.replace(/\/+$/, '').toLowerCase();
                      const matched = remote.profiles.find(
                        (p) => p.url.replace(/\/+$/, '').toLowerCase() === normTarget
                      );
                      if (matched && matched.id !== remote.activeServerId) {
                        await remote.switchActiveServer(matched.id);
                      } else if (!matched) {
                        useUIStore.getState().openSettingsSection('account');
                        useUIStore.getState().showToast(t('liveSync.deepLinkServerNotFound'));
                        return;
                      }
                    }

                    const curRemote = useRemoteServerStore.getState();
                    if (!curRemote.isRemoteConnected()) {
                      useUIStore.getState().openSettingsSection('account');
                      useUIStore.getState().showToast(t('remote.notConnected'));
                      return;
                    }

                    curRemote.setActiveWorkspaceScope('remote');
                    if (target.spaceId) {
                      curRemote.setActiveRemoteSpaceId(target.spaceId);
                    } else {
                      curRemote.setActiveRemoteSpaceId(null);
                    }
                    await useWorkspaceStore.getState().refreshWorkspace();

                    if (target.filePath) {
                      const opened = await useWorkbookStore
                        .getState()
                        .openWorkspaceFile(target.filePath, target.spaceId ?? null);
                      if (opened && target.topicId) {
                        useWorkbookStore.getState().revealAndSelectTopic(target.topicId);
                        useUIStore.getState().requestFocusNode(target.topicId);
                      }
                    }
                  })();
                })
              ]
            : []),
          ...(api.onOpenModalWindowsChanged
            ? [
                api.onOpenModalWindowsChanged((modals) =>
                  useUIStore.getState().setOpenModalWindows(modals as ActiveModalKind[])
                )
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
                      void useMarkerStore.getState().loadFromPlatform();
                      break;
                    case 'plugins-reload':
                      void usePluginStore.getState().syncPluginsFromStorage();
                      break;
                    case 'workspace-refresh':
                      void useWorkspaceStore.getState().refreshWorkspace();
                      break;
                    case 'remote-server-refresh':
                      void useRemoteServerStore
                        .getState()
                        .initRemoteState()
                        .then(async () => {
                          await Promise.all([
                            useMarkerStore.getState().loadFromPlatform(),
                            useWorkspaceStore.getState().refreshWorkspace(),
                            useWorkspaceStore.getState().refreshSnapshots()
                          ]);
                        });
                      break;
                    case 'storage-policy-refresh':
                      void useRemoteServerStore
                        .getState()
                        .refreshStoragePolicy()
                        .then(async () => {
                          await Promise.all([
                            useMarkerStore.getState().loadFromPlatform(),
                            useWorkspaceStore.getState().refreshWorkspace(),
                            useWorkspaceStore.getState().refreshSnapshots()
                          ]);
                        });
                      break;
                    case 'doc-meta-request': {
                      const wbNow = useWorkbookStore.getState();
                      broadcastWindowSync({
                        domain: 'doc-meta',
                        docTitle: wbNow.docTitle,
                        dirty: wbNow.dirty
                      });
                      break;
                    }
                    default:
                      break;
                  }
                })
              ]
            : []),
          ...(api.onMainAction
            ? [
                api.onMainAction((raw) => {
                  const action = raw as MainWindowAction | null;
                  if (!action || typeof action !== 'object') return;
                  const wb = useWorkbookStore.getState();
                  const ui = useUIStore.getState();

                  switch (action.type) {
                    case 'doc:open-workspace-file':
                      void useWorkbookStore
                        .getState()
                        .openWorkspaceFile(action.targetPath)
                        .then(() => {
                          if (action.closeHome) void api.closeModalWindow?.('home');
                        });
                      break;
                    case 'doc:create-structure': {
                      const newWb = createEmptyWorkbook(t('defaults.centralTopic'));
                      newWb.sheets[0] = createDefaultSheet(action.label, action.structure);
                      useWorkbookStore
                        .getState()
                        .openTabFromWorkbook(newWb, t('home.untitledStructure', { label: action.label }));
                      ui.closeAllModals();
                      ui.showToast(t('toasts.createdQuickStructure', { name: action.label }));
                      if (action.closeHome) void api.closeModalWindow?.('home');
                      break;
                    }
                    case 'doc:create-template': {
                      const newWb = createWorkbookFromTemplate(action.templateId);
                      useWorkbookStore.getState().openTabFromWorkbook(newWb, action.templateName);
                      ui.closeAllModals();
                      ui.showToast(
                        t('toasts.createdFromTemplate', { name: action.templateName })
                      );
                      if (action.closeHome) void api.closeModalWindow?.('home');
                      break;
                    }
                    case 'doc:open-picker':
                      void useWorkbookStore
                        .getState()
                        .openWorkbookFromPicker()
                        .then((ok) => {
                          if (ok) {
                            ui.closeAllModals();
                            if (action.closeHome) void api.closeModalWindow?.('home');
                          }
                        });
                      break;
                    case 'marker:apply-to-selected':
                      void useMarkerStore
                        .getState()
                        .loadFromPlatform()
                        .then(() => {
                          const curWb = useWorkbookStore.getState();
                          const curSheet = getActiveSheetFromWorkbook(curWb.workbook);
                          const targetTopicId = curWb.selectedTopicIds[0] || curSheet.rootTopic.id;
                          curWb.toggleMarker(targetTopicId, action.markerId);
                          ui.setInspectorTab('marker');
                          ui.showToast(t('toasts.markerApplied', { name: action.markerName }));
                          if (action.closeMarkerStudio) void api.closeModalWindow?.('markerStudio');
                        });
                      break;
                    case 'modal:open-in-main':
                      ui.openModal(action.modal);
                      break;
                    case 'sidebar:open-git':
                      ui.openGitSidebar();
                      void api.focusMainWindow?.();
                      if (action.closeSettings) {
                        void api.closeModalWindow?.('settings');
                      }
                      break;
                    default:
                      break;
                  }
                })
              ]
            : []),
          api.onBeforeClose(() => {
            const wb = useWorkbookStore.getState();
            if (!wb.hasAnyDirtyTabs()) {
              void api.forceClose();
              return;
            }
            const ui = useUIStore.getState();
            if (ui.pitchModeOpen) {
              ui.closePitchMode();
            }
            void api.focusMainWindow?.();
            if (ui.activeModal === 'unsavedGuard' && ui.pendingDirtyAction?.variant === 'close') {
              return;
            }
            const dirtyTabs = wb.getDirtyTabs();
            const dirtyTabIds = dirtyTabs.map((tab) => tab.tabId);
            ui.requestWithDirtyGuard(
              true,
              t('unsaved.actionCloseApp'),
              async () => {
                await api.forceClose();
              },
              {
                variant: 'close',
                docTitle: dirtyTabs.length === 1 ? dirtyTabs[0].docTitle : undefined,
                dirtyCount: Math.max(1, dirtyTabs.length),
                onSave: () =>
                  dirtyTabIds.length > 0
                    ? useWorkbookStore.getState().saveDocumentTabs(dirtyTabIds)
                    : useWorkbookStore.getState().saveWorkbook(false),
                onCancel: () => {
                  void api.cancelClose?.();
                }
              }
            );
          }),
          api.onOpenFile((filePath) => {
            openedFromExternal = true;
            const name = filePath.split(/[/\\]/).pop() || 'document.mm';
            void (async () => {
              const res = await api.readFile(filePath);
              await useWorkbookStore
                .getState()
                .openWorkbookFromBytes(res.data, name, res.filePath);
              await api.addRecentFile(res.filePath);
              void useWorkspaceStore.getState().refreshWorkspace();
            })();
          }),
          api.onMenuAction((action) => {
            const wb = useWorkbookStore.getState();
            const ui = useUIStore.getState();
            const ws = useWorkspaceStore.getState();
            const sheet = getActiveSheetFromWorkbook(wb.workbook);
            const selId = wb.selectedTopicIds[0] || sheet.rootTopic.id;

            switch (action) {
              case 'view:home':
                ui.openModal('home');
                break;
              case 'file:quick-switch':
                ui.openModal('quickSwitcher');
                break;
              case 'workspace:choose-root':
                void ws.chooseWorkspaceDirectory().then((ok) => {
                  if (ok) ui.showToast(t('toasts.workspaceChanged'));
                });
                break;
              case 'file:history':
                ui.openModal('versionHistory');
                break;
              case 'file:new':
                wb.openTabFromWorkbook(
                  createEmptyWorkbook(t('defaults.centralTopic')),
                  t('defaults.untitledMap'),
                  undefined,
                  { forceNew: true }
                );
                ui.closeAllModals();
                break;
              case 'file:templates':
                ui.openModal('templates');
                break;
              case 'file:open':
                void wb.openWorkbookFromPicker().then((ok) => {
                  if (ok) ui.closeAllModals();
                });
                break;
              case 'file:save':
                void wb.saveWorkbook(false);
                break;
              case 'file:save-as':
                void wb.saveWorkbook(true);
                break;
              case 'file:export':
                if (wb.hasOpenDocument) ui.openModal('exportCenter');
                break;
              case 'file:close': {
                if (!wb.hasOpenDocument) break;
                ui.requestWithDirtyGuard(
                  wb.dirty,
                  t('unsaved.actionCloseDoc'),
                  () => {
                    useWorkbookStore.getState().closeCurrentDocument();
                    ui.closeAllModals();
                    ui.showToast(t('toasts.docClosed'));
                  },
                  { variant: 'close' }
                );
                break;
              }
              case 'edit:undo': {
                const active = document.activeElement;
                const isEditingText =
                  active instanceof HTMLInputElement ||
                  active instanceof HTMLTextAreaElement ||
                  (active instanceof HTMLElement && active.isContentEditable);
                if (isEditingText) {
                  document.execCommand?.('undo');
                } else {
                  wb.undo();
                }
                break;
              }
              case 'edit:redo': {
                const active = document.activeElement;
                const isEditingText =
                  active instanceof HTMLInputElement ||
                  active instanceof HTMLTextAreaElement ||
                  (active instanceof HTMLElement && active.isContentEditable);
                if (isEditingText) {
                  document.execCommand?.('redo');
                } else {
                  wb.redo();
                }
                break;
              }
              case 'edit:search':
                ui.setSearchOpen(true);
                break;
              case 'insert:child':
                wb.addChildTopic(selId, true);
                break;
              case 'insert:sibling':
                wb.addSiblingTopic(selId, false, true);
                break;
              case 'insert:parent':
                wb.addParentTopic(selId);
                break;
              case 'insert:floating':
                wb.addFloatingTopic({ x: -240, y: 200 }, true);
                break;
              case 'insert:boundary':
                wb.toggleBoundaryOnSelected();
                break;
              case 'insert:summary':
                wb.toggleSummaryOnSelected();
                break;
              case 'insert:relationship':
                ui.setRelationDraftFromId(selId);
                break;
              case 'ai:copilot':
                ui.toggleAiPanel();
                break;
              case 'ai:generate':
                ui.openModal('aiGenerate');
                break;
              case 'ai:expand':
                void useAIStore.getState().runExpandTopic(selId, { depth: 1 });
                break;
              case 'ai:settings':
                ui.openSettingsSection('ai');
                break;
              case 'view:toggle-workspace':
                ui.toggleWorkspaceSidebar();
                break;
              case 'view:toggle-outline':
                ui.setViewMode(ui.viewMode === 'mindmap' ? 'outline' : 'mindmap');
                break;
              case 'view:fit':
                ui.requestFocusNode(sheet.rootTopic.id);
                break;
              case 'view:zoom-reset':
                ui.setViewport({ panX: 0, panY: 0, scale: 1 });
                break;
              case 'view:plugins':
                ui.openModal('pluginManager');
                break;
              case 'view:shortcuts':
                ui.openModal('shortcuts');
                break;
              case 'view:settings':
                ui.openModal('settings');
                break;
              case 'view:licenses':
                ui.openModal('licenses');
                break;
              case 'app:check-updates':
                ui.openSettingsSection('about');
                void useUpdateStore.getState().checkForUpdates();
                break;
              default:
                break;
            }
          })
        );
      }

      // Handle Self-Hosted Web OIDC/SSO callback ticket (?mf_sso_ticket=...)
      if (adapter.kind === 'server' && typeof window !== 'undefined') {
        const ssoTicket = parseWebSsoTicket(window.location.search);
        if (ssoTicket) {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, '', cleanUrl);
          const ssoRes = await useRemoteServerStore.getState().webCompleteSsoTicket(ssoTicket);
          if (ssoRes.ok) {
            useUIStore.getState().showToast(t('toasts.authSuccess'));
          } else if (ssoRes.requires2FA) {
            useUIStore.getState().openModal('authModal');
          } else if (ssoRes.error) {
            useUIStore.getState().showToast(ssoRes.error);
          }
        }
      }

      await useRemoteServerStore.getState().initRemoteState();

      // Auto-enable account features for existing Desktop users who already saved server profiles
      if (adapter.kind === 'electron' && typeof localStorage !== 'undefined') {
        const explicitPref = localStorage.getItem('mf_account_features_enabled');
        if (explicitPref === null && useRemoteServerStore.getState().profiles.length > 0) {
          useUIStore.getState().setAccountFeaturesEnabled(true);
        } else if (!useUIStore.getState().accountFeaturesEnabled) {
          useRemoteServerStore.getState().setActiveWorkspaceScope('local');
        }
      }

      const remoteStatus = useRemoteServerStore.getState().connectionStatus;

      if (adapter.kind === 'server' && (remoteStatus === 'auth_required' || adapter.isAuthRequired?.())) {
        useUIStore.getState().openModal('authModal');
      }
      if (adapter.kind === 'server' && remoteStatus === 'connected') {
        void useAIStore.getState().loadServerAIConfig();
      }

      await useMarkerStore.getState().loadFromPlatform();
      await usePluginStore.getState().bootPlugins();
      await useWorkspaceStore.getState().refreshWorkspace();
      await useWorkspaceStore.getState().refreshSnapshots();

      // Restore unsaved draft or last opened file; otherwise open the Document Library instead of a sample doc
      if (
        !openedFromExternal &&
        !webQueryOpen?.filePath &&
        useUIStore.getState().activeModal === 'none'
      ) {
        const outcome = await useWorkbookStore.getState().restoreStartupSession();
        if (
          outcome === 'library' &&
          !openedFromExternal &&
          useUIStore.getState().activeModal === 'none'
        ) {
          useUIStore.getState().openModal('home', { inline: true });
        }
      }

      // Non-blocking background GitHub update check when enabled
      if (useUpdateStore.getState().autoCheckUpdates) {
        const autoTimer = window.setTimeout(() => {
          void useUpdateStore
            .getState()
            .checkForUpdates()
            .then((res) => {
              const skipped = useUpdateStore.getState().skippedVersion;
              if (
                res.status === 'available' &&
                res.latestRelease?.hasUpdate &&
                res.latestRelease.version !== skipped
              ) {
                useUIStore
                  .getState()
                  .showToast(t('updater.toastAvailable', { version: res.latestRelease.version }));
              }
            });
        }, 5000);
        cleanupFns.push(() => window.clearTimeout(autoTimer));
      }
    };

    void boot();
    return () => cleanupFns.forEach((fn) => fn());
  }, []);

  return (
    <ErrorBoundary>
      <div
        ref={appRef}
        id="mindflowy-app"
        data-workbench={workbench}
        data-glass={glassStyle}
        className="h-screen w-screen overflow-hidden relative select-none"
        style={
          {
            background: 'var(--wb-bg)',
            color: 'var(--wb-text)',
            '--wb-doc-tabs-offset': `${docTabBarOffset}px`
          } as React.CSSProperties
        }
      >
        <main className="absolute inset-0 overflow-hidden">
          {!zenMode && <WorkspaceSidebar />}

          {!hasOpenDocument ? (
            <EmptyDocumentState />
          ) : (
            <>
              {(viewMode === 'mindmap' || zenMode) && (
                <div key="mindmap" className="absolute inset-0 mf-view-enter">
                  <MindMapCanvas />
                  {!zenMode && <Toolbar />}
                  <SearchReplaceBar />
                  <FilterBar />
                  <NotePopover />
                  <LinkPopover />
                  <CommentPopover />
                  {!zenMode && <SheetTabs />}
                  {!zenMode && <InspectorPanel />}
                </div>
              )}
              {!zenMode && viewMode === 'split' && (
                <div
                  key="split"
                  className="absolute inset-0 flex overflow-hidden mf-view-enter transition-[padding] duration-200 ease-[var(--ease-out)]"
                  style={{ paddingLeft: `${splitGeom.leftOffset}px` }}
                >
                  <div
                    className="relative h-full shrink-0 overflow-hidden"
                    style={{ width: `${splitGeom.outlineWidth}px` }}
                  >
                    <OutlineView
                      embedded
                      paneWidth={splitGeom.outlineWidth}
                      hasLeftBorder={splitGeom.leftOffset > 0}
                    />
                    <div
                      role="separator"
                      aria-orientation="vertical"
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        e.preventDefault();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        splitDragRef.current = { startX: e.clientX, startW: splitGeom.outlineWidth };
                      }}
                      onPointerMove={(e) => {
                        const st = splitDragRef.current;
                        if (!st) return;
                        setSplitOutlineWidth(st.startW + (e.clientX - st.startX));
                      }}
                      onPointerUp={(e) => {
                        if (!splitDragRef.current) return;
                        splitDragRef.current = null;
                        try {
                          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                            e.currentTarget.releasePointerCapture(e.pointerId);
                          }
                        } catch {
                          // ignore
                        }
                      }}
                      onDoubleClick={() => setSplitOutlineWidth(340)}
                      className="group/split absolute top-0 bottom-0 right-0 w-[7px] z-30 cursor-ew-resize flex items-center justify-center touch-none"
                      title={t('outline.splitResizeHint')}
                    >
                      <span
                        className="w-[2.5px] h-12 rounded-full opacity-0 group-hover/split:opacity-85 transition-opacity"
                        style={{ background: 'var(--wb-accent)' }}
                      />
                    </div>
                  </div>
                  <div className="relative flex-1 min-w-0 h-full overflow-hidden">
                    <MindMapCanvas />
                    <Toolbar />
                    <SearchReplaceBar />
                    <FilterBar />
                    <NotePopover />
                    <LinkPopover />
                    <CommentPopover />
                    <SheetTabs />
                    <InspectorPanel />
                  </div>
                </div>
              )}
              {!zenMode && viewMode === 'outline' && (
                <div key="outline" className="absolute inset-0 mf-view-enter">
                  <OutlineView />
                </div>
              )}
              {!zenMode && viewMode === 'gantt' && (
                <div key="gantt" className="absolute inset-0 mf-view-enter">
                  <GanttView />
                </div>
              )}
              {!zenMode && viewMode === 'kanban' && (
                <div key="kanban" className="absolute inset-0 mf-view-enter">
                  <KanbanView />
                </div>
              )}
            </>
          )}
          {!zenMode && <AIAssistantPanel />}
          {!zenMode && <CommentCenterDrawer />}
        </main>

        {!zenMode && <TitleBar />}
        {!zenMode && <DocumentTabBar />}
        <LiveSyncBanner />
        <ZenModeBar />
        <PitchOverlay />

        {/* Modals */}
        <HomeDashboardModal />
        <AIGenerateModal />
        <AIReorganizeModal />
        <EquationModal />
        <ThemeEditorModal />
        <SettingsModal />
        <LicensesModal />
        <UnsavedGuardModal />
        <QuickSwitcherModal />
        <VersionHistoryModal />
        <CustomMarkerModal />
        <ExportModal />
        <ShareModal />
        <DecryptModal />
        <PluginManagerModal />
        <ImageModal />
        <ShortcutsModal />
        <TemplateModal />
        <SyncConflictModal />
        <TeamSpacesModal />
        <ServerFilesDrawer />
        <GitDiffModal />

        {/* Compact Status Toast */}
        {toast && (
          <div
            className="wb-island pointer-events-none fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] px-3.5 py-1.5 rounded-full text-[12.5px] font-medium flex items-center gap-2 mf-island-in"
          >
            <span
              className="w-1.5 h-1.5 rounded-full shrink-0"
              style={{ background: 'var(--wb-success)' }}
            />
            <span>{toast}</span>
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
};
