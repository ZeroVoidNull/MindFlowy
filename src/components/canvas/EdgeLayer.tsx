import React from 'react';
import type { LayoutEdge } from '../../core/model/types';

interface Props {
  edges: LayoutEdge[];
}

export const EdgeLayer: React.FC<Props> = React.memo(({ edges }) => (
  <g id="layer-edges">
    {edges.map((e) => (
      <g key={e.id}>
        {e.isFilledTapered ? (
          <path d={e.path} fill={e.color} fillOpacity={0.92} />
        ) : (
          <path
            d={e.path}
            fill="none"
            stroke={e.color}
            strokeWidth={e.width}
            strokeLinecap="round"
            strokeDasharray={e.strokeDasharray}
            markerEnd={e.markerEndArrow ? 'url(#mf-spine-arrow)' : undefined}
          />
        )}
        {e.markerDot && (
          <circle
            cx={e.markerDot.x}
            cy={e.markerDot.y}
            r={e.markerDot.r}
            fill={e.markerDot.color}
            stroke="#ffffff"
            strokeWidth={2}
          />
        )}
      </g>
    ))}
  </g>
));
EdgeLayer.displayName = 'EdgeLayer';
