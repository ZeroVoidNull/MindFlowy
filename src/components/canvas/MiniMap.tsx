import React from 'react';
import { Maximize2, Minus, Move, Plus, ZoomIn } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import type { LayoutResult } from '../../core/model/types';
import { computeHorizontalUiOffset } from '../../core/ui/panelLayout';
import { getModKeyLabel } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';

interface Props {
  layout: LayoutResult | null;
  containerSize: { width: number; height: number };
  selectedIds: string[];
  onFit: () => void;
  onZoomIn?: () => void;
  onZoomOut?: () => void;
}

export const MiniMap: React.FC<Props> = ({
  layout,
  containerSize,
  selectedIds,
  onFit,
  onZoomIn,
  onZoomOut
}) => {
  const { t } = useI18n();
  const viewport = useUIStore((s) => s.viewport);
  const setViewport = useUIStore((s) => s.setViewport);
  const wheelMode = useUIStore((s) => s.wheelMode);
  const toggleWheelMode = useUIStore((s) => s.toggleWheelMode);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const zenMode = useUIStore((s) => s.zenMode);
  const viewMode = useUIStore((s) => s.viewMode);
  const showMiniMap = useUIStore((s) => s.showMiniMap);
  const osPlatform = useUIStore((s) => s.osPlatform);

  const mmW = 184;
  const mmH = 98;

  let mmScale = 1;
  let offsetX = 0;
  let offsetY = 0;
  if (layout) {
    const { minX, minY, maxX, maxY } = layout.bounds;
    const w = Math.max(100, maxX - minX);
    const h = Math.max(80, maxY - minY);
    mmScale = Math.min(mmW / w, mmH / h);
    offsetX = (mmW - w * mmScale) / 2 - minX * mmScale;
    offsetY = (mmH - h * mmScale) / 2 - minY * mmScale;
  }

  const inspectorOffset = computeHorizontalUiOffset(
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
    containerSize.width
  );
  const worldLeft =
    (0 - (containerSize.width / 2 + viewport.panX + inspectorOffset)) / viewport.scale;
  const worldTop = (0 - (containerSize.height / 2 + viewport.panY)) / viewport.scale;
  const worldW = containerSize.width / viewport.scale;
  const worldH = containerSize.height / viewport.scale;

  const handleMiniMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!layout) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const worldX = (e.clientX - rect.left - offsetX) / mmScale;
    const worldY = (e.clientY - rect.top - offsetY) / mmScale;
    setViewport({
      panX: -worldX * viewport.scale,
      panY: -worldY * viewport.scale
    });
  };

  return (
    <div id="minimap-dock" className="absolute bottom-[8px] right-[8px] z-20 flex flex-col items-end gap-[8px]">
      {showMiniMap && layout && (
        <div
          className="wb-glass rounded-panel p-[6px] w-[196px] h-[110px] relative overflow-hidden"
        >
          <svg
            width={mmW}
            height={mmH}
            className="block cursor-pointer"
            onClick={handleMiniMapClick}
          >
            <g transform={`translate(${offsetX}, ${offsetY}) scale(${mmScale})`}>
              {layout.edges.map((e) => {
                const from = layout.nodeMap[e.fromId];
                const to = layout.nodeMap[e.toId];
                if (!from || !to) return null;
                return (
                  <line
                    key={e.id}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={e.color}
                    strokeWidth={2 / mmScale}
                    strokeOpacity={0.45}
                  />
                );
              })}
              {layout.nodes.map((n) => (
                <rect
                  key={n.id}
                  x={n.x - n.width / 2}
                  y={n.y - n.height / 2}
                  width={n.width}
                  height={n.height}
                  rx={6}
                  fill={selectedIds.includes(n.id) ? 'var(--wb-accent)' : n.style.branchColor}
                  fillOpacity={selectedIds.includes(n.id) ? 1 : 0.68}
                />
              ))}
            </g>
            <rect
              x={offsetX + worldLeft * mmScale}
              y={offsetY + worldTop * mmScale}
              width={Math.max(12, worldW * mmScale)}
              height={Math.max(10, worldH * mmScale)}
              rx={4}
              fill="var(--wb-accent-soft)"
              stroke="var(--wb-accent)"
              strokeWidth={1.3}
            />
          </svg>
          <span
            className="absolute top-1.5 left-2.5 text-[10.5px] font-medium pointer-events-none"
            style={{ color: 'var(--wb-text-muted)' }}
          >
            {t('minimap.title')}
          </span>
        </div>
      )}

      <div className="relative wb-glass rounded-panel p-[6px] flex items-center gap-0.5 overflow-hidden">
        <button
          onClick={toggleWheelMode}
          className="wb-btn px-2.5 h-[32px] rounded-ctl text-[12.5px] font-medium whitespace-nowrap flex items-center gap-1.5"
          style={{
            color: wheelMode === 'zoom' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
            background: wheelMode === 'zoom' ? 'var(--wb-accent-soft)' : undefined
          }}
          title={t('minimap.wheelTooltip', { mod: getModKeyLabel(osPlatform) })}
        >
          {wheelMode === 'zoom' ? <ZoomIn size={14} /> : <Move size={14} />}
          <span>{wheelMode === 'zoom' ? t('minimap.wheelZoom') : t('minimap.wheelScroll')}</span>
        </button>
        <div className="w-px h-5 mx-0.5" style={{ background: 'var(--wb-border)' }} />
        <button
          onClick={() => (onZoomOut ? onZoomOut() : setViewport({ scale: viewport.scale / 1.18 }))}
          className="wb-btn w-[32px] h-[32px] rounded-ctl flex items-center justify-center"
          title={t('minimap.zoomOut')}
        >
          <Minus size={15} />
        </button>
        <button
          onClick={() => setViewport({ scale: 1, panX: 0, panY: 0 })}
          className="wb-btn wb-num px-2 h-[32px] rounded-ctl text-[12.5px] font-mono font-medium min-w-[50px]"
          title={t('minimap.zoomReset')}
        >
          {Math.round(viewport.scale * 100)}%
        </button>
        <button
          onClick={() => (onZoomIn ? onZoomIn() : setViewport({ scale: viewport.scale * 1.18 }))}
          className="wb-btn w-[32px] h-[32px] rounded-ctl flex items-center justify-center"
          title={t('minimap.zoomIn')}
        >
          <Plus size={15} />
        </button>
        <div className="w-px h-5 mx-0.5" style={{ background: 'var(--wb-border)' }} />
        <button
          onClick={onFit}
          className="wb-btn px-2.5 h-[32px] rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
          title={t('minimap.fitTooltip')}
        >
          <Maximize2 size={14} />
          <span>{t('minimap.fit')}</span>
        </button>
      </div>
    </div>
  );
};
