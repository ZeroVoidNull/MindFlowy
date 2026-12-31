import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bold,
  BoxSelect,
  Braces,
  ClipboardPaste,
  CornerUpLeft,
  Italic,
  Layers,
  Minus,
  Paintbrush,
  Pipette,
  Plus,
  RotateCcw,
  Strikethrough,
  Trash2,
  Underline,
  X
} from 'lucide-react';
import { useI18n } from '../../core/i18n';
import {
  clampNodeMaxWidth,
  MAX_NODE_MAX_WIDTH,
  MIN_NODE_MAX_WIDTH
} from '../../core/layout/measure';
import { collectTopicBacklinks } from '../../core/model/backlinks';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import type {
  Boundary,
  LineStyle,
  NodeShape,
  Relationship,
  RelationshipLineType,
  StructureType,
  Summary,
  Topic
} from '../../core/model/types';
import { resolveSheetTheme } from '../../core/themes/styleResolver';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { SelectControl } from '../common/SelectControl';

const FILL_SWATCHES = ['#2563eb', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6', '#ffffff', '#1e293b'];
const TEXT_SWATCHES = ['#0f172a', '#475569', '#ffffff', '#2563eb', '#059669', '#d97706', '#dc2626', '#7c3aed'];

const ShapePreviewGlyph: React.FC<{ shape: NodeShape }> = ({ shape }) => {
  if (shape === 'capsule') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <rect x="1.5" y="1.5" width="15" height="9" rx="4.5" stroke="currentColor" strokeWidth="1.45" />
      </svg>
    );
  }
  if (shape === 'rect') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <rect x="1.5" y="1.5" width="15" height="9" rx="0.5" stroke="currentColor" strokeWidth="1.45" />
      </svg>
    );
  }
  if (shape === 'ellipse') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <ellipse cx="9" cy="6" rx="7.5" ry="4.5" stroke="currentColor" strokeWidth="1.45" />
      </svg>
    );
  }
  if (shape === 'diamond') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <polygon points="9,1.2 16.8,6 9,10.8 1.2,6" stroke="currentColor" strokeWidth="1.45" />
      </svg>
    );
  }
  if (shape === 'underline') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <line x1="2" y1="10" x2="16" y2="10" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" />
      </svg>
    );
  }
  if (shape === 'none') {
    return (
      <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
        <rect x="1.5" y="1.5" width="15" height="9" rx="2" stroke="currentColor" strokeWidth="1.25" strokeDasharray="2.5 2" />
      </svg>
    );
  }
  return (
    <svg width="22" height="14" viewBox="0 0 18 12" fill="none" className="shrink-0">
      <rect x="1.5" y="1.5" width="15" height="9" rx="2.5" stroke="currentColor" strokeWidth="1.45" />
    </svg>
  );
};

const LineStylePreviewGlyph: React.FC<{ styleId: LineStyle }> = ({ styleId }) => {
  if (styleId === 'curve-tapered') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 9.2 C 11 9.5, 15 3.6, 24 3.4 L 24 4.6 C 15 4.8, 11 11.8, 2 12.2 Z" fill="currentColor" />
      </svg>
    );
  }
  if (styleId === 'arc') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 Q 8 3 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (styleId === 'rounded-elbow') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 L 10 11 Q 13 11 13 8 L 13 6 Q 13 3 16 3 L 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (styleId === 'polyline') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 L 13 11 L 13 3 L 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="miter" />
      </svg>
    );
  }
  if (styleId === 'chamfer') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 L 10 11 L 13 8 L 13 6 L 16 3 L 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }
  if (styleId === 'straight') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 L 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  }
  if (styleId === 'dashed') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 C 11 11, 15 3, 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="4 3" />
      </svg>
    );
  }
  if (styleId === 'dotted') {
    return (
      <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
        <path d="M 2 11 C 11 11, 15 3, 24 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="1 3.6" />
      </svg>
    );
  }
  return (
    <svg width="26" height="14" viewBox="0 0 26 14" fill="none" className="shrink-0">
      <path d="M 2 11 C 11 11, 15 3, 24 3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
};

export const StyleTab: React.FC = () => {
  const { t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const selectedBoundary = useWorkbookStore((s) => s.selectedBoundary);
  const selectedSummary = useWorkbookStore((s) => s.selectedSummary);
  const selectedRelationshipId = useWorkbookStore((s) => s.selectedRelationshipId);

  const setTopicStyle = useWorkbookStore((s) => s.setTopicStyle);
  const resetTopicStyle = useWorkbookStore((s) => s.resetTopicStyle);
  const clearAllNodeShapes = useWorkbookStore((s) => s.clearAllNodeShapes);
  const clearAllNodeLineStyles = useWorkbookStore((s) => s.clearAllNodeLineStyles);
  const setSheetConfig = useWorkbookStore((s) => s.setSheetConfig);
  const copiedTopicStyle = useWorkbookStore((s) => s.copiedTopicStyle);
  const copyTopicStyle = useWorkbookStore((s) => s.copyTopicStyle);
  const pasteTopicStyle = useWorkbookStore((s) => s.pasteTopicStyle);
  const applyStyleToSiblings = useWorkbookStore((s) => s.applyStyleToSiblings);
  const applyStyleToSameDepth = useWorkbookStore((s) => s.applyStyleToSameDepth);
  const setTopicStructure = useWorkbookStore((s) => s.setTopicStructure);
  const showToast = useUIStore((s) => s.showToast);
  const toggleBoundaryOnSelected = useWorkbookStore((s) => s.toggleBoundaryOnSelected);
  const toggleSummaryOnSelected = useWorkbookStore((s) => s.toggleSummaryOnSelected);
  const updateBoundary = useWorkbookStore((s) => s.updateBoundary);
  const updateSummary = useWorkbookStore((s) => s.updateSummary);
  const updateRelationship = useWorkbookStore((s) => s.updateRelationship);
  const deleteSelected = useWorkbookStore((s) => s.deleteSelected);
  const addLabel = useWorkbookStore((s) => s.addLabel);
  const removeLabel = useWorkbookStore((s) => s.removeLabel);
  const navigateToTopicLink = useWorkbookStore((s) => s.navigateToTopicLink);

  const [labelInput, setLabelInput] = useState('');
  const [shapeScope, setShapeScope] = useState<'global' | 'node'>('global');
  const [lineStyleScope, setLineStyleScope] = useState<'global' | 'node'>('global');
  const sheet = getActiveSheetFromWorkbook(workbook);

  const primaryTopicId = selectedTopicIds[0] || sheet.rootTopic.id;
  const backlinks = useMemo(
    () => collectTopicBacklinks(workbook, primaryTopicId, sheet.id),
    [workbook, primaryTopicId, sheet.id]
  );

  const nodeShapeOverrideCount = useMemo(() => {
    let count = 0;
    const visit = (n: Topic) => {
      if (n.style?.shape !== undefined) {
        count += 1;
      }
      for (const c of n.children.attached) visit(c);
      for (const d of n.children.detached || []) visit(d);
      for (const s of n.children.summary || []) visit(s);
    };
    visit(sheet.rootTopic);
    return count;
  }, [sheet.rootTopic]);

  const nodeLineStyleOverrideCount = useMemo(() => {
    let count = 0;
    const visit = (n: Topic) => {
      if (n.id !== sheet.rootTopic.id && n.style?.lineStyle !== undefined) {
        count += 1;
      }
      for (const c of n.children.attached) visit(c);
      for (const d of n.children.detached || []) visit(d);
      for (const s of n.children.summary || []) visit(s);
    };
    visit(sheet.rootTopic);
    return count;
  }, [sheet.rootTopic]);

  const shapes: Array<{ id: NodeShape; label: string }> = [
    { id: 'rounded-rect', label: t('styleTab.shapeRounded') },
    { id: 'capsule', label: t('styleTab.shapeCapsule') },
    { id: 'rect', label: t('styleTab.shapeRect') },
    { id: 'ellipse', label: t('styleTab.shapeEllipse') },
    { id: 'diamond', label: t('styleTab.shapeDiamond') },
    { id: 'underline', label: t('styleTab.shapeUnderline') },
    { id: 'none', label: t('styleTab.shapeNone') }
  ];

  const branchStructures: Array<{ id: StructureType | 'inherit'; label: string }> = [
    { id: 'inherit', label: t('styleTab.followParent') },
    { id: 'logic-right', label: t('structures.logic-right') },
    { id: 'logic-left', label: t('structures.logic-left') },
    { id: 'org-down', label: t('structures.org-down') },
    { id: 'org-up', label: t('structures.org-up') },
    { id: 'tree-right', label: t('structures.tree-right') },
    { id: 'brace-right', label: t('structures.brace-right') },
    { id: 'tree-table', label: t('structures.tree-table') },
    { id: 'quadrant', label: t('structures.quadrant') },
    { id: 'matrix', label: t('structures.matrix') },
    { id: 'fishbone-left', label: t('structures.fishbone-left') },
    { id: 'timeline-horizontal', label: t('structures.timeline-horizontal') },
    { id: 'timeline-vertical', label: t('structures.timeline-vertical') }
  ];

  // Selected Boundary Inspector
  if (selectedBoundary) {
    const found = findTopicWithParent(sheet.rootTopic, selectedBoundary.parentId);
    const b = found?.topic.boundaries?.find((x) => x.id === selectedBoundary.id);
    if (b) {
      return (
        <div className="min-h-full flex flex-col gap-3 text-[13px]">
          <div className="p-3 rounded-card border" style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}>
            <div className="text-[12px] mb-0.5" style={{ color: 'var(--wb-text-muted)' }}>{t('styleTab.currentElement')}</div>
            <div className="text-[14.5px] font-semibold">{t('styleTab.boundaryElement')}</div>
          </div>
          <CollapsibleSection sectionId="style.boundary.title" title={t('styleTab.boundaryTitle')} noDivider>
            <input
              value={b.title || ''}
              onChange={(e) => updateBoundary(selectedBoundary.parentId, b.id, { title: e.target.value })}
              placeholder={t('styleTab.boundaryPlaceholder')}
              className="wb-input w-full h-9 px-3 text-[13.5px]"
            />
          </CollapsibleSection>
          <CollapsibleSection sectionId="style.boundary.shape" title={t('styleTab.boundaryShape')}>
            <div className="grid grid-cols-2 gap-2">
              {(['rounded-rect', 'rect', 'wave', 'scallop'] as Array<NonNullable<Boundary['shape']>>).map((sp) => (
                <button
                  key={sp}
                  onClick={() => updateBoundary(selectedBoundary.parentId, b.id, { shape: sp })}
                  className="wb-btn h-9 px-3 rounded-ctl border text-[13px] font-medium"
                  style={{
                    borderColor: (b.shape || 'rounded-rect') === sp ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: (b.shape || 'rounded-rect') === sp ? 'var(--wb-accent-soft)' : 'transparent',
                    color: (b.shape || 'rounded-rect') === sp ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {sp === 'rounded-rect'
                    ? t('styleTab.boundaryShapeRounded')
                    : sp === 'rect'
                      ? t('styleTab.boundaryShapeRect')
                      : sp === 'wave'
                        ? t('styleTab.boundaryShapeWave')
                        : t('styleTab.boundaryShapeScallop')}
                </button>
              ))}
            </div>
          </CollapsibleSection>
          <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <button
              onClick={deleteSelected}
              className="wb-btn w-full h-9 rounded-ctl font-medium text-[13.5px] flex items-center justify-center gap-1.5"
              style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
            >
              <Trash2 size={15} />
              <span>{t('styleTab.deleteBoundary')}</span>
            </button>
          </div>
        </div>
      );
    }
  }

  // Selected Summary Inspector
  if (selectedSummary) {
    const found = findTopicWithParent(sheet.rootTopic, selectedSummary.parentId);
    const sm = found?.topic.summaries?.find((x) => x.id === selectedSummary.id);
    if (sm) {
      return (
        <div className="min-h-full flex flex-col gap-3 text-[13px]">
          <div className="p-3 rounded-card border" style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}>
            <div className="text-[12px] mb-0.5" style={{ color: 'var(--wb-text-muted)' }}>{t('styleTab.currentElement')}</div>
            <div className="text-[14.5px] font-semibold">{t('styleTab.summaryElement')}</div>
          </div>
          <CollapsibleSection sectionId="style.summary.brace" title={t('styleTab.braceStyle')} noDivider>
            <div className="grid grid-cols-3 gap-2">
              {(['curly', 'round', 'square'] as Array<NonNullable<Summary['braceStyle']>>).map((bs) => (
                <button
                  key={bs}
                  onClick={() => updateSummary(selectedSummary.parentId, sm.id, { braceStyle: bs })}
                  className="wb-btn h-9 px-2.5 rounded-ctl border text-[13px] font-medium"
                  style={{
                    borderColor: (sm.braceStyle || 'curly') === bs ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: (sm.braceStyle || 'curly') === bs ? 'var(--wb-accent-soft)' : 'transparent',
                    color: (sm.braceStyle || 'curly') === bs ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {bs === 'curly'
                    ? t('styleTab.braceCurly')
                    : bs === 'round'
                      ? t('styleTab.braceRound')
                      : t('styleTab.braceSquare')}
                </button>
              ))}
            </div>
          </CollapsibleSection>
          <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <button
              onClick={deleteSelected}
              className="wb-btn w-full h-9 rounded-ctl font-medium text-[13.5px] flex items-center justify-center gap-1.5"
              style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
            >
              <Trash2 size={15} />
              <span>{t('styleTab.deleteSummary')}</span>
            </button>
          </div>
        </div>
      );
    }
  }

  // Selected Relationship Inspector
  if (selectedRelationshipId) {
    const rel = sheet.relationships.find((r) => r.id === selectedRelationshipId);
    if (rel) {
      return (
        <div className="min-h-full flex flex-col gap-3 text-[13px]">
          <div className="p-3 rounded-card border" style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}>
            <div className="text-[12px] mb-0.5" style={{ color: 'var(--wb-text-muted)' }}>{t('styleTab.currentElement')}</div>
            <div className="text-[14.5px] font-semibold">{t('styleTab.relElement')}</div>
          </div>
          <CollapsibleSection sectionId="style.rel.label" title={t('styleTab.relLabel')} noDivider>
            <input
              value={rel.title || ''}
              onChange={(e) => updateRelationship(rel.id, { title: e.target.value })}
              className="wb-input w-full h-9 px-3 text-[13.5px]"
            />
          </CollapsibleSection>
          <CollapsibleSection sectionId="style.rel.shape" title={t('styleTab.relShape')}>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { id: 'bezier', label: t('styleTab.lineBezier') },
                  { id: 'straight', label: t('styleTab.lineStraight') },
                  { id: 'rounded-elbow', label: t('styleTab.lineRoundedElbow') },
                  { id: 'polyline', label: t('styleTab.linePolyline') }
                ] as Array<{ id: RelationshipLineType; label: string }>
              ).map((opt) => {
                const active = (rel.lineType || 'bezier') === opt.id;
                return (
                  <button
                    key={opt.id}
                    onClick={() => updateRelationship(rel.id, { lineType: opt.id })}
                    className="wb-btn h-9 px-2.5 rounded-ctl border text-[12.5px] font-medium flex items-center justify-center gap-1.5"
                    style={{
                      borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                      background: active ? 'var(--wb-accent-soft)' : 'transparent',
                      color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                    }}
                  >
                    <LineStylePreviewGlyph styleId={opt.id} />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </CollapsibleSection>
          <CollapsibleSection sectionId="style.rel.lineStyle" title={t('styleTab.relLineStyle')} bodyClassName="pt-2.5 space-y-3">
            <div className="grid grid-cols-3 gap-1.5">
              {([
                { label: t('styleTab.relDashed'), val: '6 4' },
                { label: t('styleTab.relDotted'), val: '2 4' },
                { label: t('styleTab.relSolid'), val: 'none' }
              ] as Array<{ label: string; val: Relationship['strokeDasharray'] }>).map((opt) => (
                <button
                  key={opt.val || 'solid'}
                  onClick={() => updateRelationship(rel.id, { strokeDasharray: opt.val })}
                  className="wb-btn h-9 px-2 rounded-ctl border text-[12.5px] font-medium"
                  style={{
                    borderColor: (rel.strokeDasharray ?? '6 4') === opt.val ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: (rel.strokeDasharray ?? '6 4') === opt.val ? 'var(--wb-accent-soft)' : 'transparent',
                    color: (rel.strokeDasharray ?? '6 4') === opt.val ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('styleTab.relStartArrow')}
                </div>
                <SelectControl
                  value={rel.end1Arrow || 'none'}
                  onChange={(val) =>
                    updateRelationship(rel.id, {
                      end1Arrow: val as NonNullable<Relationship['end1Arrow']>
                    })
                  }
                  className="w-full h-8 text-[12.5px]"
                  ariaLabel={t('styleTab.relStartArrow')}
                  options={[
                    { value: 'none', label: t('styleTab.arrowNone') },
                    { value: 'arrow', label: t('styleTab.arrowTriangle') },
                    { value: 'dot', label: t('styleTab.arrowDot') },
                    { value: 'diamond', label: t('styleTab.arrowDiamond') }
                  ]}
                />
              </div>
              <div>
                <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('styleTab.relEndArrow')}
                </div>
                <SelectControl
                  value={rel.end2Arrow || 'arrow'}
                  onChange={(val) =>
                    updateRelationship(rel.id, {
                      end2Arrow: val as NonNullable<Relationship['end2Arrow']>
                    })
                  }
                  className="w-full h-8 text-[12.5px]"
                  ariaLabel={t('styleTab.relEndArrow')}
                  options={[
                    { value: 'none', label: t('styleTab.arrowNone') },
                    { value: 'arrow', label: t('styleTab.arrowTriangle') },
                    { value: 'dot', label: t('styleTab.arrowDot') },
                    { value: 'diamond', label: t('styleTab.arrowDiamond') }
                  ]}
                />
              </div>
            </div>
          </CollapsibleSection>
          <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <button
              onClick={deleteSelected}
              className="wb-btn w-full h-9 rounded-ctl font-medium text-[13.5px] flex items-center justify-center gap-1.5"
              style={{ background: 'var(--wb-danger-soft)', color: 'var(--wb-danger)' }}
            >
              <Trash2 size={15} />
              <span>{t('styleTab.deleteRel')}</span>
            </button>
          </div>
        </div>
      );
    }
  }

  // Topic Style Inspector
  const targetIds = selectedTopicIds.length > 0 ? selectedTopicIds : [sheet.rootTopic.id];
  const primaryFound = findTopicWithParent(sheet.rootTopic, targetIds[0]);
  const topic = primaryFound?.topic || sheet.rootTopic;
  const isRoot = topic.id === sheet.rootTopic.id;
  const nonRootTargetIds = targetIds.filter((id) => id !== sheet.rootTopic.id);
  const curNodeShape = topic.style?.shape;
  const effectiveGlobalShape = sheet.nodeShape;
  const curFontSize = topic.style?.fontSize || (isRoot ? 19 : 15);
  const isBold = topic.style?.fontWeight === 'bold' || (topic.style?.fontWeight === undefined && isRoot);
  const curStrokeWidth = topic.style?.strokeWidth;
  const curStrokeDashed = Boolean(topic.style?.strokeDasharray && topic.style.strokeDasharray !== 'none');
  const curNodeLineStyle = !isRoot ? topic.style?.lineStyle : undefined;
  const theme = resolveSheetTheme(sheet);
  const effectiveGlobalLineStyle = sheet.lineStyle;

  const borderWidths: Array<{ label: string; value: number }> = [
    { label: t('styleTab.borderNone'), value: 0 },
    { label: t('styleTab.borderThin'), value: 1.5 },
    { label: t('styleTab.borderMedium'), value: 2.5 },
    { label: t('styleTab.borderThick'), value: 3.5 }
  ];

  const lineStyles: Array<{ id: LineStyle; label: string }> = [
    { id: 'bezier', label: t('styleTab.lineBezier') },
    { id: 'curve-tapered', label: t('styleTab.lineTapered') },
    { id: 'arc', label: t('styleTab.lineArc') },
    { id: 'rounded-elbow', label: t('styleTab.lineRoundedElbow') },
    { id: 'polyline', label: t('styleTab.linePolyline') },
    { id: 'chamfer', label: t('styleTab.lineChamfer') },
    { id: 'straight', label: t('styleTab.lineStraight') },
    { id: 'dashed', label: t('styleTab.lineDashed') },
    { id: 'dotted', label: t('styleTab.lineDotted') }
  ];

  const getLineStyleLabel = (id?: LineStyle): string =>
    lineStyles.find((item) => item.id === id)?.label || t('styleTab.lineFollowTheme');

  const getShapeLabel = (id?: NodeShape): string =>
    shapes.find((item) => item.id === id)?.label || t('styleTab.lineFollowTheme');

  const currentStructureLabel = (() => {
    const raw = topic.structure || (isRoot ? 'mind-map' : 'inherit');
    if (raw === 'mind-map') return t('styleTab.mindMapLR');
    return branchStructures.find((s) => s.id === raw)?.label || t('styleTab.followParent');
  })();
  const currentShapeSummary =
    shapeScope === 'node' && curNodeShape
      ? `${t('styleTab.lineScopeNode')} · ${getShapeLabel(curNodeShape)}`
      : effectiveGlobalShape
        ? getShapeLabel(effectiveGlobalShape)
        : getShapeLabel(isRoot ? theme.root.shape : theme.mainBranch.shape);
  const currentBorderSummary = (() => {
    const bwLabel = borderWidths.find((b) => b.value === curStrokeWidth)?.label;
    if (bwLabel && curStrokeDashed) return `${bwLabel} · ${t('styleTab.relDashed')}`;
    if (bwLabel) return bwLabel;
    if (curStrokeDashed) return t('styleTab.relDashed');
    return undefined;
  })();
  const branchLineSummary =
    lineStyleScope === 'node' && curNodeLineStyle
      ? `${t('styleTab.lineScopeNode')} · ${getLineStyleLabel(curNodeLineStyle)}`
      : effectiveGlobalLineStyle
        ? getLineStyleLabel(effectiveGlobalLineStyle)
        : getLineStyleLabel(theme.mainBranch.lineStyle);

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-card border space-y-2" style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11.5px] mb-0.5" style={{ color: 'var(--wb-text-muted)' }}>
              {targetIds.length > 1
                ? t('styleTab.multiSelected', { count: targetIds.length })
                : t('styleTab.selectedTopic')}
            </div>
            <div className="text-[14px] font-semibold truncate">{topic.title}</div>
          </div>
          <button
            type="button"
            onClick={() => resetTopicStyle(targetIds)}
            className="wb-btn h-6 px-1.5 rounded-chip text-[11.5px] font-medium flex items-center gap-1 shrink-0"
            style={{ color: 'var(--wb-accent)' }}
            title={t('styleTab.resetStyle')}
          >
            <RotateCcw size={12} />
            <span>{t('styleTab.resetStyle')}</span>
          </button>
        </div>

        {/* Collapsible Format Painter & Batch Style Sync */}
        <CollapsibleSection
          sectionId="style.quickActions"
          title={t('styleTab.quickActions')}
          defaultCollapsed={true}
          bodyClassName="pt-2"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => {
                if (copyTopicStyle(topic.id)) {
                  showToast(t('toasts.styleCopied'));
                }
              }}
              className="wb-btn h-8 px-2 rounded-ctl border text-[12px] font-medium flex items-center justify-center gap-1.5"
              style={{ borderColor: 'var(--wb-border)' }}
              title={t('styleTab.copyStyleHint')}
            >
              <Paintbrush size={13} />
              <span className="truncate">{t('styleTab.copyStyle')}</span>
            </button>
            <button
              type="button"
              disabled={copiedTopicStyle === null}
              onClick={() => {
                if (pasteTopicStyle(targetIds)) {
                  showToast(t('toasts.stylePasted'));
                }
              }}
              className="wb-btn h-8 px-2 rounded-ctl border text-[12px] font-medium flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none"
              style={{
                borderColor: copiedTopicStyle !== null ? 'var(--wb-accent)' : 'var(--wb-border)',
                color: copiedTopicStyle !== null ? 'var(--wb-accent)' : undefined
              }}
              title={t('styleTab.pasteStyleHint')}
            >
              <ClipboardPaste size={13} />
              <span className="truncate">{t('styleTab.pasteStyle')}</span>
            </button>
            {!isRoot && (
              <button
                type="button"
                onClick={() => {
                  const count = applyStyleToSiblings(topic.id);
                  if (count > 0) {
                    showToast(t('toasts.styleSyncedSiblings', { count }));
                  }
                }}
                className="wb-btn h-8 px-2 rounded-ctl border text-[12px] font-medium flex items-center justify-center gap-1.5"
                style={{ borderColor: 'var(--wb-border)' }}
              >
                <Layers size={13} />
                <span className="truncate">{t('styleTab.syncSiblings')}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const count = applyStyleToSameDepth(topic.id);
                if (count > 0) {
                  showToast(t('toasts.styleSyncedDepth', { count }));
                }
              }}
              className={`wb-btn h-8 px-2 rounded-ctl border text-[12px] font-medium flex items-center justify-center gap-1.5 ${
                isRoot ? 'col-span-2' : ''
              }`}
              style={{ borderColor: 'var(--wb-border)' }}
            >
              <Layers size={13} />
              <span className="truncate">{t('styleTab.syncSameDepth')}</span>
            </button>
          </div>
        </CollapsibleSection>
      </div>

      {/* Mixed Structure Override */}
      <CollapsibleSection
        sectionId="style.branchStructure"
        title={t('styleTab.branchStructure')}
        defaultCollapsed={true}
        noDivider
        summary={currentStructureLabel}
      >
        <SelectControl
          value={topic.structure || 'inherit'}
          onChange={(val) => {
            setTopicStructure(topic.id, val === 'inherit' ? undefined : (val as StructureType));
          }}
          className="w-full h-9 text-[13.5px]"
          ariaLabel={t('styleTab.branchStructure')}
          options={[
            ...(isRoot ? [{ value: 'mind-map', label: t('styleTab.mindMapLR') }] : []),
            ...branchStructures
              .filter((s) => !(isRoot && s.id === 'inherit'))
              .map((s) => ({ value: s.id, label: s.label }))
          ]}
        />
      </CollapsibleSection>

      {/* Node Shape */}
      <CollapsibleSection
        sectionId="style.nodeShape"
        title={t('styleTab.nodeShape')}
        defaultCollapsed={false}
        summary={currentShapeSummary}
        bodyClassName="pt-2.5 space-y-2.5"
      >
        <FluidSegmentedControl
          variant="rounded"
          size="xs"
          fullWidth
          value={shapeScope}
          onChange={setShapeScope}
          options={[
            { id: 'global', label: t('styleTab.lineScopeGlobal') },
            {
              id: 'node',
              label: curNodeShape
                ? `${t('styleTab.lineScopeNode')} •`
                : t('styleTab.lineScopeNode')
            }
          ]}
        />

        <div className="grid grid-cols-3 gap-2">
          {shapes.map((sp) => {
            const active =
              shapeScope === 'global'
                ? effectiveGlobalShape === sp.id
                : curNodeShape === sp.id;
            const isFullSpan = sp.id === 'none';
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => {
                  if (shapeScope === 'global') {
                    setSheetConfig({ nodeShape: sp.id });
                  } else {
                    setTopicStyle(targetIds, { shape: sp.id });
                  }
                }}
                className={`wb-btn rounded-ctl border text-[12.5px] font-medium flex items-center justify-center ${
                  isFullSpan ? 'col-span-3 flex-row gap-2 py-2 px-3' : 'flex-col gap-1.5 py-2.5 px-2'
                }`}
                style={{
                  borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: active ? 'var(--wb-accent-soft)' : 'transparent',
                  color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                }}
              >
                <ShapePreviewGlyph shape={sp.id} />
                <span className="truncate max-w-full">{sp.label}</span>
              </button>
            );
          })}
        </div>

        {/* Scope status & reset helpers */}
        {shapeScope === 'global' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span style={{ color: 'var(--wb-text-muted)' }}>
                {effectiveGlobalShape
                  ? `${t('styleTab.lineScopeGlobal')}: ${getShapeLabel(effectiveGlobalShape)}`
                  : t('styleTab.shapeFollowingTheme')}
              </span>
              {effectiveGlobalShape && (
                <button
                  type="button"
                  onClick={() => setSheetConfig({ nodeShape: undefined })}
                  className="hover:underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('styleTab.lineFollowTheme')}
                </button>
              )}
            </div>
            {nodeShapeOverrideCount > 0 && (
              <div
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-ctl border text-[11.5px]"
                style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}
              >
                <span className="truncate" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('styleTab.shapeNodeOverrideCount', { count: nodeShapeOverrideCount })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const count = clearAllNodeShapes();
                    if (count > 0) {
                      showToast(t('toasts.shapeOverridesCleared', { count }));
                    }
                  }}
                  className="hover:underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('styleTab.lineClearOverrides')}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2 text-[11.5px]">
            <span style={{ color: 'var(--wb-text-muted)' }}>
              {curNodeShape
                ? `${t('styleTab.lineScopeNode')}: ${getShapeLabel(curNodeShape)}`
                : t('styleTab.shapeFollowingGlobal')}
            </span>
            {curNodeShape && (
              <button
                type="button"
                onClick={() => setTopicStyle(targetIds, { shape: undefined })}
                className="hover:underline font-medium shrink-0 cursor-pointer"
                style={{ color: 'var(--wb-accent)' }}
              >
                {t('styleTab.lineFollowGlobal')}
              </button>
            )}
          </div>
        )}
      </CollapsibleSection>

      {/* Fill Color */}
      <CollapsibleSection
        sectionId="style.fillColor"
        title={t('styleTab.fillColor')}
        defaultCollapsed={false}
        summary={
          topic.style?.fill ? (
            <span className="inline-flex items-center gap-1">
              <span
                className="w-2.5 h-2.5 rounded-full border border-black/15 inline-block"
                style={{ background: topic.style.fill }}
              />
            </span>
          ) : undefined
        }
      >
        <div className="flex items-center justify-between gap-1.5">
          {FILL_SWATCHES.map((color) => (
            <button
              key={color}
              onClick={() => setTopicStyle(targetIds, { fill: color })}
              className="w-[26px] h-[26px] rounded-full border border-black/15 transition-transform hover:scale-110 shrink-0"
              style={{ background: color }}
            />
          ))}
          <label
            className="w-[26px] h-[26px] rounded-full border flex items-center justify-center cursor-pointer shrink-0"
            style={{ borderColor: 'var(--wb-border-strong)', color: 'var(--wb-text-secondary)' }}
            title={t('styleTab.customColor')}
          >
            <Pipette size={13} />
            <input
              type="color"
              value={topic.style?.fill || '#007aff'}
              onChange={(e) => setTopicStyle(targetIds, { fill: e.target.value })}
              className="sr-only"
            />
          </label>
        </div>
      </CollapsibleSection>

      {/* Border Width, Dash & Color */}
      <CollapsibleSection
        sectionId="style.borderStyle"
        title={t('styleTab.borderStyle')}
        defaultCollapsed={true}
        summary={currentBorderSummary}
      >
        <div className="flex items-center gap-1.5">
          <div className="flex-1 grid grid-cols-4 gap-1">
            {borderWidths.map((bw) => {
              const active = curStrokeWidth === bw.value;
              return (
                <button
                  key={bw.value}
                  onClick={() => setTopicStyle(targetIds, { strokeWidth: bw.value })}
                  className="wb-btn h-8 rounded-ctl border text-[12px] font-medium"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'transparent',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {bw.label}
                </button>
              );
            })}
          </div>
          <button
            onClick={() =>
              setTopicStyle(targetIds, {
                strokeDasharray: curStrokeDashed ? undefined : '5 3'
              })
            }
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium shrink-0"
            style={{
              borderColor: curStrokeDashed ? 'var(--wb-accent)' : 'var(--wb-border)',
              background: curStrokeDashed ? 'var(--wb-accent-soft)' : 'transparent',
              color: curStrokeDashed ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            {curStrokeDashed ? t('styleTab.relDashed') : t('styleTab.relSolid')}
          </button>
          <label
            className="w-8 h-8 rounded-ctl border flex items-center justify-center cursor-pointer shrink-0"
            style={{ borderColor: 'var(--wb-border-strong)' }}
            title={t('styleTab.customColor')}
          >
            <span
              className="w-4 h-4 rounded-full border border-black/15"
              style={{ background: topic.style?.stroke || '#007aff' }}
            />
            <input
              type="color"
              value={topic.style?.stroke || '#007aff'}
              onChange={(e) => setTopicStyle(targetIds, { stroke: e.target.value })}
              className="sr-only"
            />
          </label>
        </div>
      </CollapsibleSection>

      {/* Typography & Text Color */}
      <CollapsibleSection
        sectionId="style.typography"
        title={t('styleTab.typography')}
        defaultCollapsed={false}
        summary={`${Math.round(curFontSize)}px`}
        bodyClassName="pt-2.5 space-y-3"
      >
        <div className="flex items-center gap-1.5">
          <div className="flex-1 flex items-center justify-between rounded-ctl border overflow-hidden h-9" style={{ borderColor: 'var(--wb-border)' }}>
            <button
              onClick={() => setTopicStyle(targetIds, { fontSize: Math.max(10, curFontSize - 1) })}
              className="wb-btn w-8 h-full flex items-center justify-center"
            >
              <Minus size={14} />
            </button>
            <span className="wb-num px-1.5 text-[13px] font-mono font-medium">{Math.round(curFontSize)}px</span>
            <button
              onClick={() => setTopicStyle(targetIds, { fontSize: Math.min(30, curFontSize + 1) })}
              className="wb-btn w-8 h-full flex items-center justify-center"
            >
              <Plus size={14} />
            </button>
          </div>
          <button
            onClick={() => setTopicStyle(targetIds, { fontWeight: isBold ? 'normal' : 'bold' })}
            className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center shrink-0"
            style={{
              borderColor: isBold ? 'var(--wb-accent)' : 'var(--wb-border)',
              background: isBold ? 'var(--wb-accent-soft)' : 'transparent',
              color: isBold ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            <Bold size={15} />
          </button>
          <button
            onClick={() =>
              setTopicStyle(targetIds, {
                fontStyle: topic.style?.fontStyle === 'italic' ? 'normal' : 'italic'
              })
            }
            className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center shrink-0"
            style={{
              borderColor: topic.style?.fontStyle === 'italic' ? 'var(--wb-accent)' : 'var(--wb-border)',
              background: topic.style?.fontStyle === 'italic' ? 'var(--wb-accent-soft)' : 'transparent',
              color: topic.style?.fontStyle === 'italic' ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
            }}
          >
            <Italic size={15} />
          </button>
          <button
            onClick={() =>
              setTopicStyle(targetIds, {
                textDecoration:
                  topic.style?.textDecoration === 'underline' ? 'none' : 'underline'
              })
            }
            className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center shrink-0"
            style={{
              borderColor:
                topic.style?.textDecoration === 'underline' ? 'var(--wb-accent)' : 'var(--wb-border)',
              background:
                topic.style?.textDecoration === 'underline' ? 'var(--wb-accent-soft)' : 'transparent',
              color:
                topic.style?.textDecoration === 'underline'
                  ? 'var(--wb-accent)'
                  : 'var(--wb-text-secondary)'
            }}
          >
            <Underline size={15} />
          </button>
          <button
            onClick={() =>
              setTopicStyle(targetIds, {
                textDecoration:
                  topic.style?.textDecoration === 'line-through' ? 'none' : 'line-through'
              })
            }
            className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center shrink-0"
            style={{
              borderColor:
                topic.style?.textDecoration === 'line-through' ? 'var(--wb-accent)' : 'var(--wb-border)',
              background:
                topic.style?.textDecoration === 'line-through' ? 'var(--wb-accent-soft)' : 'transparent',
              color:
                topic.style?.textDecoration === 'line-through'
                  ? 'var(--wb-accent)'
                  : 'var(--wb-text-secondary)'
            }}
          >
            <Strikethrough size={15} />
          </button>
        </div>

        {/* Text Color */}
        <div>
          <div className="text-[12.5px] font-medium mb-2" style={{ color: 'var(--wb-text-muted)' }}>
            {t('styleTab.textColor')}
          </div>
          <div className="flex items-center justify-between gap-1.5">
            {TEXT_SWATCHES.map((color) => (
              <button
                key={color}
                onClick={() => setTopicStyle(targetIds, { textColor: color })}
                className="w-[26px] h-[26px] rounded-full border border-black/15 transition-transform hover:scale-110 shrink-0"
                style={{ background: color }}
              />
            ))}
            <label
              className="w-[26px] h-[26px] rounded-full border flex items-center justify-center cursor-pointer shrink-0"
              style={{ borderColor: 'var(--wb-border-strong)', color: 'var(--wb-text-secondary)' }}
              title={t('styleTab.customColor')}
            >
              <Pipette size={13} />
              <input
                type="color"
                value={topic.style?.textColor || '#0f172a'}
                onChange={(e) => setTopicStyle(targetIds, { textColor: e.target.value })}
                className="sr-only"
              />
            </label>
          </div>
        </div>

        {/* Max Wrap Width */}
        <div className="pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--wb-border)' }}>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-medium" style={{ color: 'var(--wb-text-muted)' }}>
              {t('styleTab.maxWidth')}
            </span>
            <div className="flex items-center gap-1.5">
              <span className="wb-num text-[12px] font-mono font-medium" style={{ color: 'var(--wb-text-secondary)' }}>
                {topic.style?.maxWidth !== undefined
                  ? `${clampNodeMaxWidth(topic.style.maxWidth)}px`
                  : t('styleTab.maxWidthAuto')}
              </span>
              {topic.style?.maxWidth !== undefined && (
                <button
                  type="button"
                  onClick={() => setTopicStyle(targetIds, { maxWidth: undefined })}
                  className="wb-btn h-6 px-1.5 rounded-chip text-[11px] font-medium flex items-center gap-0.5"
                  style={{ color: 'var(--wb-accent)' }}
                  title={t('styleTab.maxWidthReset')}
                >
                  <RotateCcw size={11} />
                  <span>{t('styleTab.maxWidthReset')}</span>
                </button>
              )}
            </div>
          </div>
          <input
            type="range"
            min={MIN_NODE_MAX_WIDTH}
            max={MAX_NODE_MAX_WIDTH}
            step={10}
            value={clampNodeMaxWidth(topic.style?.maxWidth)}
            onChange={(e) => setTopicStyle(targetIds, { maxWidth: Number(e.target.value) })}
            aria-label={t('styleTab.maxWidth')}
            className="wb-range w-full"
          />
        </div>
      </CollapsibleSection>

      {/* Branch Line Style (Defaults to Global; Single-Node selectable separately) */}
      <CollapsibleSection
        sectionId="style.branchLine"
        title={t('styleTab.branchLine')}
        defaultCollapsed={false}
        summary={branchLineSummary}
        bodyClassName="pt-2.5 space-y-2.5"
      >
        <FluidSegmentedControl
          variant="rounded"
          size="xs"
          fullWidth
          value={lineStyleScope}
          onChange={setLineStyleScope}
          options={[
            { id: 'global', label: t('styleTab.lineScopeGlobal') },
            {
              id: 'node',
              label: curNodeLineStyle
                ? `${t('styleTab.lineScopeNode')} •`
                : t('styleTab.lineScopeNode')
            }
          ]}
        />

        {lineStyleScope === 'node' && nonRootTargetIds.length === 0 ? (
          <div
            className="px-2.5 py-2 rounded-ctl border text-[12px] leading-relaxed"
            style={{
              background: 'var(--wb-well)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-text-muted)'
            }}
          >
            {t('styleTab.lineRootNoIncoming')}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-1.5">
            {lineStyles.map((ls) => {
              const active =
                lineStyleScope === 'global'
                  ? effectiveGlobalLineStyle === ls.id
                  : curNodeLineStyle === ls.id;
              return (
                <button
                  key={ls.id}
                  type="button"
                  onClick={() => {
                    if (lineStyleScope === 'global') {
                      setSheetConfig({ lineStyle: ls.id });
                    } else if (nonRootTargetIds.length > 0) {
                      setTopicStyle(nonRootTargetIds, { lineStyle: ls.id });
                    }
                  }}
                  className="wb-btn py-2 px-1.5 rounded-ctl border text-[11.5px] font-medium flex flex-col items-center justify-center gap-1"
                  style={{
                    borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: active ? 'var(--wb-accent-soft)' : 'transparent',
                    color: active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  <LineStylePreviewGlyph styleId={ls.id} />
                  <span className="truncate max-w-full">{ls.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Scope status & reset helpers */}
        {lineStyleScope === 'global' ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span style={{ color: 'var(--wb-text-muted)' }}>
                {effectiveGlobalLineStyle
                  ? `${t('styleTab.lineScopeGlobal')}: ${getLineStyleLabel(effectiveGlobalLineStyle)}`
                  : t('styleTab.lineFollowingTheme')}
              </span>
              {effectiveGlobalLineStyle && (
                <button
                  type="button"
                  onClick={() => setSheetConfig({ lineStyle: undefined })}
                  className="hover:underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('styleTab.lineFollowTheme')}
                </button>
              )}
            </div>
            {nodeLineStyleOverrideCount > 0 && (
              <div
                className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-ctl border text-[11.5px]"
                style={{ background: 'var(--wb-well)', borderColor: 'var(--wb-border)' }}
              >
                <span className="truncate" style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('styleTab.lineNodeOverrideCount', { count: nodeLineStyleOverrideCount })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const count = clearAllNodeLineStyles();
                    if (count > 0) {
                      showToast(t('toasts.lineOverridesCleared', { count }));
                    }
                  }}
                  className="hover:underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('styleTab.lineClearOverrides')}
                </button>
              </div>
            )}
          </div>
        ) : (
          nonRootTargetIds.length > 0 && (
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span style={{ color: 'var(--wb-text-muted)' }}>
                {curNodeLineStyle
                  ? `${t('styleTab.lineScopeNode')}: ${getLineStyleLabel(curNodeLineStyle)}`
                  : t('styleTab.lineFollowingGlobal')}
              </span>
              {curNodeLineStyle && (
                <button
                  type="button"
                  onClick={() => setTopicStyle(nonRootTargetIds, { lineStyle: undefined })}
                  className="hover:underline font-medium shrink-0 cursor-pointer"
                  style={{ color: 'var(--wb-accent)' }}
                >
                  {t('styleTab.lineFollowGlobal')}
                </button>
              )}
            </div>
          )
        )}
      </CollapsibleSection>

      {/* Boundary & Summary */}
      <CollapsibleSection
        sectionId="style.boundaryAndSummary"
        title={t('styleTab.boundaryAndSummary')}
        defaultCollapsed={true}
      >
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={toggleBoundaryOnSelected}
            className="wb-btn h-9 px-3 rounded-ctl border text-[13px] font-medium flex items-center justify-center gap-1.5"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <BoxSelect size={15} />
            <span>{t('styleTab.boundarySwitch')}</span>
          </button>
          <button
            onClick={toggleSummaryOnSelected}
            className="wb-btn h-9 px-3 rounded-ctl border text-[13px] font-medium flex items-center justify-center gap-1.5"
            style={{ borderColor: 'var(--wb-border)' }}
          >
            <Braces size={15} />
            <span>{t('styleTab.summarySwitch')}</span>
          </button>
        </div>
      </CollapsibleSection>

      {/* Labels */}
      <CollapsibleSection
        sectionId="style.labels"
        title={t('styleTab.labelsSection')}
        defaultCollapsed={true}
        summary={(topic.labels || []).length > 0 ? String((topic.labels || []).length) : undefined}
        bodyClassName="pt-2.5 space-y-2.5"
      >
        {(topic.labels || []).length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {(topic.labels || []).map((lb, idx) => (
              <span
                key={idx}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-chip text-[12px] font-medium"
                style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
              >
                {lb}
                <button onClick={() => removeLabel(topic.id, idx)} className="hover:opacity-70 flex items-center">
                  <X size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter' && labelInput.trim()) {
                e.preventDefault();
                e.stopPropagation();
                addLabel(topic.id, labelInput);
                setLabelInput('');
              }
            }}
            placeholder={t('styleTab.labelPlaceholder')}
            className="wb-input flex-1 min-w-0 h-9 px-3 text-[13px]"
          />
          <button
            onClick={() => {
              if (labelInput.trim()) {
                addLabel(topic.id, labelInput);
                setLabelInput('');
              }
            }}
            className="wb-primary-btn h-9 px-3.5 rounded-ctl text-[13px] font-medium shrink-0"
          >
            {t('common.add')}
          </button>
        </div>
      </CollapsibleSection>

      {/* Incoming Backlinks */}
      {backlinks.length > 0 && (
        <CollapsibleSection
          sectionId="style.backlinks"
          title={t('styleTab.backlinksSection', { count: backlinks.length })}
          defaultCollapsed={false}
          summary={String(backlinks.length)}
          bodyClassName="pt-2 space-y-1"
        >
          <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
            {backlinks.map((bl) => {
              const pathLabel =
                bl.breadcrumb.length > 0
                  ? `${bl.sourceSheetTitle} › ${bl.breadcrumb.join(' › ')}`
                  : bl.sourceSheetTitle;
              return (
                <button
                  key={`${bl.sourceSheetId}::${bl.sourceTopicId}`}
                  type="button"
                  onClick={() =>
                    navigateToTopicLink(`${bl.sourceSheetId}#${bl.sourceTopicId}`)
                  }
                  title={t('styleTab.backlinksJumpHint')}
                  className="wb-btn w-full px-2.5 py-1.5 rounded-ctl border text-left flex items-center justify-between gap-2 transition-colors"
                  style={{
                    borderColor: 'var(--wb-border)',
                    background: 'var(--wb-well)'
                  }}
                >
                  <div className="flex items-start gap-2 min-w-0">
                    <CornerUpLeft
                      size={13}
                      className="shrink-0 mt-0.5"
                      style={{ color: 'var(--wb-accent)' }}
                    />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-medium truncate">
                        {bl.sourceTitle}
                      </div>
                      <div
                        className="text-[11px] truncate"
                        style={{ color: 'var(--wb-text-muted)' }}
                      >
                        {pathLabel}
                      </div>
                    </div>
                  </div>
                  <ArrowUpRight
                    size={13}
                    className="shrink-0 opacity-60"
                    style={{ color: 'var(--wb-text-secondary)' }}
                  />
                </button>
              );
            })}
          </div>
        </CollapsibleSection>
      )}
    </div>
  );
};
