import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Copy,
  ExternalLink,
  FilePlus2,
  FileText,
  Folder,
  FolderCog,
  FolderOpen,
  FolderPlus,
  History,
  LayoutGrid,
  LayoutTemplate,
  RefreshCw,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  getLocalizedStructureName,
  getLocalizedTemplateMeta,
  useI18n
} from '../../core/i18n';
import {
  createDefaultSheet,
  createEmptyWorkbook,
  createWorkbookFromTemplate,
  TEMPLATE_LIST
} from '../../core/model/factory';
import type { StructureType } from '../../core/model/types';
import { getAllThemes } from '../../core/themes/presets';
import { useUIStore } from '../../store/useUIStore';
import { useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { useModalWindowContext } from '../common/ModalWindowContext';
import { StructureMiniSvg } from '../common/StructureMiniSvg';
import { dispatchMainWindowAction } from '../../window/windowSync';

export { StructureMiniSvg };

const QUICK_STRUCTURE_META: Array<{ id: StructureType; color: string }> = [
  { id: 'mind-map', color: '#007aff' },
  { id: 'logic-right', color: '#0284c7' },
  { id: 'org-down', color: '#059669' },
  { id: 'fishbone-left', color: '#d97706' },
  { id: 'timeline-horizontal', color: '#475569' }
];

export const HomeDashboardModal: React.FC = () => {
  const { locale, t, formatDate } = useI18n();
  const { isStandaloneWindow } = useModalWindowContext();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const openModal = useUIStore((s) => s.openModal);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);
  const showToast = useUIStore((s) => s.showToast);
  const platformKind = useUIStore((s) => s.platformKind);

  const docTitle = useWorkbookStore((s) => s.docTitle);
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const dirty = useWorkbookStore((s) => s.dirty);
  const loadWorkbook = useWorkbookStore((s) => s.loadWorkbook);
  const openWorkbookFromPicker = useWorkbookStore((s) => s.openWorkbookFromPicker);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);

  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const entries = useWorkspaceStore((s) => s.entries);
  const recentFiles = useWorkspaceStore((s) => s.recentFiles);
  const favoritePaths = useWorkspaceStore((s) => s.favoritePaths);
  const loading = useWorkspaceStore((s) => s.loading);
  const activeFolderRelPath = useWorkspaceStore((s) => s.activeFolderRelPath);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const chooseWorkspaceDirectory = useWorkspaceStore((s) => s.chooseWorkspaceDirectory);
  const createFolder = useWorkspaceStore((s) => s.createFolder);
  const duplicateFile = useWorkspaceStore((s) => s.duplicateFile);
  const deleteEntry = useWorkspaceStore((s) => s.deleteEntry);
  const revealEntry = useWorkspaceStore((s) => s.revealEntry);
  const toggleFavorite = useWorkspaceStore((s) => s.toggleFavorite);
  const removeRecent = useWorkspaceStore((s) => s.removeRecent);
  const clearRecents = useWorkspaceStore((s) => s.clearRecents);
  const setActiveFolderRelPath = useWorkspaceStore((s) => s.setActiveFolderRelPath);

  const [activeTab, setActiveTab] = useState<'workspace' | 'favorites' | 'recents' | 'templates'>('workspace');
  const [query, setQuery] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [folderDraft, setFolderDraft] = useState('');
  const [confirmDeletePath, setConfirmDeletePath] = useState<string | null>(null);

  const themes = useMemo(() => getAllThemes(), []);
  const q = query.trim().toLowerCase();

  const currentFolderEntries = useMemo(() => {
    if (q) {
      return entries.filter(
        (e) => e.name.toLowerCase().includes(q) || e.relPath.toLowerCase().includes(q)
      );
    }
    return entries.filter((e) => {
      const parts = e.relPath.split('/');
      const parent = parts.slice(0, -1).join('/');
      return parent === activeFolderRelPath;
    });
  }, [activeFolderRelPath, entries, q]);

  const favoriteFiles = useMemo(
    () =>
      entries.filter(
        (e) =>
          e.kind === 'file' &&
          (favoritePaths.includes(e.path) || favoritePaths.includes(e.relPath))
      ),
    [entries, favoritePaths]
  );

  if (activeModal !== 'home') return null;

  const handleQuickCreateStructure = (structure: StructureType, label: string) => {
    if (isStandaloneWindow) {
      dispatchMainWindowAction({
        type: 'doc:create-structure',
        structure,
        label,
        closeHome: true
      });
      return;
    }
    requestWithDirtyGuard(dirty, t('unsaved.actionCreateStructure', { name: label }), () => {
      const wb = createEmptyWorkbook(t('defaults.centralTopic'));
      wb.sheets[0] = createDefaultSheet(label, structure);
      loadWorkbook(wb, t('home.untitledStructure', { label }));
      closeAllModals();
      showToast(t('toasts.createdQuickStructure', { name: label }));
    });
  };

  const handleCreateFromTemplate = (tplId: string, tplName: string) => {
    if (isStandaloneWindow) {
      dispatchMainWindowAction({
        type: 'doc:create-template',
        templateId: tplId,
        templateName: tplName,
        closeHome: true
      });
      return;
    }
    requestWithDirtyGuard(dirty, t('unsaved.actionFromTemplate', { name: tplName }), () => {
      const wb = createWorkbookFromTemplate(tplId);
      loadWorkbook(wb, tplName);
      closeAllModals();
      showToast(t('toasts.createdFromTemplate', { name: tplName }));
    });
  };

  const handleOpenFile = (targetPath: string, name: string) => {
    if (isStandaloneWindow) {
      dispatchMainWindowAction({
        type: 'doc:open-workspace-file',
        targetPath,
        name,
        closeHome: true
      });
      return;
    }
    requestWithDirtyGuard(dirty, t('unsaved.actionOpenFile', { name }), async () => {
      await openWorkspaceFile(targetPath);
    });
  };

  return (
    <ModalShell
      modalId="home"
      ariaLabel={t('home.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 700, height: 520 }}
      maxWidthClass="max-w-5xl"
      heightClass="h-[min(88vh,780px)]"
    >
      <ModalHeader
        icon={<LayoutGrid size={16} />}
        title={t('home.title')}
        subtitle={t('home.workspaceLabel', { label: workspaceInfo.label })}
        onClose={closeModal}
        closeAriaLabel={t('home.closeLibraryAria')}
        actions={
          <>
            {workspaceInfo.canChangeRoot && (
              <button
                onClick={async () => {
                  const ok = await chooseWorkspaceDirectory();
                  if (ok) showToast(t('toasts.workspaceChanged'));
                }}
                className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <FolderCog size={14} />
                <span>{t('home.changeDir')}</span>
              </button>
            )}
            <button
              onClick={() => openModal('versionHistory', { push: true })}
              className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <History size={14} />
              <span>{t('home.history')}</span>
            </button>
            <button
              onClick={() => {
                if (isStandaloneWindow) {
                  dispatchMainWindowAction({ type: 'doc:open-picker', closeHome: true });
                  return;
                }
                requestWithDirtyGuard(dirty, t('unsaved.actionOpenPicker'), async () => {
                  const ok = await openWorkbookFromPicker();
                  if (ok) closeAllModals();
                });
              }}
              className="wb-primary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
            >
              <Upload size={14} />
              <span>{t('home.openLocal')}</span>
            </button>
          </>
        }
      />

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-4">
        {/* Quick Create By Structure */}
        <div>
          <div className="flex items-center justify-between mb-2.5">
            <h4
              className="text-[11.5px] font-semibold uppercase tracking-wider"
              style={{ color: 'var(--wb-text-muted)' }}
            >
              {t('home.quickCreate')}
            </h4>
            <button
              onClick={() => setActiveTab('templates')}
              className="text-[12.5px] font-medium hover:underline flex items-center gap-1"
              style={{ color: 'var(--wb-accent)' }}
            >
              <LayoutTemplate size={13} />
              <span>{t('home.browseTemplates', { count: TEMPLATE_LIST.length })}</span>
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2.5">
            {QUICK_STRUCTURE_META.map((st) => {
              const label = t(`structures.quick.${st.id}.label` as Parameters<typeof t>[0]);
              const desc = t(`structures.quick.${st.id}.desc` as Parameters<typeof t>[0]);
              return (
                <button
                  key={st.id}
                  onClick={() => handleQuickCreateStructure(st.id, label)}
                  className="wb-card wb-card-interactive p-3 rounded-card text-left flex flex-col items-start gap-2 overflow-hidden cursor-pointer"
                >
                  <div
                    className="w-full h-14 rounded-ctl flex items-center justify-center"
                    style={{ background: 'var(--wb-surface-muted)' }}
                  >
                    <StructureMiniSvg structure={st.id} accent={st.color} width={76} height={44} />
                  </div>
                  <div>
                    <div className="text-[13px] font-semibold">{label}</div>
                    <div className="text-[11.5px] mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                      {desc}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Calm Neutral AI Create Strip */}
        <div className="wb-card rounded-card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles size={16} className="shrink-0" style={{ color: 'var(--wb-accent)' }} />
            <div className="min-w-0">
              <div className="text-[13px] font-semibold">{t('home.aiCreateBannerTitle')}</div>
              <div className="text-[12px] mt-0.5" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('home.aiCreateBannerDesc')}
              </div>
            </div>
          </div>
          <button
            onClick={() => openModal('aiGenerate', { push: true })}
            className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0"
          >
            <Sparkles size={14} />
            <span>{t('home.aiCreateBtn')}</span>
          </button>
        </div>

        {/* Workspace Files & Templates Browser */}
        <div className="wb-card rounded-card p-4 space-y-3.5">
          {/* Tabs & Search Toolbar */}
          <div
            className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <FluidSegmentedControl
              variant="rounded"
              size="sm"
              value={activeTab}
              onChange={(next) => setActiveTab(next as typeof activeTab)}
              options={[
                {
                  id: 'workspace',
                  icon: <Folder size={13} />,
                  label: t('home.tabWorkspace', {
                    count: entries.filter((e) => e.kind === 'file').length
                  })
                },
                {
                  id: 'favorites',
                  icon: <Star size={13} />,
                  label: t('home.tabFavorites', { count: favoriteFiles.length })
                },
                {
                  id: 'recents',
                  icon: <Clock size={13} />,
                  label: t('home.tabRecents', { count: recentFiles.length })
                },
                {
                  id: 'templates',
                  icon: <LayoutTemplate size={13} />,
                  label: t('home.tabTemplates', { count: TEMPLATE_LIST.length })
                }
              ]}
            />

            <div className="flex items-center gap-1.5">
              {activeTab === 'workspace' && (
                <>
                  <button
                    onClick={() => {
                      setCreatingFolder(true);
                      setFolderDraft('');
                    }}
                    className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
                  >
                    <FolderPlus size={14} />
                    <span>{t('sidebar.newFolder')}</span>
                  </button>
                  <button
                    onClick={() => void refreshWorkspace()}
                    className="wb-secondary-btn w-8 h-8 rounded-ctl flex items-center justify-center"
                    title={t('common.refresh')}
                  >
                    <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                  </button>
                </>
              )}

              <div className="wb-input h-8 flex items-center gap-1.5 px-2.5">
                <Search size={14} style={{ color: 'var(--wb-text-muted)' }} />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && query) {
                      e.stopPropagation();
                      setQuery('');
                    }
                  }}
                  placeholder={t('home.searchPlaceholder')}
                  className="wb-input-bare bg-transparent outline-none text-[12.5px] w-44"
                  style={{ color: 'var(--wb-text)' }}
                />
              </div>
            </div>
          </div>

          {/* Folder Breadcrumb & New Folder Bar */}
          {activeTab === 'workspace' && (activeFolderRelPath || creatingFolder) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => setActiveFolderRelPath('')}
                  className="font-semibold hover:underline"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('home.rootDir')}
                </button>
                {activeFolderRelPath && (
                  <>
                    <span style={{ color: 'var(--wb-text-muted)' }}>/</span>
                    <span className="font-semibold">{activeFolderRelPath}</span>
                  </>
                )}
              </div>

              {creatingFolder && (
                <div className="flex items-center gap-1.5">
                  <input
                    autoFocus
                    value={folderDraft}
                    onChange={(e) => setFolderDraft(e.target.value)}
                    onKeyDown={async (e) => {
                      if (e.key === 'Enter' && folderDraft.trim()) {
                        const rel = activeFolderRelPath
                          ? `${activeFolderRelPath}/${folderDraft.trim()}`
                          : folderDraft.trim();
                        await createFolder(rel);
                        setCreatingFolder(false);
                      } else if (e.key === 'Escape') {
                        e.stopPropagation();
                        setCreatingFolder(false);
                      }
                    }}
                    placeholder={t('home.newFolderNamePlaceholder')}
                    className="wb-input h-8 px-2.5 text-[12.5px]"
                  />
                  <button
                    onClick={async () => {
                      if (!folderDraft.trim()) return;
                      const rel = activeFolderRelPath
                        ? `${activeFolderRelPath}/${folderDraft.trim()}`
                        : folderDraft.trim();
                      await createFolder(rel);
                      setCreatingFolder(false);
                    }}
                    className="wb-primary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium"
                  >
                    {t('common.create')}
                  </button>
                  <button
                    onClick={() => setCreatingFolder(false)}
                    className="wb-btn h-8 px-2.5 rounded-ctl text-[12.5px]"
                  >
                    {t('common.cancel')}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 1: WORKSPACE */}
          {activeTab === 'workspace' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {currentFolderEntries.map((ent) => {
                const isDir = ent.kind === 'directory';
                const isFav =
                  favoritePaths.includes(ent.path) || favoritePaths.includes(ent.relPath);
                const isConfirming = confirmDeletePath === ent.path;

                return (
                  <div
                    key={ent.path}
                    onClick={() => {
                      if (isConfirming) return;
                      if (isDir) setActiveFolderRelPath(ent.relPath);
                      else handleOpenFile(ent.path, ent.name);
                    }}
                    className="group wb-card wb-card-interactive p-3.5 rounded-card flex flex-col justify-between gap-2.5 cursor-pointer"
                    style={{ background: 'var(--wb-well)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-ctl flex items-center justify-center shrink-0"
                          style={{
                            background: isDir
                              ? 'rgba(245,158,11,0.12)'
                              : 'var(--wb-accent-soft)',
                            color: isDir ? '#f59e0b' : 'var(--wb-accent)'
                          }}
                        >
                          {isDir ? <FolderOpen size={17} /> : <FileText size={17} />}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold truncate" title={ent.name}>
                            {isDir ? ent.name : ent.name.replace(/\.[^.]+$/, '')}
                          </div>
                          <div
                            className="text-[11.5px] truncate mt-0.5"
                            style={{ color: 'var(--wb-text-muted)' }}
                          >
                            {isDir
                              ? t('home.folderDesc', { path: ent.relPath })
                              : `${(ent.size / 1024).toFixed(1)} KB · ${formatDate(ent.updatedAt)}`}
                          </div>
                        </div>
                      </div>

                      {!isDir && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavorite(ent.path);
                          }}
                          className="wb-btn p-1 rounded-chip"
                          style={{ color: isFav ? '#f59e0b' : 'var(--wb-text-muted)' }}
                          title={isFav ? t('sidebar.unfavorite') : t('sidebar.addFavoriteShort')}
                        >
                          <Star size={14} fill={isFav ? '#f59e0b' : 'none'} />
                        </button>
                      )}
                    </div>

                    {isConfirming ? (
                      <div
                        className="flex items-center justify-between pt-2 border-t text-[11.5px]"
                        style={{ borderColor: 'var(--wb-border)' }}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span className="font-semibold" style={{ color: 'var(--wb-danger)' }}>
                          {t('home.confirmDeleteItem')}
                        </span>
                        <div className="flex gap-1">
                          <button
                            onClick={() => setConfirmDeletePath(null)}
                            className="wb-btn px-2 py-0.5 rounded-chip border"
                            style={{ borderColor: 'var(--wb-border)' }}
                          >
                            {t('common.cancel')}
                          </button>
                          <button
                            onClick={async () => {
                              setConfirmDeletePath(null);
                              await deleteEntry(ent.path);
                              showToast(t('toasts.deletedEntry', { name: ent.name }));
                            }}
                            className="px-2 py-0.5 rounded-chip text-white font-medium"
                            style={{ background: 'var(--wb-danger)' }}
                          >
                            {t('common.confirm')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div
                        className="flex items-center justify-between pt-2 border-t text-[11.5px]"
                        style={{ borderColor: 'var(--wb-border)' }}
                      >
                        <span
                          className="px-1.5 py-[1px] rounded-chip font-mono text-[10.5px]"
                          style={{
                            background: 'var(--wb-surface)',
                            color: 'var(--wb-text-secondary)'
                          }}
                        >
                          {isDir ? t('home.dirBadge') : ent.ext || '.mm'}
                        </span>
                        <div
                          className="flex items-center gap-0.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {!isDir && (
                            <button
                              onClick={async () => {
                                const res = await duplicateFile(ent.path);
                                if (res) showToast(t('toasts.duplicatedFile', { name: res.newName }));
                              }}
                              className="wb-btn p-1 rounded-chip"
                              title={t('common.duplicate')}
                            >
                              <Copy size={13} />
                            </button>
                          )}
                          {platformKind === 'electron' && (
                            <button
                              onClick={() => void revealEntry(ent.path)}
                              className="wb-btn p-1 rounded-chip"
                              title={t('titlebar.menuReveal')}
                            >
                              <ExternalLink size={13} />
                            </button>
                          )}
                          <button
                            onClick={() => setConfirmDeletePath(ent.path)}
                            className="wb-btn p-1 rounded-chip"
                            style={{ color: 'var(--wb-danger)' }}
                            title={t('common.delete')}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {currentFolderEntries.length === 0 && (
                <div
                  className="col-span-full py-10 text-center space-y-2.5 rounded-card border border-dashed"
                  style={{
                    borderColor: 'var(--wb-border)',
                    color: 'var(--wb-text-muted)'
                  }}
                >
                  <Folder size={26} className="mx-auto opacity-45" />
                  <div className="text-[12.5px]">{t('home.emptyDir')}</div>
                  <button
                    onClick={() =>
                      handleQuickCreateStructure(
                        'mind-map',
                        getLocalizedStructureName('mind-map', locale)
                      )
                    }
                    className="wb-primary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium inline-flex items-center gap-1.5"
                  >
                    <FilePlus2 size={14} />
                    <span>{t('home.createFirstMap')}</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: FAVORITES */}
          {activeTab === 'favorites' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {favoriteFiles.map((ent) => (
                <div
                  key={ent.path}
                  onClick={() => handleOpenFile(ent.path, ent.name)}
                  className="wb-btn p-3 rounded-card border flex items-center justify-between gap-2.5 cursor-pointer"
                  style={{
                    background: 'var(--wb-well)',
                    borderColor: 'var(--wb-border)'
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Star size={15} fill="#f59e0b" color="#f59e0b" className="shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold truncate">
                        {ent.name.replace(/\.[^.]+$/, '')}
                      </div>
                      <div className="text-[11.5px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
                        {ent.relPath}
                      </div>
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavorite(ent.path);
                    }}
                    className="wb-btn text-[11.5px] px-2 py-1 rounded-chip"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {t('sidebar.unfavorite')}
                  </button>
                </div>
              ))}
              {favoriteFiles.length === 0 && (
                <div className="col-span-full py-10 text-center text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('home.emptyFavorites')}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: RECENTS */}
          {activeTab === 'recents' && (
            <div className="space-y-2.5">
              {recentFiles.length > 0 && (
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('sidebar.recentCount', { count: recentFiles.length })}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await clearRecents();
                      showToast(t('toasts.recentsCleared'));
                    }}
                    className="wb-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 border"
                    style={{
                      color: 'var(--wb-text-secondary)',
                      borderColor: 'var(--wb-border)'
                    }}
                  >
                    <Trash2 size={13} />
                    <span>{t('home.clearRecents')}</span>
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {recentFiles.map((rf) => {
                  const name = rf.split(/[/\\]/).pop() || rf;
                  return (
                    <div
                      key={rf}
                      onClick={() => handleOpenFile(rf, name)}
                      className="wb-btn group p-3 rounded-card border flex items-center justify-between gap-2.5 cursor-pointer"
                      style={{
                        background: 'var(--wb-well)',
                        borderColor: 'var(--wb-border)'
                      }}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock size={15} style={{ color: 'var(--wb-accent)' }} className="shrink-0" />
                        <div className="min-w-0">
                          <div className="text-[13px] font-semibold truncate">{name}</div>
                          <div className="text-[11.5px] truncate" style={{ color: 'var(--wb-text-muted)' }}>
                            {rf}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[12px] font-medium" style={{ color: 'var(--wb-accent)' }}>
                          {t('common.open')}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void removeRecent(rf);
                          }}
                          className="wb-btn w-6 h-6 rounded-chip flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
                          style={{ color: 'var(--wb-text-muted)' }}
                          title={t('home.removeRecentTooltip')}
                          aria-label={t('home.removeRecentTooltip')}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {recentFiles.length === 0 && (
                  <div className="col-span-full py-10 text-center text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('home.emptyRecents')}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: TEMPLATES */}
          {activeTab === 'templates' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5">
              {TEMPLATE_LIST.filter((tpl) => {
                if (!q) return true;
                const meta = getLocalizedTemplateMeta(tpl, locale);
                return (
                  meta.name.toLowerCase().includes(q) ||
                  meta.description.toLowerCase().includes(q) ||
                  tpl.name.toLowerCase().includes(q) ||
                  tpl.description.toLowerCase().includes(q)
                );
              }).map((tpl) => {
                const theme = themes.find((th) => th.id === tpl.themeId) || themes[0];
                const meta = getLocalizedTemplateMeta(tpl, locale);
                return (
                  <button
                    key={tpl.id}
                    onClick={() => handleCreateFromTemplate(tpl.id, meta.name)}
                    className="wb-card wb-card-interactive p-3 rounded-card text-left flex flex-col justify-between gap-2.5 overflow-hidden cursor-pointer"
                    style={{ background: 'var(--wb-well)' }}
                  >
                    <div className="space-y-2 w-full">
                      <div
                        className="w-full h-22 rounded-ctl border flex items-center justify-center relative overflow-hidden"
                        style={{
                          background: theme.backgroundColor,
                          borderColor: 'var(--wb-border)'
                        }}
                      >
                        <StructureMiniSvg
                          structure={tpl.structure}
                          accent={theme.root.fill}
                          width={76}
                          height={44}
                        />
                        <div className="absolute bottom-1.5 right-2 flex -space-x-1">
                          {theme.palette.slice(0, 4).map((c, idx) => (
                            <span
                              key={idx}
                              className="w-2.5 h-2.5 rounded-full border border-white/70"
                              style={{ background: c }}
                            />
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1.5">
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
                        className="text-[11.5px] leading-relaxed"
                        style={{ color: 'var(--wb-text-secondary)' }}
                      >
                        {meta.description}
                      </p>
                    </div>

                    <div
                      className="text-[12px] font-medium pt-2 border-t flex items-center justify-between w-full"
                      style={{
                        borderColor: 'var(--wb-border)',
                        color: 'var(--wb-accent)'
                      }}
                    >
                      <span>{t('home.useTemplate')}</span>
                      <ArrowRight size={13} />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <ModalFooter>
        <div className="flex items-center gap-2 min-w-0 text-[12.5px]">
          {hasOpenDocument ? (
            <>
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ background: dirty ? 'var(--wb-warning)' : 'var(--wb-success)' }}
              />
              <span className="truncate" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('home.currentEditing')}
                <span className="font-semibold" style={{ color: 'var(--wb-text)' }}>{docTitle}</span>
                {dirty ? t('home.unsavedSuffix') : ''}
              </span>
            </>
          ) : (
            <span className="truncate" style={{ color: 'var(--wb-text-muted)' }}>
              {t('emptyDoc.noOpenDoc')}
            </span>
          )}
        </div>
        <button
          onClick={closeModal}
          className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium shrink-0"
        >
          {hasOpenDocument ? t('home.backToMap') : t('common.close')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
