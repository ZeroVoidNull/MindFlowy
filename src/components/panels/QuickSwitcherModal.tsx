import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckSquare,
  Clock,
  Columns2,
  Download,
  FileSearch,
  FileText,
  FileX,
  Filter,
  Focus,
  GitCompare,
  History,
  Kanban,
  Keyboard,
  LayoutTemplate,
  ListTree,
  Loader2,
  Maximize2,
  MessageSquare,
  MessagesSquare,
  Network,
  Paintbrush,
  Palette,
  Presentation,
  Puzzle,
  RefreshCw,
  Search,
  Settings,
  Share2,
  Sparkles,
  Star,
  StickyNote,
  Tag,
  Terminal,
  Wand2,
  X
} from 'lucide-react';
import {
  getLocalizedStructureName,
  getLocalizedTemplateMeta,
  getLocalizedThemeMeta,
  useI18n
} from '../../core/i18n';
import { createWorkbookFromTemplate, TEMPLATE_LIST } from '../../core/model/factory';
import type { StructureType } from '../../core/model/types';
import {
  extractDocSearchIndex,
  resolveSearchHitTarget,
  searchWorkspaceIndex,
  type WorkspaceDocIndexEntry,
  type WorkspaceSearchField,
  type WorkspaceSearchHit
} from '../../core/model/workspaceSearch';
import { getAllThemes } from '../../core/themes/presets';
import { formatShortcutLabel, isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { useUpdateStore } from '../../store/useUpdateStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { useWorkspaceStore } from '../../store/useWorkspaceStore';
import { ModalShell, useModalDragHandleProps } from '../common/ModalShell';

const QuickSwitcherHeaderBar: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const dragProps = useModalDragHandleProps();
  return (
    <div
      onPointerDown={dragProps.onPointerDown}
      onDoubleClick={dragProps.onDoubleClick}
      className={`px-4 py-3 flex items-center gap-2.5 border-b ${dragProps.className}`}
      style={{ borderColor: 'var(--wb-border)' }}
    >
      {children}
    </div>
  );
};

type PaletteTab = 'all' | 'command' | 'file' | 'content' | 'theme';

interface SwitcherItem {
  id: string;
  title: string;
  subtitle: string;
  snippet?: string;
  badge: string;
  kind: 'file' | 'recent' | 'template' | 'command' | 'theme' | 'structure' | 'plugin' | 'content';
  icon?: React.ReactNode;
  isFavorite?: boolean;
  keywords?: string;
  onSelect: () => void;
}

const STRUCTURE_IDS: StructureType[] = [
  'mind-map',
  'logic-right',
  'logic-left',
  'org-down',
  'org-up',
  'tree-right',
  'brace-right',
  'tree-table',
  'quadrant',
  'matrix',
  'fishbone-left',
  'fishbone-right',
  'timeline-horizontal',
  'timeline-vertical'
];

export const QuickSwitcherModal: React.FC = () => {
  const { locale, t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const quickSwitcherInitialMode = useUIStore((s) => s.quickSwitcherInitialMode);
  const zenMode = useUIStore((s) => s.zenMode);
  const drillRootTopicId = useUIStore((s) => s.drillRootTopicId);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const closeModal = useUIStore((s) => s.closeModal);
  const closeAllModals = useUIStore((s) => s.closeAllModals);
  const openModal = useUIStore((s) => s.openModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);
  const setViewMode = useUIStore((s) => s.setViewMode);
  const toggleZenMode = useUIStore((s) => s.toggleZenMode);
  const setDrillRootTopicId = useUIStore((s) => s.setDrillRootTopicId);
  const openPitchMode = useUIStore((s) => s.openPitchMode);
  const toggleAiPanel = useUIStore((s) => s.toggleAiPanel);
  const setFilterOpen = useUIStore((s) => s.setFilterOpen);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const setCommentPopoverTopicId = useUIStore((s) => s.setCommentPopoverTopicId);
  const setCommentCenterOpen = useUIStore((s) => s.setCommentCenterOpen);
  const requestWithDirtyGuard = useUIStore((s) => s.requestWithDirtyGuard);
  const requestFocusNode = useUIStore((s) => s.requestFocusNode);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const hasOpenDocument = useWorkbookStore((s) => s.hasOpenDocument);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const dirty = useWorkbookStore((s) => s.dirty);
  const copiedTopicStyle = useWorkbookStore((s) => s.copiedTopicStyle);
  const openTabFromWorkbook = useWorkbookStore((s) => s.openTabFromWorkbook);
  const closeCurrentDocument = useWorkbookStore((s) => s.closeCurrentDocument);
  const openWorkspaceFile = useWorkbookStore((s) => s.openWorkspaceFile);
  const switchSheet = useWorkbookStore((s) => s.switchSheet);
  const revealAndSelectTopic = useWorkbookStore((s) => s.revealAndSelectTopic);
  const foldAll = useWorkbookStore((s) => s.foldAll);
  const foldToLevel = useWorkbookStore((s) => s.foldToLevel);
  const setSheetConfig = useWorkbookStore((s) => s.setSheetConfig);
  const setTopicStructure = useWorkbookStore((s) => s.setTopicStructure);
  const copyTopicStyle = useWorkbookStore((s) => s.copyTopicStyle);
  const pasteTopicStyle = useWorkbookStore((s) => s.pasteTopicStyle);

  const entries = useWorkspaceStore((s) => s.entries);
  const recentFiles = useWorkspaceStore((s) => s.recentFiles);
  const favoritePaths = useWorkspaceStore((s) => s.favoritePaths);
  const docSearchIndex = useWorkspaceStore((s) => s.docSearchIndex);
  const indexingSearch = useWorkspaceStore((s) => s.indexingSearch);
  const ensureSearchIndex = useWorkspaceStore((s) => s.ensureSearchIndex);
  const refreshWorkspace = useWorkspaceStore((s) => s.refreshWorkspace);
  const pluginCommands = usePluginStore((s) => s.commands);

  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<PaletteTab>('all');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (activeModal === 'quickSwitcher') {
      if (quickSwitcherInitialMode === 'commands') {
        setQuery('>');
        setTab('command');
      } else {
        setQuery('');
        setTab('all');
      }
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
        if (quickSwitcherInitialMode === 'commands' && inputRef.current) {
          const len = inputRef.current.value.length;
          inputRef.current.setSelectionRange(len, len);
        }
      }, 20);
    }
  }, [activeModal, quickSwitcherInitialMode]);

  // Lazily build/refresh workspace full-text search index only when entering content search
  const shouldIndexContent =
    activeModal === 'quickSwitcher' &&
    !query.trim().startsWith('>') &&
    (tab === 'content' || (tab === 'all' && query.trim().length >= 2));

  useEffect(() => {
    if (!shouldIndexContent) return;

    let cancelled = false;
    const triggerIndex = async () => {
      if (useWorkspaceStore.getState().entries.length === 0) {
        await refreshWorkspace();
      }
      if (!cancelled) {
        await ensureSearchIndex();
      }
    };
    void triggerIndex();
    return () => {
      cancelled = true;
    };
  }, [shouldIndexContent, ensureSearchIndex, refreshWorkspace]);

  const searchableDocEntries = useMemo<WorkspaceDocIndexEntry[]>(() => {
    const byPath = new Map<string, WorkspaceDocIndexEntry>();
    for (const entry of Object.values(docSearchIndex)) {
      byPath.set(entry.filePath, entry);
    }
    if (hasOpenDocument) {
      const livePath = workbook.filePath || '__active_unsaved__';
      const existing = byPath.get(livePath);
      byPath.set(
        livePath,
        extractDocSearchIndex(workbook, {
          filePath: livePath,
          relPath: existing?.relPath || docTitle || livePath,
          docTitle: docTitle || existing?.docTitle || workbook.sheets[0]?.title,
          updatedAt: existing?.updatedAt || ''
        })
      );
    }
    return Array.from(byPath.values());
  }, [docSearchIndex, docTitle, hasOpenDocument, workbook]);

  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);

  const items = useMemo<SwitcherItem[]>(() => {
    const rawTrimmed = query.trim();
    const isCommandPrefix = rawTrimmed.startsWith('>');
    const cleanQueryRaw = (isCommandPrefix ? rawTrimmed.slice(1) : rawTrimmed).trim();
    const cleanQuery = cleanQueryRaw.toLowerCase();
    const effectiveTab: PaletteTab = isCommandPrefix ? 'command' : tab;

    const list: SwitcherItem[] = [];
    const sheet = getActiveSheetFromWorkbook(workbook);
    const selectedId = selectedTopicIds[0] || sheet.rootTopic.id;

    // 1. Built-in & Plugin Commands
    if (effectiveTab === 'all' || effectiveTab === 'command') {
      const runCmd = (fn: () => void) => {
        closeModal();
        fn();
      };

      const builtInCommands: SwitcherItem[] = [
        ...(hasOpenDocument
          ? [
              {
                id: 'cmd:close-doc',
                title: t('titlebar.menuCloseDoc'),
                subtitle: t('palette.cmdCloseDocDesc'),
                badge: fmtKey('Mod+W'),
                kind: 'command' as const,
                icon: <FileX size={15} className="shrink-0 opacity-80" />,
                keywords: 'close document file 关闭 当前 文档 文件',
                onSelect: () =>
                  runCmd(() => {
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
                  })
              }
            ]
          : []),
        {
          id: 'cmd:check-updates',
          title: t('updater.menuCheckUpdates'),
          subtitle: t('updater.sectionDesc'),
          badge: 'GitHub',
          kind: 'command',
          icon: <RefreshCw size={15} className="shrink-0 opacity-80" />,
          keywords: 'update upgrade github release version 更新 升级 版本',
          onSelect: () =>
            runCmd(() => {
              openSettingsSection('about');
              void useUpdateStore.getState().checkForUpdates();
            })
        },
        {
          id: 'cmd:pitch',
          title: t('palette.cmdPitch'),
          subtitle: t('palette.cmdPitchDesc'),
          badge: 'F5',
          kind: 'command',
          icon: <Presentation size={15} className="shrink-0 opacity-80" />,
          keywords: 'pitch presentation slide 演说 演示 幻灯片 ppt',
          onSelect: () => runCmd(() => openPitchMode(0))
        },
        {
          id: 'cmd:zen',
          title: zenMode ? t('palette.cmdExitZen') : t('palette.cmdZen'),
          subtitle: t('palette.cmdZenDesc'),
          badge: fmtKey('Mod+Shift+F'),
          kind: 'command',
          icon: <Maximize2 size={15} className="shrink-0 opacity-80" />,
          keywords: 'zen focus 禅 专注 全屏',
          onSelect: () => runCmd(toggleZenMode)
        },
        {
          id: 'cmd:view-mindmap',
          title: t('palette.cmdViewMindMap'),
          subtitle: t('palette.cmdViewSwitchDesc'),
          badge: t('titlebar.viewMindMap'),
          kind: 'command',
          icon: <Network size={15} className="shrink-0 opacity-80" />,
          keywords: 'view mindmap canvas 导图 画布',
          onSelect: () => runCmd(() => setViewMode('mindmap'))
        },
        {
          id: 'cmd:view-split',
          title: t('palette.cmdViewSplit'),
          subtitle: t('palette.cmdViewSplitDesc'),
          badge: fmtKey('Mod+Shift+O'),
          kind: 'command',
          icon: <Columns2 size={15} className="shrink-0 opacity-80" />,
          keywords: 'split outline mindmap 分屏 联动 双栏',
          onSelect: () => runCmd(() => setViewMode('split'))
        },
        {
          id: 'cmd:view-outline',
          title: t('palette.cmdViewOutline'),
          subtitle: t('palette.cmdViewSwitchDesc'),
          badge: t('titlebar.viewOutline'),
          kind: 'command',
          icon: <ListTree size={15} className="shrink-0 opacity-80" />,
          keywords: 'outline text 大纲 列表',
          onSelect: () => runCmd(() => setViewMode('outline'))
        },
        {
          id: 'cmd:view-gantt',
          title: t('palette.cmdViewGantt'),
          subtitle: t('palette.cmdViewGanttDesc'),
          badge: t('titlebar.viewGantt'),
          kind: 'command',
          icon: <Calendar size={15} className="shrink-0 opacity-80" />,
          keywords: 'gantt schedule timeline project 甘特图 排期 项目',
          onSelect: () => runCmd(() => setViewMode('gantt'))
        },
        {
          id: 'cmd:view-kanban',
          title: t('palette.cmdViewKanban'),
          subtitle: t('palette.cmdViewKanbanDesc'),
          badge: t('titlebar.viewKanban'),
          kind: 'command',
          icon: <Kanban size={15} className="shrink-0 opacity-80" />,
          keywords: 'kanban board cards tasks 看板 任务',
          onSelect: () => runCmd(() => setViewMode('kanban'))
        },
        {
          id: 'cmd:filter',
          title: t('palette.cmdFilter'),
          subtitle: t('palette.cmdFilterDesc'),
          badge: fmtKey('Mod+Shift+L'),
          kind: 'command',
          icon: <Filter size={15} className="shrink-0 opacity-80" />,
          keywords: 'filter spotlight overdue assignee 筛选 过滤 聚光灯',
          onSelect: () => runCmd(() => setFilterOpen(true))
        },
        {
          id: 'cmd:task-inspector',
          title: t('palette.cmdTaskInspector'),
          subtitle: t('palette.cmdTaskInspectorDesc'),
          badge: t('inspector.task'),
          kind: 'command',
          icon: <CheckSquare size={15} className="shrink-0 opacity-80" />,
          keywords: 'task progress due date priority 任务 进度 截止日期',
          onSelect: () => runCmd(() => setInspectorTab('task'))
        },
        {
          id: 'cmd:share',
          title: t('palette.cmdShare'),
          subtitle: t('palette.cmdShareDesc'),
          badge: 'HTML / Link',
          kind: 'command',
          icon: <Share2 size={15} className="shrink-0 opacity-80" />,
          keywords: 'share link embed html iframe 分享 嵌入 链接',
          onSelect: () => runCmd(() => openModal('shareModal'))
        },
        {
          id: 'cmd:comments',
          title: t('palette.cmdComments'),
          subtitle: t('palette.cmdCommentsDesc'),
          badge: 'Thread',
          kind: 'command',
          icon: <MessageSquare size={15} className="shrink-0 opacity-80" />,
          keywords: 'comment review thread note 评论 批注 评审',
          onSelect: () => runCmd(() => setCommentPopoverTopicId(selectedId))
        },
        {
          id: 'cmd:comment-center',
          title: t('palette.cmdCommentCenter'),
          subtitle: t('palette.cmdCommentCenterDesc'),
          badge: '@Mentions',
          kind: 'command',
          icon: <MessagesSquare size={15} className="shrink-0 opacity-80" />,
          keywords: 'comment center mentions threads review inbox 评论中心 提及 批注 讨论',
          onSelect: () => runCmd(() => setCommentCenterOpen(true))
        },
        {
          id: 'cmd:drill',
          title: drillRootTopicId ? t('palette.cmdExitDrill') : t('palette.cmdDrill'),
          subtitle: t('palette.cmdDrillDesc'),
          badge: fmtKey('Mod+Shift+D'),
          kind: 'command',
          icon: <Focus size={15} className="shrink-0 opacity-80" />,
          keywords: 'drill focus branch 下钻 只看分支 聚焦',
          onSelect: () =>
            runCmd(() => {
              if (drillRootTopicId) {
                setDrillRootTopicId(null);
              } else if (selectedId !== sheet.rootTopic.id) {
                setDrillRootTopicId(selectedId);
              } else {
                showToast(t('toasts.drillSelectNonRoot'));
              }
            })
        },
        {
          id: 'cmd:copy-style',
          title: t('contextMenu.copyStyle'),
          subtitle: t('styleTab.copyStyleHint'),
          badge: fmtKey('Mod+Alt+C'),
          kind: 'command',
          icon: <Paintbrush size={15} className="shrink-0 opacity-80" />,
          keywords: 'format painter copy style 格式刷 复制样式',
          onSelect: () =>
            runCmd(() => {
              if (copyTopicStyle(selectedId)) showToast(t('toasts.styleCopied'));
            })
        },
        ...(copiedTopicStyle !== null
          ? [
              {
                id: 'cmd:paste-style',
                title: t('contextMenu.pasteStyle'),
                subtitle: t('styleTab.pasteStyleHint'),
                badge: fmtKey('Mod+Alt+V'),
                kind: 'command' as const,
                icon: <Paintbrush size={15} className="shrink-0 opacity-80" />,
                keywords: 'format painter paste style 格式刷 粘贴样式',
                onSelect: () =>
                  runCmd(() => {
                    if (pasteTopicStyle(selectedTopicIds)) showToast(t('toasts.stylePasted'));
                  })
              }
            ]
          : []),
        {
          id: 'cmd:unfold-all',
          title: t('contextMenu.unfoldAll'),
          subtitle: t('palette.cmdFoldDesc'),
          badge: t('palette.badgeCommand'),
          kind: 'command',
          icon: <Network size={15} className="shrink-0 opacity-80" />,
          keywords: 'expand unfold all 展开 全部',
          onSelect: () => runCmd(() => foldAll(false))
        },
        {
          id: 'cmd:fold-all',
          title: t('contextMenu.foldAll'),
          subtitle: t('palette.cmdFoldDesc'),
          badge: t('palette.badgeCommand'),
          kind: 'command',
          icon: <Network size={15} className="shrink-0 opacity-80" />,
          keywords: 'collapse fold all 折叠 全部',
          onSelect: () => runCmd(() => foldAll(true))
        },
        ...([1, 2, 3, 4, 5] as const).map((level) => ({
          id: `cmd:fold-level-${level}`,
          title: t('contextMenu.foldToLevel', { level }),
          subtitle: t('palette.cmdFoldLevelDesc', { level }),
          badge: fmtKey(`Mod+Alt+${level}`),
          kind: 'command' as const,
          icon: <ListTree size={15} className="shrink-0 opacity-80" />,
          keywords: `collapse fold unfold expand level depth ${level} l${level} 折叠 展开 层级 第${level}级`,
          onSelect: () =>
            runCmd(() => {
              foldToLevel(level);
              showToast(t('toasts.foldedToLevel', { level }));
            })
        })),
        {
          id: 'cmd:ai-generate',
          title: t('toolbar.aiGenerate'),
          subtitle: t('ai.genModalTitle'),
          badge: fmtKey('Mod+Shift+G'),
          kind: 'command',
          icon: <Wand2 size={15} className="shrink-0 opacity-80" />,
          keywords: 'ai generate mindmap 生成 导图',
          onSelect: () => openModal('aiGenerate')
        },
        {
          id: 'cmd:ai-reorganize',
          title: t('ai.reorgModalTitle'),
          subtitle: t('ai.reorgModalSubtitle'),
          badge: t('palette.badgeCommand'),
          kind: 'command',
          icon: <GitCompare size={15} className="shrink-0 opacity-80" />,
          keywords: 'ai reorganize refactor diff floating gaps tasks 智能 重组 重构 归类 查漏补缺 任务规划',
          onSelect: () => openModal('aiReorganize')
        },
        {
          id: 'cmd:ai-copilot',
          title: t('toolbar.aiCopilot'),
          subtitle: t('titlebar.aiAssistant'),
          badge: fmtKey('Mod+J'),
          kind: 'command',
          icon: <Sparkles size={15} className="shrink-0 opacity-80" />,
          keywords: 'ai chat copilot 助手 对话',
          onSelect: () => runCmd(toggleAiPanel)
        },
        {
          id: 'cmd:export',
          title: t('titlebar.menuExport'),
          subtitle: t('export.subtitle'),
          badge: fmtKey('Mod+E'),
          kind: 'command',
          icon: <Download size={15} className="shrink-0 opacity-80" />,
          keywords: 'export png svg pdf xmind markdown docx 导出',
          onSelect: () => openModal('exportCenter')
        },
        {
          id: 'cmd:history',
          title: t('titlebar.menuHistory'),
          subtitle: t('history.subtitle'),
          badge: t('palette.badgeCommand'),
          kind: 'command',
          icon: <History size={15} className="shrink-0 opacity-80" />,
          keywords: 'version snapshot history 版本 快照 历史',
          onSelect: () => openModal('versionHistory')
        },
        {
          id: 'cmd:settings',
          title: t('titlebar.menuSettings'),
          subtitle: t('settings.title'),
          badge: fmtKey('Mod+,'),
          kind: 'command',
          icon: <Settings size={15} className="shrink-0 opacity-80" />,
          keywords: 'settings preferences 设置 偏好',
          onSelect: () => openModal('settings')
        },
        {
          id: 'cmd:equation',
          title: t('contextMenu.editEquation'),
          subtitle: t('toolbar.equationTooltip'),
          badge: t('palette.badgeCommand'),
          kind: 'command',
          icon: <Sparkles size={15} className="shrink-0 opacity-80" />,
          keywords: 'equation math latex formula 公式 数学',
          onSelect: () => openModal('equationModal')
        },
        {
          id: 'cmd:theme-editor',
          title: t('themeEditor.title'),
          subtitle: t('themeEditor.subtitle'),
          badge: t('palette.badgeTheme'),
          kind: 'command',
          icon: <Palette size={15} className="shrink-0 opacity-80" />,
          keywords: 'custom theme editor color 自定义 主题 配色',
          onSelect: () => openModal('themeEditor')
        },
        {
          id: 'cmd:sketch-mode',
          title: t('mapTab.sketchMode'),
          subtitle: t('palette.cmdSketchDesc'),
          badge: t('palette.badgeTheme'),
          kind: 'command',
          icon: <Paintbrush size={15} className="shrink-0 opacity-80" />,
          keywords: 'sketch hand drawn rough 手绘 风格',
          onSelect: () => runCmd(() => setSheetConfig({ sketchMode: !sheet.sketchMode }))
        },
        {
          id: 'cmd:shortcuts',
          title: t('shortcuts.title'),
          subtitle: t('palette.cmdShortcutsDesc'),
          badge: fmtKey('Mod+/'),
          kind: 'command',
          icon: <Keyboard size={15} className="shrink-0 opacity-80" />,
          keywords: 'keyboard shortcuts 快捷键',
          onSelect: () => openModal('shortcuts')
        }
      ];

      list.push(...builtInCommands);

      for (const pc of pluginCommands) {
        list.push({
          id: `plugin:${pc.pluginId}:${pc.id}`,
          title: pc.title,
          subtitle: t('palette.pluginCommandDesc', { plugin: pc.pluginId }),
          badge: pc.shortcut ? formatShortcutLabel(pc.shortcut, osPlatform) : t('palette.badgePlugin'),
          kind: 'plugin',
          icon: <Puzzle size={15} className="shrink-0 opacity-80" />,
          keywords: `plugin ${pc.pluginId} ${pc.title}`,
          onSelect: () => runCmd(pc.handler)
        });
      }
    }

    // 2. Workspace files, Recent files & Templates
    if (effectiveTab === 'all' || effectiveTab === 'file') {
      const seenPaths = new Set<string>();

      for (const e of entries) {
        if (e.kind !== 'file') continue;
        seenPaths.add(e.path);
        seenPaths.add(e.relPath);
        const isFav = favoritePaths.includes(e.path) || favoritePaths.includes(e.relPath);
        list.push({
          id: `ws:${e.path}`,
          title: e.name.replace(/\.[^.]+$/, ''),
          subtitle: t('quickSwitcher.wsPrefix', { path: e.relPath }),
          badge: e.ext || '.mm',
          kind: 'file',
          isFavorite: isFav,
          onSelect: () => {
            void openWorkspaceFile(e.path);
          }
        });
      }

      for (const rf of recentFiles) {
        if (seenPaths.has(rf)) continue;
        const name = rf.split(/[/\\]/).pop() || rf;
        list.push({
          id: `rec:${rf}`,
          title: name.replace(/\.[^.]+$/, ''),
          subtitle: t('quickSwitcher.recentPrefix', { path: rf }),
          badge: t('quickSwitcher.recentBadge'),
          kind: 'recent',
          onSelect: () => {
            void openWorkspaceFile(rf);
          }
        });
      }

      for (const tpl of TEMPLATE_LIST) {
        const meta = getLocalizedTemplateMeta(tpl, locale);
        list.push({
          id: `tpl:${tpl.id}`,
          title: t('quickSwitcher.tplPrefix', { name: meta.name }),
          subtitle: meta.description,
          badge: t('quickSwitcher.tplBadge', { badge: meta.badge }),
          kind: 'template',
          onSelect: () => {
            const wb = createWorkbookFromTemplate(tpl.id);
            openTabFromWorkbook(wb, meta.name);
            closeAllModals();
            showToast(t('toasts.createdFromTemplate', { name: meta.name }));
          }
        });
      }
    }

    // 3. Themes & Structures (when in Theme tab, Command tab, or searching)
    if (effectiveTab === 'theme' || (effectiveTab === 'command' && cleanQuery.length > 0)) {
      for (const th of getAllThemes()) {
        const meta = getLocalizedThemeMeta(th, locale);
        list.push({
          id: `theme:${th.id}`,
          title: t('palette.applyTheme', { name: meta.name }),
          subtitle: meta.description,
          badge: t('palette.badgeTheme'),
          kind: 'theme',
          icon: <Palette size={15} className="shrink-0 opacity-80" />,
          keywords: `theme style color 主题 配色 ${th.id}`,
          onSelect: () => {
            setSheetConfig({ themeId: th.id, backgroundColor: undefined });
            closeModal();
            showToast(t('toasts.themeSwitched', { name: meta.name }));
          }
        });
      }

      for (const stId of STRUCTURE_IDS) {
        const name = getLocalizedStructureName(stId, locale);
        list.push({
          id: `struct:${stId}`,
          title: t('palette.applyStructure', { name }),
          subtitle: t('palette.applyStructureDesc'),
          badge: t('palette.badgeStructure'),
          kind: 'structure',
          icon: <Network size={15} className="shrink-0 opacity-80" />,
          keywords: `structure layout 结构 布局 ${stId}`,
          onSelect: () => {
            setTopicStructure(sheet.rootTopic.id, stId);
            closeModal();
            showToast(t('toasts.structureSwitched', { name }));
          }
        });
      }
    }

    // 4. Full-Text Workspace Content Hits
    const contentItems: SwitcherItem[] = [];
    const shouldSearchContent =
      (effectiveTab === 'content' && cleanQueryRaw.length > 0) ||
      (effectiveTab === 'all' && cleanQueryRaw.length >= 2);

    if (shouldSearchContent && searchableDocEntries.length > 0) {
      const hits: WorkspaceSearchHit[] = searchWorkspaceIndex(
        searchableDocEntries,
        cleanQueryRaw,
        { limit: effectiveTab === 'content' ? 50 : 8 }
      );

      const getFieldBadge = (field: WorkspaceSearchField): string => {
        if (field === 'title') return t('quickSwitcher.matchTitle');
        if (field === 'label') return t('quickSwitcher.matchLabel');
        if (field === 'callout') return t('quickSwitcher.matchCallout');
        return t('quickSwitcher.matchNotes');
      };

      const getFieldIcon = (field: WorkspaceSearchField): React.ReactNode => {
        if (field === 'label') return <Tag size={15} className="shrink-0 opacity-80" />;
        if (field === 'callout') return <MessageSquare size={15} className="shrink-0 opacity-80" />;
        if (field === 'notes') return <StickyNote size={15} className="shrink-0 opacity-80" />;
        return <FileSearch size={15} className="shrink-0 opacity-80" />;
      };

      const navigateToHit = (hit: WorkspaceSearchHit) => {
        const focusTarget = () => {
          const state = useWorkbookStore.getState();
          const resolved = resolveSearchHitTarget(state.workbook, hit);
          if (!resolved) return;
          if (
            state.workbook.activeSheetId !== resolved.sheetId &&
            state.workbook.sheets.some((s) => s.id === resolved.sheetId)
          ) {
            switchSheet(resolved.sheetId);
          }
          revealAndSelectTopic(resolved.topicId);
          requestFocusNode(resolved.topicId);
        };

        const curState = useWorkbookStore.getState();
        const curPath = curState.workbook.filePath;
        const isCurrentDoc =
          curState.hasOpenDocument &&
          (hit.filePath === '__active_unsaved__' ||
            (Boolean(curPath) && (curPath === hit.filePath || curPath === hit.relPath)));

        if (isCurrentDoc) {
          closeModal();
          focusTarget();
          return;
        }

        // In multi-document tab mode, opening another workspace file opens/focuses its tab
        // without discarding unsaved changes in the active tab.
        closeModal();
        void openWorkspaceFile(hit.filePath).then((opened) => {
          if (!opened) return;
          focusTarget();
        });
      };

      for (const hit of hits) {
        const locationParts = [hit.docTitle];
        if (hit.sheetTitle) locationParts.push(hit.sheetTitle);
        if (hit.breadcrumb.length > 0) locationParts.push(...hit.breadcrumb);
        const location = locationParts.join(' › ');
        const showSnippet =
          Boolean(hit.snippet) && (hit.matchedField !== 'title' || hit.snippet !== hit.title);

        contentItems.push({
          id: `content:${hit.filePath}:${hit.sheetId}:${hit.topicId}`,
          title: hit.title || hit.docTitle,
          subtitle: location,
          snippet: showSnippet ? hit.snippet : undefined,
          badge: getFieldBadge(hit.matchedField),
          kind: 'content',
          icon: getFieldIcon(hit.matchedField),
          onSelect: () => navigateToHit(hit)
        });
      }
    }

    if (effectiveTab === 'content') {
      return contentItems;
    }

    const filtered = cleanQuery
      ? list.filter(
          (it) =>
            it.title.toLowerCase().includes(cleanQuery) ||
            it.subtitle.toLowerCase().includes(cleanQuery) ||
            it.badge.toLowerCase().includes(cleanQuery) ||
            (it.keywords ? it.keywords.toLowerCase().includes(cleanQuery) : false)
        )
      : list;

    const sortedBase = filtered.sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return 0;
    });

    return contentItems.length > 0 ? [...sortedBase, ...contentItems] : sortedBase;
  }, [
    closeAllModals,
    closeCurrentDocument,
    closeModal,
    copiedTopicStyle,
    copyTopicStyle,
    dirty,
    drillRootTopicId,
    entries,
    favoritePaths,
    foldAll,
    foldToLevel,
    hasOpenDocument,
    openTabFromWorkbook,
    locale,
    osPlatform,
    openModal,
    openPitchMode,
    openSettingsSection,
    openWorkspaceFile,
    pasteTopicStyle,
    pluginCommands,
    query,
    recentFiles,
    requestFocusNode,
    requestWithDirtyGuard,
    revealAndSelectTopic,
    searchableDocEntries,
    selectedTopicIds,
    setCommentPopoverTopicId,
    setDrillRootTopicId,
    setFilterOpen,
    setInspectorTab,
    setSheetConfig,
    setTopicStructure,
    setViewMode,
    showToast,
    switchSheet,
    t,
    tab,
    toggleAiPanel,
    toggleZenMode,
    workbook,
    zenMode
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, tab]);

  if (activeModal !== 'quickSwitcher') return null;

  const tabs: Array<{ id: PaletteTab; label: string }> = [
    { id: 'all', label: t('palette.tabAll') },
    { id: 'command', label: t('palette.tabCommands') },
    { id: 'file', label: t('palette.tabFiles') },
    { id: 'content', label: t('palette.tabContent') },
    { id: 'theme', label: t('palette.tabAppearance') }
  ];

  const effectiveTab: PaletteTab = query.trim().startsWith('>') ? 'command' : tab;

  return (
    <ModalShell
      modalId="quickSwitcher"
      ariaLabel={t('quickSwitcher.title')}
      onClose={closeModal}
      draggable
      resizable={false}
      maxWidthClass="max-w-xl"
      alignTop
    >
      <QuickSwitcherHeaderBar>
        {query.trim().startsWith('>') ? (
          <Terminal size={16} style={{ color: 'var(--wb-accent)' }} />
        ) : (
          <Search size={16} style={{ color: 'var(--wb-accent)' }} />
        )}
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposingKeyEvent(e)) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              e.stopPropagation();
              setSelectedIndex((i) => (items.length > 0 ? (i + 1) % items.length : 0));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              e.stopPropagation();
              setSelectedIndex((i) =>
                items.length > 0 ? (i - 1 + items.length) % items.length : 0
              );
            } else if (e.key === 'Enter' && items[selectedIndex]) {
              e.preventDefault();
              e.stopPropagation();
              items[selectedIndex].onSelect();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              closeModal();
            }
          }}
          placeholder={t('quickSwitcher.placeholder')}
          className="wb-input-bare flex-1 bg-transparent outline-none text-[13.5px] font-medium"
          style={{ color: 'var(--wb-text)' }}
        />
        <button
          onClick={closeModal}
          className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
        >
          <X size={15} />
        </button>
      </QuickSwitcherHeaderBar>

      {/* Category Filter Strip */}
      <div
        className="px-3 py-1.5 border-b flex items-center justify-between gap-2"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center gap-1">
          {tabs.map((tb) => {
            const active = !query.trim().startsWith('>') && tab === tb.id || (query.trim().startsWith('>') && tb.id === 'command');
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  if (query.trim().startsWith('>') && tb.id !== 'command') {
                    setQuery(query.trim().slice(1).trim());
                  }
                  setTab(tb.id);
                }}
                className="px-2.5 py-1 rounded-chip text-[11.5px] font-medium transition-colors cursor-pointer"
                style={{
                  background: active ? 'var(--wb-accent-soft)' : 'transparent',
                  color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                }}
              >
                {tb.label}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-mono hidden sm:inline-flex items-center gap-1.5" style={{ color: 'var(--wb-text-muted)' }}>
          {indexingSearch && (effectiveTab === 'content' || (effectiveTab === 'all' && query.trim().length >= 2)) ? (
            <>
              <Loader2 size={11} className="animate-spin" />
              <span>{t('quickSwitcher.indexingContent')}</span>
            </>
          ) : (
            t('palette.hintPrefix')
          )}
        </span>
      </div>

      <div className="max-h-[54vh] overflow-y-auto p-1.5 space-y-0.5">
        {items.map((it, idx) => {
          const active = idx === selectedIndex;
          return (
            <button
              key={it.id}
              onMouseEnter={() => setSelectedIndex(idx)}
              onClick={it.onSelect}
              className="w-full px-3 py-2 rounded-ctl text-left flex items-center justify-between gap-3 transition-colors cursor-pointer"
              style={{
                background: active ? 'var(--wb-accent-soft)' : 'transparent',
                color: active ? 'var(--wb-accent)' : 'var(--wb-text)'
              }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {it.icon ? (
                  it.icon
                ) : it.isFavorite ? (
                  <Star size={15} fill="#f59e0b" color="#f59e0b" className="shrink-0" />
                ) : it.kind === 'template' ? (
                  <LayoutTemplate size={15} className="shrink-0 opacity-70" />
                ) : it.kind === 'recent' ? (
                  <Clock size={15} className="shrink-0 opacity-70" />
                ) : (
                  <FileText size={15} className="shrink-0 opacity-70" />
                )}
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold truncate">{it.title}</div>
                  <div
                    className="text-[11.5px] truncate"
                    style={{ color: 'var(--wb-text-muted)' }}
                  >
                    {it.subtitle}
                  </div>
                  {it.snippet && (
                    <div
                      className="text-[11px] truncate mt-0.5"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      {it.snippet}
                    </div>
                  )}
                </div>
              </div>
              <span
                className="wb-shortcut text-[11.5px] px-1.5 py-[1px] rounded-chip shrink-0"
                style={{
                  background: 'var(--wb-surface-muted)',
                  color: 'var(--wb-text-secondary)'
                }}
              >
                {it.badge}
              </span>
            </button>
          );
        })}

        {items.length === 0 && (
          <div
            className="py-10 px-4 text-center text-[12.5px] flex flex-col items-center gap-1.5"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {effectiveTab === 'content' && indexingSearch ? (
              <span className="inline-flex items-center gap-1.5">
                <Loader2 size={13} className="animate-spin" />
                <span>{t('quickSwitcher.indexingContent')}</span>
              </span>
            ) : effectiveTab === 'content' && query.trim().length === 0 ? (
              <span>{t('quickSwitcher.contentPrompt', { count: searchableDocEntries.length })}</span>
            ) : effectiveTab === 'content' ? (
              <span>{t('quickSwitcher.contentEmpty')}</span>
            ) : (
              <span>{t('quickSwitcher.empty')}</span>
            )}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
