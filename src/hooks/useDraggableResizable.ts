import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  clampFloatingRect,
  readStoredFloatingSize,
  writeStoredFloatingSize,
  type FloatingBounds,
  type FloatingRect
} from '../core/ui/panelLayout';

export type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const INTERACTIVE_SELECTOR =
  'button, input, textarea, select, option, a, label, [role="button"], [contenteditable="true"], [data-no-drag="true"]';

export interface UseDraggableResizableOptions {
  enabled?: boolean;
  draggable?: boolean;
  resizable?: boolean;
  storageKey?: string;
  bounds: FloatingBounds;
  defaultSize?: { width: number; height?: number };
  getInitialAnchor?: (
    viewport: { width: number; height: number },
    size: { width: number; height: number }
  ) => { x: number; y: number };
  resetSizeOnHeaderDoubleClick?: boolean;
}

export interface UseDraggableResizableResult {
  elementRef: React.RefObject<HTMLDivElement | null>;
  isPositioned: boolean;
  isInteracting: boolean;
  hasExplicitSize: boolean;
  rect: FloatingRect | null;
  storedSize: { width: number; height: number } | null;
  justInteractedRef: React.MutableRefObject<boolean>;
  startDrag: (e: React.PointerEvent<HTMLElement>) => void;
  startResize: (dir: ResizeDirection, e: React.PointerEvent<HTMLElement>) => void;
  resetPosition: (alsoResetSize?: boolean) => void;
  handleHeaderDoubleClick: (e: React.MouseEvent<HTMLElement>) => void;
}

function getViewport(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 1280, height: 800 };
  return { width: window.innerWidth, height: window.innerHeight };
}

export function useDraggableResizable(
  options: UseDraggableResizableOptions
): UseDraggableResizableResult {
  const {
    enabled = true,
    draggable = true,
    resizable = false,
    storageKey,
    bounds,
    defaultSize,
    getInitialAnchor,
    resetSizeOnHeaderDoubleClick = false
  } = options;

  const elementRef = useRef<HTMLDivElement | null>(null);
  const justInteractedRef = useRef(false);
  const interactionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [storedSize, setStoredSize] = useState<{ width: number; height: number } | null>(() => {
    if (!resizable || !storageKey) return null;
    return readStoredFloatingSize(storageKey);
  });

  const [rect, setRect] = useState<FloatingRect | null>(null);
  const [hasExplicitSize, setHasExplicitSize] = useState<boolean>(() => Boolean(storedSize));
  const [isInteracting, setIsInteracting] = useState(false);

  const dragStateRef = useRef<
    | {
        mode: 'drag';
        pointerId: number;
        startX: number;
        startY: number;
        originRect: FloatingRect;
        moved: boolean;
      }
    | {
        mode: 'resize';
        dir: ResizeDirection;
        pointerId: number;
        startX: number;
        startY: number;
        originRect: FloatingRect;
        moved: boolean;
      }
    | null
  >(null);

  const markInteracted = useCallback(() => {
    justInteractedRef.current = true;
    if (interactionTimerRef.current) clearTimeout(interactionTimerRef.current);
    interactionTimerRef.current = setTimeout(() => {
      justInteractedRef.current = false;
    }, 150);
  }, []);

  useEffect(() => {
    return () => {
      if (interactionTimerRef.current) clearTimeout(interactionTimerRef.current);
    };
  }, []);

  // Re-clamp positioned floating rect when browser / Electron window resizes
  useEffect(() => {
    if (!enabled) return;
    const onWindowResize = () => {
      const vp = getViewport();
      setRect((prev) => (prev ? clampFloatingRect(prev, vp, bounds) : prev));
    };
    window.addEventListener('resize', onWindowResize);
    return () => window.removeEventListener('resize', onWindowResize);
  }, [enabled, bounds]);

  // Global pointermove / pointerup listeners while interacting
  useEffect(() => {
    if (!isInteracting) return;

    const onPointerMove = (e: PointerEvent) => {
      const st = dragStateRef.current;
      if (!st) return;
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        st.moved = true;
      }

      const vp = getViewport();

      if (st.mode === 'drag') {
        const next = clampFloatingRect(
          {
            x: st.originRect.x + dx,
            y: st.originRect.y + dy,
            width: st.originRect.width,
            height: st.originRect.height
          },
          vp,
          bounds
        );
        setRect(next);
        return;
      }

      // Multi-direction resize with opposite edge anchored
      const orig = st.originRect;
      const margin = bounds.margin ?? 8;
      const maxW = Math.min(bounds.maxWidth ?? vp.width - margin * 2, vp.width - margin * 2);
      const maxH = Math.min(bounds.maxHeight ?? vp.height - margin * 2, vp.height - margin * 2);
      const minW = Math.min(bounds.minWidth, maxW);
      const minH = Math.min(bounds.minHeight, maxH);

      let nextX = orig.x;
      let nextY = orig.y;
      let nextW = orig.width;
      let nextH = orig.height;

      if (st.dir.includes('e')) {
        nextW = Math.max(minW, Math.min(maxW, orig.width + dx));
      }
      if (st.dir.includes('s')) {
        nextH = Math.max(minH, Math.min(maxH, orig.height + dy));
      }
      if (st.dir.includes('w')) {
        const proposedW = Math.max(minW, Math.min(maxW, orig.width - dx));
        const rightEdge = orig.x + orig.width;
        nextW = proposedW;
        nextX = rightEdge - proposedW;
      }
      if (st.dir.includes('n')) {
        const proposedH = Math.max(minH, Math.min(maxH, orig.height - dy));
        const bottomEdge = orig.y + orig.height;
        nextH = proposedH;
        nextY = bottomEdge - proposedH;
        if (nextY < margin) {
          nextY = margin;
          nextH = Math.max(minH, bottomEdge - margin);
        }
      }

      const clamped = clampFloatingRect(
        { x: nextX, y: nextY, width: nextW, height: nextH },
        vp,
        bounds
      );
      setHasExplicitSize(true);
      setRect(clamped);
    };

    const finish = () => {
      const st = dragStateRef.current;
      dragStateRef.current = null;
      setIsInteracting(false);
      delete document.documentElement.dataset.floatingDragging;

      if (st?.moved) {
        markInteracted();
        if (st.mode === 'resize' && storageKey) {
          setRect((cur) => {
            if (cur) {
              const nextSize = { width: cur.width, height: cur.height };
              setStoredSize(nextSize);
              writeStoredFloatingSize(storageKey, nextSize);
            }
            return cur;
          });
        }
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, [isInteracting, bounds, storageKey, markInteracted]);

  const measureCurrentRect = useCallback((): FloatingRect | null => {
    const el = elementRef.current;
    if (!el) return null;
    const domRect = el.getBoundingClientRect();
    return {
      x: Math.round(domRect.left),
      y: Math.round(domRect.top),
      width: Math.round(domRect.width),
      height: Math.round(domRect.height)
    };
  }, []);

  const startDrag = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || !draggable || e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) return;

      const measured = measureCurrentRect();
      if (!measured) return;

      e.preventDefault();
      e.stopPropagation();

      setRect(measured);
      dragStateRef.current = {
        mode: 'drag',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originRect: measured,
        moved: false
      };
      document.documentElement.dataset.floatingDragging = 'move';
      setIsInteracting(true);
    },
    [enabled, draggable, measureCurrentRect]
  );

  const startResize = useCallback(
    (dir: ResizeDirection, e: React.PointerEvent<HTMLElement>) => {
      if (!enabled || !resizable || e.button !== 0) return;
      const measured = measureCurrentRect();
      if (!measured) return;

      e.preventDefault();
      e.stopPropagation();

      setRect(measured);
      setHasExplicitSize(true);
      dragStateRef.current = {
        mode: 'resize',
        dir,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originRect: measured,
        moved: false
      };
      document.documentElement.dataset.floatingDragging = dir;
      setIsInteracting(true);
    },
    [enabled, resizable, measureCurrentRect]
  );

  const resetPosition = useCallback(
    (alsoResetSize = false) => {
      if (alsoResetSize) {
        setStoredSize(null);
        setHasExplicitSize(false);
        if (storageKey) {
          try {
            localStorage.removeItem(storageKey);
          } catch {
            // ignore
          }
        }
      }
      if (getInitialAnchor && defaultSize) {
        const vp = getViewport();
        const targetSize =
          !alsoResetSize && storedSize
            ? storedSize
            : {
                width: defaultSize.width,
                height: defaultSize.height ?? bounds.minHeight
              };
        const anchor = getInitialAnchor(vp, targetSize);
        setRect(
          clampFloatingRect(
            { x: anchor.x, y: anchor.y, width: targetSize.width, height: targetSize.height },
            vp,
            bounds
          )
        );
      } else {
        setRect(null);
      }
    },
    [bounds, defaultSize, getInitialAnchor, storageKey, storedSize]
  );

  const handleHeaderDoubleClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (!enabled || !draggable) return;
      const target = e.target as HTMLElement | null;
      if (target && target.closest(INTERACTIVE_SELECTOR)) return;
      e.preventDefault();
      resetPosition(resetSizeOnHeaderDoubleClick || e.altKey);
    },
    [enabled, draggable, resetPosition, resetSizeOnHeaderDoubleClick]
  );

  return {
    elementRef,
    isPositioned: rect !== null,
    isInteracting,
    hasExplicitSize,
    rect,
    storedSize,
    justInteractedRef,
    startDrag,
    startResize,
    resetPosition,
    handleHeaderDoubleClick
  };
}
