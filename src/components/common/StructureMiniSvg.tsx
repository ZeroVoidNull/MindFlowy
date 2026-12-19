import React from 'react';
import type { StructureType } from '../../core/model/types';

export interface StructureMiniSvgProps {
  structure: StructureType;
  accent?: string;
  width?: number;
  height?: number;
}

/**
 * Crisp geometric preview glyphs for all mind-map layout structures.
 */
export const StructureMiniSvg: React.FC<StructureMiniSvgProps> = ({
  structure,
  accent = 'currentColor',
  width = 72,
  height = 44
}) => {
  if (structure === 'org-down') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="24" y="4" width="24" height="11" rx="3.5" fill={accent} />
        <path
          d="M36 15V23M14 23H58M14 23V29M36 23V29M58 23V29"
          stroke={accent}
          strokeWidth="1.6"
          strokeOpacity="0.65"
        />
        <rect x="6" y="29" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
        <rect x="28" y="29" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
        <rect x="50" y="29" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
      </svg>
    );
  }

  if (structure === 'org-up') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="24" y="29" width="24" height="11" rx="3.5" fill={accent} />
        <path
          d="M36 29V21M14 21H58M14 21V15M36 21V15M58 21V15"
          stroke={accent}
          strokeWidth="1.6"
          strokeOpacity="0.65"
        />
        <rect x="6" y="6" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
        <rect x="28" y="6" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
        <rect x="50" y="6" width="16" height="9" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.2" />
      </svg>
    );
  }

  if (structure === 'fishbone-left') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="48" y="16" width="18" height="12" rx="3.5" fill={accent} />
        <path
          d="M8 22H48M18 8L28 22M34 8L44 22M18 36L28 22M34 36L44 22"
          stroke={accent}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="18" cy="8" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="34" cy="8" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="18" cy="36" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="34" cy="36" r="2.5" fill={accent} fillOpacity="0.55" />
      </svg>
    );
  }

  if (structure === 'fishbone-right') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="6" y="16" width="18" height="12" rx="3.5" fill={accent} />
        <path
          d="M24 22H64M54 8L44 22M38 8L28 22M54 36L44 22M38 36L28 22"
          stroke={accent}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="54" cy="8" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="38" cy="8" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="54" cy="36" r="2.5" fill={accent} fillOpacity="0.55" />
        <circle cx="38" cy="36" r="2.5" fill={accent} fillOpacity="0.55" />
      </svg>
    );
  }

  if (structure === 'timeline-vertical') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="26" y="2" width="20" height="8" rx="3" fill={accent} />
        <path d="M36 10V41" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="36" cy="18" r="2.6" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
        <circle cx="36" cy="28" r="2.6" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
        <circle cx="36" cy="38" r="2.6" fill="#ffffff" stroke={accent} strokeWidth="1.6" />
        <rect x="44" y="14" width="18" height="7" rx="2" fill={accent} fillOpacity="0.22" />
        <rect x="10" y="24" width="18" height="7" rx="2" fill={accent} fillOpacity="0.22" />
        <rect x="44" y="34" width="18" height="7" rx="2" fill={accent} fillOpacity="0.22" />
      </svg>
    );
  }

  if (structure === 'brace-right') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="6" y="16" width="18" height="12" rx="3.5" fill={accent} />
        <path
          d="M36 8Q31 8 31 13V18Q31 22 25 22Q31 22 31 26V31Q31 36 36 36"
          stroke={accent}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <rect x="40" y="5" width="24" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="40" y="18" width="24" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="40" y="31" width="24" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
      </svg>
    );
  }

  if (structure === 'tree-table') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="20" y="3" width="32" height="9" rx="3" fill={accent} />
        <rect x="6" y="16" width="60" height="24" rx="2.5" stroke={accent} strokeWidth="1.3" strokeOpacity="0.7" />
        <path d="M26 16V40M46 16V40M6 24H66" stroke={accent} strokeWidth="1.1" strokeOpacity="0.55" />
        <rect x="9" y="18" width="14" height="4" rx="1.5" fill={accent} fillOpacity="0.35" />
        <rect x="29" y="18" width="14" height="4" rx="1.5" fill={accent} fillOpacity="0.35" />
        <rect x="49" y="18" width="14" height="4" rx="1.5" fill={accent} fillOpacity="0.35" />
      </svg>
    );
  }

  if (structure === 'quadrant') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="23" y="2" width="26" height="7.5" rx="2.5" fill={accent} />
        <path d="M36 9.5V41M8 26.5H64" stroke={accent} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.75" />
        <rect x="9" y="13" width="23" height="11" rx="2.5" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.1" strokeOpacity="0.75" />
        <rect x="40" y="13" width="23" height="11" rx="2.5" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.1" strokeOpacity="0.75" />
        <rect x="9" y="29" width="23" height="11" rx="2.5" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.1" strokeOpacity="0.75" />
        <rect x="40" y="29" width="23" height="11" rx="2.5" fill={accent} fillOpacity="0.18" stroke={accent} strokeWidth="1.1" strokeOpacity="0.75" />
        <circle cx="36" cy="26.5" r="2.1" fill={accent} />
      </svg>
    );
  }

  if (structure === 'matrix') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="21" y="2.5" width="30" height="8" rx="2.5" fill={accent} />
        <path d="M36 10.5V14" stroke={accent} strokeWidth="1.4" strokeOpacity="0.7" />
        <rect x="6" y="14" width="60" height="27" rx="2.5" stroke={accent} strokeWidth="1.3" strokeOpacity="0.75" />
        <path d="M23 14V41M44.5 14V41M6 23H66M6 32H66" stroke={accent} strokeWidth="1.1" strokeOpacity="0.55" />
        <rect x="9" y="16.5" width="11" height="4" rx="1.2" fill={accent} fillOpacity="0.5" />
        <rect x="9" y="25.5" width="11" height="4" rx="1.2" fill={accent} fillOpacity="0.5" />
        <rect x="9" y="34.5" width="11" height="4" rx="1.2" fill={accent} fillOpacity="0.5" />
        <rect x="27" y="16.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
        <rect x="48.5" y="16.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
        <rect x="27" y="25.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
        <rect x="48.5" y="25.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
        <rect x="27" y="34.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
        <rect x="48.5" y="34.5" width="13.5" height="4" rx="1.2" fill={accent} fillOpacity="0.22" />
      </svg>
    );
  }

  if (structure === 'timeline-horizontal') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="4" y="16" width="16" height="12" rx="3.5" fill={accent} />
        <path d="M20 22H66" stroke={accent} strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="32" cy="22" r="3" fill="#ffffff" stroke={accent} strokeWidth="1.8" />
        <circle cx="46" cy="22" r="3" fill="#ffffff" stroke={accent} strokeWidth="1.8" />
        <circle cx="60" cy="22" r="3" fill="#ffffff" stroke={accent} strokeWidth="1.8" />
        <rect x="25" y="7" width="14" height="8" rx="2.5" fill={accent} fillOpacity="0.22" />
        <rect x="39" y="29" width="14" height="8" rx="2.5" fill={accent} fillOpacity="0.22" />
        <rect x="53" y="7" width="14" height="8" rx="2.5" fill={accent} fillOpacity="0.22" />
      </svg>
    );
  }

  if (structure === 'logic-left') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="46" y="16" width="20" height="12" rx="3.5" fill={accent} />
        <path
          d="M46 22C38 22 38 10 30 10M46 22H30M46 22C38 22 38 34 30 34"
          stroke={accent}
          strokeWidth="1.5"
          strokeOpacity="0.7"
        />
        <rect x="8" y="6" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="8" y="18" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="8" y="30" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
      </svg>
    );
  }

  if (structure === 'tree-right') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="6" y="6" width="22" height="10" rx="3" fill={accent} />
        <path
          d="M17 16V35M17 23H28M17 35H28"
          stroke={accent}
          strokeWidth="1.6"
          strokeOpacity="0.7"
          strokeLinecap="round"
        />
        <rect x="28" y="19" width="34" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="28" y="31" width="34" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
      </svg>
    );
  }

  if (structure === 'logic-right') {
    return (
      <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
        <rect x="6" y="16" width="20" height="12" rx="3.5" fill={accent} />
        <path
          d="M26 22C34 22 34 10 42 10M26 22H42M26 22C34 22 34 34 42 34"
          stroke={accent}
          strokeWidth="1.5"
          strokeOpacity="0.7"
        />
        <rect x="42" y="6" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="42" y="18" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
        <rect x="42" y="30" width="22" height="8" rx="2.5" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="1.1" />
      </svg>
    );
  }

  return (
    <svg width={width} height={height} viewBox="0 0 72 44" fill="none" className="shrink-0">
      <rect x="25" y="16" width="22" height="12" rx="4" fill={accent} />
      <path
        d="M47 22C52 22 52 11 57 11M47 22C52 22 52 33 57 33M25 22C20 22 20 11 15 11M25 22C20 22 20 33 15 33"
        stroke={accent}
        strokeWidth="1.5"
        strokeOpacity="0.7"
      />
      <rect x="55" y="7" width="13" height="8" rx="2.5" fill={accent} fillOpacity="0.24" />
      <rect x="55" y="29" width="13" height="8" rx="2.5" fill={accent} fillOpacity="0.24" />
      <rect x="4" y="7" width="13" height="8" rx="2.5" fill={accent} fillOpacity="0.24" />
      <rect x="4" y="29" width="13" height="8" rx="2.5" fill={accent} fillOpacity="0.24" />
    </svg>
  );
};
