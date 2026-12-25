import React, { useEffect, useRef } from 'react';
import { CheckSquare, Map as MapIcon, Palette, Puzzle, Tag } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { clampPanelWidth } from '../../core/ui/panelLayout';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ResizeHandle } from '../common/ResizeHandle';
import { MapTab } from './MapTab';
import { MarkerPanel } from './MarkerPanel';
import { StyleTab } from './StyleTab';
import { TaskTab } from './TaskTab';

const PluginTabMount: React.FC<{
  render: (el: HTMLElement) => () => void;
}> = ({ render }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!hostRef.current) return;
    const cleanup = render(hostRef.current);
    return () => {
      if (typeof cleanup === 'function') cleanup();
    };
  }, [render]);
  return <div ref={hostRef} />;
};

export const InspectorPanel: React.FC = () => {
  const { t } = useI18n();
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const setPanelWidth = useUIStore((s) => s.setPanelWidth);
  const resetPanelWidth = useUIStore((s) => s.resetPanelWidth);
  const inspectorTab = useUIStore((s) => s.inspectorTab);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const viewMode = useUIStore((s) => s.viewMode);
  const showMiniMap = useUIStore((s) => s.showMiniMap);
  const windowWidth = useWindowWidth();

  const pluginTabs = usePluginStore((s) => s.inspectorTabs);

  if (!inspectorOpen || (viewMode !== 'mindmap' && viewMode !== 'split')) return null;

  const baseTabs = [
    { id: 'style', title: t('inspector.style'), icon: <Palette size={14} /> },
    { id: 'task', title: t('inspector.task'), icon: <CheckSquare size={14} /> },
    { id: 'map', title: t('inspector.map'), icon: <MapIcon size={14} /> },
    { id: 'marker', title: t('inspector.marker'), icon: <Tag size={14} /> },
    ...pluginTabs.map((pt) => ({
      id: `${pt.pluginId}:${pt.id}`,
      title: pt.title,
      icon: <Puzzle size={14} />
    }))
  ];

  const activePluginTab = pluginTabs.find((pt) => `${pt.pluginId}:${pt.id}` === inspectorTab);

  const effectiveWidth = clampPanelWidth('inspector', inspectorWidth, windowWidth);

  return (
    <aside
      className={`absolute right-[8px] ${
        showMiniMap ? 'bottom-[178px]' : 'bottom-[60px]'
      } z-20 wb-glass-drawer rounded-panel flex flex-col overflow-hidden mf-animate-in transition-[top] duration-150`}
      style={{
        width: `${effectiveWidth}px`,
        top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))'
      }}
    >
      <ResizeHandle
        panel="inspector"
        side="left"
        width={effectiveWidth}
        onResize={(nextW) => setPanelWidth('inspector', nextW, windowWidth)}
        onReset={() => resetPanelWidth('inspector')}
        ariaLabel={t('titlebar.inspectorTooltip')}
      />
      <div className="p-2.5 shrink-0 border-b" style={{ borderColor: 'var(--wb-border)' }}>
        <FluidSegmentedControl
          variant="rounded"
          size="sm"
          fullWidth
          buttonClassName="px-1 text-[12.5px]"
          value={inspectorTab}
          onChange={setInspectorTab}
          className="overflow-x-auto"
          options={baseTabs.map((tab) => ({
            id: tab.id,
            label: tab.title,
            title: tab.title,
            icon: tab.icon
          }))}
        />
      </div>

      <div className="flex-1 overflow-y-auto p-3.5">
        {inspectorTab === 'style' && <StyleTab />}
        {inspectorTab === 'task' && <TaskTab />}
        {inspectorTab === 'map' && <MapTab />}
        {inspectorTab === 'marker' && <MarkerPanel />}
        {activePluginTab && <PluginTabMount render={activePluginTab.render} />}
      </div>
    </aside>
  );
};
