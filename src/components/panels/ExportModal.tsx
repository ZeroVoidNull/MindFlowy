import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Copy,
  Download,
  FileText,
  GitBranch,
  Image as ImageIcon,
  Layers,
  Network,
  Puzzle
} from 'lucide-react';
import { getLocalizedExporterMeta, useI18n } from '../../core/i18n';
import { codecRegistry, type RegisteredExporter } from '../../core/io/codecRegistry';
import { copyLayoutAsPNGToClipboard, exportLayoutToSVG } from '../../core/io/imageExporter';
import {
  buildBatchSheetFileNames,
  buildScopedExportSheet,
  exportAllSheetsAsZip,
  sanitizeExportFileName,
  supportsBatchZipExport,
  supportsBranchExport,
  type ExportScope
} from '../../core/io/scopedExport';
import { computeSheetLayout } from '../../core/layout/engine';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { getPlatformAdapter } from '../../platform';
import { useMarkerStore } from '../../store/useMarkerStore';
import { usePluginStore } from '../../store/usePluginStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SwitchControl } from '../common/SwitchControl';

function getExporterCategoryIcon(category: RegisteredExporter['category']): React.ReactNode {
  if (category === 'mindmap') return <Network size={15} className="shrink-0 opacity-75" />;
  if (category === 'image') return <ImageIcon size={15} className="shrink-0 opacity-75" />;
  if (category === 'document') return <FileText size={15} className="shrink-0 opacity-75" />;
  return <Puzzle size={15} className="shrink-0 opacity-75" />;
}

export const ExportModal: React.FC = () => {
  const { locale, t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);
  const mmIncludeHookDefault = useUIStore((s) => s.mmIncludeHookDefault);
  const workbench = useUIStore((s) => s.workbench);
  const canvasDarkSync = useUIStore((s) => s.canvasDarkSync);
  const drillRootTopicId = useUIStore((s) => s.drillRootTopicId);

  const workbook = useWorkbookStore((s) => s.workbook);
  const docTitle = useWorkbookStore((s) => s.docTitle);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);
  usePluginStore((s) => s.plugins); // re-render if plugin codecs change

  const sheet = getActiveSheetFromWorkbook(workbook);
  const isDarkCanvasActive = workbench === 'dark' && canvasDarkSync && !sheet.backgroundColor;

  const [selectedId, setSelectedId] = useState('mm');
  const [exportScope, setExportScope] = useState<ExportScope>('sheet');
  const [mmIncludeHook, setMmIncludeHook] = useState(mmIncludeHookDefault);
  const [pngScale, setPngScale] = useState(2);
  const [pngTransparent, setPngTransparent] = useState(false);
  const [exportDarkCanvas, setExportDarkCanvas] = useState(isDarkCanvasActive);
  const [watermarkEnabled, setWatermarkEnabled] = useState(false);
  const [watermarkText, setWatermarkText] = useState('MindFlowy');
  const [watermarkOpacity, setWatermarkOpacity] = useState(0.12);
  const [mdMode, setMdMode] = useState<'heading' | 'list'>('heading');
  const [encryptPassword, setEncryptPassword] = useState('');
  const [encryptHint, setEncryptHint] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (activeModal === 'exportCenter') {
      setExportScope('sheet');
      setMmIncludeHook(mmIncludeHookDefault);
      setExportDarkCanvas(isDarkCanvasActive);
    }
  }, [activeModal, mmIncludeHookDefault, isDarkCanvasActive]);

  const exporters = useMemo(() => codecRegistry.getAllExporters(), [activeModal]);
  const activeExp: RegisteredExporter =
    exporters.find((e) => e.id === selectedId) || exporters[0];
  const activeExpMeta = getLocalizedExporterMeta(activeExp, locale);

  const mergedGroups = useMemo(
    () => mergeMarkerGroups(workbook.embeddedCustomMarkers || [], userGroups, pluginGroups),
    [workbook.embeddedCustomMarkers, userGroups, pluginGroups]
  );
  const customMarkers = useMemo(() => mergedGroups.flatMap((g) => g.markers), [mergedGroups]);

  // Resolve branch root candidate: prefer a selected non-root topic, else current drilled topic
  const branchCandidateTopic = useMemo(() => {
    const primarySelectedId = selectedTopicIds[0];
    if (primarySelectedId && primarySelectedId !== sheet.rootTopic.id) {
      const found = findTopicWithParent(sheet.rootTopic, primarySelectedId);
      if (found) return found.topic;
    }
    if (drillRootTopicId && drillRootTopicId !== sheet.rootTopic.id) {
      const found = findTopicWithParent(sheet.rootTopic, drillRootTopicId);
      if (found) return found.topic;
    }
    return null;
  }, [selectedTopicIds, drillRootTopicId, sheet.rootTopic]);

  const formatSupportsBranch = supportsBranchExport(activeExp.id);
  const canBranchExport = formatSupportsBranch && Boolean(branchCandidateTopic);
  const canBatchZipExport = supportsBatchZipExport(activeExp.id, workbook.sheets.length);
  const showScopeSelector = formatSupportsBranch || canBatchZipExport;

  const effectiveScope: ExportScope =
    exportScope === 'branch' && canBranchExport
      ? 'branch'
      : exportScope === 'all-sheets-zip' && canBatchZipExport
        ? 'all-sheets-zip'
        : 'sheet';

  const scopedSheetResult = useMemo(() => {
    if (effectiveScope === 'branch' && branchCandidateTopic) {
      return buildScopedExportSheet(sheet, branchCandidateTopic.id);
    }
    return { sheet, isScopedBranch: false, rootTopicTitle: sheet.rootTopic.title };
  }, [effectiveScope, branchCandidateTopic, sheet]);

  const targetSheet = scopedSheetResult.sheet;

  const exporterOptions = useMemo(
    () => ({
      mmIncludeHook,
      pngScale,
      pngTransparent,
      svgTransparent: pngTransparent,
      adaptDarkCanvas: exportDarkCanvas,
      watermark: watermarkEnabled
        ? { enabled: true, text: watermarkText, opacity: watermarkOpacity }
        : undefined,
      mdMode,
      encryptPassword,
      encryptHint
    }),
    [
      mmIncludeHook,
      pngScale,
      pngTransparent,
      exportDarkCanvas,
      watermarkEnabled,
      watermarkText,
      watermarkOpacity,
      mdMode,
      encryptPassword,
      encryptHint
    ]
  );

  useEffect(() => {
    if (activeModal !== 'exportCenter') return;
    let cancelled = false;
    const generatePreview = async () => {
      try {
        if (effectiveScope === 'all-sheets-zip') {
          const names = buildBatchSheetFileNames(workbook.sheets, activeExp.ext);
          const filesList = names.map((n) => `- ${n}`).join('\n');
          if (!cancelled) {
            setPreviewText(
              t('export.previewBatchZip', {
                count: workbook.sheets.length,
                ext: activeExp.ext,
                files: filesList
              })
            );
          }
          return;
        }
        if (activeExp.id === 'png') {
          const layout = computeSheetLayout(targetSheet, {
            customMarkers,
            adaptDarkCanvas: exportDarkCanvas
          });
          const pw = Math.ceil((layout.bounds.maxX - layout.bounds.minX + 56) * pngScale);
          const ph = Math.ceil((layout.bounds.maxY - layout.bounds.minY + 56) * pngScale);
          const bgLabel = pngTransparent
            ? t('export.previewPngBgTransparent')
            : exportDarkCanvas
              ? t('export.previewPngBgDark')
              : t('export.previewPngBgTheme');
          if (!cancelled) {
            setPreviewText(
              t('export.previewPng', {
                width: pw,
                height: ph,
                scale: pngScale,
                bg: bgLabel,
                sheet: targetSheet.title
              })
            );
          }
          return;
        }
        if (activeExp.id === 'pdf') {
          if (!cancelled) {
            setPreviewText(t('export.previewPdf'));
          }
          return;
        }
        if (activeExp.id === 'xmind') {
          if (!cancelled) {
            setPreviewText(
              t('export.previewXmind', {
                sheets: workbook.sheets.length,
                groups: mergedGroups.length,
                resources: Object.keys(workbook.resources || {}).length
              })
            );
          }
          return;
        }
        if (activeExp.id === 'docx') {
          if (!cancelled) {
            setPreviewText(t('export.previewDocx'));
          }
          return;
        }
        if (activeExp.id === 'pptx') {
          if (!cancelled) {
            setPreviewText(t('export.previewPptx'));
          }
          return;
        }
        if (activeExp.id === 'mfenc') {
          if (!cancelled) {
            setPreviewText(t('export.previewEncrypted'));
          }
          return;
        }
        const out = await activeExp.export(workbook, targetSheet, {
          customMarkers,
          customGroups: mergedGroups,
          options: exporterOptions
        });
        if (!cancelled && typeof out === 'string') {
          setPreviewText(
            out.length > 2600 ? out.slice(0, 2600) + t('export.previewTruncated') : out
          );
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewText(
            t('export.previewFailed', {
              err: err instanceof Error ? err.message : String(err)
            })
          );
        }
      }
    };
    void generatePreview();
    return () => {
      cancelled = true;
    };
  }, [
    activeExp,
    activeModal,
    customMarkers,
    effectiveScope,
    exportDarkCanvas,
    exporterOptions,
    mergedGroups,
    pngScale,
    pngTransparent,
    t,
    targetSheet,
    workbook
  ]);

  if (activeModal !== 'exportCenter') return null;

  const grouped: Array<{ label: string; items: RegisteredExporter[] }> = [
    { label: t('export.catMindmap'), items: exporters.filter((e) => e.category === 'mindmap') },
    { label: t('export.catImage'), items: exporters.filter((e) => e.category === 'image') },
    { label: t('export.catDocument'), items: exporters.filter((e) => e.category === 'document') },
    { label: t('export.catPlugin'), items: exporters.filter((e) => e.category === 'plugin') }
  ].filter((g) => g.items.length > 0);

  const exportExtDisplay = effectiveScope === 'all-sheets-zip' ? '.zip' : activeExp.ext;

  const handleRunExport = async () => {
    setExporting(true);
    try {
      const adapter = getPlatformAdapter();

      if (effectiveScope === 'all-sheets-zip') {
        const archive = await exportAllSheetsAsZip(workbook, {
          exporter: activeExp,
          docTitle,
          customMarkers,
          customGroups: mergedGroups,
          exporterOptions
        });
        const baseName = `${docTitle}-sheets`;
        const ok = await adapter.exportOtherFile(baseName, archive.bytes, {
          ext: '.zip',
          mimeType: 'application/zip',
          filterName: t('export.zipFilterName')
        });
        if (ok) {
          closeModal();
          showToast(t('toasts.exportedFile', { name: `${baseName}.zip` }));
        }
        return;
      }

      const exportBaseName =
        effectiveScope === 'branch' && scopedSheetResult.isScopedBranch
          ? `${docTitle}-${sanitizeExportFileName(targetSheet.rootTopic.title, 'branch')}`
          : docTitle;

      if (activeExp.id === 'pdf') {
        const layout = computeSheetLayout(targetSheet, {
          customMarkers,
          adaptDarkCanvas: exportDarkCanvas
        });
        const svgMarkup = exportLayoutToSVG(targetSheet, layout, {
          customMarkers,
          resources: workbook.resources,
          adaptDarkCanvas: exportDarkCanvas
        });
        const ok = await adapter.exportPDF(exportBaseName, svgMarkup);
        if (ok) {
          closeModal();
          showToast(t('toasts.pdfExported', { name: `${exportBaseName}.pdf` }));
        }
        return;
      }

      const data = await activeExp.export(workbook, targetSheet, {
        customMarkers,
        customGroups: mergedGroups,
        options: exporterOptions
      });
      const ok = await adapter.exportOtherFile(exportBaseName, data, {
        ext: activeExp.ext,
        mimeType: activeExp.mimeType,
        filterName: activeExpMeta.name
      });
      if (ok) {
        closeModal();
        showToast(t('toasts.exportedFile', { name: `${exportBaseName}${activeExp.ext}` }));
      }
    } catch (err) {
      showToast(
        t('toasts.exportFailed', {
          err: err instanceof Error ? err.message : String(err)
        })
      );
    } finally {
      setExporting(false);
    }
  };

  return (
    <ModalShell
      modalId="exportCenter"
      ariaLabel={t('export.title')}
      onClose={() => {
        if (!exporting) closeModal();
      }}
      closeOnBackdrop={!exporting}
      resizable
      minSize={{ width: 620, height: 460 }}
      maxWidthClass="max-w-4xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<Download size={16} />}
        title={
          <>
            <span>{t('export.title')}</span>
            <span
              className="text-[11px] font-medium px-1.5 py-[1px] rounded-chip"
              style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
            >
              {t('export.defaultBadge')}
            </span>
          </>
        }
        subtitle={t('export.subtitle', { count: exporters.length })}
        onClose={closeModal}
      />

      <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[440px]">
        <div
          className="md:col-span-4 border-r p-3 overflow-y-auto space-y-3 wb-well"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          {grouped.map((g) => (
            <div key={g.label} className="space-y-0.5">
              <div
                className="text-[11px] font-semibold px-2.5 py-1"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {g.label}
              </div>
              {g.items.map((it) => {
                const active = it.id === activeExp.id;
                const meta = getLocalizedExporterMeta(it, locale);
                return (
                  <button
                    key={it.id}
                    onClick={() => setSelectedId(it.id)}
                    className={`wb-btn w-full px-2.5 py-1.5 rounded-ctl text-left flex items-center justify-between gap-2 text-[13px] ${
                      active ? 'wb-segmented-pill-active font-semibold' : 'font-medium'
                    }`}
                    style={{
                      color: active ? 'var(--wb-text)' : 'var(--wb-text-secondary)'
                    }}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {getExporterCategoryIcon(it.category)}
                      <span className="truncate">{meta.name}</span>
                    </span>
                    {meta.badge && (
                      <span
                        className="text-[10.5px] px-1.5 py-[1px] rounded-chip shrink-0"
                        style={{
                          background:
                            it.id === 'mm' ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                          color: it.id === 'mm' ? 'var(--wb-accent)' : 'var(--wb-text-muted)'
                        }}
                      >
                        {meta.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="md:col-span-8 p-5 flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h4 className="text-[14.5px] font-semibold">{activeExpMeta.name}</h4>
              <p className="text-[12.5px] mt-0.5" style={{ color: 'var(--wb-text-secondary)' }}>
                {activeExpMeta.description}
              </p>
            </div>
            <span
              className="px-2 py-0.5 rounded-chip text-[12px] font-mono font-semibold shrink-0"
              style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
            >
              {exportExtDisplay}
            </span>
          </div>

          {/* Export Scope Selector */}
          {showScopeSelector && (
            <div
              className="p-3 rounded-card border text-[12.5px] space-y-2"
              style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{t('export.scopeLabel')}</span>
                <div className="wb-segmented p-[2px] rounded-ctl flex items-center gap-0.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setExportScope('sheet')}
                    className={`h-[26px] px-2.5 rounded-chip text-[12px] flex items-center gap-1.5 transition-colors ${
                      effectiveScope === 'sheet'
                        ? 'wb-segmented-pill-active font-semibold'
                        : 'font-medium'
                    }`}
                    style={{
                      color:
                        effectiveScope === 'sheet'
                          ? 'var(--wb-seg-accent-text)'
                          : 'var(--wb-text-secondary)'
                    }}
                  >
                    <Layers size={12} />
                    <span>{t('export.scopeSheet')}</span>
                  </button>

                  {formatSupportsBranch && (
                    <button
                      type="button"
                      disabled={!canBranchExport}
                      title={
                        canBranchExport
                          ? t('export.scopeBranchTarget', {
                              title: branchCandidateTopic?.title || ''
                            })
                          : t('export.scopeBranchDisabledHint')
                      }
                      onClick={() => setExportScope('branch')}
                      className={`h-[26px] px-2.5 rounded-chip text-[12px] flex items-center gap-1.5 transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        effectiveScope === 'branch'
                          ? 'wb-segmented-pill-active font-semibold'
                          : 'font-medium'
                      }`}
                      style={{
                        color:
                          effectiveScope === 'branch'
                            ? 'var(--wb-seg-accent-text)'
                            : 'var(--wb-text-secondary)'
                      }}
                    >
                      <GitBranch size={12} />
                      <span>{t('export.scopeBranch')}</span>
                    </button>
                  )}

                  {canBatchZipExport && (
                    <button
                      type="button"
                      onClick={() => setExportScope('all-sheets-zip')}
                      className={`h-[26px] px-2.5 rounded-chip text-[12px] flex items-center gap-1.5 transition-colors ${
                        effectiveScope === 'all-sheets-zip'
                          ? 'wb-segmented-pill-active font-semibold'
                          : 'font-medium'
                      }`}
                      style={{
                        color:
                          effectiveScope === 'all-sheets-zip'
                            ? 'var(--wb-seg-accent-text)'
                            : 'var(--wb-text-secondary)'
                      }}
                    >
                      <Archive size={12} />
                      <span>
                        {t('export.scopeAllSheetsZip', { count: workbook.sheets.length })}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {effectiveScope === 'branch' && branchCandidateTopic && (
                <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                  {t('export.scopeBranchTarget', { title: branchCandidateTopic.title })}
                </div>
              )}
            </div>
          )}

          {/* Format Options */}
          <div
            className="p-3 rounded-card border text-[12.5px]"
            style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
          >
            {activeExp.id === 'mm' && (
              <div className="flex items-center justify-between gap-3">
                <span>{t('export.mmIncludeHook')}</span>
                <SwitchControl
                  size="sm"
                  checked={mmIncludeHook}
                  onChange={setMmIncludeHook}
                  ariaLabel={t('export.mmIncludeHook')}
                />
              </div>
            )}
            {(activeExp.id === 'png' || activeExp.id === 'svg') && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  {activeExp.id === 'png' && (
                    <div className="flex items-center gap-2">
                      <span>{t('export.pngScale')}</span>
                      <FluidSegmentedControl
                        size="xs"
                        accentActive
                        value={String(pngScale)}
                        onChange={(val) => setPngScale(Number(val))}
                        options={[
                          { id: '1', label: '1x' },
                          { id: '2', label: '2x' },
                          { id: '3', label: '3x' }
                        ]}
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-4">
                    <div className="flex items-center gap-2">
                      <span>{t('export.transparentBg')}</span>
                      <SwitchControl
                        size="sm"
                        checked={pngTransparent}
                        onChange={setPngTransparent}
                        ariaLabel={t('export.transparentBg')}
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <span>{t('export.watermarkToggle')}</span>
                      <SwitchControl
                        size="sm"
                        checked={watermarkEnabled}
                        onChange={setWatermarkEnabled}
                        ariaLabel={t('export.watermarkToggle')}
                      />
                    </div>
                    {isDarkCanvasActive && (
                      <div className="flex items-center gap-2">
                        <span>{t('export.useCurrentDarkCanvas')}</span>
                        <SwitchControl
                          size="sm"
                          checked={exportDarkCanvas}
                          onChange={setExportDarkCanvas}
                          ariaLabel={t('export.useCurrentDarkCanvas')}
                        />
                      </div>
                    )}
                  </div>
                </div>
                {watermarkEnabled && (
                  <div
                    className="pt-2.5 border-t flex flex-wrap items-center gap-2.5"
                    style={{ borderColor: 'var(--wb-border)' }}
                  >
                    <input
                      value={watermarkText}
                      onChange={(e) => setWatermarkText(e.target.value)}
                      placeholder={t('export.watermarkPlaceholder')}
                      className="wb-input flex-1 min-w-[160px] h-8 px-2.5 text-[12.5px]"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('export.watermarkOpacity')}
                      </span>
                      <FluidSegmentedControl
                        size="xs"
                        accentActive
                        value={String(watermarkOpacity)}
                        onChange={(val) => setWatermarkOpacity(Number(val))}
                        options={[
                          { id: '0.08', label: '8%' },
                          { id: '0.12', label: '12%' },
                          { id: '0.2', label: '20%' }
                        ]}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
            {activeExp.id === 'md' && (
              <div className="flex items-center justify-between gap-3">
                <span>{t('export.mdModeLabel')}</span>
                <FluidSegmentedControl
                  size="xs"
                  accentActive
                  value={mdMode}
                  onChange={setMdMode}
                  options={[
                    { id: 'heading', label: t('export.mdHeading') },
                    { id: 'list', label: t('export.mdList') }
                  ]}
                />
              </div>
            )}
            {activeExp.id === 'mfenc' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label
                      className="text-[11.5px] font-medium block mb-1"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      {t('crypto.passwordLabel')}
                    </label>
                    <input
                      type="password"
                      value={encryptPassword}
                      onChange={(e) => setEncryptPassword(e.target.value)}
                      placeholder={t('crypto.passwordPlaceholder')}
                      className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                    />
                  </div>
                  <div>
                    <label
                      className="text-[11.5px] font-medium block mb-1"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      {t('crypto.hintOptional')}
                    </label>
                    <input
                      value={encryptHint}
                      onChange={(e) => setEncryptHint(e.target.value)}
                      placeholder={t('crypto.hintPlaceholder')}
                      className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                    />
                  </div>
                </div>
                {!encryptPassword.trim() && (
                  <p className="text-[11.5px]" style={{ color: 'var(--wb-warning, #d97706)' }}>
                    {t('crypto.passwordRequired')}
                  </p>
                )}
              </div>
            )}
            {activeExp.id !== 'mm' &&
              activeExp.id !== 'png' &&
              activeExp.id !== 'svg' &&
              activeExp.id !== 'md' &&
              activeExp.id !== 'mfenc' && (
                <span style={{ color: 'var(--wb-text-secondary)' }}>
                  {t('export.readySheet', { title: targetSheet.title })}
                </span>
              )}
          </div>

          {/* Real-time Preview */}
          <div className="flex-1 flex flex-col min-h-[190px]">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12.5px] font-semibold">{t('export.previewTitle')}</span>
              <span className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('export.previewSubtitle')}
              </span>
            </div>
            <pre
              className="flex-1 p-3 rounded-card border text-[12px] font-mono overflow-auto leading-relaxed whitespace-pre-wrap break-all"
              style={{
                borderColor: 'var(--wb-border)',
                background: 'var(--wb-well)',
                color: 'var(--wb-text-secondary)',
                maxHeight: '240px'
              }}
            >
              {previewText}
            </pre>
          </div>
        </div>
      </div>

      <ModalFooter>
        <button
          onClick={async () => {
            try {
              const layout = computeSheetLayout(targetSheet, {
                customMarkers,
                adaptDarkCanvas: exportDarkCanvas
              });
              await copyLayoutAsPNGToClipboard(targetSheet, layout, {
                transparent: pngTransparent,
                customMarkers,
                resources: workbook.resources,
                adaptDarkCanvas: exportDarkCanvas
              });
              showToast(t('toasts.copiedPng'));
            } catch (err) {
              showToast(err instanceof Error ? err.message : t('toasts.copyPngFailed'));
            }
          }}
          className="wb-secondary-btn h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center gap-1.5"
        >
          <Copy size={14} />
          <span>{t('export.copyPng')}</span>
        </button>
        <div className="flex items-center gap-2">
          <button
            onClick={closeModal}
            className="wb-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
            style={{ color: 'var(--wb-text-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button
            disabled={exporting || (activeExp.id === 'mfenc' && !encryptPassword.trim())}
            onClick={() => void handleRunExport()}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-50"
          >
            {exporting ? t('export.exporting') : t('export.exportBtn', { ext: exportExtDisplay })}
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
