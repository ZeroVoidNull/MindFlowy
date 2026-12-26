import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, Focus, X } from 'lucide-react';
import { getLocalizedMarkerName, useI18n } from '../../core/i18n';
import { resolveDragTarget, type DragDropTarget } from '../../core/layout/dragDropResolver';
import { computeSheetLayout } from '../../core/layout/engine';
import { getMarkerRenderInfo } from '../../core/markers/markerSvg';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { evaluateTopicFilter } from '../../core/model/topicFilter';
import { buildDrilledSheet, findTopicWithParent, pruneDescendantTopicIds } from '../../core/model/treeUtils';
import type { CustomMarkerDef, LayoutNode, LayoutResult } from '../../core/model/types';
import { isColorDark, resolveSheetTheme } from '../../core/themes/styleResolver';
import { computeHorizontalUiOffset } from '../../core/ui/panelLayout';
import {
  computePinchMetrics,
  computePinchViewportUpdate,
  DEFAULT_PINCH_MAX_SCALE,
  DEFAULT_PINCH_MIN_SCALE,
  DEFAULT_TOUCH_LONG_PRESS_MOVE_PX,
  DEFAULT_TOUCH_LONG_PRESS_MS,
  shouldTriggerLongPress,
  type PinchMetrics,
  type TouchPoint
} from '../../core/ui/touchGestures';
import {
  computeEdgeAutoPanVelocity,
  findNodesInMarquee,
  hasMovedBeyondTolerance,
  LONG_PRESS_HINT_DELAY_MS,
  LONG_PRESS_MARQUEE_MS,
  LONG_PRESS_MOVE_TOLERANCE,
  MARQUEE_DRAG_THRESHOLD,
  mergeMarqueeSelection,
  normalizeMarqueeRect,
  resolveCanvasPointerIntent,
  type MarqueeRect
} from '../../core/viewport/canvasInteraction';
import { cullLayoutToViewport } from '../../core/viewport/viewportCulling';
import { clampViewportPan, computeWheelAction } from '../../core/viewport/wheelController';
import { getModKeyLabel, isPrimaryModKey, useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { getHorizontalUiOffset, useViewport } from '../../hooks/useViewport';
import { useCollabStore } from '../../store/useCollabStore';
import { useMarkerStore } from '../../store/useMarkerStore';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { BoundaryLayer } from './BoundaryLayer';
import { CalloutLayer } from './CalloutLayer';
import { ContextMenu } from './ContextMenu';
import { EdgeLayer } from './EdgeLayer';
import { InlineEditor } from './InlineEditor';
import { MiniMap } from './MiniMap';
import { RelationshipLayer } from './RelationshipLayer';
import { SummaryLayer } from './SummaryLayer';
import { TopicNode } from './TopicNode';

interface DragNodeState {
  sourceId: string;
  sourceIds: string[];
  isDetached: boolean;
  startScreenX: number;
  startScreenY: number;
  startWorldX: number;
  startWorldY: number;
  initialPositions: Record<string, { x: number; y: number; isDetached: boolean }>;
  curWorldX: number;
  curWorldY: number;
  active: boolean;
  resolution: DragDropTarget;
}

export const MindMapCanvas: React.FC = () => {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 1200, height: 800 });
  const [marquee, setMarquee] = useState<
    (MarqueeRect & { additive: boolean; moved: boolean }) | null
  >(null);
  const [stageMode, setStageMode] = useState<'idle' | 'panning' | 'marquee'>('idle');
  const [longPressHint, setLongPressHint] = useState<{ x: number; y: number } | null>(null);
  const [dragState, setDragState] = useState<DragNodeState | null>(null);
  const [inlineLabelDraft, setInlineLabelDraft] = useState('');
  const hasFittedRef = useRef(false);
  const lastFittedTabIdRef = useRef<string | null>(null);
  const stageCleanupRef = useRef<(() => void) | null>(null);
  const activeNodeDragCleanupRef = useRef<(() => void) | null>(null);
  const touchWindowCleanupRef = useRef<(() => void) | null>(null);
  const activeTouchPointsRef = useRef<Map<number, TouchPoint>>(new Map());
  const touchSessionRef = useRef<{
    mode: 'idle' | 'single' | 'panning' | 'pinching' | 'longpress-fired';
    startPt: TouchPoint | null;
    startTime: number;
    startTarget: Element | null;
    isOnNode: boolean;
    basePanX: number;
    basePanY: number;
    lastPinchMetrics: PinchMetrics | null;
    longPressTimer: number | null;
    lastTouchEndTime: number;
  }>({
    mode: 'idle',
    startPt: null,
    startTime: 0,
    startTarget: null,
    isOnNode: false,
    basePanX: 0,
    basePanY: 0,
    lastPinchMetrics: null,
    longPressTimer: null,
    lastTouchEndTime: 0
  });
  const suppressNextClickRef = useRef(false);

  const activeTabId = useWorkbookStore((s) => s.activeTabId);
  const activeTabViewportPreserved = useWorkbookStore((s) => s.activeTabViewportPreserved);
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const selectedBoundary = useWorkbookStore((s) => s.selectedBoundary);
  const selectedSummary = useWorkbookStore((s) => s.selectedSummary);
  const selectedRelationshipId = useWorkbookStore((s) => s.selectedRelationshipId);
  const editingTopicId = useWorkbookStore((s) => s.editingTopicId);
  const collabStatus = useCollabStore((s) => s.status);
  const collabPeers = useCollabStore((s) => s.peers);
  const collabLocalClientId = useCollabStore((s) => s.localClientId);

  const selectTopic = useWorkbookStore((s) => s.selectTopic);
  const selectMultiple = useWorkbookStore((s) => s.selectMultiple);
  const clearSelection = useWorkbookStore((s) => s.clearSelection);
  const selectBoundary = useWorkbookStore((s) => s.selectBoundary);
  const selectSummary = useWorkbookStore((s) => s.selectSummary);
  const selectRelationship = useWorkbookStore((s) => s.selectRelationship);
  const setEditingTopic = useWorkbookStore((s) => s.setEditingTopic);
  const updateTopicTitle = useWorkbookStore((s) => s.updateTopicTitle);
  const toggleFold = useWorkbookStore((s) => s.toggleFold);
  const cycleMarker = useWorkbookStore((s) => s.cycleMarker);
  const addRelationship = useWorkbookStore((s) => s.addRelationship);
  const updateRelationship = useWorkbookStore((s) => s.updateRelationship);
  const updateBoundary = useWorkbookStore((s) => s.updateBoundary);
  const addFloatingTopic = useWorkbookStore((s) => s.addFloatingTopic);
  const moveNode = useWorkbookStore((s) => s.moveNode);
  const moveNodes = useWorkbookStore((s) => s.moveNodes);
  const detachToFloating = useWorkbookStore((s) => s.detachToFloating);
  const detachNodesToFloating = useWorkbookStore((s) => s.detachNodesToFloating);
  const updateFloatingPosition = useWorkbookStore((s) => s.updateFloatingPosition);
  const openWorkbookFromBytes = useWorkbookStore((s) => s.openWorkbookFromBytes);
  const setImage = useWorkbookStore((s) => s.setImage);
  const setTopicStyle = useWorkbookStore((s) => s.setTopicStyle);
  const setCallout = useWorkbookStore((s) => s.setCallout);
  const navigateToTopicLink = useWorkbookStore((s) => s.navigateToTopicLink);

  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);
  const nodeBadges = usePluginStore((s) => s.nodeBadges);

  const viewport = useUIStore((s) => s.viewport);
  const setViewport = useUIStore((s) => s.setViewport);
  const viewMode = useUIStore((s) => s.viewMode);
  const zenMode = useUIStore((s) => s.zenMode);
  const drillRootTopicId = useUIStore((s) => s.drillRootTopicId);
  const setDrillRootTopicId = useUIStore((s) => s.setDrillRootTopicId);
  const workbench = useUIStore((s) => s.workbench);
  const canvasDarkSync = useUIStore((s) => s.canvasDarkSync);
  const workspaceSidebarOpen = useUIStore((s) => s.workspaceSidebarOpen);
  const workspaceSidebarWidth = useUIStore((s) => s.workspaceSidebarWidth);
  const inspectorOpen = useUIStore((s) => s.inspectorOpen);
  const inspectorWidth = useUIStore((s) => s.inspectorWidth);
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const showDotGrid = useUIStore((s) => s.showDotGrid);
  const canvasLeftDragMode = useUIStore((s) => s.canvasLeftDragMode);
  const searchQuery = useUIStore((s) => s.searchQuery);
  const filterCriteria = useUIStore((s) => s.filterCriteria);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const relationDraftFromId = useUIStore((s) => s.relationDraftFromId);
  const setRelationDraftFromId = useUIStore((s) => s.setRelationDraftFromId);
  const setNotePopoverTopicId = useUIStore((s) => s.setNotePopoverTopicId);
  const setLinkPopoverTopicId = useUIStore((s) => s.setLinkPopoverTopicId);
  const setCommentPopoverTopicId = useUIStore((s) => s.setCommentPopoverTopicId);
  const openModal = useUIStore((s) => s.openModal);
  const editingRelationshipId = useUIStore((s) => s.editingRelationshipId);
  const setEditingRelationshipId = useUIStore((s) => s.setEditingRelationshipId);
  const editingBoundary = useUIStore((s) => s.editingBoundary);
  const setEditingBoundary = useUIStore((s) => s.setEditingBoundary);
  const editingCalloutTopicId = useUIStore((s) => s.editingCalloutTopicId);
  const setEditingCalloutTopicId = useUIStore((s) => s.setEditingCalloutTopicId);
  const focusNodeRequest = useUIStore((s) => s.focusNodeRequest);
  const setContextMenu = useUIStore((s) => s.setContextMenu);
  const showToast = useUIStore((s) => s.showToast);
  const osPlatform = useUIStore((s) => s.osPlatform);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const { effectiveSheet, breadcrumb, isDrilled } = useMemo(
    () => buildDrilledSheet(sheet, drillRootTopicId),
    [sheet, drillRootTopicId]
  );
  const adaptDarkCanvas = workbench === 'dark' && canvasDarkSync && !sheet.backgroundColor;
  const theme = resolveSheetTheme(effectiveSheet, { adaptDark: adaptDarkCanvas });

  const customMarkers = useMemo(() => {
    const merged = mergeMarkerGroups(
      workbook.embeddedCustomMarkers || [],
      userGroups,
      pluginGroups
    );
    return merged.flatMap((g) => g.markers);
  }, [workbook.embeddedCustomMarkers, userGroups, pluginGroups]);

  const customMarkerMap = useMemo(() => {
    const map = new Map<string, CustomMarkerDef>();
    for (const m of customMarkers) map.set(m.id, m);
    return map;
  }, [customMarkers]);

  const badgeProviders = useMemo(() => nodeBadges.map((b) => b.provider), [nodeBadges]);

  const layout = useMemo<LayoutResult>(
    () => computeSheetLayout(effectiveSheet, { customMarkers, badgeProviders, adaptDarkCanvas }),
    [effectiveSheet, customMarkers, badgeProviders, adaptDarkCanvas]
  );

  const filterEval = useMemo(
    () => evaluateTopicFilter(effectiveSheet.rootTopic, filterCriteria),
    [effectiveSheet.rootTopic, filterCriteria]
  );

  const layoutRef = useRef<LayoutResult>(layout);
  layoutRef.current = layout;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const ent of entries) {
        setContainerSize({ width: ent.contentRect.width, height: ent.contentRect.height });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const {
    fitCanvas,
    ensureNodeVisible,
    zoomAtPoint,
    animateWheelStep,
    cancelViewportAnimation
  } = useViewport(
    containerRef,
    useCallback(() => layoutRef.current, [])
  );

  // Automatically pan to keep created/navigated/searched nodes visible
  useEffect(() => {
    if (!focusNodeRequest) return;
    const id = focusNodeRequest.nodeId;
    const timer = requestAnimationFrame(() => {
      ensureNodeVisible(id);
    });
    return () => cancelAnimationFrame(timer);
  }, [focusNodeRequest, ensureNodeVisible]);

  // Native non-passive wheel & Safari gesture listeners for 60/120fps trackpad & mouse wheel ergonomics
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onNativeWheel = (e: WheelEvent) => {
      if (
        e.target instanceof HTMLElement &&
        e.target.closest('input, textarea, select, [data-context-menu]')
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();

      const ui = useUIStore.getState();
      if (ui.contextMenu) ui.setContextMenu(null);
      const action = computeWheelAction(e, ui.wheelMode);

      if (action.kind === 'zoom') {
        if (action.smooth) {
          animateWheelStep({
            kind: 'zoom',
            factor: action.factor,
            clientX: e.clientX,
            clientY: e.clientY
          });
        } else {
          zoomAtPoint(e.clientX, e.clientY, action.factor);
        }
      } else {
        if (action.smooth) {
          animateWheelStep({ kind: 'pan', dx: action.dx, dy: action.dy });
        } else {
          cancelViewportAnimation();
          const rect = el.getBoundingClientRect();
          ui.panViewportBy(action.dx, action.dy, {
            bounds: layoutRef.current.bounds,
            width: rect.width,
            height: rect.height
          });
        }
      }
    };

    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };

    el.addEventListener('wheel', onNativeWheel, { passive: false });
    el.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    el.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    return () => {
      el.removeEventListener('wheel', onNativeWheel);
      el.removeEventListener('gesturestart', preventSafariGesture);
      el.removeEventListener('gesturechange', preventSafariGesture);
    };
  }, [animateWheelStep, cancelViewportAnimation, zoomAtPoint]);

  useEffect(() => {
    if (!hasFittedRef.current && containerSize.width > 0) {
      hasFittedRef.current = true;
      fitCanvas();
    }
  }, [containerSize.width, fitCanvas]);

  useEffect(() => {
    if (lastFittedTabIdRef.current !== activeTabId) {
      lastFittedTabIdRef.current = activeTabId;
      hasFittedRef.current = activeTabViewportPreserved;
      return;
    }
    hasFittedRef.current = false;
  }, [activeTabId, activeTabViewportPreserved, workbook.activeSheetId, sheet.rootTopic.structure, drillRootTopicId]);

  useKeyboardShortcuts(
    useCallback(() => layoutRef.current, []),
    fitCanvas
  );

  const uiOffset = computeHorizontalUiOffset(
    {
      workspaceSidebarOpen,
      workspaceSidebarWidth,
      inspectorOpen,
      inspectorWidth,
      aiPanelOpen,
      aiPanelWidth,
      zenMode,
      viewMode
    },
    containerSize.width
  );
  const originX = containerSize.width / 2 + viewport.panX + uiOffset;
  const originY = containerSize.height / 2 + viewport.panY;

  const screenToWorld = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - originX) / viewport.scale,
        y: (clientY - rect.top - originY) / viewport.scale
      };
    },
    [originX, originY, viewport.scale]
  );

  const screenToWorldLive = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const vp = useUIStore.getState().viewport;
    const curOffset = getHorizontalUiOffset(rect.width);
    const curOriginX = rect.width / 2 + vp.panX + curOffset;
    const curOriginY = rect.height / 2 + vp.panY;
    return {
      x: (clientX - rect.left - curOriginX) / vp.scale,
      y: (clientY - rect.top - curOriginY) / vp.scale
    };
  }, []);

  const dismissActiveInlineEditors = useCallback(() => {
    const ui = useUIStore.getState();
    const wb = useWorkbookStore.getState();
    if (!wb.editingTopicId && !ui.editingRelationshipId && !ui.editingBoundary) return;
    const active = document.activeElement;
    if (
      (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
      containerRef.current?.contains(active)
    ) {
      active.blur();
      return;
    }
    if (wb.editingTopicId) wb.setEditingTopic(null);
    if (ui.editingRelationshipId) ui.setEditingRelationshipId(null);
    if (ui.editingBoundary) ui.setEditingBoundary(null);
  }, []);

  useEffect(() => {
    if (editingRelationshipId) {
      const rel = sheet.relationships.find((r) => r.id === editingRelationshipId);
      setInlineLabelDraft(rel?.title || t('defaults.relationship'));
    }
  }, [editingRelationshipId, sheet.relationships, t]);

  useEffect(() => {
    if (editingBoundary) {
      const found = findTopicWithParent(sheet.rootTopic, editingBoundary.parentId);
      const b = found?.topic.boundaries?.find((x) => x.id === editingBoundary.id);
      setInlineLabelDraft(b?.title || t('defaults.boundary'));
    }
  }, [editingBoundary, sheet.rootTopic, t]);

  useEffect(() => {
    return () => {
      stageCleanupRef.current?.();
      stageCleanupRef.current = null;
      activeNodeDragCleanupRef.current?.();
      activeNodeDragCleanupRef.current = null;
      touchWindowCleanupRef.current?.();
      touchWindowCleanupRef.current = null;
      if (touchSessionRef.current.longPressTimer !== null) {
        window.clearTimeout(touchSessionRef.current.longPressTimer);
        touchSessionRef.current.longPressTimer = null;
      }
      activeTouchPointsRef.current.clear();
    };
  }, []);

  // Viewport culling for large mind maps (120+ nodes)
  const { visibleNodes, visibleEdges } = useMemo(() => {
    if (dragState?.active || marquee) {
      return { visibleNodes: layout.nodes, visibleEdges: layout.edges };
    }
    const pinnedIds = new Set<string>(selectedTopicIds);
    if (editingTopicId) pinnedIds.add(editingTopicId);
    if (relationDraftFromId) pinnedIds.add(relationDraftFromId);
    const culled = cullLayoutToViewport(layout, viewport, containerSize, uiOffset, {
      threshold: 120,
      bufferPx: 280,
      pinnedIds
    });
    return { visibleNodes: culled.nodes, visibleEdges: culled.edges };
  }, [
    containerSize,
    dragState?.active,
    editingTopicId,
    layout,
    marquee,
    relationDraftFromId,
    selectedTopicIds,
    uiOffset,
    viewport
  ]);

  const openContextMenuForElement = useCallback(
    (targetEl: Element | null, clientX: number, clientY: number) => {
      const topicEl = targetEl?.closest?.('[data-topic-id]');
      if (topicEl) {
        const id = topicEl.getAttribute('data-topic-id');
        if (id) {
          const curSel = useWorkbookStore.getState().selectedTopicIds;
          if (curSel.length > 1 && curSel.includes(id)) {
            setContextMenu({
              kind: 'multi-topic',
              x: clientX,
              y: clientY,
              topicIds: curSel,
              primaryTopicId: id
            });
          } else {
            selectTopic(id);
            setContextMenu({
              kind: 'topic',
              x: clientX,
              y: clientY,
              topicId: id
            });
          }
          return;
        }
      }

      const relEl = targetEl?.closest?.('[data-relationship-id]');
      if (relEl) {
        const id = relEl.getAttribute('data-relationship-id');
        if (id) {
          selectRelationship(id);
          setContextMenu({ kind: 'relationship', x: clientX, y: clientY, id });
          return;
        }
      }

      const sumEl = targetEl?.closest?.('[data-summary-id]');
      if (sumEl) {
        const parentId = sumEl.getAttribute('data-summary-parent-id');
        const id = sumEl.getAttribute('data-summary-id');
        if (parentId && id) {
          selectSummary(parentId, id);
          setContextMenu({ kind: 'summary', x: clientX, y: clientY, parentId, id });
          return;
        }
      }

      const bndEl = targetEl?.closest?.('[data-boundary-id]');
      if (bndEl) {
        const parentId = bndEl.getAttribute('data-boundary-parent-id');
        const id = bndEl.getAttribute('data-boundary-id');
        if (parentId && id) {
          selectBoundary(parentId, id);
          setContextMenu({ kind: 'boundary', x: clientX, y: clientY, parentId, id });
          return;
        }
      }

      const worldPos = screenToWorldLive(clientX, clientY);
      setContextMenu({
        kind: 'canvas',
        x: clientX,
        y: clientY,
        worldX: worldPos.x,
        worldY: worldPos.y
      });
    },
    [
      screenToWorldLive,
      selectBoundary,
      selectRelationship,
      selectSummary,
      selectTopic,
      setContextMenu
    ]
  );

  const handleLayerContextMenu = useCallback(
    (e: React.MouseEvent, openFn: () => void) => {
      const mode = useUIStore.getState().canvasRightClickMode;
      if (mode === 'native') return;
      e.preventDefault();
      e.stopPropagation();
      if (mode === 'menu' && !dragState?.active) {
        openFn();
      }
    },
    [dragState?.active]
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<SVGSVGElement>) => {
      if (e.pointerType !== 'touch') return;
      const targetEl = e.target as Element | null;
      if (targetEl?.closest('input, textarea, select, [data-context-menu]')) return;

      const points = activeTouchPointsRef.current;
      const session = touchSessionRef.current;
      const clearLongPressTimer = () => {
        if (session.longPressTimer !== null) {
          window.clearTimeout(session.longPressTimer);
          session.longPressTimer = null;
        }
      };

      const pt: TouchPoint = { id: e.pointerId, x: e.clientX, y: e.clientY };
      points.set(e.pointerId, pt);

      if (points.size >= 2) {
        clearLongPressTimer();
        activeNodeDragCleanupRef.current?.();
        activeNodeDragCleanupRef.current = null;
        stageCleanupRef.current?.();
        stageCleanupRef.current = null;
        cancelViewportAnimation();

        const [p1, p2] = Array.from(points.values());
        session.mode = 'pinching';
        session.lastPinchMetrics = computePinchMetrics(p1, p2);
        setStageMode('panning');
        suppressNextClickRef.current = true;
        return;
      }

      // Single-finger touch start
      const ui = useUIStore.getState();
      if (ui.contextMenu) ui.setContextMenu(null);
      const isOnNode = Boolean(targetEl?.closest('.mf-node-group'));
      if (!isOnNode) {
        dismissActiveInlineEditors();
      }

      clearLongPressTimer();
      session.mode = 'single';
      session.startPt = pt;
      session.startTime = Date.now();
      session.startTarget = targetEl;
      session.isOnNode = isOnNode;
      session.basePanX = ui.viewport.panX;
      session.basePanY = ui.viewport.panY;
      session.lastPinchMetrics = null;

      session.longPressTimer = window.setTimeout(() => {
        session.longPressTimer = null;
        if (points.size !== 1 || !session.startPt) return;
        const currentPt = points.get(session.startPt.id);
        if (!currentPt) return;
        if (
          shouldTriggerLongPress(
            session.startPt,
            currentPt,
            Date.now() - session.startTime,
            {
              minDurationMs: DEFAULT_TOUCH_LONG_PRESS_MS,
              maxDistancePx: DEFAULT_TOUCH_LONG_PRESS_MOVE_PX
            }
          )
        ) {
          session.mode = 'longpress-fired';
          activeNodeDragCleanupRef.current?.();
          activeNodeDragCleanupRef.current = null;
          stageCleanupRef.current?.();
          stageCleanupRef.current = null;
          suppressNextClickRef.current = true;
          window.setTimeout(() => {
            suppressNextClickRef.current = false;
          }, 300);
          openContextMenuForElement(session.startTarget, currentPt.x, currentPt.y);
        }
      }, DEFAULT_TOUCH_LONG_PRESS_MS);

      if (!touchWindowCleanupRef.current) {
        const onTouchPointerMove = (ev: PointerEvent) => {
          if (ev.pointerType !== 'touch' || !points.has(ev.pointerId)) return;
          const nextPt: TouchPoint = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
          points.set(ev.pointerId, nextPt);

          if (points.size >= 2) {
            clearLongPressTimer();
            const [p1, p2] = Array.from(points.values());
            const nextMetrics = computePinchMetrics(p1, p2);
            const rect = containerRef.current?.getBoundingClientRect();
            if (session.lastPinchMetrics && rect) {
              const curOffset = getHorizontalUiOffset(rect.width);
              const prevVp = useUIStore.getState().viewport;
              const nextVp = computePinchViewportUpdate(
                prevVp,
                session.lastPinchMetrics,
                nextMetrics,
                rect,
                {
                  minScale: DEFAULT_PINCH_MIN_SCALE,
                  maxScale: DEFAULT_PINCH_MAX_SCALE,
                  uiOffset: curOffset
                }
              );
              const clamped = clampViewportPan(
                nextVp.panX,
                nextVp.panY,
                nextVp.scale,
                layoutRef.current.bounds,
                { width: rect.width, height: rect.height },
                curOffset
              );
              setViewport({
                scale: nextVp.scale,
                panX: clamped.panX,
                panY: clamped.panY
              });
            }
            session.lastPinchMetrics = nextMetrics;
            return;
          }

          if (points.size === 1 && session.startPt) {
            if (session.mode === 'longpress-fired') return;
            const movedDist = Math.hypot(
              nextPt.x - session.startPt.x,
              nextPt.y - session.startPt.y
            );
            if (movedDist > DEFAULT_TOUCH_LONG_PRESS_MOVE_PX) {
              clearLongPressTimer();
            }
            if (!session.isOnNode && (session.mode === 'panning' || movedDist > 4)) {
              if (session.mode !== 'panning') {
                cancelViewportAnimation();
                session.mode = 'panning';
                setStageMode('panning');
              }
              const rect = containerRef.current?.getBoundingClientRect();
              const curScale = useUIStore.getState().viewport.scale;
              const rawX = session.basePanX + (nextPt.x - session.startPt.x);
              const rawY = session.basePanY + (nextPt.y - session.startPt.y);
              if (rect) {
                const curOffset = getHorizontalUiOffset(rect.width);
                const clamped = clampViewportPan(
                  rawX,
                  rawY,
                  curScale,
                  layoutRef.current.bounds,
                  { width: rect.width, height: rect.height },
                  curOffset
                );
                setViewport({ panX: clamped.panX, panY: clamped.panY });
              } else {
                setViewport({ panX: rawX, panY: rawY });
              }
            }
          }
        };

        const onTouchPointerEnd = (ev: PointerEvent) => {
          if (ev.pointerType !== 'touch' || !points.has(ev.pointerId)) return;
          points.delete(ev.pointerId);
          clearLongPressTimer();
          session.lastTouchEndTime = Date.now();

          if (points.size === 1 && session.mode === 'pinching') {
            const remaining = Array.from(points.values())[0];
            const curVp = useUIStore.getState().viewport;
            session.mode = 'panning';
            session.startPt = remaining;
            session.basePanX = curVp.panX;
            session.basePanY = curVp.panY;
            session.isOnNode = false;
            session.lastPinchMetrics = null;
            return;
          }

          if (points.size === 0) {
            const endedMode = session.mode;
            session.mode = 'idle';
            session.startPt = null;
            session.startTarget = null;
            session.lastPinchMetrics = null;
            setStageMode('idle');

            if (
              endedMode === 'panning' ||
              endedMode === 'pinching' ||
              endedMode === 'longpress-fired'
            ) {
              suppressNextClickRef.current = true;
              window.setTimeout(() => {
                suppressNextClickRef.current = false;
              }, 250);
            }

            touchWindowCleanupRef.current?.();
            touchWindowCleanupRef.current = null;
          }
        };

        window.addEventListener('pointermove', onTouchPointerMove);
        window.addEventListener('pointerup', onTouchPointerEnd);
        window.addEventListener('pointercancel', onTouchPointerEnd);
        touchWindowCleanupRef.current = () => {
          window.removeEventListener('pointermove', onTouchPointerMove);
          window.removeEventListener('pointerup', onTouchPointerEnd);
          window.removeEventListener('pointercancel', onTouchPointerEnd);
        };
      }
    },
    [
      cancelViewportAnimation,
      dismissActiveInlineEditors,
      openContextMenuForElement,
      setViewport
    ]
  );

  const handleStageMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    if (
      activeTouchPointsRef.current.size > 0 ||
      Date.now() - touchSessionRef.current.lastTouchEndTime < 450
    ) {
      return;
    }
    const ui = useUIStore.getState();
    if (ui.contextMenu) ui.setContextMenu(null);
    dismissActiveInlineEditors();

    const downTarget = e.target as Element | null;
    const isOnNode = Boolean(downTarget?.closest('.mf-node-group'));
    const intent = resolveCanvasPointerIntent({
      button: e.button,
      isOnNode,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
      ctrlKey: e.ctrlKey,
      leftDragMode: ui.canvasLeftDragMode,
      middleDragMode: ui.canvasMiddleDragMode,
      rightClickMode: ui.canvasRightClickMode
    });

    if (intent.kind === 'ignore') return;
    if (e.button === 1) {
      e.preventDefault();
    }

    stageCleanupRef.current?.();
    stageCleanupRef.current = null;

    const startX = e.clientX;
    const startY = e.clientY;
    const buttonUsed = e.button;
    const prevSelected = [...useWorkbookStore.getState().selectedTopicIds];
    const latestVp = ui.viewport;
    const basePanX = latestVp.panX;
    const basePanY = latestVp.panY;

    let latestClientX = startX;
    let latestClientY = startY;
    let mode: 'pending' | 'panning' | 'marquee' = 'pending';
    let hasMoved = false;
    let currentMarquee: (MarqueeRect & { additive: boolean; moved: boolean }) | null = null;

    let hintTimer: number | null = null;
    let triggerTimer: number | null = null;
    let autoPanRafId: number | null = null;
    let cleaned = false;

    const stopTimersAndRaf = () => {
      if (hintTimer !== null) {
        window.clearTimeout(hintTimer);
        hintTimer = null;
      }
      if (triggerTimer !== null) {
        window.clearTimeout(triggerTimer);
        triggerTimer = null;
      }
      if (autoPanRafId !== null) {
        cancelAnimationFrame(autoPanRafId);
        autoPanRafId = null;
      }
    };

    const applyPanAt = (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      const curScale = useUIStore.getState().viewport.scale;
      const rawX = basePanX + (clientX - startX);
      const rawY = basePanY + (clientY - startY);
      if (rect) {
        const curOffset = getHorizontalUiOffset(rect.width);
        const clamped = clampViewportPan(
          rawX,
          rawY,
          curScale,
          layoutRef.current.bounds,
          { width: rect.width, height: rect.height },
          curOffset
        );
        setViewport({ panX: clamped.panX, panY: clamped.panY });
      } else {
        setViewport({ panX: rawX, panY: rawY });
      }
    };

    const startEdgeAutoPanLoop = () => {
      if (autoPanRafId !== null) return;
      const step = () => {
        if (cleaned || mode !== 'marquee') {
          autoPanRafId = null;
          return;
        }
        const rect = containerRef.current?.getBoundingClientRect();
        if (rect) {
          const { dx, dy } = computeEdgeAutoPanVelocity(latestClientX, latestClientY, rect);
          if (dx !== 0 || dy !== 0) {
            useUIStore.getState().panViewportBy(dx, dy, {
              bounds: layoutRef.current.bounds,
              width: rect.width,
              height: rect.height
            });
            const curWorld = screenToWorldLive(latestClientX, latestClientY);
            if (currentMarquee) {
              currentMarquee = {
                ...currentMarquee,
                x2: curWorld.x,
                y2: curWorld.y,
                moved: true
              };
              setMarquee(currentMarquee);
            }
          }
        }
        autoPanRafId = requestAnimationFrame(step);
      };
      autoPanRafId = requestAnimationFrame(step);
    };

    const enterMarquee = (additive: boolean) => {
      stopTimersAndRaf();
      setLongPressHint(null);
      cancelViewportAnimation();
      mode = 'marquee';
      setStageMode('marquee');
      const startWorld = screenToWorldLive(startX, startY);
      const curWorld = screenToWorldLive(latestClientX, latestClientY);
      currentMarquee = {
        x1: startWorld.x,
        y1: startWorld.y,
        x2: curWorld.x,
        y2: curWorld.y,
        additive,
        moved: hasMovedBeyondTolerance(startX, startY, latestClientX, latestClientY, 1)
      };
      setMarquee(currentMarquee);
      startEdgeAutoPanLoop();
    };

    const enterPanning = () => {
      stopTimersAndRaf();
      setLongPressHint(null);
      cancelViewportAnimation();
      mode = 'panning';
      setStageMode('panning');
    };

    const armSuppressClick = () => {
      suppressNextClickRef.current = true;
      window.setTimeout(() => {
        suppressNextClickRef.current = false;
      }, 0);
    };

    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      stopTimersAndRaf();
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onCancelGesture);
      if (buttonUsed !== 2) {
        window.removeEventListener('contextmenu', onCancelGesture, true);
      }
      setLongPressHint(null);
      setMarquee(null);
      setStageMode('idle');
      if (stageCleanupRef.current === cleanup) {
        stageCleanupRef.current = null;
      }
    };

    const onCancelGesture = (ev?: Event) => {
      if (ev instanceof KeyboardEvent && ev.key !== 'Escape') return;
      if (ev instanceof KeyboardEvent && ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
      }
      cleanup();
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        onCancelGesture(ev);
      }
    };

    const onMove = (ev: MouseEvent) => {
      if (cleaned) return;
      latestClientX = ev.clientX;
      latestClientY = ev.clientY;

      if (mode === 'pending') {
        if (intent.kind === 'pan-longpress') {
          if (hasMovedBeyondTolerance(startX, startY, ev.clientX, ev.clientY, LONG_PRESS_MOVE_TOLERANCE)) {
            hasMoved = true;
            enterPanning();
            applyPanAt(ev.clientX, ev.clientY);
          }
          return;
        }
        if (hasMovedBeyondTolerance(startX, startY, ev.clientX, ev.clientY, MARQUEE_DRAG_THRESHOLD)) {
          hasMoved = true;
          if (intent.kind === 'marquee') {
            enterMarquee(intent.additive);
          } else {
            enterPanning();
            applyPanAt(ev.clientX, ev.clientY);
          }
        }
        return;
      }

      if (mode === 'panning') {
        if (hasMovedBeyondTolerance(startX, startY, ev.clientX, ev.clientY, MARQUEE_DRAG_THRESHOLD)) {
          hasMoved = true;
        }
        applyPanAt(ev.clientX, ev.clientY);
        return;
      }

      if (mode === 'marquee') {
        const curWorld = screenToWorldLive(ev.clientX, ev.clientY);
        if (currentMarquee) {
          currentMarquee = {
            ...currentMarquee,
            x2: curWorld.x,
            y2: curWorld.y,
            moved: true
          };
          setMarquee(currentMarquee);
        }
      }
    };

    const onUp = (ev: MouseEvent) => {
      if (cleaned) return;
      const activeMode = mode;
      const finalMarquee = currentMarquee
        ? {
            ...currentMarquee,
            x2: screenToWorldLive(ev.clientX, ev.clientY).x,
            y2: screenToWorldLive(ev.clientX, ev.clientY).y
          }
        : null;

      cleanup();

      if (activeMode === 'marquee' && finalMarquee) {
        armSuppressClick();
        const hitIds = findNodesInMarquee(layoutRef.current.nodes, finalMarquee);
        if (hitIds.length > 0) {
          const finalIds = mergeMarqueeSelection(prevSelected, hitIds, finalMarquee.additive);
          selectMultiple(finalIds);
          if (finalIds.length > 1) {
            showToast(t('toasts.multiSelected', { count: finalIds.length }));
          }
        } else if (finalMarquee.moved && !finalMarquee.additive) {
          clearSelection();
        }
        return;
      }

      if (intent.kind === 'right-pan-or-menu') {
        if (hasMoved) {
          armSuppressClick();
        } else if (!dragState?.active) {
          openContextMenuForElement(downTarget, ev.clientX, ev.clientY);
        }
        return;
      }

      if (hasMoved) {
        armSuppressClick();
        return;
      }

      if (buttonUsed === 0) {
        const curUi = useUIStore.getState();
        const curWb = useWorkbookStore.getState();
        if (curUi.relationDraftFromId) {
          curUi.setRelationDraftFromId(null);
          return;
        }
        if (
          curWb.selectedBoundary ||
          curWb.selectedSummary ||
          curWb.selectedRelationshipId ||
          curWb.selectedTopicIds.length > 1
        ) {
          clearSelection();
        }
      }
    };

    stageCleanupRef.current = cleanup;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onCancelGesture);
    if (buttonUsed !== 2) {
      window.addEventListener('contextmenu', onCancelGesture, true);
    }

    if (intent.kind === 'pan') {
      enterPanning();
      return;
    }

    if (intent.kind === 'pan-longpress') {
      const rect = containerRef.current?.getBoundingClientRect();
      if (rect) {
        const relX = startX - rect.left;
        const relY = startY - rect.top;
        hintTimer = window.setTimeout(() => {
          if (!cleaned && mode === 'pending') {
            setLongPressHint({ x: relX, y: relY });
          }
        }, LONG_PRESS_HINT_DELAY_MS);
      }
      triggerTimer = window.setTimeout(() => {
        if (!cleaned && mode === 'pending') {
          enterMarquee(intent.additive);
        }
      }, LONG_PRESS_MARQUEE_MS);
    }
  };

  const handleMouseDownNode = useCallback(
    (e: React.MouseEvent, node: LayoutNode) => {
      if (e.button !== 0) return;
      if (
        activeTouchPointsRef.current.size > 1 ||
        touchSessionRef.current.mode === 'pinching' ||
        touchSessionRef.current.mode === 'longpress-fired'
      ) {
        return;
      }
      e.stopPropagation();

      const ui = useUIStore.getState();
      if (ui.contextMenu) ui.setContextMenu(null);
      dismissActiveInlineEditors();

      if (node.id === sheet.rootTopic.id || node.isSummary) return;

      const curSelected = useWorkbookStore.getState().selectedTopicIds;
      const curLayout = layoutRef.current;
      let dragSourceIds: string[] = [node.id];
      if (curSelected.length > 1 && curSelected.includes(node.id)) {
        const rawFiltered = curSelected.filter(
          (id) => id !== sheet.rootTopic.id && !curLayout.nodeMap[id]?.isSummary
        );
        const pruned = pruneDescendantTopicIds(sheet.rootTopic, rawFiltered);
        if (pruned.length > 0) {
          dragSourceIds = pruned;
        }
      }

      const initialPositions: Record<string, { x: number; y: number; isDetached: boolean }> = {};
      for (const id of dragSourceIds) {
        const ln = curLayout.nodeMap[id];
        if (ln) {
          initialPositions[id] = { x: ln.x, y: ln.y, isDetached: ln.isDetached };
        }
      }
      const allDetached = dragSourceIds.every((id) => initialPositions[id]?.isDetached);

      const startScreenX = e.clientX;
      const startScreenY = e.clientY;
      const initialWorld = screenToWorld(e.clientX, e.clientY);

      let active = false;
      const initialResolution = resolveDragTarget(
        initialWorld,
        node.id,
        allDetached,
        sheet.rootTopic,
        layoutRef.current,
        {
          dragDetachEnabled: useUIStore.getState().dragDetachEnabled,
          sourceIds: dragSourceIds
        }
      );
      let latestState: DragNodeState = {
        sourceId: node.id,
        sourceIds: dragSourceIds,
        isDetached: allDetached,
        startScreenX,
        startScreenY,
        startWorldX: initialWorld.x,
        startWorldY: initialWorld.y,
        initialPositions,
        curWorldX: initialWorld.x,
        curWorldY: initialWorld.y,
        active: false,
        resolution: initialResolution
      };

      const onMove = (ev: MouseEvent) => {
        const dist = Math.hypot(ev.clientX - startScreenX, ev.clientY - startScreenY);
        if (!active && dist < 8) return;
        active = true;
        const wPos = screenToWorld(ev.clientX, ev.clientY);

        const resolution = resolveDragTarget(
          wPos,
          node.id,
          allDetached,
          sheet.rootTopic,
          layoutRef.current,
          {
            dragDetachEnabled: useUIStore.getState().dragDetachEnabled,
            sourceIds: dragSourceIds
          }
        );

        latestState = {
          ...latestState,
          active: true,
          curWorldX: wPos.x,
          curWorldY: wPos.y,
          resolution
        };
        setDragState(latestState);
      };

      const cancelNodeDrag = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (activeNodeDragCleanupRef.current === cancelNodeDrag) {
          activeNodeDragCleanupRef.current = null;
        }
        setDragState(null);
      };

      const onUp = () => {
        cancelNodeDrag();
        if (!latestState.active) return;

        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);

        const { resolution } = latestState;
        if (
          (resolution.mode === 'inside' ||
            resolution.mode === 'before' ||
            resolution.mode === 'after') &&
          resolution.targetId
        ) {
          if (latestState.sourceIds.length > 1) {
            moveNodes(
              latestState.sourceIds,
              resolution.targetId,
              resolution.mode,
              resolution.preferredSide
            );
          } else {
            moveNode(
              latestState.sourceId,
              resolution.targetId,
              resolution.mode,
              resolution.preferredSide
            );
          }
        } else if (resolution.mode === 'detach') {
          if (latestState.sourceIds.length > 1) {
            const deltaX = latestState.curWorldX - latestState.startWorldX;
            const deltaY = latestState.curWorldY - latestState.startWorldY;
            const items = latestState.sourceIds.map((id) => {
              const orig = latestState.initialPositions[id];
              return {
                id,
                position: {
                  x: Math.round((orig ? orig.x : latestState.curWorldX) + deltaX),
                  y: Math.round((orig ? orig.y : latestState.curWorldY) + deltaY)
                }
              };
            });
            detachNodesToFloating(items);
          } else if (latestState.isDetached) {
            updateFloatingPosition(latestState.sourceId, {
              x: Math.round(latestState.curWorldX),
              y: Math.round(latestState.curWorldY)
            });
          } else {
            detachToFloating(latestState.sourceId, {
              x: Math.round(latestState.curWorldX),
              y: Math.round(latestState.curWorldY)
            });
          }
        }
      };

      activeNodeDragCleanupRef.current?.();
      activeNodeDragCleanupRef.current = cancelNodeDrag;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    },
    [
      detachNodesToFloating,
      detachToFloating,
      dismissActiveInlineEditors,
      moveNode,
      moveNodes,
      screenToWorld,
      sheet.rootTopic,
      updateFloatingPosition
    ]
  );

  const handleSelectNode = useCallback(
    (e: React.MouseEvent, id: string) => {
      e.stopPropagation();
      if (suppressNextClickRef.current) return;
      if (relationDraftFromId && relationDraftFromId !== id) {
        addRelationship(relationDraftFromId, id);
        setRelationDraftFromId(null);
        showToast(t('toasts.relationCreated'));
        return;
      }
      selectTopic(id, e.shiftKey || isPrimaryModKey(e, osPlatform));
    },
    [addRelationship, relationDraftFromId, selectTopic, setRelationDraftFromId, showToast, t]
  );

  const handleMarkerClick = useCallback(
    (e: React.MouseEvent, topicId: string, markerId: string) => {
      e.stopPropagation();
      selectTopic(topicId);
      const nextId = cycleMarker(topicId, markerId);
      if (nextId) {
        const info = getMarkerRenderInfo(nextId, customMarkerMap, 18);
        if (info) {
          showToast(
            t('toasts.markerSwitched', { name: getLocalizedMarkerName(nextId, info.name) })
          );
        }
      }
    },
    [customMarkerMap, cycleMarker, selectTopic, showToast, t]
  );

  const handleFileDropOnCanvas = async (e: React.DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (/\.(mm|xmind|opml|md|xml)$/i.test(file.name)) {
      const buf = new Uint8Array(await file.arrayBuffer());
      await openWorkbookFromBytes(buf, file.name);
    }
  };

  const handleFileDropOnNode = async (e: React.DragEvent, topicId: string) => {
    const file = e.dataTransfer.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    e.preventDefault();
    e.stopPropagation();
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result);
      const resId = `resources/drop-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
      setImage(
        topicId,
        { resourceId: resId, width: 150, height: 100, align: 'top' },
        { mimeType: file.type, dataUrl }
      );
      showToast(t('toasts.imageInserted'));
    };
    reader.readAsDataURL(file);
  };

  const handleResizeNodeImage = useCallback(
    (topicId: string, width: number, height: number) => {
      const found = findTopicWithParent(sheet.rootTopic, topicId);
      if (!found?.topic.image) return;
      setImage(topicId, { ...found.topic.image, width, height });
    },
    [setImage, sheet.rootTopic]
  );

  const handleResizeNodeMaxWidth = useCallback(
    (topicId: string, maxWidth: number | undefined) => {
      setTopicStyle([topicId], { maxWidth });
    },
    [setTopicStyle]
  );

  const marqueeHitIds = useMemo(() => {
    if (!marquee) return [];
    return findNodesInMarquee(layout.nodes, marquee);
  }, [layout.nodes, marquee]);

  const marqueeHitSet = useMemo(() => new Set(marqueeHitIds), [marqueeHitIds]);

  const useDarkCanvas =
    Boolean(theme.isDarkCanvas) || (Boolean(sheet.backgroundColor) && isColorDark(sheet.backgroundColor));
  const canvasBg = sheet.backgroundColor || theme.backgroundColor;
  const dotColor = useDarkCanvas ? 'rgba(226,232,240,0.095)' : 'rgba(15,23,42,0.08)';
  const searchLower = searchQuery.trim().toLowerCase();
  const editingNode = editingTopicId ? layout.nodeMap[editingTopicId] : null;
  const editingRel = editingRelationshipId
    ? layout.relationships.find((r) => r.id === editingRelationshipId)
    : null;
  const editingBnd = editingBoundary
    ? layout.boundaries.find(
        (b) =>
          b.parentId === editingBoundary.parentId &&
          b.id.replace(/-(1|-1)$/, '') === editingBoundary.id
      )
    : null;

  return (
    <div
      ref={containerRef}
      id="mindmap-stage"
      className="absolute inset-0 overflow-hidden"
      style={{ background: canvasBg, touchAction: 'none' }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleFileDropOnCanvas(e)}
    >
      {/* Dot Grid */}
      {showDotGrid && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage: `radial-gradient(${dotColor} 1.15px, transparent 1.15px)`,
            backgroundSize: '24px 24px'
          }}
        />
      )}

      {/* Relation Mode Banner */}
      {relationDraftFromId && (
        <div
          className="wb-island absolute left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-2 mf-island-in"
          style={{ top: 'calc(134px + var(--wb-doc-tabs-offset, 0px))' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: 'var(--wb-accent)' }}
          />
          <span>{t('canvas.relationBanner')}</span>
          <button
            onClick={() => setRelationDraftFromId(null)}
            className="px-2 py-0.5 rounded-full bg-white/15 hover:bg-white/25 text-[11.5px] transition-colors"
          >
            {t('common.cancel')}
          </button>
        </div>
      )}

      {/* Marquee Selection Banner */}
      {!relationDraftFromId && marquee && (
        <div
          className="wb-island pointer-events-none absolute left-1/2 -translate-x-1/2 z-30 px-3.5 py-1.5 rounded-full text-[13px] font-medium flex items-center gap-2 mf-island-in"
          style={{ top: 'calc(134px + var(--wb-doc-tabs-offset, 0px))' }}
        >
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ background: 'var(--wb-accent)' }}
          />
          <span className="wb-num">
            {marqueeHitIds.length > 0
              ? t('canvas.marqueeCountBanner', { count: marqueeHitIds.length })
              : t('canvas.marqueeReadyBanner', { mod: getModKeyLabel(osPlatform) })}
          </span>
        </div>
      )}

      {/* Long-Press Charging Ring (when pan-longpress mode is selected) */}
      {longPressHint && (
        <svg
          width={36}
          height={36}
          viewBox="0 0 36 36"
          className="pointer-events-none absolute z-30"
          style={{ left: longPressHint.x - 18, top: longPressHint.y - 18 }}
        >
          <circle
            cx={18}
            cy={18}
            r={13}
            fill="rgba(0,122,255,0.08)"
            stroke={useDarkCanvas ? 'rgba(10,132,255,0.32)' : 'rgba(0,122,255,0.24)'}
            strokeWidth={2.5}
          />
          <circle
            cx={18}
            cy={18}
            r={13}
            fill="none"
            stroke={useDarkCanvas ? '#0a84ff' : '#007aff'}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeDasharray="81.68"
            transform="rotate(-90 18 18)"
            className="mf-longpress-ring"
          />
        </svg>
      )}

      <svg
        id="mindmap-svg"
        className={`w-full h-full block ${
          stageMode === 'marquee'
            ? 'cursor-crosshair'
            : stageMode === 'panning'
              ? 'cursor-grabbing'
              : canvasLeftDragMode === 'marquee'
                ? 'cursor-default'
                : 'cursor-grab'
        }`}
        style={{ touchAction: 'none' }}
        onPointerDown={handleStagePointerDown}
        onMouseDown={handleStageMouseDown}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onContextMenu={(e) =>
          handleLayerContextMenu(e, () => {
            const worldPos = screenToWorldLive(e.clientX, e.clientY);
            setContextMenu({
              kind: 'canvas',
              x: e.clientX,
              y: e.clientY,
              worldX: worldPos.x,
              worldY: worldPos.y
            });
          })
        }
        onDoubleClick={(e) => {
          if ((e.target as Element).closest('.mf-node-group')) return;
          const pos = screenToWorldLive(e.clientX, e.clientY);
          addFloatingTopic({ x: Math.round(pos.x), y: Math.round(pos.y) }, true);
        }}
      >
        <defs>
          <marker
            id="mf-rel-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto-start-reverse"
          >
            <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill={theme.relationshipStroke} />
          </marker>
          <marker
            id="mf-rel-dot"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <circle cx="5" cy="5" r="3.6" fill={theme.relationshipStroke} />
          </marker>
          <marker
            id="mf-rel-diamond"
            viewBox="0 0 10 10"
            refX="5"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <polygon points="5,1 9,5 5,9 1,5" fill={theme.relationshipStroke} />
          </marker>
          <marker
            id="mf-spine-arrow"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill={theme.root.fill} />
          </marker>
          <filter id="mf-node-shadow" x="-20%" y="-25%" width="140%" height="160%">
            <feDropShadow
              dx="0"
              dy="3"
              stdDeviation="4"
              floodColor={useDarkCanvas ? '#000000' : '#0f172a'}
              floodOpacity={useDarkCanvas ? 0.38 : 0.08}
            />
          </filter>
        </defs>

        <g transform={`translate(${originX}, ${originY}) scale(${viewport.scale})`}>
          <BoundaryLayer
            boundaries={layout.boundaries}
            selectedBoundary={selectedBoundary}
            onSelect={(parentId, id) => {
              if (suppressNextClickRef.current) return;
              selectBoundary(parentId, id);
            }}
            onDoubleClick={(parentId, id) => {
              const found = findTopicWithParent(sheet.rootTopic, parentId);
              const b = found?.topic.boundaries?.find((x) => x.id === id);
              setInlineLabelDraft(b?.title || t('defaults.boundary'));
              setEditingBoundary({ parentId, id });
            }}
            onContextMenu={(e, parentId, id) =>
              handleLayerContextMenu(e, () => {
                selectBoundary(parentId, id);
                setContextMenu({ kind: 'boundary', x: e.clientX, y: e.clientY, parentId, id });
              })
            }
          />
          <EdgeLayer edges={visibleEdges} />
          <SummaryLayer
            summaries={layout.summaries}
            selectedSummary={selectedSummary}
            onSelect={(parentId, id) => {
              if (suppressNextClickRef.current) return;
              selectSummary(parentId, id);
            }}
            onContextMenu={(e, parentId, id) =>
              handleLayerContextMenu(e, () => {
                selectSummary(parentId, id);
                setContextMenu({ kind: 'summary', x: e.clientX, y: e.clientY, parentId, id });
              })
            }
          />
          <g id="layer-nodes">
            {visibleNodes.map((node) => {
              if (
                filterEval.active &&
                filterCriteria.mode === 'isolate' &&
                !filterEval.visibleIds.has(node.id)
              ) {
                return null;
              }
              const isDimmedByFilter = Boolean(
                filterEval.active &&
                  filterCriteria.mode === 'spotlight' &&
                  !filterEval.matchedIds.has(node.id)
              );
              const isMatch = Boolean(
                searchLower &&
                  (node.topic.title.toLowerCase().includes(searchLower) ||
                    (node.topic.labels || []).some((l) => l.toLowerCase().includes(searchLower)) ||
                    (node.topic.notes?.plain || '').toLowerCase().includes(searchLower))
              );
              const isDropInsideTarget = Boolean(
                dragState?.active &&
                  dragState.resolution.targetId === node.id &&
                  dragState.resolution.mode === 'inside'
              );
              const isDraggingSource = Boolean(
                dragState?.active && dragState.sourceIds.includes(node.id)
              );
              return (
                <TopicNode
                  key={node.id}
                  node={node}
                  isSelected={selectedTopicIds.includes(node.id)}
                  isMarqueeHit={marqueeHitSet.has(node.id)}
                  isEditing={editingTopicId === node.id}
                  isSearchMatch={isMatch}
                  isDropTarget={isDropInsideTarget}
                  isDraggingSource={isDraggingSource}
                  isDimmed={isDimmedByFilter}
                  isDarkCanvas={useDarkCanvas}
                  sketchMode={Boolean(effectiveSheet.sketchMode)}
                  scale={viewport.scale}
                  customMarkerMap={customMarkerMap}
                  resources={workbook.resources}
                  onSelect={handleSelectNode}
                  onDoubleClick={(e, id) => {
                    e.stopPropagation();
                    setEditingTopic(id);
                  }}
                  onContextMenu={(e, id) =>
                    handleLayerContextMenu(e, () => {
                      const curSel = useWorkbookStore.getState().selectedTopicIds;
                      if (curSel.length > 1 && curSel.includes(id)) {
                        setContextMenu({
                          kind: 'multi-topic',
                          x: e.clientX,
                          y: e.clientY,
                          topicIds: curSel,
                          primaryTopicId: id
                        });
                      } else {
                        selectTopic(id);
                        setContextMenu({
                          kind: 'topic',
                          x: e.clientX,
                          y: e.clientY,
                          topicId: id
                        });
                      }
                    })
                  }
                  onMouseDownNode={handleMouseDownNode}
                  onMarkerClick={handleMarkerClick}
                  onFoldClick={(e, id) => {
                    e.stopPropagation();
                    toggleFold(id);
                  }}
                  onNoteClick={(e, id) => {
                    e.stopPropagation();
                    selectTopic(id);
                    setNotePopoverTopicId(id);
                  }}
                  onHrefClick={(e, href) => {
                    e.stopPropagation();
                    window.open(href, '_blank', 'noopener,noreferrer');
                  }}
                  onTopicLinkClick={(e, targetRef) => {
                    e.stopPropagation();
                    if (!navigateToTopicLink(targetRef)) {
                      showToast(t('toasts.topicLinkBroken'));
                    }
                  }}
                  onAttachmentClick={(e, id) => {
                    e.stopPropagation();
                    selectTopic(id);
                    setLinkPopoverTopicId(id);
                  }}
                  onCommentClick={(e, id) => {
                    e.stopPropagation();
                    selectTopic(id);
                    setCommentPopoverTopicId(id);
                  }}
                  onEquationClick={(e, id) => {
                    e.stopPropagation();
                    selectTopic(id);
                    openModal('equationModal');
                  }}
                  onTaskClick={(e, id) => {
                    e.stopPropagation();
                    selectTopic(id);
                    setInspectorTab('task');
                  }}
                  onFileDropOnNode={(e, id) => void handleFileDropOnNode(e, id)}
                  onResizeImage={handleResizeNodeImage}
                  onResizeMaxWidth={handleResizeNodeMaxWidth}
                />
              );
            })}
          </g>

          <RelationshipLayer
            relationships={layout.relationships}
            selectedId={selectedRelationshipId}
            scale={viewport.scale}
            onSelect={(id) => {
              if (suppressNextClickRef.current) return;
              selectRelationship(id);
            }}
            onUpdateControlPoint={(id, which, offset) =>
              updateRelationship(
                id,
                which === 'cp1' ? { controlPoint1: offset } : { controlPoint2: offset }
              )
            }
            onStartEditTitle={(id) => {
              const rel = sheet.relationships.find((r) => r.id === id);
              setInlineLabelDraft(rel?.title || t('defaults.relationship'));
              setEditingRelationshipId(id);
            }}
            onContextMenu={(e, id) =>
              handleLayerContextMenu(e, () => {
                selectRelationship(id);
                setContextMenu({ kind: 'relationship', x: e.clientX, y: e.clientY, id });
              })
            }
          />

          <CalloutLayer
            callouts={layout.callouts || []}
            onDoubleClick={(topicId) => {
              const found = findTopicWithParent(sheet.rootTopic, topicId);
              setInlineLabelDraft(found?.topic.callout?.title || t('defaults.callout'));
              setEditingCalloutTopicId(topicId);
            }}
            onDelete={(topicId) => {
              setCallout(topicId, null);
              showToast(t('toasts.calloutRemoved'));
            }}
          />

          {/* Remote Collaborator Selection Rings & Floating Peer Name Pills */}
          {collabStatus === 'connected' &&
            (() => {
              const remoteOnSheet = collabPeers.filter(
                (p) =>
                  p.clientId !== collabLocalClientId &&
                  (!p.activeSheetId || p.activeSheetId === sheet.id) &&
                  (p.editingTopicId || p.selectedTopicId)
              );
              if (remoteOnSheet.length === 0) return null;

              const peersByNode = new Map<string, typeof remoteOnSheet>();
              for (const peer of remoteOnSheet) {
                const targetId = peer.editingTopicId || peer.selectedTopicId;
                if (!targetId) continue;
                const list = peersByNode.get(targetId) || [];
                list.push(peer);
                peersByNode.set(targetId, list);
              }

              const invScale = Math.min(1.6, Math.max(0.65, 1 / Math.max(0.25, viewport.scale)));

              return (
                <g className="pointer-events-none">
                  {Array.from(peersByNode.entries()).map(([topicId, topicPeers]) => {
                    const node = layout.nodeMap[topicId];
                    if (!node) return null;
                    const primary = topicPeers[0];
                    const isAnyEditing = topicPeers.some((p) => p.editingTopicId === topicId);
                    const ringX = node.x - node.width / 2 - 4;
                    const ringY = node.y - node.height / 2 - 4;
                    const ringW = node.width + 8;
                    const ringH = node.height + 8;
                    const labelText =
                      topicPeers.length === 1
                        ? primary.displayName
                        : `${primary.displayName} +${topicPeers.length - 1}`;
                    const pillW = Math.max(46, Math.min(180, labelText.length * 7.2 + (isAnyEditing ? 24 : 16)));
                    const pillH = 20;

                    return (
                      <g key={`peer-sel-${topicId}`}>
                        <rect
                          x={ringX}
                          y={ringY}
                          width={ringW}
                          height={ringH}
                          rx={10}
                          fill="none"
                          stroke={primary.color}
                          strokeWidth={2 * invScale}
                          strokeDasharray={isAnyEditing ? `${5 * invScale} ${3 * invScale}` : undefined}
                          opacity={0.92}
                        />
                        <g transform={`translate(${ringX}, ${ringY - 4 * invScale}) scale(${invScale})`}>
                          <rect
                            x={0}
                            y={-pillH}
                            width={pillW}
                            height={pillH}
                            rx={10}
                            fill={primary.color}
                          />
                          {isAnyEditing && (
                            <circle cx={9} cy={-pillH / 2} r={3} fill="#ffffff" />
                          )}
                          <text
                            x={isAnyEditing ? 16 : 8}
                            y={-pillH / 2 + 3.5}
                            fill="#ffffff"
                            fontSize={10.5}
                            fontWeight={600}
                          >
                            {labelText.length > 22 ? `${labelText.slice(0, 21)}…` : labelText}
                          </text>
                        </g>
                      </g>
                    );
                  })}
                </g>
              );
            })()}

          {/* Drag Ghost & Drop Target Preview */}
          {dragState?.active &&
            (() => {
              const { resolution, curWorldX, curWorldY, sourceIds } = dragState;
              const { preview } = resolution;
              const badgeLabel =
                sourceIds.length > 1 ? `${preview.label} (${sourceIds.length})` : preview.label;
              const badgeW = Math.max(118, badgeLabel.length * 11 + 24);
              const badgeY = curWorldY - 26;

              if (preview.kind === 'inside') {
                const { parentAnchor, slotCenter, slotWidth, slotHeight } = preview;
                const isHoriz = preview.growthAxis === 'horizontal';
                let wirePath = '';
                if (isHoriz) {
                  const dirX = Math.sign(slotCenter.x - parentAnchor.x) || 1;
                  const endX = slotCenter.x - dirX * (slotWidth / 2);
                  const endY = slotCenter.y;
                  const midX = (parentAnchor.x + endX) / 2;
                  wirePath = `M ${parentAnchor.x} ${parentAnchor.y} C ${midX} ${parentAnchor.y}, ${midX} ${endY}, ${endX} ${endY}`;
                } else {
                  const dirY = Math.sign(slotCenter.y - parentAnchor.y) || 1;
                  const endX = slotCenter.x;
                  const endY = slotCenter.y - dirY * (slotHeight / 2);
                  const midY = (parentAnchor.y + endY) / 2;
                  wirePath = `M ${parentAnchor.x} ${parentAnchor.y} C ${parentAnchor.x} ${midY}, ${endX} ${midY}, ${endX} ${endY}`;
                }

                const accent = useDarkCanvas ? '#0a84ff' : '#007aff';
                const accentFill = useDarkCanvas ? 'rgba(10,132,255,0.16)' : 'rgba(0,122,255,0.12)';
                const accentBadge = useDarkCanvas ? 'rgba(10,132,255,0.94)' : 'rgba(0,122,255,0.94)';

                return (
                  <g className="pointer-events-none">
                    <path
                      d={wirePath}
                      fill="none"
                      stroke={accent}
                      strokeWidth={2}
                      strokeDasharray="5 3"
                    />
                    <circle cx={parentAnchor.x} cy={parentAnchor.y} r={3.5} fill={accent} />
                    <rect
                      x={slotCenter.x - slotWidth / 2}
                      y={slotCenter.y - slotHeight / 2}
                      width={slotWidth}
                      height={slotHeight}
                      rx={8}
                      fill={accentFill}
                      stroke={accent}
                      strokeWidth={1.8}
                      strokeDasharray="4 3"
                    />
                    <rect
                      x={curWorldX - badgeW / 2}
                      y={badgeY - 16}
                      width={badgeW}
                      height={32}
                      rx={8}
                      fill={accentBadge}
                      stroke="#ffffff"
                      strokeWidth={1.2}
                    />
                    <text
                      x={curWorldX}
                      y={badgeY + 4}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {badgeLabel}
                    </text>
                  </g>
                );
              }

              if (preview.kind === 'sibling') {
                const { parentAnchor, lineStart, lineEnd } = preview;
                const midX = (lineStart.x + lineEnd.x) / 2;
                const midY = (lineStart.y + lineEnd.y) / 2;
                const isHorizBar = Math.abs(lineStart.y - lineEnd.y) < 1;
                let wirePath = '';
                if (parentAnchor) {
                  if (isHorizBar) {
                    const cpx = (parentAnchor.x + midX) / 2;
                    wirePath = `M ${parentAnchor.x} ${parentAnchor.y} C ${cpx} ${parentAnchor.y}, ${cpx} ${midY}, ${midX} ${midY}`;
                  } else {
                    const cpy = (parentAnchor.y + midY) / 2;
                    wirePath = `M ${parentAnchor.x} ${parentAnchor.y} C ${parentAnchor.x} ${cpy}, ${midX} ${cpy}, ${midX} ${midY}`;
                  }
                }

                const accent = useDarkCanvas ? '#0a84ff' : '#007aff';
                const accentBadge = useDarkCanvas ? 'rgba(10,132,255,0.94)' : 'rgba(0,122,255,0.94)';

                return (
                  <g className="pointer-events-none">
                    {wirePath && (
                      <path
                        d={wirePath}
                        fill="none"
                        stroke={accent}
                        strokeWidth={1.8}
                        strokeDasharray="4 3"
                      />
                    )}
                    <line
                      x1={lineStart.x}
                      y1={lineStart.y}
                      x2={lineEnd.x}
                      y2={lineEnd.y}
                      stroke={accent}
                      strokeWidth={3}
                      strokeLinecap="round"
                    />
                    <circle cx={lineStart.x} cy={lineStart.y} r={4.5} fill={accent} />
                    <circle cx={lineEnd.x} cy={lineEnd.y} r={4.5} fill={accent} />
                    <rect
                      x={curWorldX - badgeW / 2}
                      y={badgeY - 16}
                      width={badgeW}
                      height={32}
                      rx={8}
                      fill={accentBadge}
                      stroke="#ffffff"
                      strokeWidth={1.2}
                    />
                    <text
                      x={curWorldX}
                      y={badgeY + 4}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={11}
                      fontWeight={600}
                    >
                      {badgeLabel}
                    </text>
                  </g>
                );
              }

              const isCancel = preview.kind === 'cancel';
              return (
                <g className="pointer-events-none">
                  <rect
                    x={curWorldX - badgeW / 2}
                    y={badgeY - 17}
                    width={badgeW}
                    height={34}
                    rx={8}
                    fill={
                      isCancel
                        ? useDarkCanvas
                          ? 'rgba(148,163,184,0.22)'
                          : 'rgba(100,116,139,0.16)'
                        : useDarkCanvas
                          ? 'rgba(10,132,255,0.18)'
                          : 'rgba(0,122,255,0.12)'
                    }
                    stroke={
                      isCancel
                        ? useDarkCanvas
                          ? '#94a3b8'
                          : '#64748b'
                        : useDarkCanvas
                          ? '#0a84ff'
                          : '#007aff'
                    }
                    strokeWidth={1.6}
                    strokeDasharray="5 3"
                  />
                  <text
                    x={curWorldX}
                    y={badgeY + 4}
                    textAnchor="middle"
                    fill={
                      isCancel
                        ? useDarkCanvas
                          ? '#e2e8f0'
                          : '#475569'
                        : useDarkCanvas
                          ? '#64b5ff'
                          : '#007aff'
                    }
                    fontSize={11}
                    fontWeight={600}
                  >
                    {badgeLabel}
                  </text>
                </g>
              );
            })()}

          {/* Marquee Multi-Selection Box */}
          {marquee &&
            (() => {
              const norm = normalizeMarqueeRect(marquee);
              const invScale = 1 / Math.max(0.25, viewport.scale);
              const countText = String(marqueeHitIds.length);
              const pillW = Math.max(28, countText.length * 8 + 16);
              return (
                <g className="pointer-events-none">
                  <rect
                    x={norm.minX}
                    y={norm.minY}
                    width={norm.width}
                    height={norm.height}
                    rx={4 * invScale}
                    fill={useDarkCanvas ? 'rgba(10,132,255,0.14)' : 'rgba(0,122,255,0.09)'}
                    stroke={useDarkCanvas ? '#0a84ff' : '#007aff'}
                    strokeWidth={1.4 * invScale}
                    strokeDasharray={`${5 * invScale} ${3 * invScale}`}
                  />
                  {marqueeHitIds.length > 0 && (
                    <g transform={`translate(${norm.maxX}, ${norm.maxY}) scale(${invScale})`}>
                      <rect
                        x={8}
                        y={8}
                        width={pillW}
                        height={22}
                        rx={11}
                        fill={useDarkCanvas ? '#0a84ff' : '#007aff'}
                      />
                      <text
                        x={8 + pillW / 2}
                        y={22.5}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize={11}
                        fontWeight={600}
                      >
                        {countText}
                      </text>
                    </g>
                  )}
                </g>
              );
            })()}
        </g>
      </svg>

      {editingNode && (
        <InlineEditor
          node={editingNode}
          originX={originX}
          originY={originY}
          scale={viewport.scale}
          onCommit={(title) => {
            updateTopicTitle(editingNode.id, title);
            setEditingTopic(null);
          }}
          onCancel={() => setEditingTopic(null)}
        />
      )}

      {/* Inline Editor for Relationship Pill (No window.prompt!) */}
      {editingRel && (
        <input
          autoFocus
          value={inlineLabelDraft}
          onChange={(e) => setInlineLabelDraft(e.target.value)}
          onBlur={() => {
            updateRelationship(editingRel.id, { title: inlineLabelDraft.trim() || undefined });
            setEditingRelationshipId(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              updateRelationship(editingRel.id, { title: inlineLabelDraft.trim() || undefined });
              setEditingRelationshipId(null);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingRelationshipId(null);
            }
          }}
          className="absolute z-40 rounded-ctl px-3 py-1 text-[13px] font-semibold text-center outline-none shadow-lg"
          style={{
            left: `${originX + editingRel.labelPos.x * viewport.scale - 72}px`,
            top: `${originY + editingRel.labelPos.y * viewport.scale - 16}px`,
            width: '144px',
            height: '32px',
            background: 'var(--wb-surface)',
            color: 'var(--wb-text)',
            border: '1.5px solid var(--wb-accent)'
          }}
        />
      )}

      {/* Inline Editor for Boundary Title Pill (No window.prompt!) */}
      {editingBnd && editingBoundary && (
        <input
          autoFocus
          value={inlineLabelDraft}
          onChange={(e) => setInlineLabelDraft(e.target.value)}
          onBlur={() => {
            updateBoundary(editingBoundary.parentId, editingBoundary.id, {
              title: inlineLabelDraft.trim() || undefined
            });
            setEditingBoundary(null);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              updateBoundary(editingBoundary.parentId, editingBoundary.id, {
                title: inlineLabelDraft.trim() || undefined
              });
              setEditingBoundary(null);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditingBoundary(null);
            }
          }}
          className="absolute z-40 rounded-ctl px-3 py-1 text-[13px] font-semibold text-center outline-none shadow-lg"
          style={{
            left: `${originX + (editingBnd.x + 12) * viewport.scale}px`,
            top: `${originY + editingBnd.y * viewport.scale - 16}px`,
            width: '144px',
            height: '32px',
            background: 'var(--wb-surface)',
            color: 'var(--wb-text)',
            border: '1.5px solid var(--wb-accent)'
          }}
        />
      )}

      {/* Inline Editor for Callout Speech Bubble */}
      {editingCalloutTopicId &&
        (() => {
          const cal = (layout.callouts || []).find((c) => c.topicId === editingCalloutTopicId);
          if (!cal) return null;
          return (
            <input
              autoFocus
              value={inlineLabelDraft}
              onChange={(e) => setInlineLabelDraft(e.target.value)}
              onBlur={() => {
                setCallout(editingCalloutTopicId, { title: inlineLabelDraft.trim() });
                setEditingCalloutTopicId(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  setCallout(editingCalloutTopicId, { title: inlineLabelDraft.trim() });
                  setEditingCalloutTopicId(null);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setEditingCalloutTopicId(null);
                }
              }}
              className="absolute z-40 rounded-ctl px-3 py-1 text-[12.5px] font-semibold text-center outline-none shadow-lg"
              style={{
                left: `${originX + cal.x * viewport.scale - 84}px`,
                top: `${originY + cal.y * viewport.scale - 16}px`,
                width: '168px',
                height: '32px',
                background: 'var(--wb-surface)',
                color: 'var(--wb-text)',
                border: '1.5px solid var(--wb-accent)'
              }}
            />
          );
        })()}

      {/* Drill-Down Breadcrumb Pill */}
      {isDrilled && (
        <div
          id="drill-breadcrumb"
          className="absolute left-1/2 -translate-x-1/2 z-30 wb-glass-strong rounded-full px-3 py-1.5 flex items-center gap-1 text-[12px] max-w-[85vw] overflow-x-auto mf-island-in"
          style={{ top: zenMode ? '64px' : '126px' }}
        >
          <Focus size={13} className="shrink-0 mr-0.5" style={{ color: 'var(--wb-accent)' }} />
          {breadcrumb.map((item, idx) => {
            const isLast = idx === breadcrumb.length - 1;
            return (
              <React.Fragment key={item.id}>
                {idx > 0 && (
                  <ChevronRight size={12} className="shrink-0 opacity-45" />
                )}
                <button
                  type="button"
                  disabled={isLast}
                  onClick={() =>
                    setDrillRootTopicId(idx === 0 ? null : item.id)
                  }
                  className={`px-1.5 py-0.5 rounded-chip truncate max-w-[140px] transition-colors ${
                    isLast ? 'font-semibold cursor-default' : 'wb-btn cursor-pointer'
                  }`}
                  style={{
                    color: isLast ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                  title={item.title}
                >
                  {item.title}
                </button>
              </React.Fragment>
            );
          })}
          <div className="w-px h-3.5 mx-1 shrink-0" style={{ background: 'var(--wb-border)' }} />
          <button
            type="button"
            onClick={() => setDrillRootTopicId(null)}
            className="wb-btn h-6 px-2 rounded-full text-[11.5px] font-medium flex items-center gap-1 shrink-0"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('drill.exitTooltip')}
          >
            <X size={12} />
            <span>{t('drill.exit')}</span>
          </button>
        </div>
      )}

      <ContextMenu layout={layout} onFitCanvas={fitCanvas} />

      <MiniMap
        layout={layout}
        containerSize={containerSize}
        selectedIds={selectedTopicIds}
        onFit={fitCanvas}
        onZoomIn={() =>
          zoomAtPoint(containerSize.width / 2, containerSize.height / 2, 1.18)
        }
        onZoomOut={() =>
          zoomAtPoint(containerSize.width / 2, containerSize.height / 2, 1 / 1.18)
        }
      />
    </div>
  );
};
