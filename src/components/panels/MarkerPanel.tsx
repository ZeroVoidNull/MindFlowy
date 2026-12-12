import React, { useMemo, useState } from 'react';
import { Download, Plus, Search, Upload, X } from 'lucide-react';
import {
  getLocalizedMarkerGroupName,
  getLocalizedMarkerName,
  useI18n
} from '../../core/i18n';
import { BUILTIN_MARKER_GROUPS } from '../../core/markers/builtins';
import { mergeMarkerGroups } from '../../core/markers/customMarkerStore';
import { renderCustomMarkerSvg } from '../../core/markers/markerSvg';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { triggerBrowserDownload } from '../../platform/browserLocalAdapter';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';

export const MarkerPanel: React.FC = () => {
  const { locale, t } = useI18n();
  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<'all' | 'custom' | 'builtin'>('all');

  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const toggleMarker = useWorkbookStore((s) => s.toggleMarker);

  const userGroups = useMarkerStore((s) => s.userGroups);
  const pluginGroups = useMarkerStore((s) => s.pluginGroups);
  const importMarkerPackJson = useMarkerStore((s) => s.importMarkerPackJson);
  const exportMarkerPackJson = useMarkerStore((s) => s.exportMarkerPackJson);

  const openModal = useUIStore((s) => s.openModal);
  const showToast = useUIStore((s) => s.showToast);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const targetId = selectedTopicIds[0] || sheet.rootTopic.id;
  const found = findTopicWithParent(sheet.rootTopic, targetId);
  const activeMarkers = useMemo(() => new Set(found?.topic.markers || []), [found]);

  const customGroups = useMemo(
    () => mergeMarkerGroups(workbook.embeddedCustomMarkers || [], userGroups, pluginGroups),
    [workbook.embeddedCustomMarkers, userGroups, pluginGroups]
  );

  const q = query.trim().toLowerCase();

  const handleImportPack = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const added = importMarkerPackJson(String(reader.result || ''));
        showToast(t('toasts.markerPackImported', { count: added }));
      } catch (err) {
        showToast(err instanceof Error ? err.message : t('toasts.markerPackImportFailed'));
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-3.5">
      <div className="wb-input h-9 flex items-center gap-2 px-3">
        <Search size={15} className="shrink-0" style={{ color: 'var(--wb-text-muted)' }} />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('markerPanel.searchPlaceholder')}
          className="wb-input-bare bg-transparent outline-none text-[13px] w-full"
          style={{ color: 'var(--wb-text)' }}
        />
        {query && (
          <button onClick={() => setQuery('')} className="opacity-60 hover:opacity-100">
            <X size={14} />
          </button>
        )}
      </div>

      <button
        onClick={() => openModal('markerStudio')}
        className="wb-primary-btn w-full h-9 px-3 rounded-ctl text-[13px] font-medium flex items-center justify-center gap-1.5"
      >
        <Plus size={16} />
        <span>{t('markerPanel.manageCustom')}</span>
      </button>

      {/* Pack Import / Export */}
      <div className="grid grid-cols-2 gap-2">
        <label className="wb-secondary-btn h-9 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer">
          <Upload size={14} /> {t('markerPanel.importPack')}
          <input type="file" accept=".json,.mfmarkers.json" onChange={handleImportPack} className="hidden" />
        </label>
        <button
          onClick={() => {
            triggerBrowserDownload('mindflowy-markers.mfmarkers.json', exportMarkerPackJson(), 'application/json');
            showToast(t('toasts.markerPackExported'));
          }}
          className="wb-secondary-btn h-9 px-2.5 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5"
        >
          <Download size={14} /> {t('markerPanel.exportPack')}
        </button>
      </div>

      {/* Filter Tabs */}
      <FluidSegmentedControl
        variant="rounded"
        size="sm"
        fullWidth
        value={filterTab}
        onChange={setFilterTab}
        options={[
          { id: 'all', label: t('markerPanel.tabAll') },
          { id: 'custom', label: t('markerPanel.tabCustom') },
          { id: 'builtin', label: t('markerPanel.tabBuiltin') }
        ]}
      />

      <div className="space-y-4">
        {filterTab !== 'builtin' &&
          customGroups.map((grp) => {
            const items = q ? grp.markers.filter((m) => m.name.toLowerCase().includes(q)) : grp.markers;
            if (items.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
                    {grp.name}
                  </span>
                  <span className="text-[11px] px-1.5 py-[1px] rounded-chip" style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}>
                    {grp.selectionMode === 'single' ? t('markerPanel.customSingle') : t('markerPanel.customMulti')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {items.map((m) => {
                    const active = activeMarkers.has(m.id);
                    const { svg } = renderCustomMarkerSvg(m, 22);
                    return (
                      <button
                        key={m.id}
                        title={m.name}
                        onClick={() => toggleMarker(targetId, m.id)}
                        className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center"
                        style={{
                          borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                          background: active ? 'var(--wb-accent-soft)' : 'transparent'
                        }}
                      >
                        <span dangerouslySetInnerHTML={{ __html: svg }} />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

        {filterTab !== 'custom' &&
          BUILTIN_MARKER_GROUPS.map((grp) => {
            const items = q
              ? grp.items.filter(
                  (m) =>
                    m.name.toLowerCase().includes(q) ||
                    getLocalizedMarkerName(m.id, m.name, locale).toLowerCase().includes(q)
                )
              : grp.items;
            if (items.length === 0) return null;
            return (
              <div key={grp.id} className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
                    {getLocalizedMarkerGroupName(grp.id, grp.name, locale)}
                  </span>
                  <span className="text-[11px] px-1.5 py-[1px] rounded-chip" style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}>
                    {grp.selectionMode === 'single' ? t('markerPanel.single') : t('markerPanel.multi')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {items.map((m) => {
                    const active = activeMarkers.has(m.id);
                    return (
                      <button
                        key={m.id}
                        title={getLocalizedMarkerName(m.id, m.name, locale)}
                        onClick={() => toggleMarker(targetId, m.id)}
                        className="wb-btn w-9 h-9 rounded-ctl border flex items-center justify-center"
                        style={{
                          borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                          background: active ? 'var(--wb-accent-soft)' : 'transparent'
                        }}
                      >
                        <span dangerouslySetInnerHTML={{ __html: m.svg }} />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
};
