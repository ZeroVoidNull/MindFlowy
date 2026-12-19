import React from 'react';
import { ChevronRight } from 'lucide-react';
import { useUIStore } from '../../store/useUIStore';

interface CollapsibleSectionProps {
  sectionId: string;
  title: React.ReactNode;
  defaultCollapsed?: boolean;
  forceExpanded?: boolean;
  summary?: React.ReactNode;
  headerExtra?: React.ReactNode;
  noDivider?: boolean;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const CollapsibleSection: React.FC<CollapsibleSectionProps> = ({
  sectionId,
  title,
  defaultCollapsed = false,
  forceExpanded = false,
  summary,
  headerExtra,
  noDivider = false,
  bodyClassName = 'pt-2.5',
  children
}) => {
  const storedCollapsed = useUIStore((s) => s.collapsedInspectorSections[sectionId]);
  const toggleInspectorSection = useUIStore((s) => s.toggleInspectorSection);

  const isCollapsed = forceExpanded ? false : (storedCollapsed ?? defaultCollapsed);

  return (
    <section
      className={noDivider ? '' : 'pt-2.5 border-t'}
      style={noDivider ? undefined : { borderColor: 'var(--wb-border)' }}
    >
      <div className="flex items-center justify-between gap-1.5 min-h-[28px]">
        <button
          type="button"
          onClick={() => toggleInspectorSection(sectionId, defaultCollapsed)}
          aria-expanded={!isCollapsed}
          className="wb-btn flex-1 min-w-0 -mx-1.5 px-1.5 py-1 rounded-ctl flex items-center gap-1.5 text-left"
        >
          <ChevronRight
            size={14}
            className={`shrink-0 transition-transform duration-150 ${
              isCollapsed ? 'rotate-0 opacity-65' : 'rotate-90 opacity-85'
            }`}
            style={{ color: 'var(--wb-text-muted)' }}
          />
          <span
            className="text-[13px] font-semibold truncate"
            style={{ color: 'var(--wb-text-secondary)' }}
          >
            {title}
          </span>
          {isCollapsed && summary !== undefined && summary !== null && (
            <span
              className="ml-auto text-[11.5px] font-medium truncate max-w-[120px] px-1.5 py-[1px] rounded-chip shrink-0"
              style={{
                background: 'var(--wb-surface-muted)',
                color: 'var(--wb-text-muted)'
              }}
            >
              {summary}
            </span>
          )}
        </button>
        {headerExtra && (
          <div className="shrink-0 flex items-center" onClick={(e) => e.stopPropagation()}>
            {headerExtra}
          </div>
        )}
      </div>
      {!isCollapsed && <div className={bodyClassName}>{children}</div>}
    </section>
  );
};
