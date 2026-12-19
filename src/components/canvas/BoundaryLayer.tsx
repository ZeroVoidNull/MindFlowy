import React from 'react';
import { useI18n } from '../../core/i18n';
import type { LayoutBoundary } from '../../core/model/types';

interface Props {
  boundaries: LayoutBoundary[];
  selectedBoundary: { parentId: string; id: string } | null;
  onSelect: (parentId: string, id: string) => void;
  onDoubleClick?: (parentId: string, id: string) => void;
  onContextMenu?: (e: React.MouseEvent, parentId: string, id: string) => void;
}

export const BoundaryLayer: React.FC<Props> = React.memo(
  ({ boundaries, selectedBoundary, onSelect, onDoubleClick, onContextMenu }) => {
    const { t } = useI18n();
    return (
      <g id="layer-boundaries">
        {boundaries.map((b) => {
          if (b.decorative) {
            return (
              <path
                key={b.id}
                d={b.path}
                fill={b.fill}
                stroke={b.stroke}
                strokeWidth={1.5}
                strokeDasharray={b.strokeDasharray || '6 4'}
                pointerEvents="none"
              />
            );
          }
          const cleanId = b.id.replace(/-(1|-1)$/, '');
          const isSelected =
            selectedBoundary?.id === cleanId && selectedBoundary?.parentId === b.parentId;
          const labelText = b.title || t('defaults.boundary');
          const labelW = Math.max(46, labelText.length * 11 + 16);
          return (
            <g
              key={b.id}
              data-boundary-parent-id={b.parentId}
              data-boundary-id={cleanId}
              style={{ cursor: 'pointer' }}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(b.parentId, cleanId);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onSelect(b.parentId, cleanId);
                onDoubleClick?.(b.parentId, cleanId);
              }}
              onContextMenu={(e) => onContextMenu?.(e, b.parentId, cleanId)}
            >
              <path
                d={b.path}
                fill={b.fill}
                stroke={b.stroke}
                strokeWidth={isSelected ? 2.5 : 1.5}
                strokeDasharray={b.strokeDasharray || '6 4'}
              />
              {(b.title || isSelected) && (
                <>
                  <rect
                    x={b.x + 12}
                    y={b.y - 10}
                    width={labelW}
                    height={20}
                    rx={10}
                    fill={b.stroke}
                  />
                  <text
                    x={b.x + 12 + labelW / 2}
                    y={b.y + 3.5}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={10.5}
                    fontWeight={600}
                  >
                    {labelText}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </g>
    );
  }
);
BoundaryLayer.displayName = 'BoundaryLayer';
