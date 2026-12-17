import React, { useEffect, useMemo, useState } from 'react';
import { Sigma, Trash2 } from 'lucide-react';
import { useI18n } from '../../core/i18n';
import { EQUATION_PRESETS, renderLatexToMathML } from '../../core/math/latexRenderer';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { formatShortcutLabel, isPrimaryModKey } from '../../hooks/useKeyboardShortcuts';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

const QUICK_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: 'a/b', snippet: '\\frac{a}{b}' },
  { label: '√x', snippet: '\\sqrt{x}' },
  { label: 'xⁿ', snippet: 'x^{n}' },
  { label: 'xᵢ', snippet: 'x_{i}' },
  { label: '∑', snippet: '\\sum_{i=1}^{n} ' },
  { label: '∫', snippet: '\\int_{a}^{b} ' },
  { label: '±', snippet: '\\pm ' },
  { label: '≤', snippet: '\\le ' },
  { label: '≥', snippet: '\\ge ' },
  { label: '≠', snippet: '\\ne ' },
  { label: '∞', snippet: '\\infty' },
  { label: 'α', snippet: '\\alpha' },
  { label: 'β', snippet: '\\beta' },
  { label: 'π', snippet: '\\pi' },
  { label: 'θ', snippet: '\\theta' },
  { label: '→', snippet: '\\rightarrow ' }
];

export const EquationModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const showToast = useUIStore((s) => s.showToast);
  const osPlatform = useUIStore((s) => s.osPlatform);

  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const setEquation = useWorkbookStore((s) => s.setEquation);

  const sheet = getActiveSheetFromWorkbook(workbook);
  const targetId = selectedTopicIds[0] || sheet.rootTopic.id;
  const found = findTopicWithParent(sheet.rootTopic, targetId);

  const [latex, setLatex] = useState('');

  useEffect(() => {
    if (activeModal === 'equationModal') {
      setLatex(found?.topic.equation?.latex || '');
    }
  }, [activeModal, found?.topic.equation?.latex]);

  const mathMl = useMemo(() => renderLatexToMathML(latex, true), [latex]);

  if (activeModal !== 'equationModal' || !found) return null;

  const handleSave = () => {
    setEquation(targetId, latex.trim() || null);
    closeModal();
    showToast(latex.trim() ? t('toasts.equationSaved') : t('toasts.equationRemoved'));
  };

  return (
    <ModalShell
      modalId="equationModal"
      ariaLabel={t('equation.title')}
      onClose={closeModal}
      draggable
      resizable
      minSize={{ width: 520, height: 420 }}
      maxWidthClass="max-w-2xl"
    >
      <ModalHeader
        icon={<Sigma size={16} />}
        title={t('equation.title')}
        subtitle={t('equation.subtitle', { title: found.topic.title })}
        onClose={closeModal}
      />

      <div className="p-5 space-y-4 overflow-y-auto flex-1">
        {/* Quick Symbols */}
        <div>
          <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('equation.quickSymbols')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {QUICK_SNIPPETS.map((s) => (
              <button
                key={s.label}
                type="button"
                onClick={() => setLatex((prev) => `${prev}${s.snippet}`)}
                className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[12.5px] font-mono cursor-pointer"
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* LaTeX Source */}
        <div>
          <label className="text-[12px] font-semibold block mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('equation.inputLabel', { shortcut: formatShortcutLabel('Mod+Enter', osPlatform) })}
          </label>
          <textarea
            autoFocus
            value={latex}
            onChange={(e) => setLatex(e.target.value)}
            onKeyDown={(e) => {
              if (isPrimaryModKey(e, osPlatform) && e.key === 'Enter') {
                e.preventDefault();
                handleSave();
              }
            }}
            placeholder="E = mc^2  |  \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}"
            className="wb-input w-full h-24 p-3 font-mono text-[13px] resize-none leading-relaxed"
          />
        </div>

        {/* Live MathML Preview */}
        <div>
          <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('equation.preview')}
          </div>
          <div
            className="min-h-[84px] rounded-card border flex items-center justify-center p-4 text-[20px] overflow-x-auto"
            style={{
              background: 'var(--wb-well)',
              borderColor: 'var(--wb-border)',
              color: 'var(--wb-text)'
            }}
          >
            {mathMl ? (
              <div dangerouslySetInnerHTML={{ __html: mathMl }} />
            ) : (
              <span className="text-[12.5px]" style={{ color: 'var(--wb-text-muted)' }}>
                {t('equation.emptyPreview')}
              </span>
            )}
          </div>
        </div>

        {/* Formula Presets */}
        <div>
          <div className="text-[12px] font-semibold mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('equation.presets')}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {EQUATION_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setLatex(p.latex)}
                className="wb-btn px-2.5 py-2 rounded-ctl border text-left text-[12px] truncate cursor-pointer"
                style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-surface)' }}
                title={p.latex}
              >
                <div className="font-medium truncate">{p.label}</div>
                <div className="text-[10.5px] font-mono truncate opacity-60">{p.latex}</div>
              </button>
            ))}
          </div>
        </div>
      </div>

      <ModalFooter>
        {found.topic.equation && (
          <button
            type="button"
            onClick={() => {
              setEquation(targetId, null);
              closeModal();
              showToast(t('toasts.equationRemoved'));
            }}
            className="wb-btn h-8 px-3 rounded-ctl text-[12.5px] flex items-center gap-1.5 mr-auto"
            style={{ color: 'var(--wb-danger)' }}
          >
            <Trash2 size={13} />
            <span>{t('common.delete')}</span>
          </button>
        )}
        <button
          type="button"
          onClick={closeModal}
          className="wb-secondary-btn h-8 px-3.5 rounded-ctl text-[12.5px]"
        >
          {t('common.cancel')}
        </button>
        <button
          type="button"
          onClick={handleSave}
          className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium"
        >
          {t('common.save')}
        </button>
      </ModalFooter>
    </ModalShell>
  );
};
