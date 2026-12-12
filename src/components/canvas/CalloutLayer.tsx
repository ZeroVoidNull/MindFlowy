import React from 'react';
import type { LayoutCallout } from '../../core/model/types';

interface Props {
  callouts: LayoutCallout[];
  onDoubleClick: (topicId: string) => void;
  onDelete: (topicId: string) => void;
}

export const CalloutLayer: React.FC<Props> = ({ callouts, onDoubleClick, onDelete }) => {
  if (!callouts || callouts.length === 0) return null;

  return (
    <g className="mf-callout-layer">
      {callouts.map((c) => {
        const fontSize = 12;
        const lineHeight = fontSize * 1.32;
        const totalTextH = c.lines.length * lineHeight;
        const startY = c.y - totalTextH / 2 + fontSize * 0.92;

        return (
          <g
            key={c.id}
            className="group cursor-pointer"
            onDoubleClick={(e) => {
              e.stopPropagation();
              onDoubleClick(c.topicId);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onDelete(c.topicId);
            }}
          >
            <path
              d={c.path}
              fill={c.fill}
              stroke={c.stroke}
              strokeWidth={1.4}
              filter="url(#mf-node-shadow)"
            />
            <text
              x={c.x}
              y={startY}
              textAnchor="middle"
              fill={c.textColor}
              fontSize={fontSize}
              fontWeight={600}
              fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'PingFang SC', sans-serif"
              style={{ pointerEvents: 'none' }}
            >
              {c.lines.map((ln, idx) => (
                <tspan key={idx} x={c.x} dy={idx === 0 ? 0 : lineHeight}>
                  {ln}
                </tspan>
              ))}
            </text>
          </g>
        );
      })}
    </g>
  );
};
