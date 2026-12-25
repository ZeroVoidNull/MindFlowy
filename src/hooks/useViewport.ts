import { useCallback, useEffect, useRef } from 'react';
import type { LayoutResult } from '../core/model/types';
import { computeHorizontalUiOffset, computeLayoutInsets } from '../core/ui/panelLayout';
import { clampViewportPan } from '../core/viewport/wheelController';
import { useUIStore } from '../store/useUIStore';
import { useWorkbookStore } from '../store/useWorkbookStore';

interface AnimTarget {
  panX: number;
  panY: number;
  scale: number;
  rafId: number | null;
  lastTime: number;
}

export function getHorizontalUiOffset(width: number): number {
  const ui = useUIStore.getState();
  return computeHorizontalUiOffset(ui, width);
}

export function useViewport(
  containerRef: React.RefObject<HTMLDivElement | null>,
  getLayout: () => LayoutResult | null
) {
  const animRef = useRef<AnimTarget>({
    panX: 0,
    panY: 0,
    scale: 1,
    rafId: null,
    lastTime: 0
  });

  const cancelAnimation = useCallback(() => {
    if (animRef.current.rafId !== null) {
      cancelAnimationFrame(animRef.current.rafId);
      animRef.current.rafId = null;
    }
  }, []);

  useEffect(() => cancelAnimation, [cancelAnimation]);

  const startOrStepSmooth = useCallback(() => {
    if (animRef.current.rafId !== null) return;
    animRef.current.lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(32, Math.max(4, now - animRef.current.lastTime));
      animRef.current.lastTime = now;

      const cur = useUIStore.getState().viewport;
      const target = animRef.current;
      const alpha = 1 - Math.exp(-dt / 26);

      const dScale = target.scale - cur.scale;
      const dPanX = target.panX - cur.panX;
      const dPanY = target.panY - cur.panY;

      if (Math.abs(dScale) < 0.0008 && Math.abs(dPanX) < 0.4 && Math.abs(dPanY) < 0.4) {
        useUIStore.getState().setViewport({
          scale: target.scale,
          panX: target.panX,
          panY: target.panY
        });
        animRef.current.rafId = null;
        return;
      }

      useUIStore.getState().setViewport({
        scale: cur.scale + dScale * alpha,
        panX: cur.panX + dPanX * alpha,
        panY: cur.panY + dPanY * alpha
      });
      animRef.current.rafId = requestAnimationFrame(tick);
    };

    animRef.current.rafId = requestAnimationFrame(tick);
  }, []);

  const fitCanvas = useCallback(() => {
    cancelAnimation();
    const el = containerRef.current;
    const layout = getLayout();
    if (!el || !layout) return;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const ui = useUIStore.getState();
    const documentTabBarVisible = !ui.zenMode && useWorkbookStore.getState().tabs.length >= 2;
    const insets = computeLayoutInsets({ ...ui, documentTabBarVisible }, rect.width);
    const sideDeduction = insets.fitLeftDeduction + insets.fitRightDeduction;
    const availW = Math.max(240, rect.width - sideDeduction);
    const availH = Math.max(200, rect.height - insets.fitTopDeduction);
    const { minX, minY, maxX, maxY } = layout.bounds;
    const bw = Math.max(80, maxX - minX);
    const bh = Math.max(60, maxY - minY);

    const scale = Math.max(0.25, Math.min(1.25, Math.min(availW / bw, availH / bh) * 0.92));
    const centerX = (minX + maxX) / 2;
    const centerY = (minY + maxY) / 2;

    useUIStore.getState().setViewport({
      scale,
      panX: -centerX * scale,
      panY: -centerY * scale + 18
    });
  }, [cancelAnimation, containerRef, getLayout]);

  const ensureNodeVisible = useCallback(
    (nodeId: string, forceCenter = false) => {
      const el = containerRef.current;
      const layout = getLayout();
      if (!el || !layout) return;
      const node = layout.nodeMap[nodeId];
      if (!node) return;

      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const ui = useUIStore.getState();
      const vp = ui.viewport;
      const uiOffset = getHorizontalUiOffset(rect.width);
      const originX = rect.width / 2 + vp.panX + uiOffset;
      const originY = rect.height / 2 + vp.panY;

      const nodeScreenX = originX + node.x * vp.scale;
      const nodeScreenY = originY + node.y * vp.scale;
      const halfW = (node.width * vp.scale) / 2;
      const halfH = (node.height * vp.scale) / 2;

      const documentTabBarVisible = !ui.zenMode && useWorkbookStore.getState().tabs.length >= 2;
      const insets = computeLayoutInsets({ ...ui, documentTabBarVisible }, rect.width);
      const safeLeft = insets.safeLeft + halfW;
      const safeRight = rect.width - insets.safeRight - halfW;
      const safeTop = insets.safeTop + halfH;
      const safeBottom = rect.height - 68 - halfH;

      let nextPanX = vp.panX;
      let nextPanY = vp.panY;

      if (forceCenter) {
        nextPanX = -node.x * vp.scale;
        nextPanY = -node.y * vp.scale;
      } else {
        if (nodeScreenX < safeLeft) {
          nextPanX += safeLeft - nodeScreenX + 24;
        } else if (nodeScreenX > safeRight) {
          nextPanX -= nodeScreenX - safeRight + 24;
        }
        if (nodeScreenY < safeTop) {
          nextPanY += safeTop - nodeScreenY + 20;
        } else if (nodeScreenY > safeBottom) {
          nextPanY -= nodeScreenY - safeBottom + 20;
        }
      }

      if (Math.abs(nextPanX - vp.panX) > 2 || Math.abs(nextPanY - vp.panY) > 2) {
        animRef.current.scale = vp.scale;
        animRef.current.panX = nextPanX;
        animRef.current.panY = nextPanY;
        startOrStepSmooth();
      }
    },
    [containerRef, getLayout, startOrStepSmooth]
  );

  const computeZoomedState = useCallback(
    (
      base: { panX: number; panY: number; scale: number },
      clientX: number,
      clientY: number,
      factor: number
    ) => {
      const el = containerRef.current;
      if (!el) return base;
      const rect = el.getBoundingClientRect();
      const uiOffset = getHorizontalUiOffset(rect.width);

      const originX = rect.left + rect.width / 2 + base.panX + uiOffset;
      const originY = rect.top + rect.height / 2 + base.panY;

      const nextScale = Math.max(0.15, Math.min(3.5, base.scale * factor));
      const ratio = nextScale / base.scale;
      const rawPanX = base.panX - (clientX - originX) * (ratio - 1);
      const rawPanY = base.panY - (clientY - originY) * (ratio - 1);

      const clamped = clampViewportPan(
        rawPanX,
        rawPanY,
        nextScale,
        getLayout()?.bounds,
        { width: rect.width, height: rect.height },
        uiOffset
      );

      return { scale: nextScale, panX: clamped.panX, panY: clamped.panY };
    },
    [containerRef, getLayout]
  );

  const zoomAtPoint = useCallback(
    (clientX: number, clientY: number, factor: number) => {
      cancelAnimation();
      const cur = useUIStore.getState().viewport;
      const next = computeZoomedState(cur, clientX, clientY, factor);
      useUIStore.getState().setViewport(next);
    },
    [cancelAnimation, computeZoomedState]
  );

  const animateWheelStep = useCallback(
    (
      action:
        | { kind: 'zoom'; factor: number; clientX: number; clientY: number }
        | { kind: 'pan'; dx: number; dy: number }
    ) => {
      const cur = useUIStore.getState().viewport;
      const base =
        animRef.current.rafId !== null
          ? { panX: animRef.current.panX, panY: animRef.current.panY, scale: animRef.current.scale }
          : cur;

      if (action.kind === 'zoom') {
        const next = computeZoomedState(base, action.clientX, action.clientY, action.factor);
        animRef.current.panX = next.panX;
        animRef.current.panY = next.panY;
        animRef.current.scale = next.scale;
      } else {
        const el = containerRef.current;
        const rect = el?.getBoundingClientRect();
        const uiOffset = rect ? getHorizontalUiOffset(rect.width) : 0;
        const clamped = clampViewportPan(
          base.panX + action.dx,
          base.panY + action.dy,
          base.scale,
          getLayout()?.bounds,
          rect ? { width: rect.width, height: rect.height } : { width: 1200, height: 800 },
          uiOffset
        );
        animRef.current.panX = clamped.panX;
        animRef.current.panY = clamped.panY;
        animRef.current.scale = base.scale;
      }

      startOrStepSmooth();
    },
    [computeZoomedState, containerRef, getLayout, startOrStepSmooth]
  );

  return {
    fitCanvas,
    ensureNodeVisible,
    zoomAtPoint,
    animateWheelStep,
    cancelViewportAnimation: cancelAnimation
  };
}
