import React, { useState } from 'react';
import { getLocalizedMarkerName, useI18n } from '../../core/i18n';
import {
  clampNodeMaxWidth,
  MIN_NODE_MAX_WIDTH
} from '../../core/layout/measure';
import {
  sketchDiamondStrokePath,
  sketchEllipseStrokePath,
  sketchRectStrokePath,
  sketchUnderlinePath
} from '../../core/layout/sketchPath';
import { getMarkerRenderInfo } from '../../core/markers/markerSvg';
import { renderLatexToMathML } from '../../core/math/latexRenderer';
import type { CustomMarkerDef, LayoutNode, ResourceEntry } from '../../core/model/types';

interface Props {
  node: LayoutNode;
  isSelected: boolean;
  isMarqueeHit?: boolean;
  isEditing?: boolean;
  isSearchMatch: boolean;
  isDropTarget: boolean;
  isDraggingSource?: boolean;
  isDimmed?: boolean;
  isDarkCanvas?: boolean;
  sketchMode?: boolean;
  scale?: number;
  customMarkerMap: Map<string, CustomMarkerDef>;
  resources: Record<string, ResourceEntry>;
  onSelect: (e: React.MouseEvent, id: string) => void;
  onDoubleClick: (e: React.MouseEvent, id: string) => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
  onMouseDownNode: (e: React.MouseEvent, node: LayoutNode) => void;
  onMarkerClick: (e: React.MouseEvent, topicId: string, markerId: string) => void;
  onFoldClick: (e: React.MouseEvent, topicId: string) => void;
  onNoteClick: (e: React.MouseEvent, topicId: string) => void;
  onHrefClick: (e: React.MouseEvent, href: string) => void;
  onTopicLinkClick?: (e: React.MouseEvent, targetRef: string) => void;
  onAttachmentClick?: (e: React.MouseEvent, topicId: string) => void;
  onCommentClick?: (e: React.MouseEvent, topicId: string) => void;
  onEquationClick?: (e: React.MouseEvent, topicId: string) => void;
  onTaskClick?: (e: React.MouseEvent, topicId: string) => void;
  onFileDropOnNode: (e: React.DragEvent, topicId: string) => void;
  onResizeImage?: (topicId: string, width: number, height: number) => void;
  onResizeMaxWidth?: (topicId: string, maxWidth: number | undefined) => void;
}

export const TopicNode: React.FC<Props> = React.memo(
  ({
    node,
    isSelected,
    isMarqueeHit = false,
    isEditing,
    isSearchMatch,
    isDropTarget,
    isDraggingSource,
    isDimmed = false,
    isDarkCanvas = false,
    sketchMode = false,
    scale = 1,
    customMarkerMap,
    resources,
    onSelect,
    onDoubleClick,
    onContextMenu,
    onMouseDownNode,
    onMarkerClick,
    onFoldClick,
    onNoteClick,
    onHrefClick,
    onTopicLinkClick,
    onAttachmentClick,
    onCommentClick,
    onEquationClick,
    onTaskClick,
    onFileDropOnNode,
    onResizeImage,
    onResizeMaxWidth
  }) => {
    const { locale, t } = useI18n();
    const [imgDragSize, setImgDragSize] = useState<{ w: number; h: number } | null>(null);
    const [widthDragPx, setWidthDragPx] = useState<number | null>(null);

    const left = node.x - node.width / 2;
    const top = node.y - node.height / 2;
    const st = node.style;
    const rx = st.shape === 'capsule' ? node.height / 2 : st.shape === 'rect' ? 2 : 11;

    const renderShape = () => {
      if (st.shape === 'underline') {
        return (
          <>
            <rect x={left} y={top} width={node.width} height={node.height} rx={6} fill="transparent" />
            {sketchMode ? (
              <path
                d={sketchUnderlinePath(left + 4, top + node.height - 1, left + node.width - 4, top + node.height - 1, node.id)}
                fill="none"
                stroke={st.stroke}
                strokeWidth={Math.max(1.6, st.strokeWidth)}
                strokeLinecap="round"
              />
            ) : (
              <line
                x1={left + 4}
                y1={top + node.height - 1}
                x2={left + node.width - 4}
                y2={top + node.height - 1}
                stroke={st.stroke}
                strokeWidth={Math.max(1.8, st.strokeWidth)}
              />
            )}
          </>
        );
      }
      if (st.shape === 'ellipse') {
        return (
          <>
            <ellipse
              cx={node.x}
              cy={node.y}
              rx={node.width / 2}
              ry={node.height / 2}
              fill={st.fill}
              stroke={sketchMode ? 'none' : st.stroke}
              strokeWidth={st.strokeWidth}
              filter={node.depth <= 1 ? 'url(#mf-node-shadow)' : undefined}
            />
            {sketchMode && (
              <path
                d={sketchEllipseStrokePath(node.x, node.y, node.width / 2, node.height / 2, node.id)}
                fill="none"
                stroke={st.stroke}
                strokeWidth={Math.max(1.3, st.strokeWidth)}
                strokeLinecap="round"
              />
            )}
          </>
        );
      }
      if (st.shape === 'diamond') {
        const pts = `${node.x},${top} ${left + node.width},${node.y} ${node.x},${top + node.height} ${left},${node.y}`;
        return (
          <>
            <polygon
              points={pts}
              fill={st.fill}
              stroke={sketchMode ? 'none' : st.stroke}
              strokeWidth={st.strokeWidth}
              filter={node.depth <= 1 ? 'url(#mf-node-shadow)' : undefined}
            />
            {sketchMode && (
              <path
                d={sketchDiamondStrokePath(left, top, node.width, node.height, node.id)}
                fill="none"
                stroke={st.stroke}
                strokeWidth={Math.max(1.3, st.strokeWidth)}
                strokeLinecap="round"
              />
            )}
          </>
        );
      }
      if (st.shape === 'none') {
        return <rect x={left} y={top} width={node.width} height={node.height} rx={8} fill="transparent" />;
      }
      return (
        <>
          <rect
            x={left}
            y={top}
            width={node.width}
            height={node.height}
            rx={rx}
            fill={st.fill}
            stroke={sketchMode ? 'none' : st.stroke}
            strokeWidth={st.strokeWidth}
            strokeDasharray={st.strokeDasharray}
            filter={node.depth <= 1 ? 'url(#mf-node-shadow)' : undefined}
          />
          {sketchMode && (
            <path
              d={sketchRectStrokePath(left, top, node.width, node.height, rx, node.id)}
              fill="none"
              stroke={st.stroke}
              strokeWidth={Math.max(1.3, st.strokeWidth)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </>
      );
    };

    const markerIds = node.topic.markers || [];
    let markerCurX = left + node.textOffsetX - node.markersWidth;
    const contentCenterY = top + node.textOffsetY + node.textHeight / 2;

    const childCount = node.topic.children?.attached?.length || 0;
    const showFoldBadge =
      childCount > 0 &&
      node.depth > 0 &&
      node.effectiveStructure !== 'fishbone-left' &&
      node.effectiveStructure !== 'fishbone-right' &&
      node.effectiveStructure !== 'timeline-horizontal';

    const foldX =
      node.effectiveStructure === 'org-down' || node.effectiveStructure === 'org-up'
        ? node.x
        : node.x + (node.side >= 0 ? 1 : -1) * (node.width / 2 + 9);
    const foldY =
      node.effectiveStructure === 'org-down'
        ? node.y + node.height / 2 + 9
        : node.effectiveStructure === 'org-up'
          ? node.y - node.height / 2 - 9
          : node.y;

    const textBaseY = top + node.textOffsetY + st.fontSize * 0.98;
    const textX = left + node.textOffsetX;

    const metaStartX = textX + node.textWidth + 6;
    const labels = node.topic.labels || [];
    const pluginBadges = node.pluginBadges || [];

    const startImageResize = (e: React.MouseEvent) => {
      if (e.button !== 0 || !node.imageRect || !onResizeImage) return;
      e.stopPropagation();
      e.preventDefault();
      const startX = e.clientX;
      const origW = node.imageRect.w;
      const origH = node.imageRect.h;
      const aspect = origH / Math.max(1, origW);
      let latestW = origW;
      let latestH = origH;

      const onMove = (ev: MouseEvent) => {
        const dx = (ev.clientX - startX) / Math.max(0.2, scale);
        latestW = Math.max(48, Math.min(480, Math.round(origW + dx)));
        latestH = Math.max(36, Math.round(latestW * aspect));
        setImgDragSize({ w: latestW, h: latestH });
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setImgDragSize(null);
        if (latestW !== origW || latestH !== origH) {
          onResizeImage(node.id, latestW, latestH);
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const dispImgW = imgDragSize ? imgDragSize.w : node.imageRect?.w || 0;
    const dispImgH = imgDragSize ? imgDragSize.h : node.imageRect?.h || 0;

    const resizeHandleOnLeft = node.side === -1;
    const resizeHandleX = resizeHandleOnLeft ? left - 4 : left + node.width + 4;
    const hasHorizontalFoldOnResizeEdge =
      showFoldBadge &&
      foldY === node.y &&
      (resizeHandleOnLeft ? foldX < node.x : foldX > node.x);
    const resizeHandleY = hasHorizontalFoldOnResizeEdge
      ? top + node.height - 2
      : node.y;

    const startWidthResize = (e: React.MouseEvent) => {
      if (e.button !== 0 || !onResizeMaxWidth) return;
      e.stopPropagation();
      e.preventDefault();
      const startX = e.clientX;
      const startBaseMaxW =
        st.maxWidth !== undefined
          ? clampNodeMaxWidth(st.maxWidth)
          : clampNodeMaxWidth(Math.max(MIN_NODE_MAX_WIDTH, node.textWidth));
      const dirSign = resizeHandleOnLeft ? -1 : 1;
      const deltaFactor = node.depth === 0 ? 2 : 1;
      let latestW = startBaseMaxW;
      let moved = false;

      const onMove = (ev: MouseEvent) => {
        const dx = ((ev.clientX - startX) / Math.max(0.2, scale)) * dirSign;
        if (Math.abs(ev.clientX - startX) > 2) moved = true;
        latestW = clampNodeMaxWidth(startBaseMaxW + dx * deltaFactor);
        setWidthDragPx(latestW);
      };
      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setWidthDragPx(null);
        if (moved && latestW !== st.maxWidth) {
          onResizeMaxWidth(node.id, latestW);
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    const widthPreviewBox =
      widthDragPx !== null
        ? (() => {
            const chromeW = Math.max(st.paddingX * 2, node.width - node.textWidth);
            const nextBoxW = chromeW + widthDragPx;
            const previewLeft =
              node.depth === 0
                ? node.x - nextBoxW / 2
                : resizeHandleOnLeft
                  ? left + node.width - nextBoxW
                  : left;
            return { x: previewLeft, width: nextBoxW };
          })()
        : null;

    return (
      <g
        className="mf-node-group"
        data-topic-id={node.id}
        style={{
          cursor: 'pointer',
          opacity: isDraggingSource ? 0.42 : isDimmed ? 0.16 : 1,
          transition: 'opacity 180ms ease'
        }}
        onClick={(e) => onSelect(e, node.id)}
        onDoubleClick={(e) => onDoubleClick(e, node.id)}
        onContextMenu={(e) => onContextMenu(e, node.id)}
        onMouseDown={(e) => onMouseDownNode(e, node)}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => onFileDropOnNode(e, node.id)}
      >
        {/* Selection / Marquee Preview / Search / Drop target ring */}
        {isSelected && (
          <rect
            className="mf-selected-glow"
            x={left - 4}
            y={top - 4}
            width={node.width + 8}
            height={node.height + 8}
            rx={rx + 3}
            fill="none"
            stroke={isDarkCanvas ? '#0a84ff' : '#007aff'}
            strokeWidth={2}
          />
        )}
        {!isSelected && isMarqueeHit && (
          <rect
            x={left - 4}
            y={top - 4}
            width={node.width + 8}
            height={node.height + 8}
            rx={rx + 3}
            fill={isDarkCanvas ? 'rgba(10,132,255,0.12)' : 'rgba(0,122,255,0.08)'}
            stroke={isDarkCanvas ? '#0a84ff' : '#007aff'}
            strokeWidth={1.6}
            strokeDasharray="4 2"
          />
        )}
        {isDropTarget && (
          <rect
            x={left - 4}
            y={top - 4}
            width={node.width + 8}
            height={node.height + 8}
            rx={rx + 3}
            fill="rgba(0,122,255,0.12)"
            stroke={isDarkCanvas ? '#0a84ff' : '#007aff'}
            strokeWidth={2}
          />
        )}
        {!isSelected && isSearchMatch && (
          <rect
            x={left - 3}
            y={top - 3}
            width={node.width + 6}
            height={node.height + 6}
            rx={rx + 2}
            fill="none"
            stroke="#f59e0b"
            strokeWidth={2.4}
          />
        )}

        {renderShape()}

        {/* Embedded image + direct resize handle when selected */}
        {node.imageRect && node.topic.image && resources[node.topic.image.resourceId] && (
          <g>
            <image
              href={resources[node.topic.image.resourceId].dataUrl}
              x={left + node.imageRect.x}
              y={top + node.imageRect.y}
              width={dispImgW}
              height={dispImgH}
              preserveAspectRatio="xMidYMid slice"
            />
            {isSelected && onResizeImage && (
              <g
                transform={`translate(${left + node.imageRect.x + dispImgW - 5}, ${top + node.imageRect.y + dispImgH - 5})`}
                onMouseDown={startImageResize}
                style={{ cursor: 'nwse-resize' }}
              >
                <title>{t('canvas.resizeImageHint')}</title>
                <rect x={-3} y={-3} width={12} height={12} rx={3} fill="#007aff" stroke="#ffffff" strokeWidth={1.5} />
              </g>
            )}
          </g>
        )}

        {/* Clickable Markers */}
        {markerIds.map((mId) => {
          const info = getMarkerRenderInfo(mId, customMarkerMap, 18, locale);
          if (!info) return null;
          const xPos = markerCurX;
          markerCurX += info.width + 4;
          const displayName = getLocalizedMarkerName(mId, info.name, locale);
          return (
            <g
              key={mId}
              className="mf-marker-hit"
              transform={`translate(${xPos}, ${contentCenterY - 9})`}
              onClick={(e) => onMarkerClick(e, node.id, mId)}
            >
              <title>{t('canvas.markerCycleHint', { name: displayName })}</title>
              <g dangerouslySetInnerHTML={{ __html: info.svg }} />
            </g>
          );
        })}

        {/* Title Lines (hidden while InlineEditor is open on this node to prevent ghosting) */}
        {!isEditing &&
          node.lines.map((line, i) => (
            <text
              key={i}
              x={textX}
              y={textBaseY + i * st.fontSize * 1.36}
              fill={st.textColor}
              fontSize={st.fontSize}
              fontWeight={st.fontWeight === 'bold' ? 700 : 500}
              fontStyle={st.fontStyle}
              textDecoration={st.textDecoration}
              fontFamily={st.fontFamily}
            >
              {line}
            </text>
          ))}

        {/* Note icon */}
        {node.hasNote && (
          <g
            transform={`translate(${metaStartX}, ${contentCenterY - 7})`}
            onClick={(e) => onNoteClick(e, node.id)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.noteHint')}</title>
            <rect width={14} height={14} rx={3.5} fill="rgba(0,122,255,0.14)" />
            <path
              d="M3.5 4.5h7M3.5 7h7M3.5 9.5h4.5"
              stroke={node.depth === 0 ? '#ffffff' : '#007aff'}
              strokeWidth={1.3}
              strokeLinecap="round"
            />
          </g>
        )}

        {/* Href icon */}
        {node.hasHref && node.topic.href && (
          <g
            transform={`translate(${metaStartX + (node.hasNote ? 18 : 0)}, ${contentCenterY - 7})`}
            onClick={(e) => onHrefClick(e, node.topic.href!)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.hrefHint', { href: node.topic.href })}</title>
            <rect width={14} height={14} rx={3.5} fill="rgba(14,165,233,0.18)" />
            <path
              d="M5 9l4-4M6 4.5h3.5V8"
              fill="none"
              stroke={node.depth === 0 ? '#ffffff' : '#0284c7'}
              strokeWidth={1.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Internal Topic Link icon */}
        {node.hasTopicLink && node.topic.topicLinkId && (
          <g
            transform={`translate(${metaStartX + (node.hasNote ? 18 : 0) + (node.hasHref ? 18 : 0)}, ${contentCenterY - 7})`}
            onClick={(e) => onTopicLinkClick?.(e, node.topic.topicLinkId!)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.topicLinkHint')}</title>
            <rect width={14} height={14} rx={3.5} fill="rgba(139,92,246,0.20)" />
            <path
              d="M4.5 7h5M7.2 4.5L9.8 7l-2.6 2.5"
              fill="none"
              stroke={node.depth === 0 ? '#ffffff' : '#7c3aed'}
              strokeWidth={1.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Attachment badge */}
        {(node.attachmentCount || 0) > 0 && (
          <g
            transform={`translate(${metaStartX + (node.hasNote ? 18 : 0) + (node.hasHref ? 18 : 0) + (node.hasTopicLink ? 18 : 0)}, ${contentCenterY - 7})`}
            onClick={(e) => onAttachmentClick?.(e, node.id)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.attachmentHint', { count: node.attachmentCount || 0 })}</title>
            <rect width={18} height={14} rx={3.5} fill="rgba(16,185,129,0.20)" />
            <text
              x={9}
              y={10.2}
              textAnchor="middle"
              fill={node.depth === 0 ? '#ffffff' : '#059669'}
              fontSize={9.5}
              fontWeight={700}
            >
              📎{node.attachmentCount}
            </text>
          </g>
        )}

        {/* Unresolved Comment Thread badge */}
        {(node.commentCount || 0) > 0 && (
          <g
            transform={`translate(${metaStartX + (node.hasNote ? 18 : 0) + (node.hasHref ? 18 : 0) + (node.hasTopicLink ? 18 : 0) + ((node.attachmentCount || 0) > 0 ? 22 : 0)}, ${contentCenterY - 7})`}
            onClick={(e) => onCommentClick?.(e, node.id)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.commentHint', { count: node.commentCount || 0 })}</title>
            <rect width={19} height={14} rx={3.5} fill="rgba(59,130,246,0.20)" />
            <text
              x={9.5}
              y={10.2}
              textAnchor="middle"
              fill={node.depth === 0 ? '#ffffff' : '#2563eb'}
              fontSize={9.2}
              fontWeight={700}
            >
              💬{node.commentCount}
            </text>
          </g>
        )}

        {/* Rendered LaTeX MathML Equation Block */}
        {node.equationRect && node.topic.equation?.latex && (
          <g
            onClick={(e) => onEquationClick?.(e, node.id)}
            style={{ cursor: 'pointer' }}
          >
            <title>{t('canvas.equationHint')}</title>
            <foreignObject
              x={left + node.equationRect.x}
              y={top + node.equationRect.y}
              width={node.equationRect.w}
              height={node.equationRect.h}
            >
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  color: st.textColor,
                  fontSize: `${Math.max(12, st.fontSize)}px`,
                  overflow: 'hidden'
                }}
                dangerouslySetInnerHTML={{
                  __html: renderLatexToMathML(node.topic.equation.latex, true)
                }}
              />
            </foreignObject>
          </g>
        )}

        {/* Labels & Plugin Node Badges */}
        {(labels.length > 0 || pluginBadges.length > 0) && (
          <g>
            {(() => {
              let lx = left + st.paddingX;
              const eqExtra = node.equationRect ? node.equationRect.h + 6 : 0;
              const ly = top + node.textOffsetY + node.textHeight + eqExtra + 4;
              const chips: React.ReactNode[] = [];

              labels.forEach((lb, idx) => {
                const lw = lb.length * 9.5 + 12;
                chips.push(
                  <g key={`lb-${idx}`} transform={`translate(${lx}, ${ly})`}>
                    <rect
                      width={lw}
                      height={16}
                      rx={5}
                      fill={
                        node.depth === 0
                          ? 'rgba(255,255,255,0.22)'
                          : isDarkCanvas
                            ? 'rgba(96,165,250,0.22)'
                            : 'rgba(37,99,235,0.12)'
                      }
                    />
                    <text
                      x={lw / 2}
                      y={11.2}
                      textAnchor="middle"
                      fill={
                        node.depth === 0
                          ? '#ffffff'
                          : isDarkCanvas
                            ? '#bfdbfe'
                            : '#1d4ed8'
                      }
                      fontSize={10}
                      fontWeight={600}
                    >
                      {lb}
                    </text>
                  </g>
                );
                lx += lw + 4;
              });

              pluginBadges.forEach((pb, idx) => {
                const lw = pb.text.length * 9 + 12;
                chips.push(
                  <g key={`pb-${idx}`} transform={`translate(${lx}, ${ly})`}>
                    <rect width={lw} height={16} rx={5} fill={pb.bgColor} />
                    <text
                      x={lw / 2}
                      y={11.2}
                      textAnchor="middle"
                      fill={pb.textColor}
                      fontSize={10}
                      fontWeight={600}
                    >
                      {pb.text}
                    </text>
                  </g>
                );
                lx += lw + 4;
              });

              return chips;
            })()}
          </g>
        )}

        {/* Compact Task Progress & Due Date Strip */}
        {node.taskInfo && (() => {
          const ti = node.taskInfo;
          const eqExtra = node.equationRect ? node.equationRect.h + 6 : 0;
          const barY = top + node.textOffsetY + node.textHeight + eqExtra + node.labelsHeight + 5;
          const barX = left + st.paddingX;
          const trackW = Math.min(64, Math.max(40, node.width - st.paddingX * 2 - 58));
          const fillW = Math.round((trackW * Math.max(0, Math.min(100, ti.progress))) / 100);
          const barColor =
            ti.status === 'done' || ti.progress >= 100
              ? '#10b981'
              : ti.isOverdue || ti.status === 'blocked'
                ? '#ef4444'
                : '#3b82f6';
          const metaPieces: string[] = [];
          if (ti.totalSubtasks > 0) metaPieces.push(`${ti.completedSubtasks}/${ti.totalSubtasks}`);
          else metaPieces.push(`${ti.progress}%`);
          if (ti.dueDate) metaPieces.push(ti.dueDate.slice(5));
          if (ti.priority) metaPieces.push(`P${ti.priority}`);

          return (
            <g
              transform={`translate(${barX}, ${barY})`}
              onClick={(e) => onTaskClick?.(e, node.id)}
              style={{ cursor: 'pointer' }}
            >
              <title>{t('canvas.taskHint', { progress: ti.progress })}</title>
              <rect
                x={0}
                y={4}
                width={trackW}
                height={5}
                rx={2.5}
                fill={node.depth === 0 || isDarkCanvas ? 'rgba(255,255,255,0.22)' : 'rgba(15,23,42,0.12)'}
              />
              {fillW > 0 && (
                <rect x={0} y={4} width={fillW} height={5} rx={2.5} fill={barColor} />
              )}
              <text
                x={trackW + 6}
                y={10}
                fill={
                  ti.isOverdue
                    ? '#ef4444'
                    : node.depth === 0
                      ? 'rgba(255,255,255,0.9)'
                      : isDarkCanvas
                        ? '#cbd5e1'
                        : '#475569'
                }
                fontSize={9.5}
                fontWeight={600}
                fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
              >
                {metaPieces.join(' · ')}
              </text>
            </g>
          );
        })()}

        {/* Fold / Unfold Badge */}
        {showFoldBadge && (
          <g
            transform={`translate(${foldX}, ${foldY})`}
            onClick={(e) => onFoldClick(e, node.id)}
            style={{ cursor: 'pointer' }}
          >
            <circle
              r={8}
              fill={node.topic.folded ? st.branchColor : isDarkCanvas ? '#181e2a' : '#ffffff'}
              stroke={st.branchColor}
              strokeWidth={1.6}
            />
            <text
              y={3.2}
              textAnchor="middle"
              fill={node.topic.folded ? '#ffffff' : st.branchColor}
              fontSize={9.5}
              fontWeight={700}
            >
              {node.topic.folded ? String(node.foldedCount) : '−'}
            </text>
          </g>
        )}

        {/* Live Max-Width Drag Preview Frame & Readout */}
        {widthPreviewBox && widthDragPx !== null && (
          <g pointerEvents="none">
            <rect
              x={widthPreviewBox.x - 2}
              y={top - 2}
              width={widthPreviewBox.width + 4}
              height={node.height + 4}
              rx={rx + 2}
              fill="none"
              stroke={isDarkCanvas ? '#0a84ff' : '#007aff'}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <g transform={`translate(${widthPreviewBox.x + widthPreviewBox.width / 2}, ${top - 16})`}>
              <rect
                x={-26}
                y={-10}
                width={52}
                height={18}
                rx={9}
                fill={isDarkCanvas ? '#0a84ff' : '#007aff'}
              />
              <text
                y={2.5}
                textAnchor="middle"
                fill="#ffffff"
                fontSize={10}
                fontWeight={600}
                fontFamily="-apple-system, BlinkMacSystemFont, sans-serif"
              >
                {widthDragPx}px
              </text>
            </g>
          </g>
        )}

        {/* Node Max-Width Drag Handle (selected node only) */}
        {isSelected && !isEditing && onResizeMaxWidth && (
          <g
            data-width-resize-handle={node.id}
            transform={`translate(${resizeHandleX}, ${resizeHandleY})`}
            onMouseDown={startWidthResize}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => {
              e.stopPropagation();
              onResizeMaxWidth(node.id, undefined);
            }}
            style={{ cursor: 'ew-resize' }}
          >
            <title>{t('canvas.resizeWidthHint')}</title>
            <rect x={-6} y={-10} width={12} height={20} fill="transparent" />
            <rect
              x={-2.5}
              y={-7}
              width={5}
              height={14}
              rx={2.5}
              fill={isDarkCanvas ? '#0a84ff' : '#007aff'}
              stroke={isDarkCanvas ? '#111318' : '#ffffff'}
              strokeWidth={1.3}
            />
          </g>
        )}
      </g>
    );
  }
);
TopicNode.displayName = 'TopicNode';
