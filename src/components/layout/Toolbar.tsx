import React from 'react';
import {
  ArrowUpRight,
  BoxSelect,
  Braces,
  FileText,
  GitBranchPlus,
  Image as ImageIcon,
  Link2,
  ListPlus,
  MessageSquarePlus,
  MessageSquareQuote,
  Redo2,
  Sigma,
  Sparkles,
  Star,
  Undo2,
  Wand2
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { computeLayoutInsets } from '../../core/ui/panelLayout';
import { formatShortcutLabel, getModPrefix } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';

interface ToolBtnProps {
  icon: React.ReactNode;
  label: string;
  title?: string;
  disabled?: boolean;
  active?: boolean;
  onClick: () => void;
}

const ToolBtn: React.FC<ToolBtnProps> = ({ icon, label, title, disabled, active, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    title={title}
    aria-pressed={active}
    className={`wb-btn wb-tool-btn px-2.5 py-1.5 rounded-ctl flex flex-col items-center justify-center gap-1.5 min-w-[52px] h-[54px] disabled:opacity-35 shrink-0 ${
      active ? 'wb-btn-active' : ''
    }`}
  >
    {icon}
    <span className="wb-tool-label text-[12.5px] leading-none font-medium whitespace-nowrap">
      {label}
    </span>
  </button>
);

export const Toolbar: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const canUndo = useWorkbookStore((s) => s.canUndo);
  const canRedo = useWorkbookStore((s) => s.canRedo);
  const addChildTopic = useWorkbookStore((s) => s.addChildTopic);
  const addSiblingTopic = useWorkbookStore((s) => s.addSiblingTopic);
  const addFloatingTopic = useWorkbookStore((s) => s.addFloatingTopic);
  const toggleBoundaryOnSelected = useWorkbookStore((s) => s.toggleBoundaryOnSelected);
  const toggleSummaryOnSelected = useWorkbookStore((s) => s.toggleSummaryOnSelected);
  const setCallout = useWorkbookStore((s) => s.setCallout);
  const undo = useWorkbookStore((s) => s.undo);
  const redo = useWorkbookStore((s) => s.redo);

  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const inspectorTab = useUIStore((s) => s.inspectorTab);
  const setRelationDraftFromId = useUIStore((s) => s.setRelationDraftFromId);
  const relationDraftFromId = useUIStore((s) => s.relationDraftFromId);
  const setNotePopoverTopicId = useUIStore((s) => s.setNotePopoverTopicId);
  const notePopoverTopicId = useUIStore((s) => s.notePopoverTopicId);
  const setLinkPopoverTopicId = useUIStore((s) => s.setLinkPopoverTopicId);
  const linkPopoverTopicId = useUIStore((s) => s.linkPopoverTopicId);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const viewMode = useUIStore((s) => s.viewMode);
  const zenMode = useUIStore((s) => s.zenMode);
  const toggleAiPanel = useUIStore((s) => s.toggleAiPanel);
  const osPlatform = useUIStore((s) => s.osPlatform);
  const openModal = useUIStore((s) => s.openModal);
  const windowWidth = useWindowWidth();

  const toolbarActions = usePluginStore((s) => s.toolbarActions);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const selectedId = selectedTopicIds[0] || sheet.rootTopic.id;
  const foundSelected = findTopicWithParent(sheet.rootTopic, selectedId);
  const hasBoundary = foundSelected
    ? foundSelected.topic.children.attached.length > 0
      ? Boolean(foundSelected.topic.boundaries && foundSelected.topic.boundaries.length > 0)
      : Boolean(
          foundSelected.parent &&
            foundSelected.container === 'attached' &&
            foundSelected.parent.boundaries?.some(
              (b) => foundSelected.index >= b.range[0] && foundSelected.index <= b.range[1]
            )
        )
    : false;
  const summaryTargetParent = foundSelected
    ? foundSelected.topic.children.attached.length > 0
      ? foundSelected.topic
      : foundSelected.parent
    : null;
  const hasSummary = Boolean(
    summaryTargetParent?.summaries && summaryTargetParent.summaries.length > 0
  );
  const modSymbol = getModPrefix(osPlatform);
  const insets = computeLayoutInsets(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      inspectorOpen,
      inspectorWidth,
      aiPanelOpen,
      aiPanelWidth,
      zenMode,
      viewMode
    },
    windowWidth
  );

  return (
    <div
      id="floating-toolbar"
      className="pointer-events-none absolute z-20 flex justify-center transition-[left,right,top] duration-200 ease-[var(--ease-out)]"
      style={{
        top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))',
        left: `${insets.toolbarLeft}px`,
        right: `${insets.toolbarRight}px`
      }}
    >
      <div className="pointer-events-auto relative wb-glass rounded-panel max-w-full overflow-hidden">
        <div className="p-[6px] flex items-center gap-0.5 overflow-x-auto">
          <ToolBtn
            icon={<GitBranchPlus size={19} />}
            label={t('toolbar.child')}
            title={t('toolbar.childTooltip')}
            onClick={() => addChildTopic(selectedId, true)}
          />
          <ToolBtn
            icon={<ListPlus size={19} />}
            label={t('toolbar.sibling')}
            title={t('toolbar.siblingTooltip')}
            onClick={() => addSiblingTopic(selectedId, false, true)}
          />
          <ToolBtn
            icon={<MessageSquarePlus size={19} />}
            label={t('toolbar.floating')}
            title={t('toolbar.floatingTooltip')}
            onClick={() => addFloatingTopic({ x: -240, y: 200 }, true)}
          />

          <div className="w-px h-7 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />

          <ToolBtn
            icon={<BoxSelect size={19} />}
            label={t('toolbar.boundary')}
            title={t('toolbar.boundaryTooltip', { mod: modSymbol })}
            active={hasBoundary}
            onClick={toggleBoundaryOnSelected}
          />
          <ToolBtn
            icon={<Braces size={19} />}
            label={t('toolbar.summary')}
            title={t('toolbar.summaryTooltip', { mod: modSymbol })}
            active={hasSummary}
            onClick={toggleSummaryOnSelected}
          />
          <ToolBtn
            icon={<ArrowUpRight size={19} />}
            label={t('toolbar.relationship')}
            title={t('toolbar.relationshipTooltip', { mod: modSymbol })}
            active={Boolean(relationDraftFromId)}
            onClick={() => setRelationDraftFromId(relationDraftFromId ? null : selectedId)}
          />

          <div className="w-px h-7 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />

          <ToolBtn
            icon={<Star size={19} />}
            label={t('toolbar.marker')}
            title={t('toolbar.markerTooltip')}
            active={inspectorOpen && inspectorTab === 'marker'}
            onClick={() => setInspectorTab('marker')}
          />
          <ToolBtn
            icon={<FileText size={19} />}
            label={t('toolbar.note')}
            title={t('toolbar.noteTooltip')}
            active={notePopoverTopicId === selectedId}
            onClick={() =>
              setNotePopoverTopicId(notePopoverTopicId === selectedId ? null : selectedId)
            }
          />
          <ToolBtn
            icon={<ImageIcon size={19} />}
            label={t('toolbar.image')}
            title={t('toolbar.imageTooltip')}
            onClick={() => openModal('imageModal')}
          />
          <ToolBtn
            icon={<Link2 size={19} />}
            label={t('toolbar.link')}
            title={t('toolbar.linkTooltip')}
            active={linkPopoverTopicId === selectedId}
            onClick={() =>
              setLinkPopoverTopicId(linkPopoverTopicId === selectedId ? null : selectedId)
            }
          />
          <ToolBtn
            icon={<MessageSquareQuote size={19} />}
            label={t('toolbar.callout')}
            title={t('toolbar.calloutTooltip')}
            active={Boolean(foundSelected?.topic.callout)}
            onClick={() => {
              if (foundSelected?.topic.callout) {
                setCallout(selectedId, null);
              } else {
                setCallout(selectedId, { title: t('defaults.callout') });
              }
            }}
          />
          <ToolBtn
            icon={<Sigma size={19} />}
            label={t('toolbar.equation')}
            title={t('toolbar.equationTooltip')}
            active={Boolean(foundSelected?.topic.equation)}
            onClick={() => openModal('equationModal')}
          />

          <div className="w-px h-7 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />

          <ToolBtn
            icon={<Undo2 size={19} />}
            label={t('toolbar.undo')}
            title={`${t('toolbar.undo')} (${formatShortcutLabel('Mod+Z', osPlatform)})`}
            disabled={!canUndo}
            onClick={undo}
          />
          <ToolBtn
            icon={<Redo2 size={19} />}
            label={t('toolbar.redo')}
            title={`${t('toolbar.redo')} (${formatShortcutLabel('Mod+Redo', osPlatform)})`}
            disabled={!canRedo}
            onClick={redo}
          />

          <div className="w-px h-7 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />

          <ToolBtn
            icon={<Wand2 size={19} />}
            label={t('toolbar.aiGenerate')}
            title={t('toolbar.aiGenerateTooltip', {
              shortcut: formatShortcutLabel('Mod+Shift+G', osPlatform)
            })}
            onClick={() => openModal('aiGenerate')}
          />
          <ToolBtn
            icon={<Sparkles size={19} />}
            label={t('toolbar.aiCopilot')}
            title={t('toolbar.aiCopilotTooltip', { mod: modSymbol })}
            active={aiPanelOpen}
            onClick={toggleAiPanel}
          />

          {toolbarActions.length > 0 && (
            <>
              <div className="w-px h-7 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />
              {toolbarActions.map((act) => (
                <ToolBtn
                  key={`${act.pluginId}:${act.id}`}
                  icon={<span dangerouslySetInnerHTML={{ __html: act.iconSvg }} />}
                  label={act.label}
                  title={act.tooltip}
                  onClick={act.onClick}
                />
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
