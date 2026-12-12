import React from 'react';
import type { LayoutSummary } from '../../core/model/types';

interface Props {
  summaries: LayoutSummary[];
  selectedSummary: { parentId: string; id: string } | null;
  onSelect: (parentId: string, id: string) => void;
  onContextMenu?: (e: React.MouseEvent, parentId: string, id: string) => void;
}

export const SummaryLayer: React.FC<Props> = React.memo(
  ({ summaries, selectedSummary, onSelect, onContextMenu }) => (
    <g id="layer-summaries">
      {summaries.map((s) => {
        const isSelected =
          selectedSummary?.id === s.id && selectedSummary?.parentId === s.parentId;
        return (
          <g
            key={s.id}
            data-summary-parent-id={s.parentId}
            data-summary-id={s.id}
            style={{ cursor: 'pointer' }}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(s.parentId, s.id);
            }}
            onContextMenu={(e) => onContextMenu?.(e, s.parentId, s.id)}
          >
            <path
              d={s.bracePath}
              fill="none"
              stroke={s.stroke}
              strokeWidth={isSelected ? 3.4 : 2.2}
              strokeLinecap="round"
            />
            {/* Invisible wider hit target */}
            <path d={s.bracePath} fill="none" stroke="transparent" strokeWidth={14} />
          </g>
        );
      })}
    </g>
  )
);
SummaryLayer.displayName = 'SummaryLayer';
