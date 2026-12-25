import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  BoxSelect,
  Braces,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Copy,
  CornerLeftUp,
  Download,
  Eye,
  EyeOff,
  FileText,
  Focus,
  GitBranch,
  GitBranchPlus,
  GitCompare,
  Grid3X3,
  Image as ImageIcon,
  ImageDown,
  Languages,
  Layers,
  Link2,
  ListPlus,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  MessageSquarePlus,
  MessageSquareQuote,
  Network,
  Paintbrush,
  Palette,
  PenLine,
  PlusCircle,
  Puzzle,
  Redo2,
  RotateCcw,
  Scissors,
  Search,
  Sigma,
  Sparkles,
  Trash2,
  Undo2,
  Unlink,
  Wand2,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { copyLayoutAsPNGToClipboard } from '../../core/io/imageExporter';
import { computeSheetLayout } from '../../core/layout/engine';
import type { FloatingAlignMode } from '../../core/layout/floatingAlign';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { formatShortcutLabel } from '../../hooks/useKeyboardShortcuts';
import type {
  Boundary,
  LayoutResult,
  Relationship,
  RelationshipLineType,
  Summary
} from '../../core/model/types';
import {
  computeContextMenuPosition,
  computeSubmenuPosition,
  type SubmenuPosition
} from '../../core/viewport/canvasInteraction';
import { useAIStore } from '../../store/useAIStore';
import { useMarkerStore } from '../../store/useMarkerStore';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

interface Props {
  layout?: LayoutResult;
  onFitCanvas?: () => void;
}

type SubmenuId =
  | 'insert'
  | 'ai'
  | 'branch'
  | 'style'
  | 'plugins'
  | 'align-floating'
  | 'canvas-view'
  | 'canvas-export';

const MenuIcon: React.FC<{ children: React.ReactNode; danger?: boolean }> = ({
  children,
  danger
}) => (
  <span className={`w-4 flex items-center justify-center shrink-0 ${danger ? '' : 'opacity-75'}`}>
    {children}
  </span>
);

const MenuDivider: React.FC = () => (
  <div className="h-px my-1" style={{ background: 'var(--wb-border)' }} />
);

interface MenuRowProps {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  trailing?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  accent?: boolean;
  onClick: () => void;
  onMouseEnter?: () => void;
}

const MenuRow: React.FC<MenuRowProps> = ({
  icon,
  label,
  shortcut,
  trailing,
  danger,
  disabled,
  accent,
  onClick,
  onMouseEnter
}) => (
  <button
    disabled={disabled}
    onClick={onClick}
    onMouseEnter={onMouseEnter}
    className={`wb-btn w-full px-2.5 py-1.5 rounded-ctl text-left flex items-center justify-between gap-2 disabled:opacity-40 disabled:pointer-events-none ${
      danger ? 'font-medium' : accent ? 'font-medium' : ''
    }`}
    style={danger ? { color: 'var(--wb-danger)' } : accent ? { color: 'var(--wb-accent)' } : undefined}
  >
    <span className="flex items-center gap-2 min-w-0">
      <MenuIcon danger={danger}>{icon}</MenuIcon>
      <span className="truncate">{label}</span>
    </span>
    {trailing}
    {!trailing && shortcut && (
      <span className="wb-shortcut text-[11.5px] shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
        {shortcut}
      </span>
    )}
  </button>
);

export const ContextMenu: React.FC<Props> = ({ layout, onFitCanvas }) => {
  const { locale, t } = useI18n();
  const menu = useUIStore((s) => s.contextMenu);
  const setContextMenu = useUIStore((s) => s.setContextMenu);
  const setNotePopoverTopicId = useUIStore((s) => s.setNotePopoverTopicId);
  const setLinkPopoverTopicId = useUIStore((s) => s.setLinkPopoverTopicId);
  const setRelationDraftFromId = useUIStore((s) => s.setRelationDraftFromId);
  const setAiPanelOpen = useUIStore((s) => s.setAiPanelOpen);
  const setEditingBoundary = useUIStore((s) => s.setEditingBoundary);
  const setEditingRelationshipId = useUIStore((s) => s.setEditingRelationshipId);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const setCommentPopoverTopicId = useUIStore((s) => s.setCommentPopoverTopicId);
  const setViewport = useUIStore((s) => s.setViewport);
  const setSearchOpen = useUIStore((s) => s.setSearchOpen);
  const showDotGrid = useUIStore((s) => s.showDotGrid);
  const setShowDotGrid = useUIStore((s) => s.setShowDotGrid);
  const showMiniMap = useUIStore((s) => s.showMiniMap);
  const setShowMiniMap = useUIStore((s) => s.setShowMiniMap);
  const drillRootTopicId = useUIStore((s) => s.drillRootTopicId);
  const setDrillRootTopicId = useUIStore((s) => s.setDrillRootTopicId);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const canUndo = useWorkbookStore((s) => s.canUndo);
  const canRedo = useWorkbookStore((s) => s.canRedo);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);
  const selectTopic = useWorkbookStore((s) => s.selectTopic);
  const selectAllTopics = useWorkbookStore((s) => s.selectAllTopics);
  const clearSelection = useWorkbookStore((s) => s.clearSelection);
  const setEditingTopic = useWorkbookStore((s) => s.setEditingTopic);
  const addChildTopic = useWorkbookStore((s) => s.addChildTopic);
  const addSiblingTopic = useWorkbookStore((s) => s.addSiblingTopic);
  const addParentTopic = useWorkbookStore((s) => s.addParentTopic);
  const addFloatingTopic = useWorkbookStore((s) => s.addFloatingTopic);
  const reorderSibling = useWorkbookStore((s) => s.reorderSibling);
  const toggleBoundaryOnSelected = useWorkbookStore((s) => s.toggleBoundaryOnSelected);
  const toggleSummaryOnSelected = useWorkbookStore((s) => s.toggleSummaryOnSelected);
  const updateBoundary = useWorkbookStore((s) => s.updateBoundary);
  const updateSummary = useWorkbookStore((s) => s.updateSummary);
  const addRelationship = useWorkbookStore((s) => s.addRelationship);
  const updateRelationship = useWorkbookStore((s) => s.updateRelationship);
  const toggleFold = useWorkbookStore((s) => s.toggleFold);
  const toggleTopicPitchHidden = useWorkbookStore((s) => s.toggleTopicPitchHidden);
  const setFoldOnTopics = useWorkbookStore((s) => s.setFoldOnTopics);
  const foldAll = useWorkbookStore((s) => s.foldAll);
  const foldToLevel = useWorkbookStore((s) => s.foldToLevel);
  const copySelected = useWorkbookStore((s) => s.copySelected);
  const cutSelected = useWorkbookStore((s) => s.cutSelected);
  const pasteToSelected = useWorkbookStore((s) => s.pasteToSelected);
  const detachToFloating = useWorkbookStore((s) => s.detachToFloating);
  const alignFloatingTopics = useWorkbookStore((s) => s.alignFloatingTopics);
  const resetTopicStyle = useWorkbookStore((s) => s.resetTopicStyle);
  const copiedTopicStyle = useWorkbookStore((s) => s.copiedTopicStyle);
  const copyTopicStyle = useWorkbookStore((s) => s.copyTopicStyle);
  const pasteTopicStyle = useWorkbookStore((s) => s.pasteTopicStyle);
  const applyStyleToSiblings = useWorkbookStore((s) => s.applyStyleToSiblings);
  const setCallout = useWorkbookStore((s) => s.setCallout);
  const deleteSelected = useWorkbookStore((s) => s.deleteSelected);

  const pluginItems = usePluginStore((s) => s.contextMenuItems);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Partial<Record<SubmenuId, HTMLButtonElement | null>>>({});
  const closeHoverTimerRef = useRef<number | null>(null);

  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<SubmenuId | null>(null);
  const [submenuPos, setSubmenuPos] = useState<SubmenuPosition | null>(null);
  const [isCompactViewport, setIsCompactViewport] = useState(false);

  const clearHoverTimer = () => {
    if (closeHoverTimerRef.current !== null) {
      window.clearTimeout(closeHoverTimerRef.current);
      closeHoverTimerRef.current = null;
    }
  };

  useEffect(() => {
    setActiveSubmenu(null);
    setSubmenuPos(null);
    clearHoverTimer();
    return () => clearHoverTimer();
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inMain = Boolean(boxRef.current?.contains(target));
      const inSub = Boolean(submenuRef.current?.contains(target));
      if (!inMain && !inSub) {
        setContextMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    const onClose = () => setContextMenu(null);

    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onClose);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onClose);
      window.removeEventListener('blur', onClose);
    };
  }, [menu, setContextMenu]);

  useLayoutEffect(() => {
    if (!menu || !boxRef.current) {
      setPos(null);
      return;
    }
    const rect = boxRef.current.getBoundingClientRect();
    setPos(
      computeContextMenuPosition(
        menu.x,
        menu.y,
        rect.width,
        rect.height,
        window.innerWidth,
        window.innerHeight
      )
    );
  }, [menu, activeSubmenu, isCompactViewport]);

  const submenuMounted = Boolean(submenuPos);

  useLayoutEffect(() => {
    if (!activeSubmenu) {
      setSubmenuPos(null);
      setIsCompactViewport(false);
      return;
    }
    if (window.innerWidth < 640) {
      setIsCompactViewport(true);
      setSubmenuPos(null);
      return;
    }
    setIsCompactViewport(false);
    const triggerEl = triggerRefs.current[activeSubmenu];
    if (!triggerEl) return;
    const trigRect = triggerEl.getBoundingClientRect();
    const subRect = submenuRef.current?.getBoundingClientRect();
    const next = computeSubmenuPosition(
      trigRect,
      subRect?.width || 236,
      subRect?.height || 260,
      window.innerWidth,
      window.innerHeight
    );
    setSubmenuPos((prev) =>
      prev && prev.left === next.left && prev.top === next.top && prev.side === next.side
        ? prev
        : next
    );
  }, [activeSubmenu, pos, submenuMounted]);

  if (!menu) return null;

  const sheet = getActiveSheetFromWorkbook(workbook);
  const fmtKey = (spec: string) => formatShortcutLabel(spec, osPlatform);

  const run = (fn: () => void) => {
    setContextMenu(null);
    fn();
  };

  const closeSubmenu = () => {
    clearHoverTimer();
    if (activeSubmenu !== null) setActiveSubmenu(null);
  };

  const openSubmenu = (id: SubmenuId) => {
    clearHoverTimer();
    setActiveSubmenu(id);
  };

  const scheduleCloseSubmenu = () => {
    clearHoverTimer();
    closeHoverTimerRef.current = window.setTimeout(() => {
      setActiveSubmenu(null);
    }, 150);
  };

  const pasteWithClipboard = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      void navigator.clipboard
        .readText()
        .then((txt) => pasteToSelected(txt))
        .catch(() => pasteToSelected());
    } else {
      pasteToSelected();
    }
  };

  const copyMapPng = async () => {
    try {
      const uiState = useUIStore.getState();
      const adaptDarkCanvas =
        uiState.workbench === 'dark' && uiState.canvasDarkSync && !sheet.backgroundColor;
      const mStore = useMarkerStore.getState();
      const customMarkers = mergeMarkerGroups(
        workbook.embeddedCustomMarkers || [],
        mStore.userGroups,
        mStore.pluginGroups
      ).flatMap((g) => g.markers);
      const computedLayout =
        layout || computeSheetLayout(sheet, { customMarkers, adaptDarkCanvas });
      await copyLayoutAsPNGToClipboard(sheet, computedLayout, {
        customMarkers,
        resources: workbook.resources,
        adaptDarkCanvas
      });
      showToast(t('toasts.copiedPng'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t('toasts.copyPngFailed'));
    }
  };

  const ai = useAIStore.getState();
  const translateTarget = locale === 'en' ? 'zh-CN' : 'en';

  const submenuContents: Partial<Record<SubmenuId, React.ReactNode>> = {};

  const renderSubmenuTrigger = (
    id: SubmenuId,
    icon: React.ReactNode,
    label: string,
    opts?: { accent?: boolean }
  ) => {
    const isOpen = activeSubmenu === id;
    const isAccent = Boolean(opts?.accent);
    return (
      <React.Fragment key={`sub-trigger-${id}`}>
        <button
          ref={(el) => {
            triggerRefs.current[id] = el;
          }}
          onMouseEnter={() => openSubmenu(id)}
          onMouseLeave={scheduleCloseSubmenu}
          onClick={() => {
            clearHoverTimer();
            setActiveSubmenu((cur) => (cur === id ? null : id));
          }}
          className={`wb-btn w-full px-2.5 py-1.5 rounded-ctl text-left flex items-center justify-between gap-2 ${
            isAccent ? 'font-medium' : ''
          }`}
          style={{
            color: isAccent ? 'var(--wb-accent)' : isOpen ? 'var(--wb-accent)' : undefined,
            background: isOpen ? 'var(--wb-accent-soft)' : undefined
          }}
        >
          <span className="flex items-center gap-2 min-w-0">
            <MenuIcon>{icon}</MenuIcon>
            <span className="truncate">{label}</span>
          </span>
          {isCompactViewport ? (
            <ChevronDown size={14} className="shrink-0 opacity-75" />
          ) : (
            <ChevronRight size={14} className="shrink-0 opacity-75" />
          )}
        </button>
        {isOpen && isCompactViewport && submenuContents[id] && (
          <div
            className="pl-3 my-1 border-l-2 space-y-0.5"
            style={{ borderColor: 'var(--wb-accent-border)' }}
          >
            {submenuContents[id]}
          </div>
        )}
      </React.Fragment>
    );
  };

  let menuBody: React.ReactNode = null;

  if (menu.kind === 'topic') {
    const found = findTopicWithParent(sheet.rootTopic, menu.topicId);
    if (!found) return null;

    const targetId = found.topic.id;
    const isRoot = targetId === sheet.rootTopic.id;
    const isAttached = found.container === 'attached';
    const canMoveUp = !isRoot && isAttached && found.index > 0;
    const canMoveDown =
      !isRoot &&
      isAttached &&
      Boolean(found.parent && found.index < found.parent.children.attached.length - 1);
    const hasCustomStyle = Boolean(
      found.topic.style && Object.keys(found.topic.style).length > 0
    );
    const targetNodeLayout = layout?.nodeMap[targetId];
    const detachPos = targetNodeLayout
      ? { x: Math.round(targetNodeLayout.x + 56), y: Math.round(targetNodeLayout.y + 44) }
      : { x: -240, y: 200 };
    const matchedPlugins = pluginItems.filter((pi) => !pi.when || pi.when(found.topic));

    submenuContents.insert = (
      <>
        {!isRoot && isAttached && (
          <>
            <MenuRow
              icon={<CornerLeftUp size={15} />}
              label={t('contextMenu.insertParent')}
              shortcut={fmtKey('Mod+Enter')}
              onClick={() => run(() => addParentTopic(targetId))}
            />
            <MenuDivider />
          </>
        )}
        <MenuRow
          icon={<BoxSelect size={15} />}
          label={t('contextMenu.toggleBoundary')}
          shortcut={fmtKey('Mod+B')}
          onClick={() => run(toggleBoundaryOnSelected)}
        />
        <MenuRow
          icon={<Braces size={15} />}
          label={t('contextMenu.toggleSummary')}
          shortcut={fmtKey('Mod+]')}
          onClick={() => run(toggleSummaryOnSelected)}
        />
        <MenuRow
          icon={<ArrowUpRight size={15} />}
          label={t('contextMenu.addRelationship')}
          shortcut={fmtKey('Mod+L')}
          onClick={() => run(() => setRelationDraftFromId(targetId))}
        />
        <MenuDivider />
        <MenuRow
          icon={<FileText size={15} />}
          label={t('contextMenu.editNote')}
          onClick={() => run(() => setNotePopoverTopicId(targetId))}
        />
        <MenuRow
          icon={<Link2 size={15} />}
          label={t('contextMenu.editLink')}
          onClick={() => run(() => setLinkPopoverTopicId(targetId))}
        />
        <MenuRow
          icon={<ImageIcon size={15} />}
          label={t('contextMenu.insertImage')}
          onClick={() => run(() => openModal('imageModal'))}
        />
        <MenuRow
          icon={<MessageSquareQuote size={15} />}
          label={
            found.topic.callout ? t('contextMenu.removeCallout') : t('contextMenu.addCallout')
          }
          onClick={() =>
            run(() => {
              if (found.topic.callout) {
                setCallout(targetId, null);
                showToast(t('toasts.calloutRemoved'));
              } else {
                setCallout(targetId, { title: t('defaults.callout') });
                showToast(t('toasts.calloutAdded'));
              }
            })
          }
        />
        <MenuRow
          icon={<Sigma size={15} />}
          label={t('contextMenu.editEquation')}
          onClick={() => run(() => openModal('equationModal'))}
        />
        <MenuRow
          icon={<MessageSquare size={15} />}
          label={t('contextMenu.comments')}
          onClick={() => run(() => setCommentPopoverTopicId(targetId))}
        />
      </>
    );

    submenuContents.ai = (
      <>
        <MenuRow
          icon={<GitBranchPlus size={15} />}
          label={t('contextMenu.aiExpand')}
          onClick={() => run(() => void ai.runExpandTopic(targetId, { depth: 1 }))}
        />
        <MenuRow
          icon={<Network size={15} />}
          label={t('contextMenu.aiBreakdown')}
          onClick={() => run(() => void ai.runExpandTopic(targetId, { depth: 2 }))}
        />
        <MenuRow
          icon={<FileText size={15} />}
          label={t('contextMenu.aiNote')}
          onClick={() => run(() => void ai.runGenerateNote(targetId))}
        />
        <MenuRow
          icon={<Braces size={15} />}
          label={t('contextMenu.aiSummary')}
          onClick={() => run(() => void ai.runSummarizeBranch(targetId))}
        />
        <MenuRow
          icon={<PenLine size={15} />}
          label={t('contextMenu.aiRewrite')}
          onClick={() => run(() => void ai.runRewriteTopic(targetId))}
        />
        <MenuRow
          icon={<Languages size={15} />}
          label={locale === 'en' ? t('contextMenu.aiTranslateZh') : t('contextMenu.aiTranslateEn')}
          onClick={() => run(() => void ai.runTranslate(targetId, 'branch', translateTarget))}
        />
        <MenuDivider />
        <MenuRow
          icon={<GitCompare size={15} />}
          label={t('contextMenu.aiReorganize')}
          accent
          onClick={() => run(() => openModal('aiReorganize'))}
        />
        <MenuRow
          icon={<Sparkles size={15} />}
          label={t('contextMenu.aiOpenCopilot')}
          accent
          onClick={() => run(() => setAiPanelOpen(true))}
        />
      </>
    );

    const isPitchHidden = found.topic.extensions?.pitchHidden === true;
    const hasOtherBranchActions =
      isRoot ||
      canMoveUp ||
      canMoveDown ||
      found.topic.children.attached.length > 0 ||
      (!isRoot && isAttached);
    const hasBranchActions = hasOtherBranchActions || !isRoot;

    if (hasBranchActions) {
      submenuContents.branch = (
        <>
          {canMoveUp && (
            <MenuRow
              icon={<ArrowUp size={15} />}
              label={t('contextMenu.moveUp')}
              shortcut={fmtKey('Alt+↑')}
              onClick={() => run(() => reorderSibling(targetId, -1))}
            />
          )}
          {canMoveDown && (
            <MenuRow
              icon={<ArrowDown size={15} />}
              label={t('contextMenu.moveDown')}
              shortcut={fmtKey('Alt+↓')}
              onClick={() => run(() => reorderSibling(targetId, 1))}
            />
          )}
          {(canMoveUp || canMoveDown) && <MenuDivider />}
          {found.topic.children.attached.length > 0 && !isRoot && (
            <MenuRow
              icon={found.topic.folded ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
              label={
                found.topic.folded ? t('contextMenu.unfoldBranch') : t('contextMenu.foldBranch')
              }
              shortcut="/"
              onClick={() => run(() => toggleFold(targetId))}
            />
          )}
          {isRoot && (
            <>
              <MenuRow
                icon={<ChevronsUpDown size={15} />}
                label={t('contextMenu.unfoldAll')}
                onClick={() => run(() => foldAll(false))}
              />
              <MenuRow
                icon={<ChevronsDownUp size={15} />}
                label={t('contextMenu.foldAll')}
                onClick={() => run(() => foldAll(true))}
              />
            </>
          )}
          {!isRoot && isAttached && (
            <>
              <MenuRow
                icon={<Focus size={15} />}
                label={
                  drillRootTopicId === targetId
                    ? t('contextMenu.exitDrillDown')
                    : t('contextMenu.drillDown')
                }
                shortcut={fmtKey('Mod+Shift+D')}
                onClick={() =>
                  run(() => {
                    if (drillRootTopicId === targetId) {
                      setDrillRootTopicId(null);
                    } else {
                      setDrillRootTopicId(targetId);
                      showToast(t('toasts.drilledInto', { title: found.topic.title }));
                    }
                  })
                }
              />
              <MenuRow
                icon={<Unlink size={15} />}
                label={t('contextMenu.detachFloating')}
                onClick={() => run(() => detachToFloating(targetId, detachPos))}
              />
            </>
          )}
          {!isRoot && (
            <>
              {hasOtherBranchActions && <MenuDivider />}
              <MenuRow
                icon={isPitchHidden ? <Eye size={15} /> : <EyeOff size={15} />}
                label={
                  isPitchHidden
                    ? t('contextMenu.showInPitch')
                    : t('contextMenu.hideInPitch')
                }
                onClick={() =>
                  run(() => {
                    const hidden = toggleTopicPitchHidden(targetId);
                    showToast(
                      hidden ? t('toasts.pitchBranchHidden') : t('toasts.pitchBranchShown')
                    );
                  })
                }
              />
            </>
          )}
        </>
      );
    }

    submenuContents.style = (
      <>
        <MenuRow
          icon={<Paintbrush size={15} />}
          label={t('contextMenu.copyStyle')}
          shortcut={fmtKey('Mod+Alt+C')}
          onClick={() =>
            run(() => {
              if (copyTopicStyle(targetId)) showToast(t('toasts.styleCopied'));
            })
          }
        />
        <MenuRow
          icon={<ClipboardPaste size={15} />}
          label={t('contextMenu.pasteStyle')}
          shortcut={fmtKey('Mod+Alt+V')}
          disabled={copiedTopicStyle === null}
          onClick={() =>
            run(() => {
              if (pasteTopicStyle([targetId])) showToast(t('toasts.stylePasted'));
            })
          }
        />
        {!isRoot && isAttached && (
          <MenuRow
            icon={<Layers size={15} />}
            label={t('contextMenu.syncSiblingStyle')}
            onClick={() =>
              run(() => {
                const count = applyStyleToSiblings(targetId);
                if (count > 0) showToast(t('toasts.styleSyncedSiblings', { count }));
              })
            }
          />
        )}
        {hasCustomStyle && (
          <MenuRow
            icon={<RotateCcw size={15} />}
            label={t('contextMenu.resetStyle')}
            onClick={() => run(() => resetTopicStyle([targetId]))}
          />
        )}
        <MenuDivider />
        <MenuRow
          icon={<Palette size={15} />}
          label={t('contextMenu.openInspectorStyle')}
          onClick={() => run(() => setInspectorTab('style'))}
        />
        <MenuRow
          icon={<ImageDown size={15} />}
          label={t('contextMenu.copyPng')}
          onClick={() => run(() => void copyMapPng())}
        />
      </>
    );

    if (matchedPlugins.length > 1) {
      submenuContents.plugins = (
        <>
          {matchedPlugins.map((pi) => (
            <MenuRow
              key={`${pi.pluginId}:${pi.id}`}
              icon={<Puzzle size={15} />}
              label={pi.label}
              onClick={() => run(() => pi.onClick(found.topic))}
            />
          ))}
        </>
      );
    }

    menuBody = (
      <>
        <MenuRow
          icon={<PenLine size={15} />}
          label={t('contextMenu.editTopic')}
          shortcut="F2"
          onMouseEnter={closeSubmenu}
          onClick={() => run(() => setEditingTopic(targetId))}
        />
        <MenuRow
          icon={<GitBranchPlus size={15} />}
          label={t('contextMenu.insertChild')}
          shortcut={fmtKey('Tab')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(() => addChildTopic(targetId, true))}
        />
        {!isRoot && isAttached && (
          <MenuRow
            icon={<ListPlus size={15} />}
            label={t('contextMenu.insertSibling')}
            shortcut={fmtKey('Enter')}
            onMouseEnter={closeSubmenu}
            onClick={() => run(() => addSiblingTopic(targetId, false, true))}
          />
        )}

        <MenuDivider />

        {renderSubmenuTrigger('insert', <PlusCircle size={15} />, t('contextMenu.groupInsert'))}
        {renderSubmenuTrigger('ai', <Sparkles size={15} />, t('contextMenu.aiSection'), {
          accent: true
        })}
        {hasBranchActions &&
          renderSubmenuTrigger('branch', <GitBranch size={15} />, t('contextMenu.groupBranch'))}
        {renderSubmenuTrigger('style', <Palette size={15} />, t('contextMenu.groupStyle'))}

        {matchedPlugins.length === 1 && (
          <MenuRow
            key={`${matchedPlugins[0].pluginId}:${matchedPlugins[0].id}`}
            icon={<Puzzle size={15} />}
            label={matchedPlugins[0].label}
            onMouseEnter={closeSubmenu}
            onClick={() => run(() => matchedPlugins[0].onClick(found.topic))}
          />
        )}
        {matchedPlugins.length > 1 &&
          renderSubmenuTrigger('plugins', <Puzzle size={15} />, t('contextMenu.groupPlugins'))}

        <MenuDivider />

        {/* Compact Clipboard Action Strip */}
        <div
          className="grid gap-1 px-1 py-0.5"
          style={{ gridTemplateColumns: isRoot ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))' }}
          onMouseEnter={closeSubmenu}
        >
          <button
            type="button"
            onClick={() => run(copySelected)}
            className="wb-btn px-1.5 py-1.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1"
            title={`${t('contextMenu.copyTopic')} (${fmtKey('Mod+C')})`}
          >
            <Copy size={13.5} className="opacity-75 shrink-0" />
            <span className="truncate">{t('contextMenu.shortCopy')}</span>
          </button>
          {!isRoot && (
            <button
              type="button"
              onClick={() => run(cutSelected)}
              className="wb-btn px-1.5 py-1.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1"
              title={`${t('contextMenu.cut')} (${fmtKey('Mod+X')})`}
            >
              <Scissors size={13.5} className="opacity-75 shrink-0" />
              <span className="truncate">{t('contextMenu.cut')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => run(pasteWithClipboard)}
            className="wb-btn px-1.5 py-1.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1"
            title={`${t('contextMenu.pasteChild')} (${fmtKey('Mod+V')})`}
          >
            <ClipboardPaste size={13.5} className="opacity-75 shrink-0" />
            <span className="truncate">{t('contextMenu.shortPaste')}</span>
          </button>
        </div>

        {!isRoot && (
          <>
            <MenuDivider />
            <MenuRow
              icon={<Trash2 size={15} />}
              label={t('contextMenu.deleteTopic')}
              shortcut={fmtKey('Del')}
              danger
              onMouseEnter={closeSubmenu}
              onClick={() => run(deleteSelected)}
            />
          </>
        )}
      </>
    );
  } else if (menu.kind === 'multi-topic') {
    const validIds = menu.topicIds.filter((id) =>
      Boolean(findTopicWithParent(sheet.rootTopic, id))
    );
    if (validIds.length === 0) return null;

    const nonRootIds = validIds.filter((id) => id !== sheet.rootTopic.id);
    const foldableIds = nonRootIds.filter(
      (id) => (findTopicWithParent(sheet.rootTopic, id)?.topic.children.attached.length || 0) > 0
    );
    const detachedIds = validIds.filter(
      (id) => findTopicWithParent(sheet.rootTopic, id)?.container === 'detached'
    );

    const runAlign = (mode: FloatingAlignMode) => {
      run(() => {
        const count = alignFloatingTopics(detachedIds, mode, layout);
        if (count > 0) {
          showToast(t('toasts.floatingAligned', { count }));
        }
      });
    };

    if (detachedIds.length >= 2) {
      submenuContents['align-floating'] = (
        <>
          <MenuRow
            icon={<AlignStartVertical size={15} />}
            label={t('contextMenu.alignLeft')}
            onClick={() => runAlign('left')}
          />
          <MenuRow
            icon={<AlignCenterVertical size={15} />}
            label={t('contextMenu.alignCenterX')}
            onClick={() => runAlign('center-x')}
          />
          <MenuRow
            icon={<AlignEndVertical size={15} />}
            label={t('contextMenu.alignRight')}
            onClick={() => runAlign('right')}
          />
          <MenuDivider />
          <MenuRow
            icon={<AlignStartHorizontal size={15} />}
            label={t('contextMenu.alignTop')}
            onClick={() => runAlign('top')}
          />
          <MenuRow
            icon={<AlignCenterHorizontal size={15} />}
            label={t('contextMenu.alignCenterY')}
            onClick={() => runAlign('center-y')}
          />
          <MenuRow
            icon={<AlignEndHorizontal size={15} />}
            label={t('contextMenu.alignBottom')}
            onClick={() => runAlign('bottom')}
          />
          <MenuDivider />
          <MenuRow
            icon={<AlignHorizontalSpaceAround size={15} />}
            label={t('contextMenu.distributeH')}
            disabled={detachedIds.length < 3}
            onClick={() => runAlign('distribute-h')}
          />
          <MenuRow
            icon={<AlignVerticalSpaceAround size={15} />}
            label={t('contextMenu.distributeV')}
            disabled={detachedIds.length < 3}
            onClick={() => runAlign('distribute-v')}
          />
        </>
      );
    }

    menuBody = (
      <>
        <div
          className="px-2.5 py-1.5 text-xs font-semibold flex items-center justify-between gap-2"
          style={{ color: 'var(--wb-accent)' }}
          onMouseEnter={closeSubmenu}
        >
          <span className="truncate">{t('contextMenu.multiHeader', { count: validIds.length })}</span>
        </div>
        <MenuDivider />
        {detachedIds.length >= 2 && (
          <>
            {renderSubmenuTrigger(
              'align-floating',
              <AlignStartVertical size={15} />,
              t('contextMenu.groupAlignFloating')
            )}
            <MenuDivider />
          </>
        )}
        <MenuRow
          icon={<BoxSelect size={15} />}
          label={t('contextMenu.toggleBoundary')}
          shortcut={fmtKey('Mod+B')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(toggleBoundaryOnSelected)}
        />
        <MenuRow
          icon={<Braces size={15} />}
          label={t('contextMenu.toggleSummary')}
          shortcut={fmtKey('Mod+]')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(toggleSummaryOnSelected)}
        />
        {validIds.length === 2 && (
          <MenuRow
            icon={<ArrowUpRight size={15} />}
            label={t('contextMenu.connectSelected')}
            onMouseEnter={closeSubmenu}
            onClick={() =>
              run(() => {
                addRelationship(validIds[0], validIds[1]);
                showToast(t('toasts.relationCreated'));
              })
            }
          />
        )}
        {foldableIds.length > 0 && (
          <>
            <MenuRow
              icon={<ChevronsDownUp size={15} />}
              label={t('contextMenu.foldSelected')}
              onMouseEnter={closeSubmenu}
              onClick={() => run(() => setFoldOnTopics(foldableIds, true))}
            />
            <MenuRow
              icon={<ChevronsUpDown size={15} />}
              label={t('contextMenu.unfoldSelected')}
              onMouseEnter={closeSubmenu}
              onClick={() => run(() => setFoldOnTopics(foldableIds, false))}
            />
          </>
        )}
        {copiedTopicStyle !== null && (
          <MenuRow
            icon={<Paintbrush size={15} />}
            label={t('contextMenu.pasteStyle')}
            onMouseEnter={closeSubmenu}
            onClick={() =>
              run(() => {
                if (pasteTopicStyle(validIds)) showToast(t('toasts.stylePasted'));
              })
            }
          />
        )}
        <MenuRow
          icon={<RotateCcw size={15} />}
          label={t('contextMenu.resetStyle')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(() => resetTopicStyle(validIds))}
        />
        <MenuDivider />
        <MenuRow
          icon={<Copy size={15} />}
          label={t('contextMenu.copySelected')}
          shortcut={fmtKey('Mod+C')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(copySelected)}
        />
        {nonRootIds.length > 0 && (
          <>
            <MenuRow
              icon={<Scissors size={15} />}
              label={t('contextMenu.cutSelected')}
              shortcut={fmtKey('Mod+X')}
              onMouseEnter={closeSubmenu}
              onClick={() => run(cutSelected)}
            />
            <MenuRow
              icon={<Trash2 size={15} />}
              label={t('contextMenu.deleteSelected')}
              shortcut={fmtKey('Del')}
              danger
              onMouseEnter={closeSubmenu}
              onClick={() => run(deleteSelected)}
            />
          </>
        )}
        <MenuDivider />
        <MenuRow
          icon={<X size={15} />}
          label={t('contextMenu.clearSelection')}
          shortcut={fmtKey('Esc')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(clearSelection)}
        />
      </>
    );
  } else if (menu.kind === 'canvas') {
    submenuContents['canvas-view'] = (
      <>
        <MenuRow
          icon={<Maximize2 size={15} />}
          label={t('contextMenu.fitCanvas')}
          shortcut={fmtKey('Mod+1')}
          onClick={() => run(() => onFitCanvas?.())}
        />
        <MenuRow
          icon={<RotateCcw size={15} />}
          label={t('contextMenu.resetZoom')}
          shortcut={fmtKey('Mod+0')}
          onClick={() => run(() => setViewport({ panX: 0, panY: 0, scale: 1 }))}
        />
        <MenuDivider />
        <MenuRow
          icon={<ChevronsUpDown size={15} />}
          label={t('contextMenu.unfoldAll')}
          onClick={() => run(() => foldAll(false))}
        />
        <MenuRow
          icon={<ChevronsDownUp size={15} />}
          label={t('contextMenu.foldAll')}
          onClick={() => run(() => foldAll(true))}
        />
        <MenuDivider />
        {([1, 2, 3, 4, 5] as const).map((level) => (
          <MenuRow
            key={`fold-level-${level}`}
            icon={<Layers size={15} />}
            label={t('contextMenu.foldToLevel', { level })}
            shortcut={fmtKey(`Mod+Alt+${level}`)}
            onClick={() =>
              run(() => {
                foldToLevel(level);
                showToast(t('toasts.foldedToLevel', { level }));
              })
            }
          />
        ))}
        <MenuDivider />
        <MenuRow
          icon={<Grid3X3 size={15} />}
          label={t('contextMenu.toggleDotGrid')}
          trailing={showDotGrid ? <Check size={14} style={{ color: 'var(--wb-accent)' }} /> : null}
          onClick={() => run(() => setShowDotGrid(!showDotGrid))}
        />
        <MenuRow
          icon={<MapIcon size={15} />}
          label={t('contextMenu.toggleMiniMap')}
          trailing={showMiniMap ? <Check size={14} style={{ color: 'var(--wb-accent)' }} /> : null}
          onClick={() => run(() => setShowMiniMap(!showMiniMap))}
        />
      </>
    );

    submenuContents['canvas-export'] = (
      <>
        <MenuRow
          icon={<ImageDown size={15} />}
          label={t('contextMenu.copyPng')}
          onClick={() => run(() => void copyMapPng())}
        />
        <MenuRow
          icon={<Download size={15} />}
          label={t('contextMenu.exportDoc')}
          shortcut={fmtKey('Mod+E')}
          onClick={() => run(() => openModal('exportCenter'))}
        />
        <MenuDivider />
        <MenuRow
          icon={<Wand2 size={15} />}
          label={t('contextMenu.aiGenerateMap')}
          shortcut={fmtKey('Mod+Shift+G')}
          accent
          onClick={() => run(() => openModal('aiGenerate'))}
        />
      </>
    );

    menuBody = (
      <>
        <MenuRow
          icon={<MessageSquarePlus size={15} />}
          label={t('contextMenu.insertFloatingHere')}
          onMouseEnter={closeSubmenu}
          onClick={() =>
            run(() =>
              addFloatingTopic({ x: Math.round(menu.worldX), y: Math.round(menu.worldY) }, true)
            )
          }
        />
        <MenuRow
          icon={<ClipboardPaste size={15} />}
          label={t('contextMenu.pasteHere')}
          shortcut={fmtKey('Mod+V')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(pasteWithClipboard)}
        />
        <MenuRow
          icon={<CheckSquare size={15} />}
          label={t('contextMenu.selectAllTopics')}
          shortcut={fmtKey('Mod+A')}
          onMouseEnter={closeSubmenu}
          onClick={() =>
            run(() => {
              const ids = selectAllTopics();
              if (ids.length > 1) {
                showToast(t('toasts.allSelected', { count: ids.length }));
              }
            })
          }
        />
        <MenuDivider />

        {/* Compact Undo / Redo Bar */}
        <div className="grid grid-cols-2 gap-1 px-1 py-0.5" onMouseEnter={closeSubmenu}>
          <button
            type="button"
            disabled={!canUndo}
            onClick={() => run(undo)}
            className="wb-btn px-2 py-1.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none"
            title={`${t('contextMenu.undo')} (${fmtKey('Mod+Z')})`}
          >
            <Undo2 size={13.5} className="opacity-75 shrink-0" />
            <span className="truncate">{t('contextMenu.undo')}</span>
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={() => run(redo)}
            className="wb-btn px-2 py-1.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none"
            title={`${t('contextMenu.redo')} (${fmtKey('Mod+Redo')})`}
          >
            <Redo2 size={13.5} className="opacity-75 shrink-0" />
            <span className="truncate">{t('contextMenu.redo')}</span>
          </button>
        </div>

        <MenuDivider />
        {renderSubmenuTrigger('canvas-view', <Eye size={15} />, t('contextMenu.groupView'))}
        <MenuRow
          icon={<Search size={15} />}
          label={t('contextMenu.findReplace')}
          shortcut={fmtKey('Mod+F')}
          onMouseEnter={closeSubmenu}
          onClick={() => run(() => setSearchOpen(true))}
        />
        {renderSubmenuTrigger('canvas-export', <Download size={15} />, t('contextMenu.groupExport'))}
      </>
    );
  } else if (menu.kind === 'boundary') {
    const found = findTopicWithParent(sheet.rootTopic, menu.parentId);
    const boundary = found?.topic.boundaries?.find((x) => x.id === menu.id);
    if (!boundary) return null;

    const boundaryShapes: Array<{ id: NonNullable<Boundary['shape']>; label: string }> = [
      { id: 'rounded-rect', label: t('styleTab.boundaryShapeRounded') },
      { id: 'rect', label: t('styleTab.boundaryShapeRect') },
      { id: 'wave', label: t('styleTab.boundaryShapeWave') },
      { id: 'scallop', label: t('styleTab.boundaryShapeScallop') }
    ];

    menuBody = (
      <>
        <div
          className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--wb-text-muted)' }}
        >
          {t('contextMenu.boundaryHeader')}
        </div>
        <MenuRow
          icon={<PenLine size={15} />}
          label={t('contextMenu.editBoundaryTitle')}
          onClick={() =>
            run(() => setEditingBoundary({ parentId: menu.parentId, id: menu.id }))
          }
        />
        <div className="px-2.5 py-1.5 space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--wb-text-muted)' }}>
            {t('styleTab.boundaryShape')}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {boundaryShapes.map((sp) => {
              const active = (boundary.shape || 'rounded-rect') === sp.id;
              return (
                <button
                  key={sp.id}
                  onClick={() =>
                    run(() => updateBoundary(menu.parentId, menu.id, { shape: sp.id }))
                  }
                  className="wb-btn px-2 py-1 rounded-chip border text-xs font-medium truncate"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {sp.label}
                </button>
              );
            })}
          </div>
        </div>
        <MenuRow
          icon={<Palette size={15} />}
          label={t('contextMenu.openInspectorStyle')}
          onClick={() => run(() => setInspectorTab('style'))}
        />
        <MenuDivider />
        <MenuRow
          icon={<Trash2 size={15} />}
          label={t('contextMenu.deleteBoundary')}
          shortcut={fmtKey('Del')}
          danger
          onClick={() => run(deleteSelected)}
        />
      </>
    );
  } else if (menu.kind === 'summary') {
    const found = findTopicWithParent(sheet.rootTopic, menu.parentId);
    const summary = found?.topic.summaries?.find((x) => x.id === menu.id);
    if (!summary) return null;

    const braceStyles: Array<{ id: NonNullable<Summary['braceStyle']>; label: string }> = [
      { id: 'curly', label: t('styleTab.braceCurly') },
      { id: 'round', label: t('styleTab.braceRound') },
      { id: 'square', label: t('styleTab.braceSquare') }
    ];

    menuBody = (
      <>
        <div
          className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--wb-text-muted)' }}
        >
          {t('contextMenu.summaryHeader')}
        </div>
        <MenuRow
          icon={<PenLine size={15} />}
          label={t('contextMenu.editSummaryTopic')}
          onClick={() =>
            run(() => {
              selectTopic(summary.topicId);
              setEditingTopic(summary.topicId);
            })
          }
        />
        <div className="px-2.5 py-1.5 space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--wb-text-muted)' }}>
            {t('styleTab.braceStyle')}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {braceStyles.map((bs) => {
              const active = (summary.braceStyle || 'curly') === bs.id;
              return (
                <button
                  key={bs.id}
                  onClick={() =>
                    run(() => updateSummary(menu.parentId, menu.id, { braceStyle: bs.id }))
                  }
                  className="wb-btn px-1.5 py-1 rounded-chip border text-xs font-medium truncate"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {bs.label}
                </button>
              );
            })}
          </div>
        </div>
        <MenuRow
          icon={<Palette size={15} />}
          label={t('contextMenu.openInspectorStyle')}
          onClick={() => run(() => setInspectorTab('style'))}
        />
        <MenuDivider />
        <MenuRow
          icon={<Trash2 size={15} />}
          label={t('contextMenu.deleteSummary')}
          shortcut={fmtKey('Del')}
          danger
          onClick={() => run(deleteSelected)}
        />
      </>
    );
  } else if (menu.kind === 'relationship') {
    const rel = sheet.relationships.find((r) => r.id === menu.id);
    if (!rel) return null;

    const relLineTypes: Array<{ id: RelationshipLineType; label: string }> = [
      { id: 'bezier', label: t('styleTab.lineBezier') },
      { id: 'straight', label: t('styleTab.lineStraight') },
      { id: 'rounded-elbow', label: t('styleTab.lineRoundedElbow') },
      { id: 'polyline', label: t('styleTab.linePolyline') }
    ];
    const relDashOpts: Array<{ val: Relationship['strokeDasharray']; label: string }> = [
      { val: '6 4', label: t('styleTab.relDashed') },
      { val: '2 4', label: t('styleTab.relDotted') },
      { val: 'none', label: t('styleTab.relSolid') }
    ];

    menuBody = (
      <>
        <div
          className="px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider"
          style={{ color: 'var(--wb-text-muted)' }}
        >
          {t('contextMenu.relationshipHeader')}
        </div>
        <MenuRow
          icon={<PenLine size={15} />}
          label={t('contextMenu.editRelLabel')}
          onClick={() => run(() => setEditingRelationshipId(menu.id))}
        />
        <div className="px-2.5 py-1.5 space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--wb-text-muted)' }}>
            {t('styleTab.relShape')}
          </div>
          <div className="grid grid-cols-2 gap-1">
            {relLineTypes.map((lt) => {
              const active = (rel.lineType || 'bezier') === lt.id;
              return (
                <button
                  key={lt.id}
                  onClick={() => run(() => updateRelationship(menu.id, { lineType: lt.id }))}
                  className="wb-btn px-2 py-1 rounded-chip border text-xs font-medium truncate"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {lt.label}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-3 gap-1 pt-0.5">
            {relDashOpts.map((opt) => {
              const active = (rel.strokeDasharray ?? '6 4') === opt.val;
              return (
                <button
                  key={opt.val || 'solid'}
                  onClick={() =>
                    run(() => updateRelationship(menu.id, { strokeDasharray: opt.val }))
                  }
                  className="wb-btn px-1.5 py-1 rounded-chip border text-xs font-medium truncate"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
        {(rel.lineType || 'bezier') === 'bezier' && (
          <MenuRow
            icon={<RotateCcw size={15} />}
            label={t('contextMenu.resetRelCurve')}
            onClick={() =>
              run(() =>
                updateRelationship(menu.id, {
                  controlPoint1: undefined,
                  controlPoint2: undefined
                })
              )
            }
          />
        )}
        <MenuRow
          icon={<ArrowLeftRight size={15} />}
          label={t('contextMenu.reverseRelDirection')}
          onClick={() =>
            run(() =>
              updateRelationship(menu.id, {
                end1Id: rel.end2Id,
                end2Id: rel.end1Id,
                controlPoint1: rel.controlPoint2,
                controlPoint2: rel.controlPoint1
              })
            )
          }
        />
        <MenuRow
          icon={<Palette size={15} />}
          label={t('contextMenu.openInspectorStyle')}
          onClick={() => run(() => setInspectorTab('style'))}
        />
        <MenuDivider />
        <MenuRow
          icon={<Trash2 size={15} />}
          label={t('contextMenu.deleteRelationship')}
          shortcut={fmtKey('Del')}
          danger
          onClick={() => run(deleteSelected)}
        />
      </>
    );
  }

  if (!menuBody) return null;

  const activeSubmenuContent = activeSubmenu ? submenuContents[activeSubmenu] : null;
  const fallbackLeft =
    typeof window !== 'undefined' ? Math.max(10, Math.min(menu.x, window.innerWidth - 280)) : menu.x;
  const fallbackTop =
    typeof window !== 'undefined' ? Math.max(10, Math.min(menu.y, window.innerHeight - 360)) : menu.y;

  return (
    <>
      <div
        ref={boxRef}
        data-context-menu=""
        onContextMenu={(e) => e.preventDefault()}
        className="fixed z-50 w-[248px] overflow-hidden rounded-panel wb-acrylic-menu mf-animate-in text-[13px]"
        style={{
          left: pos ? pos.left : fallbackLeft,
          top: pos ? pos.top : fallbackTop
        }}
      >
        <div className="max-h-[82vh] overflow-y-auto p-1.5 space-y-0.5">
          {menuBody}
        </div>
      </div>

      {activeSubmenu && activeSubmenuContent && !isCompactViewport && (
        <div
          ref={submenuRef}
          data-context-menu=""
          onMouseEnter={clearHoverTimer}
          onMouseLeave={scheduleCloseSubmenu}
          onContextMenu={(e) => e.preventDefault()}
          className="fixed z-50 w-[232px] overflow-hidden rounded-panel wb-acrylic-menu mf-animate-in text-[13px]"
          style={{
            left: submenuPos ? submenuPos.left : -9999,
            top: submenuPos ? submenuPos.top : -9999,
            visibility: submenuPos ? 'visible' : 'hidden'
          }}
        >
          <div className="max-h-[80vh] overflow-y-auto p-1.5 space-y-0.5">
            {activeSubmenuContent}
          </div>
        </div>
      )}
    </>
  );
};
