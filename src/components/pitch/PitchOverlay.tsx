import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Maximize2,
  Minimize2,
  Network,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { computeSheetLayout } from '../../core/layout/engine';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { getMarkerRenderInfo } from '../../core/markers/markerSvg';
import type { CustomMarkerDef } from '../../core/model/types';
import { buildPitchSlides } from '../../core/pitch/slideBuilder';
import { isColorDark, resolveSheetTheme } from '../../core/themes/styleResolver';
import { useMarkerStore } from '../../store/useMarkerStore';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { BoundaryLayer } from '../canvas/BoundaryLayer';
import { EdgeLayer } from '../canvas/EdgeLayer';
import { RelationshipLayer } from '../canvas/RelationshipLayer';
import { SummaryLayer } from '../canvas/SummaryLayer';

export const PitchOverlay: React.FC = () => {
  const { t } = useI18n();
  const pitchModeOpen = useUIStore((s) => s.pitchModeOpen);
  const pitchSlideIndex = useUIStore((s) => s.pitchSlideIndex);
  const pitchDisplayMode = useUIStore((s) => s.pitchDisplayMode);
  const pitchShowNotes = useUIStore((s) => s.pitchShowNotes);
  const closePitchMode = useUIStore((s) => s.closePitchMode);
  const setPitchSlideIndex = useUIStore((s) => s.setPitchSlideIndex);
  const setPitchDisplayMode = useUIStore((s) => s.setPitchDisplayMode);
  const setPitchShowNotes = useUIStore((s) => s.setPitchShowNotes);
  const workbench = useUIStore((s) => s.workbench);
  const canvasDarkSync = useUIStore((s) => s.canvasDarkSync);

  const workbook = useWorkbookStore((s) => s.workbook);
  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);
  const nodeBadges = usePluginStore((s) => s.nodeBadges);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ width: 1280, height: 760 });
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const adaptDarkCanvas = workbench === 'dark' && canvasDarkSync && !sheet.backgroundColor;
  const theme = useMemo(
    () => resolveSheetTheme(sheet, { adaptDark: adaptDarkCanvas }),
    [sheet, adaptDarkCanvas]
  );
  const darkSurface = isColorDark(theme.backgroundColor);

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

  const slides = useMemo(
    () => (pitchModeOpen ? buildPitchSlides(sheet) : []),
    [pitchModeOpen, sheet]
  );

  const badgeProviders = useMemo(() => nodeBadges.map((b) => b.provider), [nodeBadges]);

  const canvasLayout = useMemo(() => {
    if (!pitchModeOpen || pitchDisplayMode !== 'canvas') return null;
    return computeSheetLayout(sheet, { customMarkers, badgeProviders, adaptDarkCanvas });
  }, [pitchModeOpen, pitchDisplayMode, sheet, customMarkers, badgeProviders, adaptDarkCanvas]);

  const safeIndex = slides.length > 0 ? Math.min(pitchSlideIndex, slides.length - 1) : 0;
  const currentSlide = slides[safeIndex];

  const goPrev = useCallback(() => {
    setPitchSlideIndex(Math.max(0, safeIndex - 1));
  }, [safeIndex, setPitchSlideIndex]);

  const goNext = useCallback(() => {
    setPitchSlideIndex(Math.min(Math.max(0, slides.length - 1), safeIndex + 1));
  }, [safeIndex, slides.length, setPitchSlideIndex]);

  const toggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
    } else if (containerRef.current?.requestFullscreen) {
      void containerRef.current.requestFullscreen();
    }
  }, []);

  useEffect(() => {
    if (!pitchModeOpen) return;
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      if (document.fullscreenElement) {
        void document.exitFullscreen?.();
      }
    };
  }, [pitchModeOpen]);

  useEffect(() => {
    if (!pitchModeOpen) return;
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      for (const ent of entries) {
        setStageSize({ width: ent.contentRect.width, height: ent.contentRect.height });
      }
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [pitchModeOpen]);

  useEffect(() => {
    if (!pitchModeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closePitchMode();
        return;
      }
      if (
        e.key === 'ArrowRight' ||
        e.key === 'ArrowDown' ||
        e.key === ' ' ||
        e.key === 'PageDown'
      ) {
        e.preventDefault();
        goNext();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
        return;
      }
      if (e.key === 'Home') {
        e.preventDefault();
        setPitchSlideIndex(0);
        return;
      }
      if (e.key === 'End') {
        e.preventDefault();
        setPitchSlideIndex(Math.max(0, slides.length - 1));
        return;
      }
      if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        setPitchDisplayMode(pitchDisplayMode === 'slide' ? 'canvas' : 'slide');
        return;
      }
      if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setPitchShowNotes(!pitchShowNotes);
        return;
      }
      if (e.key.toLowerCase() === 'f') {
        e.preventDefault();
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    pitchModeOpen,
    closePitchMode,
    goNext,
    goPrev,
    setPitchSlideIndex,
    slides.length,
    pitchDisplayMode,
    setPitchDisplayMode,
    pitchShowNotes,
    setPitchShowNotes,
    toggleFullscreen
  ]);

  // Compute smooth camera transform for Canvas Spotlight Mode
  const canvasCamera = useMemo(() => {
    if (!canvasLayout || !currentSlide) {
      return { scale: 1, tx: stageSize.width / 2, ty: stageSize.height / 2 };
    }
    const focusSet = new Set(currentSlide.focusTopicIds);
    const focusNodes = canvasLayout.nodes.filter((n) => focusSet.has(n.id));
    const targetNodes = focusNodes.length > 0 ? focusNodes : canvasLayout.nodes;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of targetNodes) {
      minX = Math.min(minX, n.x - n.width / 2);
      minY = Math.min(minY, n.y - n.height / 2);
      maxX = Math.max(maxX, n.x + n.width / 2);
      maxY = Math.max(maxY, n.y + n.height / 2);
    }
    if (!Number.isFinite(minX)) {
      return { scale: 1, tx: stageSize.width / 2, ty: stageSize.height / 2 };
    }
    const bw = Math.max(180, maxX - minX + 120);
    const bh = Math.max(120, maxY - minY + 120);
    const availW = Math.max(320, stageSize.width - 140);
    const availH = Math.max(240, stageSize.height - 200);
    const scale = Math.max(0.32, Math.min(1.6, Math.min(availW / bw, availH / bh)));
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
      scale,
      tx: stageSize.width / 2 - cx * scale,
      ty: stageSize.height / 2 - cy * scale - 16
    };
  }, [canvasLayout, currentSlide, stageSize.width, stageSize.height]);

  if (!pitchModeOpen || !currentSlide) return null;

  const fgPrimary = darkSurface ? '#f8fafc' : '#0f172a';
  const fgSecondary = darkSurface ? 'rgba(248,250,252,0.72)' : 'rgba(15,23,42,0.68)';
  const cardBg = darkSurface ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.82)';
  const cardBorder = darkSurface ? 'rgba(255,255,255,0.12)' : 'rgba(15,23,42,0.10)';
  const focusSet = new Set(currentSlide.focusTopicIds);
  const progressPct = slides.length > 1 ? ((safeIndex + 1) / slides.length) * 100 : 100;
  const coverImg = currentSlide.imageResourceId
    ? workbook.resources[currentSlide.imageResourceId]
    : undefined;

  return (
    <div
      ref={containerRef}
      id="pitch-mode-overlay"
      className="fixed inset-0 z-[70] flex flex-col overflow-hidden select-none"
      style={{
        background: theme.backgroundColor,
        color: fgPrimary
      }}
    >
      {/* Top Progress Hairline */}
      <div
        className="absolute top-0 left-0 right-0 h-[3px] z-30"
        style={{ background: darkSurface ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)' }}
      >
        <div
          className="h-full transition-[width] duration-300 ease-out"
          style={{ width: `${progressPct}%`, background: currentSlide.accentColor }}
        />
      </div>

      {/* Top-right subtle exit button */}
      <div className="absolute top-4 right-5 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={closePitchMode}
          className="wb-glass-strong h-9 px-3.5 rounded-full text-[12.5px] font-medium flex items-center gap-1.5 cursor-pointer"
          style={{ color: 'var(--wb-text)' }}
          title={`${t('pitch.exit')} (Esc)`}
        >
          <X size={14} />
          <span>{t('pitch.exit')}</span>
        </button>
      </div>

      {/* Main Stage */}
      {pitchDisplayMode === 'slide' ? (
        <div
          key={currentSlide.id}
          className="flex-1 overflow-y-auto flex flex-col justify-center px-8 sm:px-16 lg:px-24 py-16 mf-view-enter"
        >
          <div className="max-w-5xl w-full mx-auto">
            {currentSlide.kind === 'cover' ? (
              <div className="text-center space-y-6 py-8">
                <div
                  className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full text-[12px] font-semibold tracking-wide"
                  style={{
                    background: `${currentSlide.accentColor}22`,
                    color: currentSlide.accentColor
                  }}
                >
                  <span>{t('pitch.coverBadge')}</span>
                </div>
                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight leading-tight">
                  {currentSlide.title}
                </h1>
                {currentSlide.subtitle && (
                  <p className="text-lg sm:text-xl font-medium" style={{ color: fgSecondary }}>
                    {currentSlide.subtitle}
                  </p>
                )}
                {coverImg && (
                  <div className="pt-4 flex justify-center">
                    <img
                      src={coverImg.dataUrl}
                      alt={currentSlide.title}
                      className="max-h-[36vh] rounded-2xl shadow-xl object-contain"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-7">
                {/* Breadcrumb & Slide Header */}
                <div className="space-y-2">
                  {currentSlide.breadcrumb.length > 0 && (
                    <div
                      className="text-[13px] font-medium flex items-center flex-wrap gap-1.5"
                      style={{ color: fgSecondary }}
                    >
                      {currentSlide.breadcrumb.map((seg, i) => (
                        <React.Fragment key={`${seg}-${i}`}>
                          {i > 0 && <span className="opacity-45">›</span>}
                          <span>{seg}</span>
                        </React.Fragment>
                      ))}
                      {currentSlide.kind === 'overview' && (
                        <>
                          <span className="opacity-45">›</span>
                          <span style={{ color: currentSlide.accentColor }}>
                            {t('pitch.overviewBadge')}
                          </span>
                        </>
                      )}
                    </div>
                  )}

                  <div className="flex items-center gap-3.5">
                    <span
                      className="w-1.5 h-9 rounded-full shrink-0"
                      style={{ background: currentSlide.accentColor }}
                    />
                    <h2 className="text-3xl sm:text-4xl font-bold tracking-tight">
                      {currentSlide.kind === 'overview'
                        ? t('pitch.overviewHeading', { title: currentSlide.title })
                        : currentSlide.title}
                    </h2>
                  </div>
                </div>

                {coverImg && (
                  <div className="flex justify-start">
                    <img
                      src={coverImg.dataUrl}
                      alt={currentSlide.title}
                      className="max-h-[26vh] rounded-xl shadow-md object-contain"
                    />
                  </div>
                )}

                {/* Structured Items Grid */}
                {currentSlide.items.length > 0 ? (
                  <div
                    className={`grid gap-4 ${
                      currentSlide.items.length === 1
                        ? 'grid-cols-1'
                        : currentSlide.items.length === 2
                          ? 'grid-cols-1 md:grid-cols-2'
                          : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'
                    }`}
                  >
                    {currentSlide.items.map((item, idx) => (
                      <div
                        key={item.id}
                        className="rounded-2xl p-5 border backdrop-blur-md space-y-2.5 transition-transform duration-200"
                        style={{
                          background: cardBg,
                          borderColor: cardBorder
                        }}
                      >
                        <div className="flex items-start gap-2.5">
                          <span
                            className="w-6 h-6 rounded-full text-[12px] font-bold flex items-center justify-center shrink-0 mt-0.5 text-white"
                            style={{ background: currentSlide.accentColor }}
                          >
                            {idx + 1}
                          </span>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="text-[17px] font-semibold leading-snug flex items-center flex-wrap gap-1.5">
                              {(item.markers || []).map((mId) => {
                                const info = getMarkerRenderInfo(mId, customMarkerMap, 18);
                                if (!info) return null;
                                return (
                                  <span
                                    key={mId}
                                    className="inline-flex align-middle"
                                    dangerouslySetInnerHTML={{ __html: info.svg }}
                                  />
                                );
                              })}
                              <span>{item.title}</span>
                            </div>

                            {item.labels && item.labels.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.labels.map((lb, lIdx) => (
                                  <span
                                    key={lIdx}
                                    className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                                    style={{
                                      background: `${currentSlide.accentColor}20`,
                                      color: currentSlide.accentColor
                                    }}
                                  >
                                    {lb}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        {item.subItems.length > 0 && (
                          <ul
                            className="pl-8 space-y-1.5 text-[14px] leading-relaxed"
                            style={{ color: fgSecondary }}
                          >
                            {item.subItems.map((sub) => (
                              <li key={sub.id} className="flex items-start gap-2">
                                <span
                                  className="w-1.5 h-1.5 rounded-full mt-2 shrink-0"
                                  style={{ background: currentSlide.accentColor }}
                                />
                                <span>{sub.title}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {item.note && (
                          <p
                            className="pl-8 text-[12.5px] leading-relaxed line-clamp-3 opacity-80"
                            style={{ color: fgSecondary }}
                          >
                            {item.note}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div
                    className="rounded-2xl p-6 border text-[16px] leading-relaxed"
                    style={{
                      background: cardBg,
                      borderColor: cardBorder,
                      color: fgSecondary
                    }}
                  >
                    {currentSlide.note || t('pitch.leafPlaceholder')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Canvas Spotlight Mode */
        <div className="flex-1 relative overflow-hidden">
          {canvasLayout && (
            <svg width={stageSize.width} height={stageSize.height} className="block w-full h-full">
              <defs>
                <filter id="mf-pitch-shadow" x="-16%" y="-16%" width="132%" height="142%">
                  <feDropShadow
                    dx="0"
                    dy="3"
                    stdDeviation="5"
                    floodColor={darkSurface ? '#000000' : '#0f172a'}
                    floodOpacity={darkSurface ? '0.45' : '0.12'}
                  />
                </filter>
              </defs>
              <g
                style={{
                  transform: `translate(${canvasCamera.tx}px, ${canvasCamera.ty}px) scale(${canvasCamera.scale})`,
                  transition: 'transform 480ms cubic-bezier(0.22, 1, 0.36, 1)'
                }}
              >
                <g opacity={0.45}>
                  <BoundaryLayer
                    boundaries={canvasLayout.boundaries}
                    selectedBoundary={null}
                    onSelect={() => {}}
                    onDoubleClick={() => {}}
                    onContextMenu={() => {}}
                  />
                </g>
                <g opacity={0.7}>
                  <EdgeLayer edges={canvasLayout.edges} />
                </g>
                <g opacity={0.6}>
                  <SummaryLayer
                    summaries={canvasLayout.summaries}
                    selectedSummary={null}
                    onSelect={() => {}}
                    onContextMenu={() => {}}
                  />
                  <RelationshipLayer
                    relationships={canvasLayout.relationships}
                    selectedId={null}
                    scale={canvasCamera.scale}
                    onSelect={() => {}}
                    onUpdateControlPoint={() => {}}
                    onStartEditTitle={() => {}}
                  />
                </g>
                {canvasLayout.nodes.map((node) => {
                  const isFocused = focusSet.has(node.id);
                  const left = node.x - node.width / 2;
                  const top = node.y - node.height / 2;
                  const st = node.style;
                  const rx =
                    st.shape === 'capsule' ? node.height / 2 : st.shape === 'rect' ? 2 : 11;
                  const textBaseY = top + node.textOffsetY + st.fontSize * 0.98;
                  const textX = left + node.textOffsetX;

                  return (
                    <g
                      key={node.id}
                      style={{
                        opacity: isFocused ? 1 : 0.16,
                        transition: 'opacity 360ms ease'
                      }}
                    >
                      <rect
                        x={left}
                        y={top}
                        width={node.width}
                        height={node.height}
                        rx={rx}
                        fill={st.shape === 'underline' || st.shape === 'none' ? 'transparent' : st.fill}
                        stroke={st.shape === 'none' ? 'transparent' : st.stroke}
                        strokeWidth={isFocused && node.id === currentSlide.topicId ? Math.max(2.5, st.strokeWidth) : st.strokeWidth}
                        filter={isFocused ? 'url(#mf-pitch-shadow)' : undefined}
                      />
                      <text
                        x={textX}
                        y={textBaseY}
                        fill={st.textColor}
                        fontSize={st.fontSize}
                        fontWeight={st.fontWeight}
                        fontStyle={st.fontStyle}
                        fontFamily={st.fontFamily}
                      >
                        {node.lines.map((ln, idx) => (
                          <tspan key={idx} x={textX} dy={idx === 0 ? 0 : st.fontSize * 1.32}>
                            {ln}
                          </tspan>
                        ))}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>
      )}

      {/* Presenter Speaker Notes Strip */}
      {pitchShowNotes && currentSlide.note && (
        <div className="px-6 pb-20 flex justify-center pointer-events-none z-20">
          <div
            className="pointer-events-auto wb-glass-strong rounded-panel px-4 py-2.5 max-w-3xl w-full text-[13px] leading-relaxed flex items-start gap-2.5"
            style={{ color: 'var(--wb-text)' }}
          >
            <FileText size={15} className="shrink-0 mt-0.5" style={{ color: 'var(--wb-accent)' }} />
            <div className="min-w-0 max-h-24 overflow-y-auto whitespace-pre-wrap">
              {currentSlide.note}
            </div>
          </div>
        </div>
      )}

      {/* Bottom Floating Control Bar */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-30 wb-glass-strong rounded-full px-3 py-1.5 flex items-center gap-1.5 text-[12.5px]">
        <button
          type="button"
          onClick={goPrev}
          disabled={safeIndex <= 0}
          className="wb-btn w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30"
          title={`${t('pitch.prev')} (←)`}
        >
          <ChevronLeft size={16} />
        </button>

        <span
          className="wb-num px-2 font-mono text-[12px] font-semibold min-w-[54px] text-center"
          style={{ color: 'var(--wb-text)' }}
        >
          {safeIndex + 1} / {slides.length}
        </span>

        <button
          type="button"
          onClick={goNext}
          disabled={safeIndex >= slides.length - 1}
          className="wb-btn w-8 h-8 rounded-full flex items-center justify-center disabled:opacity-30"
          title={`${t('pitch.next')} (→ / Space)`}
        >
          <ChevronRight size={16} />
        </button>

        <div className="w-px h-4 mx-1" style={{ background: 'var(--wb-border)' }} />

        <button
          type="button"
          onClick={() =>
            setPitchDisplayMode(pitchDisplayMode === 'slide' ? 'canvas' : 'slide')
          }
          className="wb-btn h-8 px-2.5 rounded-full flex items-center gap-1.5 font-medium"
          style={{
            color: 'var(--wb-accent)',
            background: 'var(--wb-accent-soft)'
          }}
          title={`${t('pitch.switchMode')} (S)`}
        >
          {pitchDisplayMode === 'slide' ? <Network size={14} /> : <Layers size={14} />}
          <span>
            {pitchDisplayMode === 'slide' ? t('pitch.modeCanvas') : t('pitch.modeSlide')}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setPitchShowNotes(!pitchShowNotes)}
          className="wb-btn w-8 h-8 rounded-full flex items-center justify-center"
          style={{
            color: pitchShowNotes ? 'var(--wb-accent)' : 'var(--wb-text-secondary)',
            background: pitchShowNotes ? 'var(--wb-accent-soft)' : undefined
          }}
          title={`${t('pitch.toggleNotes')} (N)`}
        >
          <FileText size={14} />
        </button>

        <button
          type="button"
          onClick={toggleFullscreen}
          className="wb-btn w-8 h-8 rounded-full flex items-center justify-center"
          style={{ color: 'var(--wb-text-secondary)' }}
          title={`${t('pitch.fullscreen')} (F)`}
        >
          {isNativeFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>
    </div>
  );
};
