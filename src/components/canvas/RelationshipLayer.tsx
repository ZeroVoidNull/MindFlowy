import React, { useState } from 'react';
import { useI18n } from '../../core/i18n';
import type { LayoutRelationship } from '../../core/model/types';

interface Props {
  relationships: LayoutRelationship[];
  selectedId: string | null;
  scale: number;
  onSelect: (id: string) => void;
  onUpdateControlPoint: (
    id: string,
    which: 'cp1' | 'cp2',
    offset: { x: number; y: number }
  ) => void;
  onStartEditTitle: (id: string) => void;
  onContextMenu?: (e: React.MouseEvent, id: string) => void;
}

export const RelationshipLayer: React.FC<Props> = ({
  relationships,
  selectedId,
  scale,
  onSelect,
  onUpdateControlPoint,
  onStartEditTitle,
  onContextMenu
}) => {
  const { t } = useI18n();
  const [dragCp, setDragCp] = useState<{
    id: string;
    which: 'cp1' | 'cp2';
    x: number;
    y: number;
  } | null>(null);

  const startHandleDrag = (
    e: React.MouseEvent,
    rel: LayoutRelationship,
    which: 'cp1' | 'cp2'
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const baseAnchorX = which === 'cp1' ? rel.x1 : rel.x2;
    const baseAnchorY = which === 'cp1' ? rel.y1 : rel.y2;
    const origCp = which === 'cp1' ? rel.cp1 : rel.cp2;
    let latestX = origCp.x;
    let latestY = origCp.y;

    const onMove = (ev: MouseEvent) => {
      const dx = (ev.clientX - startX) / scale;
      const dy = (ev.clientY - startY) / scale;
      latestX = origCp.x + dx;
      latestY = origCp.y + dy;
      setDragCp({ id: rel.id, which, x: latestX, y: latestY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setDragCp(null);
      if (latestX !== origCp.x || latestY !== origCp.y) {
        onUpdateControlPoint(rel.id, which, {
          x: Math.round(latestX - baseAnchorX),
          y: Math.round(latestY - baseAnchorY)
        });
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <g id="layer-relationships">
      {relationships.map((r) => {
        const isSelected = r.id === selectedId;
        const title = r.relationship.title || t('defaults.relationship');
        const labelW = Math.max(44, title.length * 10 + 16);

        const cp1 =
          dragCp && dragCp.id === r.id && dragCp.which === 'cp1'
            ? { x: dragCp.x, y: dragCp.y }
            : r.cp1;
        const cp2 =
          dragCp && dragCp.id === r.id && dragCp.which === 'cp2'
            ? { x: dragCp.x, y: dragCp.y }
            : r.cp2;
        const path =
          dragCp && dragCp.id === r.id
            ? `M ${r.x1} ${r.y1} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${r.x2} ${r.y2}`
            : r.path;
        const labelPos =
          dragCp && dragCp.id === r.id
            ? {
                x: 0.125 * r.x1 + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * r.x2,
                y: 0.125 * r.y1 + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * r.y2
              }
            : r.labelPos;

        const lineType = r.relationship.lineType || 'bezier';
        const isBezier = lineType === 'bezier';
        const markerUrl = (kind: 'none' | 'arrow' | 'dot' | 'diamond' | undefined, fallback: 'none' | 'arrow') => {
          const eff = kind ?? fallback;
          if (eff === 'none') return undefined;
          if (eff === 'dot') return 'url(#mf-rel-dot)';
          if (eff === 'diamond') return 'url(#mf-rel-diamond)';
          return 'url(#mf-rel-arrow)';
        };
        const markerStartAttr = markerUrl(r.relationship.end1Arrow, 'none');
        const markerEndAttr = markerUrl(r.relationship.end2Arrow, 'arrow');
        const effectiveDash =
          r.strokeDasharray === 'none' ? undefined : r.strokeDasharray || '6 4';

        return (
          <g
            key={r.id}
            data-relationship-id={r.id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(r.id);
            }}
            onContextMenu={(e) => onContextMenu?.(e, r.id)}
          >
            <path
              d={path}
              fill="none"
              stroke={r.stroke}
              strokeWidth={isSelected ? r.strokeWidth + 1 : r.strokeWidth}
              strokeLinecap="round"
              strokeDasharray={effectiveDash}
              markerStart={markerStartAttr}
              markerEnd={markerEndAttr}
            />
            <path d={path} fill="none" stroke="transparent" strokeWidth={14} />

            {/* Pill label */}
            <g
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect(r.id);
                onStartEditTitle(r.id);
              }}
            >
              <title>{t('canvas.relDoubleClickHint')}</title>
              <rect
                x={labelPos.x - labelW / 2}
                y={labelPos.y - 10}
                width={labelW}
                height={20}
                rx={10}
                fill={r.stroke}
              />
              <text
                x={labelPos.x}
                y={labelPos.y + 3.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize={10.5}
                fontWeight={600}
              >
                {title}
              </text>
            </g>

            {/* Bezier Control Handles when Selected */}
            {isSelected && isBezier && (
              <g>
                <line
                  x1={r.x1}
                  y1={r.y1}
                  x2={cp1.x}
                  y2={cp1.y}
                  stroke={r.stroke}
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                />
                <line
                  x1={r.x2}
                  y1={r.y2}
                  x2={cp2.x}
                  y2={cp2.y}
                  stroke={r.stroke}
                  strokeOpacity={0.5}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={cp1.x}
                  cy={cp1.y}
                  r={6}
                  fill="#ffffff"
                  stroke={r.stroke}
                  strokeWidth={2}
                  style={{ cursor: 'grab' }}
                  onMouseDown={(e) => startHandleDrag(e, r, 'cp1')}
                />
                <circle
                  cx={cp2.x}
                  cy={cp2.y}
                  r={6}
                  fill="#ffffff"
                  stroke={r.stroke}
                  strokeWidth={2}
                  style={{ cursor: 'grab' }}
                  onMouseDown={(e) => startHandleDrag(e, r, 'cp2')}
                />
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
};
