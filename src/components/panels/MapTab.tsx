import React from 'react';
import { Moon, Palette, Plus, SlidersHorizontal } from 'lucide-react';
import { getLocalizedStructureName, getLocalizedThemeMeta, useI18n } from '../../core/i18n';
import type {
  LayoutDensity,
  LineStyle,
  NodeShape,
  NumberingFormat,
  StructureType
} from '../../core/model/types';
import { getAllThemes } from '../../core/themes/presets';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { CollapsibleSection } from '../common/CollapsibleSection';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { SelectControl } from '../common/SelectControl';
import { StructureMiniSvg } from '../common/StructureMiniSvg';
import { SwitchControl } from '../common/SwitchControl';

const GLOBAL_STRUCTURE_IDS: StructureType[] = [
  'mind-map',
  'logic-right',
  'logic-left',
  'org-down',
  'org-up',
  'tree-right',
  'brace-right',
  'tree-table',
  'quadrant',
  'matrix',
  'fishbone-left',
  'fishbone-right',
  'timeline-horizontal',
  'timeline-vertical'
];

export const MapTab: React.FC = () => {
  const { locale, t } = useI18n();
  const workbook = useWorkbookStore((s) => s.workbook);
  const setTopicStructure = useWorkbookStore((s) => s.setTopicStructure);
  const setSheetConfig = useWorkbookStore((s) => s.setSheetConfig);
  const openModal = useUIStore((s) => s.openModal);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const currentStructure = sheet.rootTopic.structure || 'mind-map';
  const themes = getAllThemes();
  const activeTheme = themes.find((th) => th.id === sheet.themeId);
  const activeThemeName = activeTheme ? getLocalizedThemeMeta(activeTheme, locale).name : undefined;

  return (
    <div className="min-h-full flex flex-col gap-3">
      {/* Structure */}
      <CollapsibleSection
        sectionId="map.structure"
        title={t('mapTab.structure')}
        defaultCollapsed={false}
        noDivider
        summary={getLocalizedStructureName(currentStructure, locale)}
      >
        <div className="grid grid-cols-2 gap-2">
          {GLOBAL_STRUCTURE_IDS.map((stId, idx) => {
            const active = currentStructure === stId;
            const isFullSpan = idx === GLOBAL_STRUCTURE_IDS.length - 1 && GLOBAL_STRUCTURE_IDS.length % 2 === 1;
            return (
              <button
                key={stId}
                onClick={() => setTopicStructure(sheet.rootTopic.id, stId)}
                className={`wb-btn rounded-ctl border font-medium flex items-center justify-center ${
                  isFullSpan
                    ? 'col-span-2 flex-row gap-2.5 px-3 py-2.5 text-[13px]'
                    : 'flex-col gap-1.5 px-2 py-2.5 text-[12.5px] text-center'
                }`}
                style={{
                  borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: active ? 'var(--wb-accent-soft)' : 'transparent',
                  color: active ? 'var(--wb-accent)' : 'var(--wb-text)'
                }}
              >
                <StructureMiniSvg
                  structure={stId}
                  width={isFullSpan ? 40 : 44}
                  height={24}
                  accent={active ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'}
                />
                <span className="truncate max-w-full">{getLocalizedStructureName(stId, locale)}</span>
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      {/* Document Toggles */}
      <CollapsibleSection
        sectionId="map.displayOptions"
        title={t('mapTab.displayOptions')}
        defaultCollapsed={false}
      >
        <div className="wb-card rounded-card p-3.5 space-y-3 text-[13.5px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">{t('mapTab.rainbowBranches')}</span>
            <SwitchControl
              checked={sheet.rainbowBranches !== false}
              onChange={(next) => setSheetConfig({ rainbowBranches: next })}
              ariaLabel={t('mapTab.rainbowBranches')}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="font-medium">{t('mapTab.taperedLines')}</span>
            <SwitchControl
              checked={Boolean(sheet.taperedLines)}
              onChange={(next) =>
                setSheetConfig({
                  taperedLines: next,
                  ...(next && sheet.lineStyle === 'bezier' ? { lineStyle: undefined } : {})
                })
              }
              ariaLabel={t('mapTab.taperedLines')}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="font-medium">{t('mapTab.sketchMode')}</span>
            <SwitchControl
              checked={Boolean(sheet.sketchMode)}
              onChange={(next) => setSheetConfig({ sketchMode: next })}
              ariaLabel={t('mapTab.sketchMode')}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="font-medium shrink-0">{t('mapTab.defaultNodeShape')}</span>
            <SelectControl
              value={sheet.nodeShape || 'inherit'}
              onChange={(val) =>
                setSheetConfig({ nodeShape: val === 'inherit' ? undefined : (val as NodeShape) })
              }
              className="h-7 px-2 text-[12px] max-w-[144px]"
              ariaLabel={t('mapTab.defaultNodeShape')}
              align="right"
              menuMinWidth={148}
              options={[
                { value: 'inherit', label: t('mapTab.lineStyleFollowTheme') },
                { value: 'rounded-rect', label: t('styleTab.shapeRounded') },
                { value: 'capsule', label: t('styleTab.shapeCapsule') },
                { value: 'rect', label: t('styleTab.shapeRect') },
                { value: 'ellipse', label: t('styleTab.shapeEllipse') },
                { value: 'diamond', label: t('styleTab.shapeDiamond') },
                { value: 'underline', label: t('styleTab.shapeUnderline') },
                { value: 'none', label: t('styleTab.shapeNone') }
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="font-medium shrink-0">{t('mapTab.defaultLineStyle')}</span>
            <SelectControl
              value={sheet.lineStyle || 'inherit'}
              onChange={(val) =>
                setSheetConfig({ lineStyle: val === 'inherit' ? undefined : (val as LineStyle) })
              }
              className="h-7 px-2 text-[12px] max-w-[144px]"
              ariaLabel={t('mapTab.defaultLineStyle')}
              align="right"
              menuMinWidth={148}
              options={[
                { value: 'inherit', label: t('mapTab.lineStyleFollowTheme') },
                { value: 'bezier', label: t('styleTab.lineBezier') },
                { value: 'curve-tapered', label: t('styleTab.lineTapered') },
                { value: 'arc', label: t('styleTab.lineArc') },
                { value: 'rounded-elbow', label: t('styleTab.lineRoundedElbow') },
                { value: 'polyline', label: t('styleTab.linePolyline') },
                { value: 'chamfer', label: t('styleTab.lineChamfer') },
                { value: 'straight', label: t('styleTab.lineStraight') },
                { value: 'dashed', label: t('styleTab.lineDashed') },
                { value: 'dotted', label: t('styleTab.lineDotted') }
              ]}
            />
          </div>
          <div className="flex items-center justify-between gap-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <span className="font-medium shrink-0">{t('mapTab.autoNumbering')}</span>
            <SelectControl
              value={sheet.autoNumbering || 'none'}
              onChange={(val) => setSheetConfig({ autoNumbering: val as NumberingFormat })}
              className="h-7 px-2 text-[12px] max-w-[136px]"
              ariaLabel={t('mapTab.autoNumbering')}
              align="right"
              menuMinWidth={136}
              options={[
                { value: 'none', label: t('mapTab.numberingNone') },
                { value: 'decimal', label: t('mapTab.numberingDecimal') },
                { value: 'roman', label: t('mapTab.numberingRoman') },
                { value: 'alpha', label: t('mapTab.numberingAlpha') }
              ]}
            />
          </div>
          <div className="space-y-2 pt-2.5 border-t" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="font-medium">{t('mapTab.layoutDensity')}</div>
            <FluidSegmentedControl<LayoutDensity>
              variant="rounded"
              size="xs"
              fullWidth
              value={sheet.layoutDensity || 'normal'}
              onChange={(val) => setSheetConfig({ layoutDensity: val })}
              options={[
                { id: 'compact', label: t('mapTab.densityCompact') },
                { id: 'normal', label: t('mapTab.densityNormal') },
                { id: 'relaxed', label: t('mapTab.densityRelaxed') }
              ]}
            />
          </div>
        </div>
      </CollapsibleSection>

      {/* Themes */}
      <CollapsibleSection
        sectionId="map.themes"
        title={t('mapTab.themes', { count: themes.length })}
        defaultCollapsed={true}
        summary={activeThemeName}
        headerExtra={
          <button
            type="button"
            onClick={() => openModal('themeEditor')}
            className="wb-btn h-7 px-2 rounded-ctl text-[12px] font-medium flex items-center gap-1"
            style={{ color: 'var(--wb-accent)' }}
          >
            <Plus size={13} />
            <Palette size={12.5} />
            <span>{t('mapTab.customTheme')}</span>
          </button>
        }
      >
        <div className="space-y-2">
          {themes.map((th) => {
            const active = sheet.themeId === th.id;
            const meta = getLocalizedThemeMeta(th, locale);
            return (
              <button
                key={th.id}
                onClick={() => setSheetConfig({ themeId: th.id, backgroundColor: undefined })}
                className="wb-btn w-full p-3 rounded-card border text-left flex items-center justify-between gap-2.5"
                style={{
                  borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: active ? 'var(--wb-accent-soft)' : 'transparent'
                }}
              >
                <div className="min-w-0">
                  <div className="text-[13.5px] font-semibold truncate flex items-center gap-1.5">
                    <span className="truncate">{meta.name}</span>
                    {th.isDarkCanvas && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-chip text-[11px] font-medium shrink-0"
                        style={{
                          background: 'var(--wb-surface-muted)',
                          color: 'var(--wb-text-secondary)'
                        }}
                      >
                        <Moon size={11} />
                        {t('mapTab.darkBadge')}
                      </span>
                    )}
                  </div>
                  <div className="text-[12px] truncate mt-0.5" style={{ color: 'var(--wb-text-muted)' }}>
                    {meta.description}
                  </div>
                </div>
                <div className="flex -space-x-1 shrink-0">
                  {th.palette.slice(0, 4).map((c, idx) => (
                    <span
                      key={idx}
                      className="w-4 h-4 rounded-full border border-white/60"
                      style={{ background: c }}
                    />
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </CollapsibleSection>

      {/* General Settings Entry */}
      <div className="mt-auto pt-3 border-t" style={{ borderColor: 'var(--wb-border)' }}>
        <button
          onClick={() => openModal('settings')}
          className="wb-secondary-btn w-full h-9 px-3 rounded-ctl text-[13.5px] font-medium flex items-center justify-center gap-1.5"
        >
          <SlidersHorizontal size={15} />
          <span>{t('mapTab.openSettings')}</span>
        </button>
      </div>
    </div>
  );
};
