import React, { useState } from 'react';
import { Image as ImageIcon, Trash2, Upload } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SelectControl } from '../common/SelectControl';

export const ImageModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const setImage = useWorkbookStore((s) => s.setImage);

  const [previewUrl, setPreviewUrl] = useState('');
  const [mimeType, setMimeType] = useState('image/png');
  const [width, setWidth] = useState(160);
  const [height, setHeight] = useState(110);
  const [align, setAlign] = useState<'top' | 'bottom' | 'left' | 'right'>('top');

  if (activeModal !== 'imageModal') return null;

  const sheet = getActiveSheetFromWorkbook(workbook);
  const targetId = selectedTopicIds[0] || sheet.rootTopic.id;
  const found = findTopicWithParent(sheet.rootTopic, targetId);
  const existingImg = found?.topic.image;

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMimeType(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      setPreviewUrl(url);
      const img = new Image();
      img.onload = () => {
        const ratio = img.naturalHeight / Math.max(1, img.naturalWidth);
        const w = Math.min(220, Math.max(100, img.naturalWidth));
        setWidth(Math.round(w));
        setHeight(Math.round(w * ratio));
      };
      img.src = url;
    };
    reader.readAsDataURL(file);
  };

  const handleApply = () => {
    if (!previewUrl && existingImg) {
      setImage(targetId, { ...existingImg, width, height, align });
      closeModal();
      return;
    }
    if (!previewUrl) {
      showToast(t('toasts.imageSelectFirst'));
      return;
    }
    const resId = `resources/img-${Date.now()}.png`;
    setImage(targetId, { resourceId: resId, width, height, align }, { mimeType, dataUrl: previewUrl });
    closeModal();
    showToast(t('toasts.imageAdded'));
  };

  return (
    <ModalShell
      modalId="imageModal"
      ariaLabel={t('imageModal.title')}
      onClose={closeModal}
      draggable
      resizable={false}
      maxWidthClass="max-w-md"
    >
      <ModalHeader icon={<ImageIcon size={16} />} title={t('imageModal.title')} onClose={closeModal} />

      <div className="p-5 space-y-3 text-[13px]">
        <label
          className="block border border-dashed rounded-card p-6 text-center cursor-pointer"
          style={{ borderColor: 'var(--wb-border-strong)', background: 'var(--wb-well)' }}
        >
          <input type="file" accept="image/*" onChange={handleFile} className="hidden" />
          <Upload className="mx-auto mb-2 opacity-60" size={20} />
          <div className="font-semibold">{t('imageModal.uploadLabel')}</div>
          <div className="text-[11.5px] mt-1" style={{ color: 'var(--wb-text-muted)' }}>
            {t('imageModal.uploadHint')}
          </div>
        </label>

        {(previewUrl || (existingImg && workbook.resources[existingImg.resourceId])) && (
          <div className="flex justify-center p-2.5 rounded-card border" style={{ borderColor: 'var(--wb-border)' }}>
            <img
              src={previewUrl || workbook.resources[existingImg!.resourceId].dataUrl}
              className="max-h-36 object-contain rounded-ctl"
              alt={t('imageModal.previewAlt')}
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              {t('imageModal.widthPx')}
            </label>
            <input
              type="number"
              value={width}
              onChange={(e) => setWidth(Math.max(40, Number(e.target.value)))}
              className="wb-input w-full h-8 px-2.5 text-[12.5px]"
            />
          </div>
          <div>
            <label className="text-[11.5px] block mb-1" style={{ color: 'var(--wb-text-muted)' }}>
              {t('imageModal.align')}
            </label>
            <SelectControl
              value={align}
              onChange={(val) => setAlign(val as typeof align)}
              className="w-full h-9 text-[13px]"
              ariaLabel={t('imageModal.align')}
              options={[
                { value: 'top', label: t('imageModal.alignTop') },
                { value: 'bottom', label: t('imageModal.alignBottom') },
                { value: 'left', label: t('imageModal.alignLeft') },
                { value: 'right', label: t('imageModal.alignRight') }
              ]}
            />
          </div>
        </div>
      </div>

      <ModalFooter>
        {existingImg ? (
          <button
            onClick={() => {
              setImage(targetId, undefined);
              closeModal();
              showToast(t('toasts.imageRemoved'));
            }}
            className="wb-btn h-8 px-2.5 rounded-ctl text-[12.5px] flex items-center gap-1.5"
            style={{ color: 'var(--wb-danger)' }}
          >
            <Trash2 size={13} /> {t('imageModal.remove')}
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <button
            onClick={closeModal}
            className="wb-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
            style={{ color: 'var(--wb-text-secondary)' }}
          >
            {t('common.cancel')}
          </button>
          <button onClick={handleApply} className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium">
            {t('common.apply')}
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
