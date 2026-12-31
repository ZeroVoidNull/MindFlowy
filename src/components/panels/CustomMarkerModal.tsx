import React, { useEffect, useState } from 'react';
import { Star, Tag, Trash2, Upload, X } from 'lucide-react';
import {
  getLocalizedMarkerGroupName,
  getLocalizedMarkerName,
  useI18n
} from '../../core/i18n';
import { BADGE_ICONS, renderCustomMarkerSvg, sanitizeSvgContent } from '../../core/markers/markerSvg';
import type { BadgeShape, CustomMarkerDef } from '../../core/model/types';
import { useMarkerStore } from '../../store/useMarkerStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { useModalWindowContext } from '../common/ModalWindowContext';
import { dispatchMainWindowAction } from '../../window/windowSync';

const BADGE_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#ef4444', '#ec4899', '#0ea5e9', '#8b5cf6', '#334155'];

export const CustomMarkerModal: React.FC = () => {
  const { locale, t } = useI18n();
  const { isStandaloneWindow } = useModalWindowContext();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const setInspectorTab = useUIStore((s) => s.setInspectorTab);
  const showToast = useUIStore((s) => s.showToast);

  const userGroups = useMarkerStore((s) => s.userGroups);
  const createGroup = useMarkerStore((s) => s.createGroup);
  const deleteGroup = useMarkerStore((s) => s.deleteGroup);
  const setGroupSelectionMode = useMarkerStore((s) => s.setGroupSelectionMode);
  const addMarker = useMarkerStore((s) => s.addMarker);
  const deleteMarker = useMarkerStore((s) => s.deleteMarker);

  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const toggleMarker = useWorkbookStore((s) => s.toggleMarker);

  const [activeGroupId, setActiveGroupId] = useState(userGroups[0]?.id || '');
  const [newGroupName, setNewGroupName] = useState('');
  const [newGroupMode, setNewGroupMode] = useState<'single' | 'multiple'>('single');
  const [creatorTab, setCreatorTab] = useState<'badge' | 'upload'>('badge');

  const [badgeName, setBadgeName] = useState(() => t('customMarker.defaultBadgeName'));
  const [badgeLabel, setBadgeLabel] = useState(() => t('customMarker.defaultBadgeLabel'));
  const [badgeIcon, setBadgeIcon] = useState('');
  const [badgeShape, setBadgeShape] = useState<BadgeShape>('rounded');
  const [badgeBg, setBadgeBg] = useState('#10b981');
  const [badgeTextColor, setBadgeTextColor] = useState('#ffffff');

  const [uploadDataUrl, setUploadDataUrl] = useState('');
  const [uploadSvg, setUploadSvg] = useState('');
  const [uploadName, setUploadName] = useState('');

  useEffect(() => {
    if (!userGroups.some((g) => g.id === activeGroupId) && userGroups[0]) {
      setActiveGroupId(userGroups[0].id);
    }
  }, [activeGroupId, userGroups]);

  useEffect(() => {
    if (activeModal === 'markerStudio') {
      setBadgeName(t('customMarker.defaultBadgeName'));
      setBadgeLabel(t('customMarker.defaultBadgeLabel'));
    }
  }, [activeModal, t]);

  if (activeModal !== 'markerStudio') return null;

  const badgeShapes: Array<{ id: BadgeShape; label: string }> = [
    { id: 'circle', label: t('customMarker.shapeCircle') },
    { id: 'rounded', label: t('customMarker.shapeRounded') },
    { id: 'pill', label: t('customMarker.shapePill') },
    { id: 'diamond', label: t('customMarker.shapeDiamond') },
    { id: 'hexagon', label: t('customMarker.shapeHexagon') },
    { id: 'flag', label: t('customMarker.shapeFlag') }
  ];

  const activeGroup = userGroups.find((g) => g.id === activeGroupId) || userGroups[0];
  const previewDef: CustomMarkerDef = {
    id: '__preview__',
    groupId: activeGroup?.id || '__',
    name: badgeName || t('defaults.customMarker'),
    kind: 'badge',
    badge: {
      shape: badgeShape,
      bgColor: badgeBg,
      textColor: badgeTextColor,
      label: badgeIcon ? undefined : badgeLabel || '★',
      iconName: badgeIcon || undefined
    }
  };
  const previewSvg = renderCustomMarkerSvg(previewDef, 20, locale).svg;

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadName(file.name.replace(/\.[^.]+$/, ''));
    if (file.name.toLowerCase().endsWith('.svg') || file.type === 'image/svg+xml') {
      const reader = new FileReader();
      reader.onload = () => {
        const clean = sanitizeSvgContent(String(reader.result || ''));
        setUploadSvg(clean);
        setUploadDataUrl(`data:image/svg+xml;utf8,${encodeURIComponent(clean)}`);
      };
      reader.readAsText(file);
    } else {
      const reader = new FileReader();
      reader.onload = () => {
        setUploadSvg('');
        setUploadDataUrl(String(reader.result || ''));
      };
      reader.readAsDataURL(file);
    }
  };

  const handleCreateAndApply = () => {
    let targetGroup = activeGroup;
    if (!targetGroup) {
      targetGroup = createGroup(t('defaults.myMarkers'), 'single');
    }

    let created: CustomMarkerDef;
    if (creatorTab === 'badge') {
      created = addMarker(targetGroup.id, {
        name: badgeName.trim() || badgeLabel || t('defaults.customMarker'),
        kind: 'badge',
        badge: {
          shape: badgeShape,
          bgColor: badgeBg,
          textColor: badgeTextColor,
          label: badgeIcon ? undefined : badgeLabel || '★',
          iconName: badgeIcon || undefined
        }
      });
    } else {
      if (!uploadDataUrl && !uploadSvg) {
        showToast(t('toasts.markerSelectImage'));
        return;
      }
      created = addMarker(targetGroup.id, {
        name: uploadName.trim() || t('defaults.iconMarker'),
        kind: uploadSvg ? 'svg' : 'image',
        ...(uploadSvg ? { svgContent: uploadSvg } : { dataUrl: uploadDataUrl })
      });
    }

    if (isStandaloneWindow) {
      dispatchMainWindowAction({
        type: 'marker:apply-to-selected',
        markerId: created.id,
        markerName: created.name,
        closeMarkerStudio: true
      });
      return;
    }

    const sheet = getActiveSheetFromWorkbook(workbook);
    const targetTopicId = selectedTopicIds[0] || sheet.rootTopic.id;
    toggleMarker(targetTopicId, created.id);
    closeModal();
    setInspectorTab('marker');
    showToast(t('toasts.markerApplied', { name: created.name }));
  };

  return (
    <ModalShell
      modalId="markerStudio"
      ariaLabel={t('customMarker.title')}
      onClose={closeModal}
      resizable
      minSize={{ width: 620, height: 460 }}
      maxWidthClass="max-w-3xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<Star size={16} />}
        title={t('customMarker.title')}
        subtitle={t('customMarker.subtitle')}
        onClose={closeModal}
      />

      {/* Body */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[440px]">
        {/* Left Groups Sidebar */}
        <div
          className="md:col-span-4 border-r p-3.5 flex flex-col gap-3 overflow-y-auto wb-well"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          <div className="text-[12.5px] font-semibold">{t('customMarker.groups')}</div>
          <div className="space-y-1 flex-1">
            {userGroups.map((g) => {
              const active = g.id === activeGroup?.id;
              return (
                <div
                  key={g.id}
                  onClick={() => setActiveGroupId(g.id)}
                  className={`wb-btn px-2.5 py-1.5 rounded-ctl flex items-center justify-between text-[13px] cursor-pointer ${
                    active ? 'wb-segmented-pill-active' : ''
                  }`}
                  style={{
                    color: active ? 'var(--wb-text)' : 'var(--wb-text-secondary)'
                  }}
                >
                  <span className="font-semibold truncate">
                    {getLocalizedMarkerGroupName(g.id, g.name, locale)}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setGroupSelectionMode(g.id, g.selectionMode === 'single' ? 'multiple' : 'single');
                      }}
                      className="text-[10.5px] px-1.5 py-[1px] rounded-chip"
                      style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                      title={t('customMarker.toggleModeHint')}
                    >
                      {g.selectionMode === 'single' ? t('markerPanel.single') : t('markerPanel.multi')}
                    </button>
                    {userGroups.length > 1 && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteGroup(g.id);
                        }}
                        className="p-1 opacity-55 hover:opacity-100"
                        style={{ color: 'var(--wb-danger)' }}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="text-[11.5px] font-semibold" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('customMarker.newGroup')}
            </div>
            <input
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              placeholder={t('customMarker.groupPlaceholder')}
              className="wb-input w-full h-8 px-2.5 text-[12.5px]"
            />
            <div className="flex items-center gap-3 text-[12px]">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={newGroupMode === 'single'}
                  onChange={() => setNewGroupMode('single')}
                  className="accent-[var(--wb-accent)]"
                />
                {t('customMarker.modeSingle')}
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  checked={newGroupMode === 'multiple'}
                  onChange={() => setNewGroupMode('multiple')}
                  className="accent-[var(--wb-accent)]"
                />
                {t('customMarker.modeMulti')}
              </label>
            </div>
            <button
              onClick={() => {
                if (!newGroupName.trim()) return;
                const created = createGroup(newGroupName, newGroupMode);
                setActiveGroupId(created.id);
                setNewGroupName('');
              }}
              className="wb-secondary-btn w-full h-8 rounded-ctl text-[12.5px] font-medium"
            >
              {t('customMarker.createGroup')}
            </button>
          </div>
        </div>

        {/* Right Studio Workspace */}
        <div className="md:col-span-8 p-5 overflow-y-auto space-y-4">
          {activeGroup && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[12.5px] font-semibold">
                  {t('customMarker.existingMarkers', {
                    name: getLocalizedMarkerGroupName(activeGroup.id, activeGroup.name, locale)
                  })}
                </span>
                <span
                  className="text-[11px] px-2 py-0.5 rounded-chip"
                  style={{ background: 'var(--wb-accent-soft)', color: 'var(--wb-accent)' }}
                >
                  {activeGroup.selectionMode === 'single'
                    ? t('customMarker.modeSingleDesc')
                    : t('customMarker.modeMultiDesc')}
                </span>
              </div>
              <div
                className="flex flex-wrap gap-1.5 p-2.5 rounded-card border min-h-[52px]"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
              >
                {activeGroup.markers.map((m) => (
                  <div
                    key={m.id}
                    className="px-2 py-1.5 rounded-ctl border flex items-center gap-1.5"
                    style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
                  >
                    <span dangerouslySetInnerHTML={{ __html: renderCustomMarkerSvg(m, 18, locale).svg }} />
                    <span className="text-[12px] font-medium">
                      {getLocalizedMarkerName(m.id, m.name, locale)}
                    </span>
                    <button
                      onClick={() => deleteMarker(activeGroup.id, m.id)}
                      className="opacity-55 hover:opacity-100 flex items-center"
                      style={{ color: 'var(--wb-danger)' }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
                {activeGroup.markers.length === 0 && (
                  <span className="text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('customMarker.emptyMarkers')}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="pt-3 border-t space-y-3" style={{ borderColor: 'var(--wb-border)' }}>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold">{t('customMarker.createMarker')}</span>
              <FluidSegmentedControl
                variant="rounded"
                size="xs"
                value={creatorTab}
                onChange={setCreatorTab}
                options={[
                  { id: 'badge', label: t('customMarker.tabBadge'), icon: <Tag size={12} /> },
                  { id: 'upload', label: t('customMarker.tabUpload'), icon: <Upload size={12} /> }
                ]}
              />
            </div>

            {creatorTab === 'badge' ? (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-7 space-y-2.5">
                  <div>
                    <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('customMarker.markerName')}
                    </label>
                    <input
                      value={badgeName}
                      onChange={(e) => setBadgeName(e.target.value)}
                      className="wb-input w-full h-8 px-2.5 text-[12.5px]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('customMarker.badgeText')}
                      </label>
                      <input
                        value={badgeLabel}
                        maxLength={4}
                        onChange={(e) => {
                          setBadgeIcon('');
                          setBadgeLabel(e.target.value);
                        }}
                        className="wb-input w-full h-8 px-2.5 text-[12.5px] font-semibold"
                      />
                    </div>
                    <div>
                      <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                        {t('customMarker.badgeIcon')}
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {Object.keys(BADGE_ICONS).slice(0, 6).map((ik) => (
                          <button
                            key={ik}
                            onClick={() => setBadgeIcon(badgeIcon === ik ? '' : ik)}
                            className="wb-btn w-7 h-7 rounded-ctl border flex items-center justify-center"
                            style={{
                              borderColor: badgeIcon === ik ? 'var(--wb-accent)' : 'var(--wb-border)',
                              background: badgeIcon === ik ? 'var(--wb-accent-soft)' : 'transparent'
                            }}
                            title={ik}
                          >
                            <svg width="14" height="14" viewBox="0 0 18 18" dangerouslySetInnerHTML={{ __html: BADGE_ICONS[ik] }} />
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('customMarker.badgeShape')}
                    </label>
                    <div className="grid grid-cols-6 gap-1">
                      {badgeShapes.map((sp) => (
                        <button
                          key={sp.id}
                          onClick={() => setBadgeShape(sp.id)}
                          className="wb-btn h-7 rounded-ctl border text-[11.5px]"
                          style={{
                            borderColor: badgeShape === sp.id ? 'var(--wb-accent)' : 'var(--wb-border)',
                            background: badgeShape === sp.id ? 'var(--wb-accent-soft)' : 'transparent',
                            color: badgeShape === sp.id ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                          }}
                        >
                          {sp.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
                      {t('customMarker.colors')}
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {BADGE_COLORS.map((c) => (
                        <button
                          key={c}
                          onClick={() => setBadgeBg(c)}
                          className="w-6 h-6 rounded-full border border-black/10"
                          style={{ background: c }}
                        />
                      ))}
                      <input type="color" value={badgeBg} onChange={(e) => setBadgeBg(e.target.value)} className="w-6 h-6 cursor-pointer bg-transparent border-0" title={t('customMarker.bgColorHint')} />
                      <input type="color" value={badgeTextColor} onChange={(e) => setBadgeTextColor(e.target.value)} className="w-6 h-6 cursor-pointer bg-transparent border-0" title={t('customMarker.textColorHint')} />
                    </div>
                  </div>
                </div>

                <div
                  className="sm:col-span-5 rounded-card border p-4 flex flex-col items-center justify-center gap-3"
                  style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                >
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('customMarker.preview')}
                  </div>
                  <div
                    className="px-3.5 py-2 rounded-ctl border flex items-center gap-2"
                    style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border-strong)' }}
                  >
                    <span dangerouslySetInnerHTML={{ __html: previewSvg }} />
                    <span className="text-[12.5px] font-medium">{t('customMarker.sampleNode')}</span>
                  </div>
                  <div className="scale-150 py-1" dangerouslySetInnerHTML={{ __html: previewSvg }} />
                </div>
              </div>
            ) : (
              <div className="space-y-2.5">
                <label
                  className="block border border-dashed rounded-card p-6 text-center cursor-pointer"
                  style={{ borderColor: 'var(--wb-border-strong)', background: 'var(--wb-well)' }}
                >
                  <input type="file" accept=".svg,.png,.webp,.jpg,.jpeg" onChange={handleUploadFile} className="hidden" />
                  <Upload className="mx-auto mb-2 opacity-60" size={20} />
                  <div className="text-[13px] font-semibold mb-0.5">{t('customMarker.uploadTitle')}</div>
                  <div className="text-[11.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                    {t('customMarker.uploadDesc')}
                  </div>
                </label>
                {uploadDataUrl && (
                  <div
                    className="flex items-center gap-2.5 p-2.5 rounded-card border"
                    style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-well)' }}
                  >
                    <img src={uploadDataUrl} className="w-7 h-7 object-contain" alt={t('imageModal.previewAlt')} />
                    <input
                      value={uploadName}
                      onChange={(e) => setUploadName(e.target.value)}
                      placeholder={t('customMarker.uploadPlaceholder')}
                      className="wb-input flex-1 h-8 px-2.5 text-[12.5px]"
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      <ModalFooter className="justify-end">
        <button
          onClick={closeModal}
          className="wb-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
          style={{ color: 'var(--wb-text-secondary)' }}
        >
          {t('common.close')}
        </button>
        <button
          onClick={handleCreateAndApply}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
        >
          {t('customMarker.createAndApply')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
