import { describe, expect, it } from 'vitest';
import {
  clampViewportPan,
  computeWheelAction,
  isDiscreteMouseWheel,
  normalizeWheelDelta,
  type WheelEventLike
} from '../src/core/viewport/wheelController';

function makeWheelEvent(overrides: Partial<WheelEventLike> = {}): WheelEventLike {
  return {
    deltaX: 0,
    deltaY: 0,
    deltaMode: 0,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    clientX: 400,
    clientY: 300,
    ...overrides
  };
}

describe('Wheel Zoom & Scroll Controller', () => {
  it('normalizes pixel, line, and page wheel deltaModes consistently', () => {
    expect(normalizeWheelDelta({ deltaX: 5, deltaY: -10, deltaMode: 0 })).toEqual({
      dx: 5,
      dy: -10
    });
    expect(normalizeWheelDelta({ deltaX: 1, deltaY: -3, deltaMode: 1 })).toEqual({
      dx: 28,
      dy: -84
    });
    expect(normalizeWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 })).toEqual({
      dx: 0,
      dy: 400
    });
  });

  it('distinguishes discrete mouse notches from continuous trackpad gestures', () => {
    expect(isDiscreteMouseWheel(0, 100, 0)).toBe(true);
    expect(isDiscreteMouseWheel(0, -120, 0)).toBe(true);
    expect(isDiscreteMouseWheel(0, 3, 1)).toBe(true);
    expect(isDiscreteMouseWheel(4, 12, 0)).toBe(false);
    expect(isDiscreteMouseWheel(0, -2.5, 0)).toBe(false);
  });

  it('computes smooth exponential zoom for trackpad pinch and discrete Ctrl+wheel', () => {
    // Trackpad pinch (ctrlKey + small float/low deltaY) -> continuous 1:1 tracking
    const pinchIn = computeWheelAction(
      makeWheelEvent({ ctrlKey: true, deltaY: -2 }),
      'scroll'
    );
    expect(pinchIn.kind).toBe('zoom');
    if (pinchIn.kind === 'zoom') {
      expect(pinchIn.smooth).toBe(false);
      expect(pinchIn.factor).toBeGreaterThan(1.01);
      expect(pinchIn.factor).toBeLessThan(1.04);
    }

    // Mouse Ctrl+wheel notch -> smoothed comfortable zoom step
    const mouseZoomIn = computeWheelAction(
      makeWheelEvent({ ctrlKey: true, deltaY: -100 }),
      'scroll'
    );
    expect(mouseZoomIn.kind).toBe('zoom');
    if (mouseZoomIn.kind === 'zoom') {
      expect(mouseZoomIn.smooth).toBe(true);
      expect(mouseZoomIn.factor).toBeGreaterThan(1.15);
      expect(mouseZoomIn.factor).toBeLessThan(1.25);
    }
  });

  it('converts Shift + vertical wheel into horizontal panning', () => {
    const shiftDown = computeWheelAction(
      makeWheelEvent({ shiftKey: true, deltaY: 100 }),
      'scroll'
    );
    expect(shiftDown).toEqual({ kind: 'pan', dx: -75, dy: 0, smooth: true });

    const shiftTrackpad = computeWheelAction(
      makeWheelEvent({ shiftKey: true, deltaY: -14 }),
      'zoom'
    );
    expect(shiftTrackpad).toEqual({ kind: 'pan', dx: 14, dy: 0, smooth: false });
  });

  it('respects wheelMode ("scroll" vs "zoom") for plain wheel and 2-axis trackpad pan', () => {
    const plainScroll = computeWheelAction(makeWheelEvent({ deltaY: 100 }), 'scroll');
    expect(plainScroll).toEqual({ kind: 'pan', dx: -0, dy: -75, smooth: true });

    const plainZoom = computeWheelAction(makeWheelEvent({ deltaY: -100 }), 'zoom');
    expect(plainZoom.kind).toBe('zoom');
    if (plainZoom.kind === 'zoom') {
      expect(plainZoom.smooth).toBe(true);
      expect(plainZoom.factor).toBeGreaterThan(1.15);
      expect(plainZoom.factor).toBeLessThan(1.25);
    }

    // Two-axis trackpad pan still pans even in zoom mode
    const twoAxisTrackpad = computeWheelAction(
      makeWheelEvent({ deltaX: 12, deltaY: -8 }),
      'zoom'
    );
    expect(twoAxisTrackpad).toEqual({ kind: 'pan', dx: -12, dy: 8, smooth: false });
  });

  it('clamps extreme pan offsets so the mind map stays reachable inside the viewport', () => {
    const bounds = { minX: -400, maxX: 400, minY: -300, maxY: 300 };
    const viewport = { width: 1200, height: 800 };

    const farRight = clampViewportPan(99999, 99999, 1, bounds, viewport, -140);
    expect(farRight.panX).toBeLessThan(1000);
    expect(farRight.panY).toBeLessThan(1000);

    const farLeft = clampViewportPan(-99999, -99999, 1, bounds, viewport, -140);
    expect(farLeft.panX).toBeGreaterThan(-1000);
    expect(farLeft.panY).toBeGreaterThan(-1000);

    // Normal centered position remains unchanged
    const normal = clampViewportPan(0, 0, 1, bounds, viewport, -140);
    expect(normal).toEqual({ panX: 0, panY: 0 });
  });
});
