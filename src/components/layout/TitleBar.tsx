import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Calendar,
  Check,
  ChevronDown,
  Clock,
  Cloud,
  Columns2,
  Download,
  ExternalLink,
  FileDown,
  FilePlus2,
  FileText,
  FileX,
  Filter,
  FolderCog,
  FolderOpen,
  GitBranch,
  Globe,
  History,
  Kanban,
  Keyboard,
  LayoutGrid,
  LayoutTemplate,
  ListTree,
  Maximize2,
  MessagesSquare,
  Minus,
  Monitor,
  Moon,
  MoreHorizontal,
  Network,
  PanelLeft,
  PanelRight,
  Presentation,
  Puzzle,
  RefreshCw,
  Save,
  Scale,
  Search,
  Settings,
  Share2,
  Sparkles,
  Square,
  Sun,
  X
} from 'lucide-react';
import { LOCALE_OPTIONS, useI18n } from '../../core/i18n';
import { collectWorkbookComments } from '../../core/model/comments';
import { createEmptyWorkbook } from '../../core/model/factory';
import { isFilterActive } from '../../core/model/topicFilter';
import { buildMindFlowyDeepLink, buildSelfHostedWebUrl } from '../../core/sync/deepLink';
import {
  formatShortcutLabel,
  getModPrefix,
  isImeComposingKeyEvent
} from '../../hooks/useKeyboardShortcuts';
import { getEffectiveGitChanges, useGitStore } from '../../store/useGitStore';
import { useRemoteServerStore } from '../../store/useRemoteServerStore';
import { useUIStore, type AppearanceMode } from '../../store/useUIStore';
import { useUpdateStore } from '../../store/useUpdateStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { BrandLogo } from '../common/BrandLogo';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { CollabPresenceBar } from '../collab/CollabPresenceBar';

export const TitleBar: React.FC = () => {
  const { locale, localePref, setLocalePreference, t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const dirty = useWorkbookStore((s) => s.dirty);
  const docOrigin = useWorkbookStore((s) => s.docOrigin);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const profiles = useRemoteServerStore((s) => s.profiles);
  const activeServerId = useRemoteServerStore((s) => s.activeServerId);
  const setDocTitle = useWorkbookStore((s) => s.setDocTitle);
  const saveWorkbook = useWorkbookStore((s) => s.saveWorkbook);
  const openWorkbookFromPicker = useWorkbookStore((s) => s.openWorkbookFromPicker);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);
  const openTabFromWorkbook = useWorkbookStore((s) => s.openTabFromWorkbook);
  const closeCurrentDocument = useWorkbookStore((s) => s.closeCurrentDocument);

  const recentFiles = useWorkspaceStore((s) => s.recentFiles);
  const clearRecents = useWorkspaceStore((s) => s.clearRecents);
  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const chooseWorkspaceDirectory = useWorkspaceStore((s) => s.chooseWorkspaceDirectory);
  const revealEntry = useWorkspaceStore((s) => s.revealEntry);

  const workbench = useUIStore((s) => s.workbench);
  const appearanceMode = useUIStore((s) => s.appearanceMode);
  const setAppearanceMode = useUIStore((s) => s.setAppearanceMode);
  const viewMode = useUIStore((s) => s.viewMode);
  const setViewMode = useUIStore((s) => s.setViewMode);
  const openPitchMode = useUIStore((s) => s.openPitchMode);
  const toggleZenMode = useUIStore((s) => s.toggleZenMode);
  const activeModal = useUIStore((s) => s.activeModal);
  const openModalWindows = useUIStore((s) => s.openModalWindows);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const sidebarTab = useUIStore((s) => s.sidebarTab);
  const setSidebarTab = useUIStore((s) => s.setSidebarTab);
  const toggleWorkspaceSidebar = useUIStore((s) => s.toggleWorkspaceSidebar);
  const toggleGitSidebar = useUIStore((s) => s.toggleGitSidebar);
  const gitStatus = useGitStore((s) => s.status);
  const gitChangeCount = getEffectiveGitChanges(gitStatus).length;
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const setInspectorOpen = useUIStore((s) => s.setInspectorOpen);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const toggleAiPanel = useUIStore((s) => s.toggleAiPanel);
  const commentCenterOpen = useUIStore((s) => s.commentCenterOpen);
  const toggleCommentCenter = useUIStore((s) => s.toggleCommentCenter);
  const openModal = useUIStore((s) => s.openModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);
  const toggleModal = useUIStore((s) => s.toggleModal);
  const updateState = useUpdateStore((s) => s.updateState);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const filterOpen = useUIStore((s) => s.filterOpen);
  const filterCriteria = useUIStore((s) => s.filterCriteria);
  const setFilterOpen = useUIStore((s) => s.setFilterOpen);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);
  const showToast = useUIStore((s) => s.showToast);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const platformKind = useUIStore((s) => s.platformKind);
  const isMaximized = useUIStore((s) => s.isMaximized);
  const isFullScreen = useUIStore((s) => s.isFullScreen);

  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(docTitle);
  const titleEditSettledRef = useRef(false);
  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [langExpanded, setLangExpanded] = useState(false);
  const [menuPos, setMenuPos] = useState<{
    file?: { top: number; left: number };
    more?: { top: number; right: number };
  }>({});
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileDropdownRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const moreDropdownRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDraftTitle(docTitle);
  }, [docTitle]);

  useEffect(() => {
    if (!moreMenuOpen) {
      setLangExpanded(false);
    }
  }, [moreMenuOpen]);

  useEffect(() => {
    if (!fileMenuOpen && !moreMenuOpen) return;

    const updatePositions = () => {
      const next: typeof menuPos = {};
      if (fileMenuOpen && menuRef.current) {
        const r = menuRef.current.getBoundingClientRect();
        next.file = { top: Math.round(r.bottom + 6), left: Math.round(r.left) };
      }
      if (moreMenuOpen && moreMenuRef.current) {
        const r = moreMenuRef.current.getBoundingClientRect();
        next.more = {
          top: Math.round(r.bottom + 6),
          right: Math.max(8, Math.round(window.innerWidth - r.right))
        };
      }
      setMenuPos(next);
    };

    updatePositions();

    const close = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        fileMenuOpen &&
        !menuRef.current?.contains(target) &&
        !fileDropdownRef.current?.contains(target)
      ) {
        setFileMenuOpen(false);
      }
      if (
        moreMenuOpen &&
        !moreMenuRef.current?.contains(target) &&
        !moreDropdownRef.current?.contains(target)
      ) {
        setMoreMenuOpen(false);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setFileMenuOpen(false);
        setMoreMenuOpen(false);
      }
    };

    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', updatePositions);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', updatePositions);
    };
  }, [fileMenuOpen, moreMenuOpen]);

  const portalRoot =
    typeof document !== 'undefined'
      ? document.getElementById('mindflowy-app') || document.body
      : null;

  const commitTitle = () => {
    if (titleEditSettledRef.current) return;
    titleEditSettledRef.current = true;
    setEditingTitle(false);
    const clean = draftTitle.trim();
    if (clean && clean !== docTitle) {
      setDocTitle(clean);
    } else {
      setDraftTitle(docTitle);
    }
  };

  const cancelTitle = () => {
    if (titleEditSettledRef.current) return;
    titleEditSettledRef.current = true;
    setDraftTitle(docTitle);
    setEditingTitle(false);
  };

  const isMacDesktop = platformKind === 'electron' && osPlatform === 'darwin';
  const showMacTrafficLightInset = isMacDesktop && !isFullScreen;
  const isWinLinuxDesktop = platformKind === 'electron' && osPlatform !== 'darwin';
  const modSymbol = getModPrefix(osPlatform);
  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);
  const hasActiveFilter = isFilterActive(filterCriteria);
  const openCommentCount = useMemo(() => {
    if (!hasOpenDocument) return 0;
    return collectWorkbookComments(workbook).filter((entry) => !entry.comment.resolved).length;
  }, [hasOpenDocument, workbook]);
  const hasMoreActiveModal =
    activeModal === 'settings' ||
    activeModal === 'licenses' ||
    activeModal === 'pluginManager' ||
    activeModal === 'shortcuts' ||
    activeModal === 'shareModal' ||
    openModalWindows.includes('settings') ||
    openModalWindows.includes('licenses') ||
    openModalWindows.includes('pluginManager') ||
    openModalWindows.includes('shortcuts');

  const currentLangLabel =
    localePref === 'system'
      ? t('titlebar.languageSystem')
      : LOCALE_OPTIONS.find((l) => l.id === locale)?.nativeName || locale;

  const handleCloseCurrentDocument = () => {
    if (!hasOpenDocument) return;
    setFileMenuOpen(false);
    requestWithDirtyGuard(
      dirty,
      t('unsaved.actionCloseDoc'),
      () => {
        closeCurrentDocument();
        closeAllModals();
        showToast(t('toasts.docClosed'));
      },
      { variant: 'close' }
    );
  };

  const closeDocShortcut = platformKind === 'electron' ? fmtKey('Mod+W') : fmtKey('Mod+Shift+W');

  const menuItemClass =
    'wb-btn w-full px-3 py-2 rounded-ctl text-[13.5px] flex items-center justify-between gap-2 text-left disabled:opacity-40 disabled:pointer-events-none';

  return (
    <header
      className={`drag-region wb-glass-bar absolute top-0 left-0 right-0 z-30 h-[52px] pr-3 flex items-center justify-between gap-2.5 transition-[padding-left] duration-150 ${
        showMacTrafficLightInset ? 'pl-[88px]' : 'pl-3'
      }`}
    >
      {/* Left: Brand, Sidebar/Home toggles, File Menu, Document Title + Save */}
      <div className="flex flex-1 items-center gap-1 min-w-0 overflow-hidden">
        <BrandLogo
          size={24}
          variant={workbench}
          framed={false}
          className="shrink-0 mr-1"
        />

        <div className="no-drag flex items-center gap-1 shrink-0">
          <button
            onClick={() => {
              if (workspaceSidebarOpen && sidebarTab === 'git') {
                setSidebarTab('files');
              } else {
                toggleWorkspaceSidebar();
              }
            }}
            className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
            style={{
              color:
                workspaceSidebarOpen && sidebarTab === 'files'
                  ? 'var(--wb-accent)'
                  : 'var(--wb-text-secondary)',
              background:
                workspaceSidebarOpen && sidebarTab === 'files'
                  ? 'var(--wb-accent-soft)'
                  : undefined
            }}
            title={t('titlebar.toggleWorkspace', { mod: modSymbol })}
          >
            <PanelLeft size={17} />
          </button>

          {platformKind === 'electron' && (
            <button
              onClick={toggleGitSidebar}
              className="wb-btn relative w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{
                color:
                  workspaceSidebarOpen && sidebarTab === 'git'
                    ? 'var(--wb-accent)'
                    : 'var(--wb-text-secondary)',
                background:
                  workspaceSidebarOpen && sidebarTab === 'git'
                    ? 'var(--wb-accent-soft)'
                    : undefined
              }}
              title={
                gitStatus?.isRepo && gitStatus.branch
                  ? `${t('titlebar.toggleGit')} (${gitStatus.branch})`
                  : t('titlebar.toggleGit')
              }
              aria-label={t('titlebar.toggleGit')}
            >
              <GitBranch size={16} />
              {gitStatus?.isRepo && gitChangeCount > 0 && (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ background: '#f59e0b' }}
                />
              )}
            </button>
          )}

          <button
            onClick={() => toggleModal('home')}
            className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
            style={{
              color:
                activeModal === 'home' || openModalWindows.includes('home')
                  ? 'var(--wb-accent)'
                  : 'var(--wb-text-secondary)',
              background:
                activeModal === 'home' || openModalWindows.includes('home')
                  ? 'var(--wb-accent-soft)'
                  : undefined
            }}
            title={t('titlebar.homeLibrary', { shortcut: fmtKey('Mod+Shift+H') })}
            aria-label={t('home.title')}
          >
            <LayoutGrid size={17} />
          </button>
        </div>

        <div className="h-5 w-px mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />

        {/* File Menu Dropdown */}
        <div className="no-drag relative" ref={menuRef}>
          <button
            onClick={() => setFileMenuOpen((v) => !v)}
            className="wb-btn h-8 px-2.5 rounded-ctl text-[13.5px] font-medium whitespace-nowrap flex items-center gap-1.5 shrink-0"
            style={{
              color: fileMenuOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
              background: fileMenuOpen ? 'var(--wb-accent-soft)' : undefined
            }}
          >
            <FileText size={15} />
            <span>{t('titlebar.fileMenu')}</span>
            <ChevronDown size={13} className="opacity-65" />
          </button>

          {fileMenuOpen &&
            portalRoot &&
            menuPos.file &&
            createPortal(
              <div
                ref={fileDropdownRef}
                className="fixed w-[276px] rounded-panel p-1.5 wb-acrylic-menu z-50 mf-animate-in space-y-0.5 overflow-hidden"
                style={{ top: menuPos.file.top, left: menuPos.file.left }}
              >
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('home');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <LayoutGrid size={15} className="opacity-70" /> {t('titlebar.menuHome')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+Shift+H')}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('quickSwitcher');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Search size={15} className="opacity-70" /> {t('titlebar.menuQuickSwitch')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+P')}
                  </span>
                </button>

                <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />

                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openTabFromWorkbook(
                      createEmptyWorkbook(t('defaults.centralTopic')),
                      t('defaults.untitledMap'),
                      undefined,
                      { forceNew: true }
                    );
                    closeAllModals();
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <FilePlus2 size={15} className="opacity-70" /> {t('titlebar.menuNewBlank')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+N')}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('aiGenerate');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Sparkles size={15} className="opacity-70" /> {t('titlebar.menuAiGenerate')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+Shift+G')}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('templates');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <LayoutTemplate size={15} className="opacity-70" /> {t('titlebar.menuNewTemplate')}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    void openWorkbookFromPicker().then((ok) => {
                      if (ok) closeAllModals();
                    });
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <FolderOpen size={15} className="opacity-70" /> {t('titlebar.menuOpenLocal')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+O')}
                  </span>
                </button>

                {workspaceInfo.canChangeRoot && (
                  <button
                    onClick={async () => {
                      setFileMenuOpen(false);
                      const ok = await chooseWorkspaceDirectory();
                      if (ok) showToast(t('toasts.workspaceSwitched'));
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <FolderCog size={15} className="opacity-70" /> {t('titlebar.menuChooseWorkspace')}
                    </span>
                  </button>
                )}

                <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />

                <button
                  disabled={!hasOpenDocument}
                  onClick={() => {
                    setFileMenuOpen(false);
                    void saveWorkbook(false);
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Save size={15} className="opacity-70" /> {t('titlebar.menuSave')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+S')}
                  </span>
                </button>
                <button
                  disabled={!hasOpenDocument}
                  onClick={() => {
                    setFileMenuOpen(false);
                    void saveWorkbook(true);
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <FileDown size={15} className="opacity-70" /> {t('titlebar.menuSaveAs')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+Shift+S')}
                  </span>
                </button>
                <button
                  disabled={!hasOpenDocument}
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('versionHistory');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <History size={15} className="opacity-70" /> {t('titlebar.menuHistory')}
                  </span>
                </button>
                <button
                  disabled={!hasOpenDocument}
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('exportCenter');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Download size={15} className="opacity-70" /> {t('titlebar.menuExport')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+E')}
                  </span>
                </button>

                {platformKind === 'electron' && hasOpenDocument && workbook.filePath && (
                  <button
                    onClick={() => {
                      setFileMenuOpen(false);
                      void revealEntry(workbook.filePath!);
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <ExternalLink size={15} className="opacity-70" /> {t('titlebar.menuReveal')}
                    </span>
                  </button>
                )}

                <button
                  disabled={!hasOpenDocument}
                  onClick={handleCloseCurrentDocument}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <FileX size={15} className="opacity-70" /> {t('titlebar.menuCloseDoc')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {closeDocShortcut}
                  </span>
                </button>

                {recentFiles.length > 0 && (
                  <>
                    <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />
                    <div
                      className="px-2.5 py-1 text-[11px] font-semibold flex items-center justify-between gap-1.5"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      <span className="flex items-center gap-1.5">
                        <Clock size={12} />
                        <span>{t('titlebar.recentFiles')}</span>
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          await clearRecents();
                          showToast(t('toasts.recentsCleared'));
                        }}
                        className="text-[11px] font-medium hover:underline cursor-pointer"
                        style={{ color: 'var(--wb-text-muted)' }}
                      >
                        {t('common.clear')}
                      </button>
                    </div>
                    {recentFiles.slice(0, 5).map((rf) => {
                      const name = rf.split(/[/\\]/).pop() || rf;
                      return (
                        <button
                          key={rf}
                          onClick={() => {
                            setFileMenuOpen(false);
                            void openWorkspaceFile(rf);
                          }}
                          className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center gap-2 text-left truncate"
                          title={rf}
                        >
                          <FileText size={14} className="shrink-0 opacity-60" />
                          <span className="truncate">{name}</span>
                        </button>
                      );
                    })}
                  </>
                )}

                <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('settings');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Settings size={15} className="opacity-70" /> {t('titlebar.menuSettings')}
                  </span>
                  <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {fmtKey('Mod+,')}
                  </span>
                </button>
                <button
                  onClick={() => {
                    setFileMenuOpen(false);
                    openModal('licenses');
                  }}
                  className={menuItemClass}
                >
                  <span className="flex items-center gap-2">
                    <Scale size={15} className="opacity-70" /> {t('titlebar.menuLicenses')}
                  </span>
                </button>
              </div>,
              portalRoot
            )}
        </div>

        {/* Editable Title + .mm Chip + Clean Save State Indicator */}
        {hasOpenDocument ? (
          <>
            <div className="no-drag flex items-center gap-1 min-w-0">
              {editingTitle ? (
                <input
                  autoFocus
                  value={draftTitle}
                  onFocus={() => {
                    titleEditSettledRef.current = false;
                  }}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(e) => {
                    if (isImeComposingKeyEvent(e)) return;
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      commitTitle();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelTitle();
                    }
                  }}
                  className="wb-input h-8 px-2.5 text-[13.5px] font-semibold w-[160px]"
                />
              ) : (
                <button
                  onClick={() => setEditingTitle(true)}
                  className="wb-btn h-8 px-2 rounded-ctl text-[13.5px] font-semibold truncate max-w-[140px] xl:max-w-[180px] 2xl:max-w-[220px] flex items-center gap-1.5 min-w-0"
                  title={
                    workbook.filePath
                      ? t('titlebar.renameDocWithPath', { path: workbook.filePath })
                      : t('titlebar.renameDoc')
                  }
                >
                  <span className="truncate">{docTitle}</span>
                  {docOrigin.scope === 'remote' && (
                    <span
                      className="px-1.5 py-0.5 rounded-chip text-[10.5px] font-medium flex items-center gap-1 shrink-0"
                      style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                      title={docOrigin.spaceName || docOrigin.serverName || t('remote.cloudBadge')}
                    >
                      <Cloud size={11} />
                      <span className="hidden xl:inline max-w-[96px] truncate">
                        {docOrigin.spaceName || t('remote.cloudBadge')}
                      </span>
                    </span>
                  )}
                  {docOrigin.scope === 'remote' && docOrigin.readOnly && (
                    <span
                      className="px-1.5 py-0.5 rounded-chip text-[10.5px] font-medium shrink-0"
                      style={{ background: 'rgba(245, 158, 11, 0.14)', color: '#d97706' }}
                      title={t('teamSpaces.readOnlySaveHint')}
                    >
                      {t('teamSpaces.readOnlyBadge')}
                    </span>
                  )}
                  <span
                    className="hidden 2xl:inline px-1.5 py-0.5 rounded-chip text-[11px] font-mono font-medium shrink-0"
                    style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
                  >
                    .mm
                  </span>
                </button>
              )}
              <span
                className="w-2 h-2 rounded-full shrink-0 transition-colors"
                style={{
                  background: dirty ? 'var(--wb-warning)' : 'var(--wb-success)',
                  opacity: dirty ? 1 : 0.65
                }}
                title={dirty ? t('titlebar.dirtyTooltip') : t('titlebar.cleanTooltip')}
              />
              <button
                type="button"
                onClick={handleCloseCurrentDocument}
                className="wb-btn w-6 h-6 rounded-ctl flex items-center justify-center shrink-0 opacity-65 hover:opacity-100"
                style={{ color: 'var(--wb-text-secondary)' }}
                title={t('titlebar.closeDocTooltip', { shortcut: closeDocShortcut })}
                aria-label={t('titlebar.menuCloseDoc')}
              >
                <X size={13.5} />
              </button>

              {/* Cross-Client Handoff: Desktop <-> Self-Hosted Web */}
              {docOrigin.scope === 'remote' && workbook.filePath && platformKind === 'electron' && (
                <button
                  type="button"
                  onClick={() => {
                    const srv = profiles.find((p) => p.id === (docOrigin.serverId || activeServerId));
                    if (!srv) return;
                    const webUrl = buildSelfHostedWebUrl(srv.url, {
                      spaceId: docOrigin.spaceId || undefined,
                      filePath: workbook.filePath,
                      topicId: selectedTopicIds[0]
                    });
                    if (webUrl) void window.electronAPI?.openExternalUrl?.(webUrl);
                  }}
                  className="wb-btn w-7 h-7 rounded-ctl hidden xl:flex items-center justify-center shrink-0"
                  style={{ color: 'var(--wb-text-secondary)' }}
                  title={t('liveSync.openInWebTooltip')}
                >
                  <ExternalLink size={14} />
                </button>
              )}
              {platformKind === 'server' && workbook.filePath && (
                <button
                  type="button"
                  onClick={() => {
                    const deepLink = buildMindFlowyDeepLink({
                      serverUrl: typeof window !== 'undefined' ? window.location.origin : '',
                      spaceId: docOrigin.spaceId || undefined,
                      filePath: workbook.filePath,
                      topicId: selectedTopicIds[0]
                    });
                    if (typeof window !== 'undefined') {
                      window.location.href = deepLink;
                    }
                  }}
                  className="wb-btn h-7 px-2 rounded-ctl hidden xl:flex items-center gap-1 text-[11.5px] font-medium shrink-0"
                  style={{ color: 'var(--wb-accent)' }}
                  title={t('liveSync.openInDesktopTooltip')}
                >
                  <Monitor size={13} />
                  <span>{t('liveSync.openInDesktopBtn')}</span>
                </button>
              )}
            </div>

            <button
              onClick={() => void saveWorkbook(false)}
              className="no-drag wb-btn h-8 px-2 rounded-ctl text-[13px] font-medium hidden 2xl:flex items-center gap-1.5 shrink-0"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('titlebar.saveTooltip', { mod: modSymbol })}
            >
              <Save size={15} />
              <span>{t('common.save')}</span>
            </button>
          </>
        ) : (
          <span
            className="no-drag px-2 text-[13px] font-medium truncate"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('emptyDoc.noOpenDoc')}
          </span>
        )}
      </div>

      {/* Center: MindMap / Split / Outline / Gantt / Kanban Switch */}
      {hasOpenDocument && (
        <FluidSegmentedControl
          className="no-drag shrink-0"
          variant="rounded"
          size="sm"
          buttonClassName="px-2 xl:px-2.5"
          labelClassName="hidden xl:inline"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { id: 'mindmap', label: t('titlebar.viewMindMap'), title: t('titlebar.viewMindMap'), icon: <Network size={14} /> },
            { id: 'split', label: t('titlebar.viewSplit'), title: t('titlebar.viewSplit'), icon: <Columns2 size={14} /> },
            { id: 'outline', label: t('titlebar.viewOutline'), title: t('titlebar.viewOutline'), icon: <ListTree size={14} /> },
            { id: 'gantt', label: t('titlebar.viewGantt'), title: t('titlebar.viewGantt'), icon: <Calendar size={14} /> },
            { id: 'kanban', label: t('titlebar.viewKanban'), title: t('titlebar.viewKanban'), icon: <Kanban size={14} /> }
          ]}
        />
      )}

      {/* Right: Streamlined Primary Actions + More Menu + Inspector & Window Controls */}
      <div className="flex flex-1 items-center justify-end min-w-max">
        <div className="no-drag flex items-center gap-1 shrink-0">
          <CollabPresenceBar />

          <button
            onClick={() => setSearchOpen(true)}
            className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('titlebar.searchTooltip', { mod: modSymbol })}
            aria-label={t('titlebar.searchTooltip', { mod: modSymbol })}
          >
            <Search size={16} />
          </button>

          {(filterOpen || hasActiveFilter) && (
            <button
              onClick={() => setFilterOpen(!filterOpen)}
              className="wb-btn relative w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{
                color: 'var(--wb-accent)',
                background: 'var(--wb-accent-soft)'
              }}
              title={t('titlebar.filterTooltip', { shortcut: fmtKey('Mod+Shift+L') })}
              aria-label={t('titlebar.moreFilter')}
            >
              <Filter size={15.5} />
              {hasActiveFilter && (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ background: 'var(--wb-accent)' }}
                />
              )}
            </button>
          )}

          {hasOpenDocument && (
            <button
              onClick={toggleCommentCenter}
              className="wb-btn relative w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{
                color: commentCenterOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
                background: commentCenterOpen ? 'var(--wb-accent-soft)' : undefined
              }}
              title={
                openCommentCount > 0
                  ? t('commentCenter.tooltip', { count: openCommentCount })
                  : t('commentCenter.title')
              }
              aria-label={t('commentCenter.title')}
              aria-pressed={commentCenterOpen}
            >
              <MessagesSquare size={15.5} />
              {openCommentCount > 0 && (
                <span
                  className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-1 rounded-full text-[9.5px] font-bold leading-[15px] text-center text-white"
                  style={{ background: 'var(--wb-accent)' }}
                >
                  {openCommentCount > 99 ? '99+' : openCommentCount}
                </span>
              )}
            </button>
          )}

          <button
            onClick={toggleAiPanel}
            className={`wb-btn h-8 px-2 2xl:px-2.5 rounded-ctl text-[13px] font-medium flex items-center gap-1.5 shrink-0 border ${
              aiPanelOpen ? 'wb-btn-active' : 'border-transparent'
            }`}
            style={{
              color: aiPanelOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
            title={t('titlebar.aiAssistantTooltip', { mod: modSymbol })}
          >
            <Sparkles size={15} />
            <span className="hidden 2xl:inline">{t('titlebar.aiAssistant')}</span>
          </button>

          {hasOpenDocument && (
            <button
              onClick={() => toggleModal('exportCenter')}
              className={`h-8 px-2.5 rounded-ctl text-[13px] font-medium whitespace-nowrap flex items-center gap-1.5 shrink-0 ${
                activeModal === 'exportCenter' ? 'wb-btn wb-btn-active border' : 'wb-secondary-btn'
              }`}
              title={`${t('titlebar.export')} (${fmtKey('Mod+E')})`}
            >
              <Download size={15} />
              <span className="hidden lg:inline">{t('titlebar.export')}</span>
            </button>
          )}

          {/* Consolidated More Menu (Pitch, Zen, Filter, Share, Appearance, Language, Plugins, Shortcuts, Settings) */}
          <div className="relative" ref={moreMenuRef}>
            <button
              onClick={() => setMoreMenuOpen((v) => !v)}
              className="wb-btn relative w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
              style={{
                color:
                  moreMenuOpen || hasMoreActiveModal
                    ? 'var(--wb-accent)'
                    : 'var(--wb-text-secondary)',
                background:
                  moreMenuOpen || hasMoreActiveModal ? 'var(--wb-accent-soft)' : undefined
              }}
              title={t('titlebar.moreTooltip')}
              aria-label={t('titlebar.moreTooltip')}
              aria-expanded={moreMenuOpen}
            >
              <MoreHorizontal size={17} />
              {(updateState.status === 'available' || updateState.status === 'downloaded') && (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ background: 'var(--wb-accent)' }}
                />
              )}
            </button>

            {moreMenuOpen &&
              portalRoot &&
              menuPos.more &&
              createPortal(
                <div
                  ref={moreDropdownRef}
                  className="fixed w-[272px] rounded-panel p-1.5 wb-acrylic-menu z-50 mf-animate-in space-y-0.5 overflow-hidden"
                  style={{ top: menuPos.more.top, right: menuPos.more.right }}
                >
                  {/* Inline 3-State Appearance Switcher */}
                  <div className="px-2 pt-1 pb-1.5">
                    <div
                      className="text-[11px] font-semibold mb-1.5 px-0.5"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {t('titlebar.moreAppearance')}
                    </div>
                    <div className="wb-segmented grid grid-cols-3 gap-0.5 p-0.5 rounded-ctl">
                      {(
                        [
                          { id: 'system', icon: <Monitor size={13} />, label: t('titlebar.appearanceSystem') },
                          { id: 'light', icon: <Sun size={13} />, label: t('titlebar.appearanceLight') },
                          { id: 'dark', icon: <Moon size={13} />, label: t('titlebar.appearanceDark') }
                        ] as Array<{ id: AppearanceMode; icon: React.ReactNode; label: string }>
                      ).map((opt) => {
                        const active = appearanceMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setAppearanceMode(opt.id)}
                            className={`h-7 px-1.5 rounded-[6px] text-[11.5px] font-medium flex items-center justify-center gap-1 transition-all cursor-pointer ${
                              active ? 'wb-segmented-pill-active' : 'hover:opacity-90'
                            }`}
                            style={active ? undefined : { color: 'var(--wb-text-secondary)' }}
                            title={opt.label}
                          >
                            {opt.icon}
                            <span className="truncate">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />

                  {/* View & Workflow Tools */}
                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      openPitchMode(0);
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Presentation size={15} className="opacity-70" />
                      <span>{t('titlebar.morePitch')}</span>
                    </span>
                    <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      F5
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      toggleZenMode();
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Maximize2 size={14.5} className="opacity-70" />
                      <span>{t('titlebar.moreZen')}</span>
                    </span>
                    <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {fmtKey('Mod+Shift+F')}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      setFilterOpen(!filterOpen);
                    }}
                    className={menuItemClass}
                    style={hasActiveFilter ? { color: 'var(--wb-accent)' } : undefined}
                  >
                    <span className="flex items-center gap-2">
                      <Filter size={14.5} className={hasActiveFilter ? '' : 'opacity-70'} />
                      <span>{t('titlebar.moreFilter')}</span>
                      {hasActiveFilter && (
                        <span
                          className="px-1.5 py-0.5 rounded-chip text-[10px] font-semibold"
                          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                        >
                          {t('titlebar.filterActiveBadge')}
                        </span>
                      )}
                    </span>
                    <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {fmtKey('Mod+Shift+L')}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      toggleModal('shareModal');
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Share2 size={14.5} className="opacity-70" />
                      <span>{t('titlebar.moreShare')}</span>
                    </span>
                  </button>

                  <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />

                  {/* Expandable Language Selector */}
                  <button
                    type="button"
                    onClick={() => setLangExpanded((v) => !v)}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Globe size={15} className="opacity-70" />
                      <span>{t('titlebar.moreLanguage')}</span>
                    </span>
                    <span
                      className="flex items-center gap-1 text-[11.5px]"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      <span className="max-w-[90px] truncate">{currentLangLabel}</span>
                      <ChevronDown
                        size={12.5}
                        className={`transition-transform duration-150 ${langExpanded ? 'rotate-180' : ''}`}
                      />
                    </span>
                  </button>

                  {langExpanded && (
                    <div
                      className="mx-1.5 my-1 p-1 rounded-ctl space-y-0.5 border"
                      style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setLocalePreference('system');
                          setMoreMenuOpen(false);
                        }}
                        className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between"
                        style={{
                          background: localePref === 'system' ? 'var(--wb-accent-soft)' : undefined,
                          color: localePref === 'system' ? 'var(--wb-accent)' : 'var(--wb-text)'
                        }}
                      >
                        <span className="flex items-center gap-2">
                          <Monitor size={13} />
                          <span>{t('titlebar.languageSystem')}</span>
                        </span>
                        {localePref === 'system' && <Check size={13.5} />}
                      </button>
                      {LOCALE_OPTIONS.map((opt) => {
                        const active = localePref === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => {
                              setLocalePreference(opt.id);
                              setMoreMenuOpen(false);
                            }}
                            className="wb-btn w-full px-2.5 py-1.5 rounded-ctl text-[12.5px] flex items-center justify-between"
                            style={{
                              background: active ? 'var(--wb-accent-soft)' : undefined,
                              color: active ? 'var(--wb-accent)' : 'var(--wb-text)'
                            }}
                          >
                            <span>{opt.nativeName}</span>
                            {active && <Check size={13.5} />}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Plugins, Shortcuts & Settings */}
                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      toggleModal('pluginManager');
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Puzzle size={15} className="opacity-70" />
                      <span>{t('titlebar.pluginsTooltip')}</span>
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      toggleModal('shortcuts');
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Keyboard size={15} className="opacity-70" />
                      <span>{t('titlebar.moreShortcuts')}</span>
                    </span>
                    <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {fmtKey('Mod+/')}
                    </span>
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      openSettingsSection('about');
                      if (
                        updateState.status === 'idle' ||
                        updateState.status === 'error' ||
                        updateState.status === 'up-to-date'
                      ) {
                        void checkForUpdates();
                      }
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <RefreshCw size={15} className="opacity-70 shrink-0" />
                      <span className="truncate">{t('updater.menuCheckUpdates')}</span>
                    </span>
                    {updateState.status === 'available' && updateState.latestRelease && (
                      <span
                        className="px-1.5 py-0.5 rounded-chip text-[10px] font-mono font-semibold shrink-0"
                        style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                      >
                        v{updateState.latestRelease.version}
                      </span>
                    )}
                    {updateState.status === 'downloaded' && (
                      <span
                        className="px-1.5 py-0.5 rounded-chip text-[10px] font-semibold shrink-0"
                        style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--wb-success)' }}
                      >
                        {t('updater.readyShort')}
                      </span>
                    )}
                  </button>

                  <button
                    onClick={() => {
                      setMoreMenuOpen(false);
                      toggleModal('settings');
                    }}
                    className={menuItemClass}
                  >
                    <span className="flex items-center gap-2">
                      <Settings size={15} className="opacity-70" />
                      <span>{t('titlebar.menuSettings')}</span>
                    </span>
                    <span className="wb-shortcut text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {fmtKey('Mod+,')}
                    </span>
                  </button>
                </div>,
                portalRoot
              )}
          </div>

          <div className="h-5 w-px mx-0.5 shrink-0" style={{ background: 'var(--wb-border)' }} />

          <button
            onClick={() => setInspectorOpen(!inspectorOpen)}
            className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center shrink-0"
            style={{
              color: inspectorOpen ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
              background: inspectorOpen ? 'var(--wb-accent-soft)' : undefined
            }}
            title={t('titlebar.inspectorTooltip')}
            aria-label={t('titlebar.inspectorTooltip')}
          >
            <PanelRight size={17} />
          </button>

        {isWinLinuxDesktop && (
          <div
            className="flex items-center gap-0.5 ml-1 pl-1.5 border-l"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <button
              onClick={() => void window.electronAPI?.windowMinimize()}
              className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('titlebar.minimize')}
            >
              <Minus size={15} />
            </button>
            <button
              onClick={() => void window.electronAPI?.windowMaximizeToggle()}
              className="wb-btn w-8 h-8 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={isMaximized ? t('titlebar.restore') : t('titlebar.maximize')}
            >
              <Square size={12} />
            </button>
            <button
              onClick={() => void window.electronAPI?.windowClose()}
              className="wb-btn wb-win-close-btn w-8 h-8 rounded-ctl flex items-center justify-center"
              title={t('titlebar.close')}
            >
              <X size={15} />
            </button>
          </div>
        )}
        </div>
      </div>
    </header>
  );
};
