import React, { useRef, useState } from 'react';
import { PANEL_WIDTH_SPECS, type ResizablePanelId } from '../../core/ui/panelLayout';
import { useI18n } from '../../core/i18n';
import { useUIStore } from '../../store/useUIStore';

export interface ResizeHandleProps {
  panel: ResizablePanelId;
  side: 'left' | 'right';
  width: number;
  onResize: (nextWidth: number) => void;
  onReset: () => void;
  ariaLabel?: string;
}

/**
 * High-precision vertical resize handle for docked floating drawers.
 * Supports Pointer Capture, double-click reset to default width, and keyboard stepping.
 */
export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  panel,
  side,
  width,
  onResize,
  onReset,
  ariaLabel
}) => {
  const { t } = useI18n();
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ startX: number; startWidth: number; pointerId: number } | null>(null);
  const spec = PANEL_WIDTH_SPECS[panel];

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const target = e.currentTarget;
    target.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startWidth: width,
      pointerId: e.pointerId
    };
    setDragging(true);
    document.documentElement.dataset.panelResizing = 'true';
    useUIStore.getState().setActiveResizingPanel(panel);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state) return;
    e.preventDefault();
    const delta = side === 'right' ? e.clientX - state.startX : state.startX - e.clientX;
    onResize(state.startWidth + delta);
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const state = dragRef.current;
    if (!state) return;
    dragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(state.pointerId)) {
        e.currentTarget.releasePointerCapture(state.pointerId);
      }
    } catch {
      // ignore release errors
    }
    setDragging(false);
    delete document.documentElement.dataset.panelResizing;
    useUIStore.getState().setActiveResizingPanel(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 32 : 16;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      e.stopPropagation();
      onResize(side === 'right' ? width + step : width - step);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      e.stopPropagation();
      onResize(side === 'right' ? width - step : width + step);
    } else if (e.key === 'Home') {
      e.preventDefault();
      e.stopPropagation();
      onReset();
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel || 'Resize panel'}
      aria-valuemin={spec.minWidth}
      aria-valuemax={spec.maxWidth}
      aria-valuenow={Math.round(width)}
      title={t('common.resizePanelHint')}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onDoubleClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onReset();
      }}
      onKeyDown={handleKeyDown}
      className={`mf-panel-resize-handle group/resize absolute top-2 bottom-2 w-[8px] z-30 cursor-ew-resize flex items-center justify-center touch-none select-none outline-none ${
        side === 'right' ? 'right-0' : 'left-0'
      }`}
      data-dragging={dragging ? 'true' : 'false'}
    >
      <span
        className={`block w-[2.5px] rounded-full transition-all duration-150 ${
          dragging
            ? 'h-full opacity-100'
            : 'h-12 opacity-0 group-hover/resize:opacity-80 group-focus-visible/resize:opacity-90'
        }`}
        style={{ background: 'var(--wb-accent)' }}
      />
    </div>
  );
};
