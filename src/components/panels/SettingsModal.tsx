import React, { useState } from 'react';
import {
  AlertCircle,
  BoxSelect,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FolderCog,
  FolderOpen,
  History,
  Keyboard,
  Loader2,
  Monitor,
  Moon,
  MousePointerClick,
  Move,
  PlugZap,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserCheck,
  X,
  ZoomIn
} from 'lucide-react';
import { AI_PROVIDER_PRESETS, getProviderPreset } from '../../core/ai/providers';
import type { AIOutputLanguage, AIProtocol } from '../../core/ai/types';
import { LOCALE_OPTIONS, useI18n, type LocalePreference } from '../../core/i18n';
import { formatBytes } from '../../core/meta/githubUpdater';
import { getModKeyLabel } from '../../hooks/useKeyboardShortcuts';
import { useAIStore } from '../../store/useAIStore';
import { usePluginStore } from '../../store/usePluginStore';
import {
  useUIStore,
  type AppearanceMode,
  type AutoSnapshotIntervalMin,
  type AutoSnapshotMaxCount,
  type GlassStyle,
  type SettingsSectionId
} from '../../store/useUIStore';
import { useUpdateStore } from '../../store/useUpdateStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { BrandLogo } from '../common/BrandLogo';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SelectControl } from '../common/SelectControl';
import { SwitchControl } from '../common/SwitchControl';
import { CloudSyncPanel } from './CloudSyncPanel';
import { RemoteStorageSettingsPanel } from './RemoteStorageSettingsPanel';

export const SettingsModal: React.FC = () => {
  const { localePref, setLocalePreference, t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const openModal = useUIStore((s) => s.openModal);
  const settingsSection = useUIStore((s) => s.settingsSection);
  const setSettingsSection = useUIStore((s) => s.setSettingsSection);
  const appearanceMode = useUIStore((s) => s.appearanceMode);
  const setAppearanceMode = useUIStore((s) => s.setAppearanceMode);
  const workbench = useUIStore((s) => s.workbench);
  const glassStyle = useUIStore((s) => s.glassStyle);
  const setGlassStyle = useUIStore((s) => s.setGlassStyle);
  const canvasDarkSync = useUIStore((s) => s.canvasDarkSync);
  const setCanvasDarkSync = useUIStore((s) => s.setCanvasDarkSync);
  const showDotGrid = useUIStore((s) => s.showDotGrid);
  const setShowDotGrid = useUIStore((s) => s.setShowDotGrid);
  const showMiniMap = useUIStore((s) => s.showMiniMap);
  const setShowMiniMap = useUIStore((s) => s.setShowMiniMap);
  const wheelMode = useUIStore((s) => s.wheelMode);
  const setWheelMode = useUIStore((s) => s.setWheelMode);
  const dragDetachEnabled = useUIStore((s) => s.dragDetachEnabled);
  const setDragDetachEnabled = useUIStore((s) => s.setDragDetachEnabled);
  const canvasLeftDragMode = useUIStore((s) => s.canvasLeftDragMode);
  const setCanvasLeftDragMode = useUIStore((s) => s.setCanvasLeftDragMode);
  const canvasMiddleDragMode = useUIStore((s) => s.canvasMiddleDragMode);
  const setCanvasMiddleDragMode = useUIStore((s) => s.setCanvasMiddleDragMode);
  const canvasRightClickMode = useUIStore((s) => s.canvasRightClickMode);
  const setCanvasRightClickMode = useUIStore((s) => s.setCanvasRightClickMode);
  const mmIncludeHookDefault = useUIStore((s) => s.mmIncludeHookDefault);
  const setMmIncludeHookDefault = useUIStore((s) => s.setMmIncludeHookDefault);
  const autoSaveEnabled = useUIStore((s) => s.autoSaveEnabled);
  const setAutoSaveEnabled = useUIStore((s) => s.setAutoSaveEnabled);
  const autoSnapshotIntervalMin = useUIStore((s) => s.autoSnapshotIntervalMin);
  const setAutoSnapshotIntervalMin = useUIStore((s) => s.setAutoSnapshotIntervalMin);
  const autoSnapshotMaxCount = useUIStore((s) => s.autoSnapshotMaxCount);
  const setAutoSnapshotMaxCount = useUIStore((s) => s.setAutoSnapshotMaxCount);
  const resetPreferences = useUIStore((s) => s.resetPreferences);
  const showToast = useUIStore((s) => s.showToast);
  const platformKind = useUIStore((s) => s.platformKind);
  const osPlatform = useUIStore((s) => s.osPlatform);

  const workspaceInfo = useWorkspaceStore((s) => s.workspaceInfo);
  const chooseWorkspaceDirectory = useWorkspaceStore((s) => s.chooseWorkspaceDirectory);

  const plugins = usePluginStore((s) => s.plugins);
  const updateState = useUpdateStore((s) => s.updateState);
  const autoCheckUpdates = useUpdateStore((s) => s.autoCheckUpdates);
  const setAutoCheckUpdates = useUpdateStore((s) => s.setAutoCheckUpdates);
  const checkForUpdates = useUpdateStore((s) => s.checkForUpdates);
  const downloadUpdate = useUpdateStore((s) => s.downloadUpdate);
  const cancelDownload = useUpdateStore((s) => s.cancelDownload);
  const installUpdate = useUpdateStore((s) => s.installUpdate);
  const revealDownloaded = useUpdateStore((s) => s.revealDownloaded);
  const openReleasePage = useUpdateStore((s) => s.openReleasePage);
  const enabledPluginCount = plugins.filter((p) => p.enabled).length;

  const aiConfig = useAIStore((s) => s.config);
  const serverAiInfo = useAIStore((s) => s.serverAiInfo);
  const selectProvider = useAIStore((s) => s.selectProvider);
  const updateAiConfig = useAIStore((s) => s.updateConfig);
  const testConnection = useAIStore((s) => s.testConnection);
  const testing = useAIStore((s) => s.testing);
  const testResult = useAIStore((s) => s.testResult);
  const fetchedModels = useAIStore((s) => s.fetchedModels);
  const fetchingModels = useAIStore((s) => s.fetchingModels);
  const fetchModelsError = useAIStore((s) => s.fetchModelsError);
  const hasFetchedModels = useAIStore((s) => s.hasFetchedModels);
  const fetchModels = useAIStore((s) => s.fetchModels);

  const [showApiKey, setShowApiKey] = useState(false);
  const [modelFilter, setModelFilter] = useState('');

  if (activeModal !== 'settings') return null;

  const sections: Array<{
    id: SettingsSectionId;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'appearance',
      label: t('settings.secAppearance'),
      desc: t('settings.secAppearanceDesc'),
      icon: <Monitor size={16} />
    },
    {
      id: 'ai',
      label: t('settings.secAI'),
      desc: t('settings.secAIDesc'),
      icon: <Sparkles size={16} />
    },
    {
      id: 'interaction',
      label: t('settings.secInteraction'),
      desc: t('settings.secInteractionDesc'),
      icon: <MousePointerClick size={16} />
    },
    {
      id: 'storage',
      label: t('settings.secStorage'),
      desc: t('settings.secStorageDesc'),
      icon: <FolderCog size={16} />
    },
    ...(platformKind === 'electron' || platformKind === 'server'
      ? [
          {
            id: 'account' as SettingsSectionId,
            label: t('settings.secAccount'),
            desc: t('settings.secAccountDesc'),
            icon: <UserCheck size={16} />
          }
        ]
      : []),
    {
      id: 'about',
      label: t('settings.secAbout'),
      desc: t('settings.secAboutDesc'),
      icon: <Scale size={16} />
    }
  ];

  const platformDescription =
    platformKind === 'electron'
      ? t('settings.platformElectron', { os: osPlatform })
      : platformKind === 'server'
        ? t('settings.platformServer')
        : t('settings.platformBrowser');

  const currentPreset = getProviderPreset(aiConfig.provider);
  const trimmedModelFilter = modelFilter.trim().toLowerCase();
  const filteredFetchedModels = trimmedModelFilter
    ? fetchedModels.filter((m) => m.toLowerCase().includes(trimmedModelFilter))
    : fetchedModels;

  return (
    <ModalShell
      modalId="settings"
      ariaLabel={t('settings.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 680, height: 500 }}
      maxWidthClass="max-w-4xl"
      heightClass="h-[min(86vh,740px)]"
    >
      <ModalHeader
        icon={<Settings size={17} />}
        title={t('settings.title')}
        subtitle={t('settings.subtitle')}
        onClose={closeModal}
        closeAriaLabel={t('common.close')}
      />

      {/* Body */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-0">
        {/* Left Category Navigation */}
        <nav
          className="wb-well md:col-span-3 border-b md:border-b-0 md:border-r p-2.5 flex md:flex-col gap-1 overflow-x-auto md:overflow-y-auto shrink-0"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          {sections.map((sec) => {
            const active = settingsSection === sec.id;
            return (
              <button
                key={sec.id}
                onClick={() => setSettingsSection(sec.id)}
                className={`wb-btn px-2.5 py-2 rounded-ctl text-left flex items-center gap-2.5 shrink-0 md:w-full ${
                  active ? 'wb-segmented-pill-active' : ''
                }`}
                style={{
                  color: active ? 'var(--wb-seg-accent-text)' : 'var(--wb-text-secondary)'
                }}
              >
                <span className="shrink-0">{sec.icon}</span>
                <div className="min-w-0">
                  <div
                    className={`text-[13px] ${active ? 'font-semibold' : 'font-medium'} truncate`}
                  >
                    {sec.label}
                  </div>
                  <div
                    className="hidden md:block text-[11.5px] truncate"
                    style={{ color: active ? 'var(--wb-text-secondary)' : 'var(--wb-text-muted)' }}
                  >
                    {sec.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Right Settings Pane */}
        <div className="md:col-span-9 p-5 overflow-y-auto flex flex-col gap-4">
          {settingsSection === 'appearance' && (
            <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
              <div className="flex flex-col gap-0.5">
                <h4 className="text-[14px] font-semibold flex items-center gap-2">
                  <Monitor size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                  <span>{t('settings.appearanceTitle')}</span>
                </h4>
                <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('settings.appearanceDesc')}
                </p>
              </div>

              {/* Language Selector */}
              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.languageLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.languageDesc')}
                  </div>
                </div>
                <SelectControl
                  value={localePref}
                  onChange={(val) => setLocalePreference(val as LocalePreference)}
                  className="h-9 text-[13px] font-medium shrink-0 min-w-[156px]"
                  ariaLabel={t('settings.languageLabel')}
                  align="right"
                  options={[
                    { value: 'system', label: t('titlebar.languageSystem') },
                    ...LOCALE_OPTIONS.map((opt) => ({ value: opt.id, label: opt.nativeName }))
                  ]}
                />
              </div>

              {/* 3-State Appearance Mode */}
              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.themeModeLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.themeModeDesc')}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={appearanceMode}
                  onChange={(next) => setAppearanceMode(next as AppearanceMode)}
                  ariaLabel={t('settings.themeModeLabel')}
                  options={[
                    {
                      id: 'system',
                      label: t('titlebar.appearanceSystem'),
                      icon: <Monitor size={14} />
                    },
                    {
                      id: 'light',
                      label: t('titlebar.appearanceLight'),
                      icon: <Sun size={14} />
                    },
                    {
                      id: 'dark',
                      label: t('titlebar.appearanceDark'),
                      icon: <Moon size={14} />
                    }
                  ]}
                />
              </div>

              {/* Frosted Glass Material Intensity */}
              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">
                    {t('settings.glassStyleLabel')}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.glassStyleDesc')}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={glassStyle}
                  onChange={(next) => setGlassStyle(next as GlassStyle)}
                  ariaLabel={t('settings.glassStyleLabel')}
                  options={[
                    { id: 'luminous', label: t('settings.glassLuminous') },
                    { id: 'frosted', label: t('settings.glassFrosted') },
                    { id: 'solid', label: t('settings.glassSolid') }
                  ]}
                />
              </div>

              {/* Smart Dark Canvas Adaptation */}
              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">
                    {t('settings.canvasDarkSyncLabel')}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.canvasDarkSyncDesc')}
                  </div>
                </div>
                <SwitchControl
                  checked={canvasDarkSync}
                  onChange={setCanvasDarkSync}
                  ariaLabel={t('settings.canvasDarkSyncLabel')}
                />
              </div>

              {/* Dot Grid */}
              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.dotGridLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.dotGridDesc')}
                  </div>
                </div>
                <SwitchControl
                  checked={showDotGrid}
                  onChange={setShowDotGrid}
                  ariaLabel={t('settings.dotGridLabel')}
                />
              </div>

              {/* MiniMap */}
              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.miniMapLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.miniMapDesc')}
                  </div>
                </div>
                <SwitchControl
                  checked={showMiniMap}
                  onChange={setShowMiniMap}
                  ariaLabel={t('settings.miniMapLabel')}
                />
              </div>
            </div>
          )}

          {settingsSection === 'ai' && (
            <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
              <div className="flex flex-col gap-0.5">
                <h4 className="text-[14px] font-semibold flex items-center gap-2">
                  <Sparkles size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                  <span>{t('ai.settingsTitle')}</span>
                </h4>
                <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('ai.settingsSubtitle')}
                </p>
              </div>

              {serverAiInfo?.serverManagedAvailable && (
                <div
                  className="p-3.5 rounded-card border flex flex-col gap-2"
                  style={{
                    background: 'var(--wb-surface-muted)',
                    borderColor: 'var(--wb-border)'
                  }}
                >
                  <div className="text-[13px] font-semibold">{t('ai.serverManagedTitle')}</div>
                  <div className="text-[12px]" style={{ color: 'var(--wb-text-secondary)' }}>
                    {t('ai.serverManagedDesc', {
                      provider: serverAiInfo.provider || 'openai',
                      model: serverAiInfo.model || t('ai.modelUnset')
                    })}
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[12.5px] font-medium">{t('ai.useServerManaged')}</span>
                    <SwitchControl
                      size="sm"
                      checked={Boolean(aiConfig.useServerManagedKey)}
                      onChange={(next) => updateAiConfig({ useServerManagedKey: next })}
                      ariaLabel={t('ai.useServerManaged')}
                    />
                  </div>
                </div>
              )}

              {/* Provider Presets Grid */}
              <div className="pt-3 border-t flex flex-col gap-2" style={{ borderColor: 'var(--wb-border)' }}>
                <div className="text-[13px] font-semibold">{t('ai.providerLabel')}</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {AI_PROVIDER_PRESETS.map((preset) => {
                    const active = aiConfig.provider === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => selectProvider(preset.id)}
                        className="wb-btn min-w-0 overflow-hidden p-2.5 rounded-ctl border text-left flex flex-col gap-0.5"
                        style={{
                          borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                          background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)'
                        }}
                      >
                        <div
                          className="w-full text-[12.5px] font-semibold truncate"
                          style={{ color: active ? 'var(--wb-accent)' : 'var(--wb-text)' }}
                        >
                          {preset.name}
                        </div>
                        <div
                          className="w-full text-[11.5px] truncate"
                          style={{ color: 'var(--wb-text-muted)' }}
                        >
                          {preset.description}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Protocol + Base URL */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4 flex flex-col">
                  <label className="text-[12.5px] font-semibold block mb-1.5">
                    {t('ai.protocolLabel')}
                  </label>
                  <SelectControl
                    value={aiConfig.protocol}
                    onChange={(val) => updateAiConfig({ protocol: val as AIProtocol })}
                    className="w-full h-9 text-[13px]"
                    ariaLabel={t('ai.protocolLabel')}
                    options={[
                      { value: 'openai', label: t('ai.protocolOpenAI') },
                      { value: 'anthropic', label: t('ai.protocolAnthropic') }
                    ]}
                  />
                </div>
                <div className="sm:col-span-8 flex flex-col">
                  <label className="text-[12.5px] font-semibold block mb-1.5">
                    {t('ai.baseUrlLabel')}
                  </label>
                  <input
                    value={aiConfig.baseUrl}
                    onChange={(e) => updateAiConfig({ baseUrl: e.target.value })}
                    placeholder={currentPreset.defaultBaseUrl}
                    className="wb-input w-full h-9 px-2.5 rounded-ctl text-[12.5px] font-mono"
                  />
                </div>
              </div>

              {/* API Key */}
              {!aiConfig.useServerManagedKey && (
                <div className="flex flex-col">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[12.5px] font-semibold">{t('ai.apiKeyLabel')}</label>
                    {!currentPreset.requiresApiKey && (
                      <span className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('ai.apiKeyOptional')}
                      </span>
                    )}
                  </div>
                  <div className="wb-input flex items-center gap-2 h-9 px-2.5 rounded-ctl">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={aiConfig.apiKey}
                      onChange={(e) => updateAiConfig({ apiKey: e.target.value })}
                      placeholder={t('ai.apiKeyPlaceholder')}
                      className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] font-mono"
                      style={{ color: 'var(--wb-text)' }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey((v) => !v)}
                      className="wb-btn p-1 rounded-chip shrink-0"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>
              )}

              {/* Model Name + Fetch from API */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[12.5px] font-semibold">{t('ai.modelLabel')}</label>
                  {fetchedModels.length > 0 && (
                    <span className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('ai.fetchedModelsCount', { count: fetchedModels.length })}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <div className="wb-input flex-1 min-w-0 flex items-center gap-1.5 h-9 px-2.5 rounded-ctl">
                    <input
                      autoComplete="off"
                      value={aiConfig.model}
                      onChange={(e) => updateAiConfig({ model: e.target.value })}
                      placeholder={t('ai.modelPlaceholder')}
                      className="flex-1 min-w-0 bg-transparent outline-none text-[12.5px] font-mono"
                      style={{ color: 'var(--wb-text)' }}
                    />
                    {aiConfig.model && (
                      <button
                        type="button"
                        onClick={() => updateAiConfig({ model: '' })}
                        className="wb-btn p-0.5 rounded-chip shrink-0"
                        style={{ color: 'var(--wb-text-muted)' }}
                        aria-label="Clear model"
                      >
                        <X size={13} />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={fetchingModels}
                    onClick={() => {
                      setModelFilter('');
                      void fetchModels();
                    }}
                    className="wb-secondary-btn h-9 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0 disabled:opacity-50"
                  >
                    {fetchingModels ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <RefreshCw size={14} />
                    )}
                    <span>{fetchingModels ? t('ai.fetchingModels') : t('ai.fetchModels')}</span>
                  </button>
                </div>

                {fetchModelsError ? (
                  <div
                    className="mt-2 text-xs flex items-start gap-1.5"
                    style={{ color: 'var(--wb-danger)' }}
                  >
                    <AlertCircle size={14} className="shrink-0 mt-0.5" />
                    <span>{fetchModelsError}</span>
                  </div>
                ) : fetchedModels.length > 0 ? (
                  <div
                    className="mt-2 rounded-card border p-2 flex flex-col gap-2"
                    style={{
                      borderColor: 'var(--wb-border)',
                      background: 'var(--wb-surface-muted)'
                    }}
                  >
                    {fetchedModels.length > 8 && (
                      <div className="wb-input flex items-center gap-1.5 h-7 px-2 rounded-ctl">
                        <Search
                          size={13}
                          style={{ color: 'var(--wb-text-muted)' }}
                          className="shrink-0"
                        />
                        <input
                          value={modelFilter}
                          onChange={(e) => setModelFilter(e.target.value)}
                          placeholder={t('ai.filterModelsPlaceholder')}
                          className="flex-1 min-w-0 bg-transparent outline-none text-xs font-mono"
                          style={{ color: 'var(--wb-text)' }}
                        />
                      </div>
                    )}
                    <div className="max-h-44 overflow-y-auto flex flex-wrap gap-1.5">
                      {filteredFetchedModels.length > 0 ? (
                        filteredFetchedModels.map((m) => {
                          const selected = aiConfig.model === m;
                          return (
                            <button
                              key={m}
                              type="button"
                              onClick={() => updateAiConfig({ model: m })}
                              className="px-2 py-1 rounded-chip border text-[11.5px] font-mono transition-colors text-left"
                              style={{
                                borderColor: selected ? 'var(--wb-accent)' : 'var(--wb-border)',
                                background: selected ? 'var(--wb-accent-soft)' : 'var(--wb-surface)',
                                color: selected ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                              }}
                            >
                              {m}
                            </button>
                          );
                        })
                      ) : (
                        <div className="text-xs py-1 px-1" style={{ color: 'var(--wb-text-muted)' }}>
                          {t('ai.noModelsMatch')}
                        </div>
                      )}
                    </div>
                  </div>
                ) : hasFetchedModels ? (
                  <div className="mt-1.5 text-[11.5px] block" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('ai.noModelsFound')}
                  </div>
                ) : (
                  <div className="mt-1.5 text-[11.5px] block" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('ai.modelManualHint')}
                  </div>
                )}
              </div>

              {/* Temperature + Output Language */}
              <div
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="flex flex-col">
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-[12.5px] font-semibold">
                      {t('ai.temperatureLabel', { val: aiConfig.temperature.toFixed(1) })}
                    </label>
                  </div>
                  <div className="h-9 flex items-center">
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.1}
                      value={aiConfig.temperature}
                      onChange={(e) => updateAiConfig({ temperature: Number(e.target.value) })}
                      className="wb-range w-full accent-[var(--wb-accent)]"
                    />
                  </div>
                </div>

                <div className="flex flex-col">
                  <label className="text-[12.5px] font-semibold block mb-1.5">
                    {t('ai.outputLangLabel')}
                  </label>
                  <SelectControl
                    value={aiConfig.outputLanguage}
                    onChange={(val) =>
                      updateAiConfig({ outputLanguage: val as AIOutputLanguage })
                    }
                    className="w-full h-9 text-[13px]"
                    ariaLabel={t('ai.outputLangLabel')}
                    options={[
                      { value: 'auto-ui', label: t('ai.outputLangAutoUi') },
                      { value: 'auto-map', label: t('ai.outputLangAutoMap') },
                      ...LOCALE_OPTIONS.map((opt) => ({ value: opt.id, label: opt.nativeName }))
                    ]}
                  />
                </div>
              </div>

              {/* Test Connection */}
              <div
                className="pt-3 border-t flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <button
                  disabled={testing}
                  onClick={() => void testConnection()}
                  className="wb-btn h-8 px-3.5 rounded-ctl border text-[12.5px] font-semibold flex items-center gap-1.5 disabled:opacity-50"
                  style={{
                    borderColor: 'var(--wb-accent-border)',
                    background: 'var(--wb-accent-soft)',
                    color: 'var(--wb-accent)'
                  }}
                >
                  {testing ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <PlugZap size={14} />
                  )}
                  <span>{testing ? t('ai.testingConn') : t('ai.testConn')}</span>
                </button>

                {testResult && (
                  <div
                    className="text-[12.5px] font-medium flex items-center gap-1.5"
                    style={{
                      color: testResult.ok ? 'var(--wb-success)' : 'var(--wb-danger)'
                    }}
                  >
                    {testResult.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                    <span>
                      {testResult.ok
                        ? t('ai.testSuccess', { ms: testResult.latencyMs })
                        : t('ai.testFailed', { err: testResult.error || 'Error' })}
                    </span>
                  </div>
                )}
              </div>

              <div className="block text-[11.5px] leading-relaxed" style={{ color: 'var(--wb-text-muted)' }}>
                {t('ai.securityTip')}
              </div>
            </div>
          )}

          {settingsSection === 'interaction' && (
            <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
              <div className="flex flex-col gap-0.5">
                <h4 className="text-[14px] font-semibold flex items-center gap-2">
                  <MousePointerClick size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                  <span>{t('settings.interactionTitle')}</span>
                </h4>
                <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('settings.interactionDesc')}
                </p>
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.wheelModeLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.wheelModeDesc', { mod: getModKeyLabel(osPlatform) })}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={wheelMode}
                  onChange={setWheelMode}
                  ariaLabel={t('settings.wheelModeLabel')}
                  options={[
                    { id: 'zoom', label: t('settings.wheelZoom'), icon: <ZoomIn size={13} /> },
                    { id: 'scroll', label: t('settings.wheelScroll'), icon: <Move size={13} /> }
                  ]}
                />
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">
                    {t('settings.leftDragModeLabel')}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.leftDragModeDesc')}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={canvasLeftDragMode}
                  onChange={setCanvasLeftDragMode}
                  ariaLabel={t('settings.leftDragModeLabel')}
                  options={[
                    {
                      id: 'marquee',
                      label: t('settings.leftDragMarquee'),
                      icon: <BoxSelect size={13} />
                    },
                    { id: 'pan', label: t('settings.leftDragPan'), icon: <Move size={13} /> },
                    {
                      id: 'pan-longpress',
                      label: t('settings.leftDragLongPress'),
                      icon: <Clock size={13} />
                    }
                  ]}
                />
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">
                    {t('settings.middleDragModeLabel')}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.middleDragModeDesc')}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={canvasMiddleDragMode}
                  onChange={setCanvasMiddleDragMode}
                  ariaLabel={t('settings.middleDragModeLabel')}
                  options={[
                    { id: 'pan', label: t('settings.middleDragPan'), icon: <Move size={13} /> },
                    {
                      id: 'marquee',
                      label: t('settings.middleDragMarquee'),
                      icon: <BoxSelect size={13} />
                    },
                    { id: 'none', label: t('settings.middleDragNone'), icon: <X size={13} /> }
                  ]}
                />
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">
                    {t('settings.rightClickModeLabel')}
                  </div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.rightClickModeDesc')}
                  </div>
                </div>
                <FluidSegmentedControl
                  variant="rounded"
                  size="sm"
                  accentActive
                  value={canvasRightClickMode}
                  onChange={setCanvasRightClickMode}
                  ariaLabel={t('settings.rightClickModeLabel')}
                  options={[
                    {
                      id: 'menu',
                      label: t('settings.rightClickMenu'),
                      icon: <MousePointerClick size={13} />
                    },
                    {
                      id: 'pan-or-menu',
                      label: t('settings.rightClickPanOrMenu'),
                      icon: <Move size={13} />
                    },
                    {
                      id: 'native',
                      label: t('settings.rightClickNative'),
                      icon: <Monitor size={13} />
                    }
                  ]}
                />
              </div>

              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.dragDetachLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.dragDetachDesc')}
                  </div>
                </div>
                <SwitchControl
                  checked={dragDetachEnabled}
                  onChange={setDragDetachEnabled}
                  ariaLabel={t('settings.dragDetachLabel')}
                />
              </div>

              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.shortcutsLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.shortcutsDesc')}
                  </div>
                </div>
                <button
                  onClick={() => openModal('shortcuts', { push: true })}
                  className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0"
                >
                  <Keyboard size={14} />
                  <span>{t('settings.shortcutsBtn')}</span>
                </button>
              </div>
            </div>
          )}

          {settingsSection === 'storage' && (
            <div className="flex flex-col gap-4">
              <RemoteStorageSettingsPanel mode="storage" />
              <CloudSyncPanel />

              <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
                <div className="flex flex-col gap-0.5">
                  <h4 className="text-[14px] font-semibold flex items-center gap-2">
                    <FolderCog size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                    <span>{t('settings.storageTitle')}</span>
                  </h4>
                  <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.storageDesc')}
                  </p>
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">{t('settings.defaultFormatLabel')}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.defaultFormatDesc')}
                    </div>
                  </div>
                  <span
                    className="px-2.5 py-1 rounded-chip text-[12px] font-mono font-semibold flex items-center gap-1.5 shrink-0"
                    style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                  >
                    <FileCode2 size={14} />
                    <span>FreeMind .mm (XML 1.0.1)</span>
                  </span>
                </div>

                <div
                  className="flex items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">{t('settings.autoSaveLabel')}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.autoSaveDesc')}
                    </div>
                  </div>
                  <SwitchControl
                    checked={autoSaveEnabled}
                    onChange={setAutoSaveEnabled}
                    ariaLabel={t('settings.autoSaveLabel')}
                  />
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">
                      {t('settings.autoSnapshotIntervalLabel')}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.autoSnapshotIntervalDesc')}
                    </div>
                  </div>
                  <FluidSegmentedControl
                    variant="rounded"
                    size="sm"
                    accentActive
                    value={String(autoSnapshotIntervalMin)}
                    onChange={(next) =>
                      setAutoSnapshotIntervalMin(Number(next) as AutoSnapshotIntervalMin)
                    }
                    ariaLabel={t('settings.autoSnapshotIntervalLabel')}
                    options={[
                      { id: '0', label: t('settings.autoSnapshotOff') },
                      { id: '5', label: t('settings.autoSnapshotMinutes', { count: 5 }) },
                      { id: '10', label: t('settings.autoSnapshotMinutes', { count: 10 }) },
                      { id: '30', label: t('settings.autoSnapshotMinutes', { count: 30 }) }
                    ]}
                  />
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">
                      {t('settings.autoSnapshotMaxCountLabel')}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.autoSnapshotMaxCountDesc')}
                    </div>
                  </div>
                  <FluidSegmentedControl
                    variant="rounded"
                    size="sm"
                    accentActive
                    value={String(autoSnapshotMaxCount)}
                    onChange={(next) =>
                      setAutoSnapshotMaxCount(Number(next) as AutoSnapshotMaxCount)
                    }
                    ariaLabel={t('settings.autoSnapshotMaxCountLabel')}
                    options={[
                      { id: '15', label: t('settings.autoSnapshotCountOption', { count: 15 }) },
                      { id: '30', label: t('settings.autoSnapshotCountOption', { count: 30 }) },
                      { id: '50', label: t('settings.autoSnapshotCountOption', { count: 50 }) }
                    ]}
                  />
                </div>

                <div
                  className="flex items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">{t('settings.mmHookLabel')}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.mmHookDesc')}
                    </div>
                  </div>
                  <SwitchControl
                    checked={mmIncludeHookDefault}
                    onChange={setMmIncludeHookDefault}
                    ariaLabel={t('settings.mmHookLabel')}
                  />
                </div>

                <div
                  className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t"
                  style={{ borderColor: 'var(--wb-border)' }}
                >
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">{t('settings.workspaceDirLabel')}</div>
                    <div
                      className="text-[11.5px] truncate"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      {workspaceInfo.label || platformDescription}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {workspaceInfo.canChangeRoot && (
                      <button
                        onClick={async () => {
                          const ok = await chooseWorkspaceDirectory();
                          if (ok) showToast(t('toasts.workspaceDirUpdated'));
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
                  </div>
                </div>
              </div>
            </div>
          )}

          {settingsSection === 'account' && (
            <div className="flex flex-col gap-4">
              <RemoteStorageSettingsPanel mode="account" />
            </div>
          )}

          {settingsSection === 'about' && (
            <div className="wb-card rounded-card p-4 flex flex-col gap-3.5 overflow-hidden">
              <div className="flex flex-col gap-0.5">
                <h4 className="text-[14px] font-semibold flex items-center gap-2">
                  <Scale size={15} style={{ color: 'var(--wb-text-secondary)' }} />
                  <span>{t('settings.aboutTitle')}</span>
                </h4>
                <p className="text-[12px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('settings.aboutDesc')}
                </p>
              </div>

              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('plugins.title')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.pluginsCount', {
                      enabled: enabledPluginCount,
                      total: plugins.length
                    })}
                  </div>
                </div>
                <button
                  onClick={() => openModal('pluginManager', { push: true })}
                  className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0"
                >
                  <Puzzle size={14} />
                  <span>{t('settings.managePlugins')}</span>
                </button>
              </div>

              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                  <div className="text-[13px] font-semibold">{t('settings.licensesLabel')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('settings.licensesDesc')}
                  </div>
                </div>
                <button
                  onClick={() => openModal('licenses', { push: true })}
                  className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5 shrink-0"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  <Scale size={14} />
                  <span>{t('settings.viewLicenses')}</span>
                  <ChevronRight size={14} />
                </button>
              </div>

              <div
                className="flex items-center justify-between gap-4 pt-3 border-t"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <BrandLogo
                    size={32}
                    variant="dark"
                    framed
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                    <div className="text-[13px] font-semibold">{t('settings.versionLabel')}</div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('settings.versionDesc')}
                    </div>
                  </div>
                </div>
                <span
                  className="text-[12.5px] font-mono font-semibold shrink-0"
                  style={{ color: 'var(--wb-text-secondary)' }}
                >
                  v{updateState.currentVersion}
                </span>
              </div>

              {/* GitHub Releases Self-Updater */}
              <div
                className="pt-3 border-t space-y-3"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold">{t('updater.sectionTitle')}</span>
                      {updateState.status === 'available' && updateState.latestRelease && (
                        <span
                          className="text-[10.5px] font-mono font-semibold px-1.5 py-[1px] rounded-chip"
                          style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                        >
                          v{updateState.latestRelease.version}
                        </span>
                      )}
                      {updateState.status === 'up-to-date' && (
                        <span
                          className="text-[10.5px] font-medium px-1.5 py-[1px] rounded-chip inline-flex items-center gap-1"
                          style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--wb-success)' }}
                        >
                          <CheckCircle2 size={11} />
                          <span>{t('updater.upToDate')}</span>
                        </span>
                      )}
                      {updateState.status === 'downloaded' && (
                        <span
                          className="text-[10.5px] font-medium px-1.5 py-[1px] rounded-chip inline-flex items-center gap-1"
                          style={{ background: 'rgba(16, 185, 129, 0.14)', color: 'var(--wb-success)' }}
                        >
                          <CheckCircle2 size={11} />
                          <span>{t('updater.readyToInstall')}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {updateState.status === 'checking'
                        ? t('updater.checking')
                        : updateState.status === 'available' && updateState.latestRelease
                          ? t('updater.availableDesc', { version: updateState.latestRelease.version })
                          : updateState.status === 'downloading' && updateState.downloadProgress
                            ? t('updater.downloadingDesc', {
                                percent: updateState.downloadProgress.percent,
                                transferred: formatBytes(updateState.downloadProgress.transferred),
                                total: formatBytes(updateState.downloadProgress.total)
                              })
                            : updateState.status === 'downloaded'
                              ? t('updater.downloadedDesc')
                              : updateState.status === 'error'
                                ? updateState.error || t('updater.checkFailed')
                                : t('updater.sectionDesc')}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {updateState.status === 'downloading' ? (
                      <button
                        type="button"
                        onClick={() => void cancelDownload()}
                        className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
                      >
                        <X size={13} />
                        <span>{t('common.cancel')}</span>
                      </button>
                    ) : updateState.status === 'downloaded' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void revealDownloaded()}
                          className="wb-secondary-btn h-8 px-2.5 rounded-ctl text-[12px] font-medium flex items-center gap-1"
                          title={t('updater.revealFile')}
                        >
                          <FolderOpen size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await installUpdate();
                            if (res.ok) {
                              showToast(t('updater.installerLaunched'));
                            } else if (res.error) {
                              showToast(res.error);
                            }
                          }}
                          className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
                        >
                          <Download size={13} />
                          <span>{t('updater.installNow')}</span>
                        </button>
                      </>
                    ) : updateState.status === 'available' && updateState.latestRelease ? (
                      <>
                        {updateState.canSelfDownload && updateState.latestRelease.asset ? (
                          <button
                            type="button"
                            onClick={() => void downloadUpdate()}
                            className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
                          >
                            <Download size={13} />
                            <span>
                              {t('updater.downloadBtn')}
                              {updateState.latestRelease.asset.size > 0
                                ? ` (${formatBytes(updateState.latestRelease.asset.size)})`
                                : ''}
                            </span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void openReleasePage()}
                            className="wb-primary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5"
                          >
                            <ExternalLink size={13} />
                            <span>{t('updater.openGitHub')}</span>
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={updateState.status === 'checking'}
                        onClick={() => void checkForUpdates()}
                        className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {updateState.status === 'checking' ? (
                          <Loader2 size={13} className="animate-spin" />
                        ) : (
                          <RefreshCw size={13} />
                        )}
                        <span>{t('updater.checkNow')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {updateState.status === 'downloading' && updateState.downloadProgress && (
                  <div className="space-y-1">
                    <div
                      className="h-1.5 w-full rounded-full overflow-hidden"
                      style={{ background: 'var(--wb-surface-muted)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all duration-150"
                        style={{
                          width: `${Math.max(4, updateState.downloadProgress.percent)}%`,
                          background: 'var(--wb-accent)'
                        }}
                      />
                    </div>
                    {updateState.downloadProgress.bytesPerSecond > 0 && (
                      <div
                        className="text-[11px] font-mono text-right"
                        style={{ color: 'var(--wb-text-muted)' }}
                      >
                        {formatBytes(updateState.downloadProgress.bytesPerSecond)}/s
                      </div>
                    )}
                  </div>
                )}

                {updateState.latestRelease?.hasUpdate && updateState.latestRelease.notes && (
                  <div
                    className="p-2.5 rounded-ctl border space-y-1.5"
                    style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11.5px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
                        {t('updater.releaseNotes', { version: updateState.latestRelease.version })}
                      </span>
                      <button
                        type="button"
                        onClick={() => void openReleasePage()}
                        className="text-[11px] font-medium hover:underline flex items-center gap-1"
                        style={{ color: 'var(--wb-accent)' }}
                      >
                        <span>{t('updater.viewOnGitHub')}</span>
                        <ExternalLink size={11} />
                      </button>
                    </div>
                    <pre
                      className="text-[11.5px] whitespace-pre-wrap font-sans max-h-32 overflow-y-auto leading-relaxed"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      {updateState.latestRelease.notes}
                    </pre>
                  </div>
                )}

                <div className="flex items-center justify-between gap-4 pt-1">
                  <div className="min-w-0 flex-1">
                    <div className="text-[12.5px] font-medium">{t('updater.autoCheckLabel')}</div>
                    <div className="text-[11px]" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('updater.autoCheckDesc')}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void openReleasePage()}
                      className="text-[11.5px] hover:underline flex items-center gap-1 mr-1"
                      style={{ color: 'var(--wb-text-muted)' }}
                    >
                      <span>GitHub Releases</span>
                      <ExternalLink size={11} />
                    </button>
                    <SwitchControl
                      checked={autoCheckUpdates}
                      onChange={setAutoCheckUpdates}
                      ariaLabel={t('updater.autoCheckLabel')}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <ModalFooter>
        <button
          onClick={() => {
            resetPreferences();
            showToast(t('toasts.resetDefaults'));
          }}
          className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
          style={{ color: 'var(--wb-text-secondary)' }}
        >
          <RotateCcw size={14} />
          <span>{t('settings.resetDefaults')}</span>
        </button>
        <button
          onClick={closeModal}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-semibold"
        >
          {t('common.done')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
