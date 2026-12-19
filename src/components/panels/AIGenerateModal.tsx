import React, { useMemo, useRef, useState } from 'react';
import {
  FileText,
  GitBranchPlus,
  Loader2,
  Settings,
  Sparkles,
  Square,
  Upload
} from 'lucide-react';
import type { AIGeneratedTopicNode } from '../../core/ai/types';
import { countAINodes } from '../../core/ai/treeParser';
import { getLocalizedStructureName, useI18n } from '../../core/i18n';
import type { StructureType } from '../../core/model/types';
import { isAIConfigReady, useAIStore } from '../../store/useAIStore';
import { useUIStore } from '../../store/useUIStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';
import { SelectControl } from '../common/SelectControl';

const STRUCTURE_CHOICES: StructureType[] = [
  'mind-map',
  'logic-right',
  'org-down',
  'tree-right',
  'quadrant',
  'matrix',
  'fishbone-left',
  'timeline-horizontal'
];

const PreviewTreeNodes: React.FC<{ nodes: AIGeneratedTopicNode[]; depth?: number }> = ({
  nodes,
  depth = 0
}) => (
  <div className="space-y-1">
    {nodes.map((node, idx) => (
      <div key={`${depth}-${idx}`} style={{ paddingLeft: `${depth * 16}px` }}>
        <div className="flex items-start gap-2 text-[13.5px] py-0.5">
          <span
            className="w-1.5 h-1.5 rounded-full mt-2 shrink-0"
            style={{ background: depth === 0 ? 'var(--wb-accent)' : 'var(--wb-text-muted)' }}
          />
          <div className="min-w-0">
            <span className={depth === 0 ? 'font-semibold' : ''}>{node.title}</span>
            {node.note && (
              <div className="text-xs truncate" style={{ color: 'var(--wb-text-muted)' }}>
                {node.note}
              </div>
            )}
          </div>
        </div>
        {node.children && node.children.length > 0 && (
          <PreviewTreeNodes nodes={node.children} depth={depth + 1} />
        )}
      </div>
    ))}
  </div>
);

export const AIGenerateModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);
  const showToast = useUIStore((s) => s.showToast);

  const config = useAIStore((s) => s.config);
  const genDraftParsed = useAIStore((s) => s.genDraftParsed);
  const genLoading = useAIStore((s) => s.genLoading);
  const genError = useAIStore((s) => s.genError);
  const runGenerateMindMap = useAIStore((s) => s.runGenerateMindMap);
  const applyGeneratedMap = useAIStore((s) => s.applyGeneratedMap);
  const abortActiveRequest = useAIStore((s) => s.abortActiveRequest);

  const [mode, setMode] = useState<'topic' | 'text'>('topic');
  const [inputText, setInputText] = useState('');
  const [structure, setStructure] = useState<StructureType | 'auto'>('auto');
  const [depth, setDepth] = useState<2 | 3 | 4>(3);
  const [applyTarget, setApplyTarget] = useState<'new-sheet' | 'new-workbook' | 'replace-sheet'>(
    'new-sheet'
  );
  const docFileInputRef = useRef<HTMLInputElement | null>(null);

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      let text = await file.text();
      if (/\.html?$/i.test(file.name)) {
        text = text
          .replace(/<script[\s\S]*?<\/script>/gi, ' ')
          .replace(/<style[\s\S]*?<\/style>/gi, ' ')
          .replace(/<[^>]+>/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();
      }
      setInputText(text.slice(0, 32000));
      showToast(t('ai.uploadDocLoaded', { name: file.name }));
    } catch {
      // ignore read errors
    }
  };

  const previewCount = useMemo(
    () => (genDraftParsed ? 1 + countAINodes(genDraftParsed.nodes) : 0),
    [genDraftParsed]
  );

  if (activeModal !== 'aiGenerate') return null;

  const ready = isAIConfigReady(config);

  const handleGenerate = () => {
    if (!inputText.trim() || genLoading) return;
    void runGenerateMindMap(inputText, { mode, structure, depth });
  };

  return (
    <ModalShell
      modalId="aiGenerate"
      ariaLabel={t('ai.genModalTitle')}
      onClose={() => {
        if (!genLoading) closeModal();
      }}
      closeOnBackdrop={!genLoading}
      resizable
      minSize={{ width: 640, height: 460 }}
      maxWidthClass="max-w-4xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<Sparkles size={16} />}
        title={t('ai.genModalTitle')}
        subtitle={t('ai.genModalSubtitle')}
        onClose={closeModal}
        actions={
          <button
            onClick={() => openSettingsSection('ai')}
            className="wb-secondary-btn h-7 px-2.5 rounded-ctl text-[11.5px] font-medium flex items-center gap-1.5"
          >
            <Settings size={13} />
            <span className="font-mono">{config.model.trim() || t('ai.modelUnset')}</span>
          </button>
        }
      />

      {/* Body */}
      <div className="flex-1 overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[440px]">
        {/* Left Configuration & Input */}
        <div
          className="md:col-span-6 p-5 border-b md:border-b-0 md:border-r overflow-y-auto space-y-3.5"
          style={{ borderColor: 'var(--wb-border)' }}
        >
          {!ready && (
            <div
              className="p-3 rounded-card border flex items-center justify-between gap-2 text-[12.5px]"
              style={{
                background: 'var(--wb-well)',
                borderColor: 'var(--wb-border)'
              }}
            >
              <span style={{ color: 'var(--wb-text-secondary)' }}>
                {t('ai.notConfiguredTitle')}
              </span>
              <button
                onClick={() => openSettingsSection('ai')}
                className="wb-primary-btn h-7 px-2.5 rounded-ctl text-[12px] font-medium shrink-0"
              >
                {t('ai.openAiSettings')}
              </button>
            </div>
          )}

          {/* Mode Tabs */}
          <FluidSegmentedControl
            variant="rounded"
            size="sm"
            fullWidth
            accentActive
            value={mode}
            onChange={setMode}
            options={[
              { id: 'topic', label: t('ai.genTabTopic'), icon: <Sparkles size={13} /> },
              { id: 'text', label: t('ai.genTabText'), icon: <FileText size={13} /> }
            ]}
          />

          <div>
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="text-[12.5px] font-semibold">
                {mode === 'topic' ? t('ai.genPromptLabel') : t('ai.genTextLabel')}
              </label>
              {mode === 'text' && (
                <>
                  <input
                    ref={docFileInputRef}
                    type="file"
                    accept=".md,.txt,.csv,.opml,.html,.htm,.json"
                    className="hidden"
                    onChange={(e) => void handleUploadDoc(e)}
                  />
                  <button
                    type="button"
                    onClick={() => docFileInputRef.current?.click()}
                    className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11px] font-medium flex items-center gap-1"
                  >
                    <Upload size={11.5} />
                    <span>{t('ai.uploadDocBtn')}</span>
                  </button>
                </>
              )}
            </div>
            <textarea
              rows={mode === 'topic' ? 5 : 8}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={
                mode === 'topic' ? t('ai.genPromptPlaceholder') : t('ai.genTextPlaceholder')
              }
              className="wb-input w-full p-2.5 text-[13px] resize-none leading-relaxed"
            />
          </div>

          {mode === 'topic' && (
            <div className="flex flex-wrap gap-1.5">
              {[t('ai.genSample1'), t('ai.genSample2'), t('ai.genSample3')].map((sample) => (
                <button
                  key={sample}
                  onClick={() => setInputText(sample)}
                  className="wb-btn px-2.5 py-1 rounded-chip border text-[11.5px]"
                  style={{
                    borderColor: 'var(--wb-border)',
                    background: 'var(--wb-surface-muted)',
                    color: 'var(--wb-text-secondary)'
                  }}
                >
                  {sample}
                </button>
              ))}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="text-[12px] font-semibold block mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('ai.genStructureLabel')}
              </label>
              <SelectControl
                value={structure}
                onChange={(val) => setStructure(val as StructureType | 'auto')}
                className="w-full h-9 text-[13px]"
                ariaLabel={t('ai.genStructureLabel')}
                options={[
                  { value: 'auto', label: t('ai.genStructureAuto') },
                  ...STRUCTURE_CHOICES.map((st) => ({
                    value: st,
                    label: getLocalizedStructureName(st)
                  }))
                ]}
              />
            </div>

            <div>
              <label className="text-[12px] font-semibold block mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
                {t('ai.genDepthLabel')}
              </label>
              <SelectControl
                value={String(depth)}
                onChange={(val) => setDepth(Number(val) as 2 | 3 | 4)}
                className="w-full h-9 text-[13px]"
                ariaLabel={t('ai.genDepthLabel')}
                options={[
                  { value: '2', label: t('ai.genDepth2') },
                  { value: '3', label: t('ai.genDepth3') },
                  { value: '4', label: t('ai.genDepth4') }
                ]}
              />
            </div>
          </div>

          <div>
            <label className="text-[12px] font-semibold block mb-1.5" style={{ color: 'var(--wb-text-secondary)' }}>
              {t('ai.genTargetLabel')}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { id: 'new-sheet', label: t('ai.genTargetNewSheet') },
                { id: 'new-workbook', label: t('ai.genTargetNewWorkbook') },
                { id: 'replace-sheet', label: t('ai.genTargetReplaceSheet') }
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setApplyTarget(opt.id as typeof applyTarget)}
                  className="wb-btn h-8 px-2 rounded-ctl border text-[12px] font-medium truncate"
                  style={{
                    borderColor:
                      applyTarget === opt.id ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background:
                      applyTarget === opt.id ? 'var(--wb-accent-soft)' : 'var(--wb-surface-muted)',
                    color:
                      applyTarget === opt.id ? 'var(--wb-accent)' : 'var(--wb-text-secondary)'
                  }}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right Live Structure Preview */}
        <div className="md:col-span-6 p-5 flex flex-col overflow-hidden wb-well">
          <div className="flex items-center justify-between mb-2 shrink-0">
            <span className="text-[12.5px] font-semibold flex items-center gap-1.5">
              <GitBranchPlus size={14} style={{ color: 'var(--wb-accent)' }} />
              <span>{t('ai.genPreviewTitle', { count: previewCount })}</span>
            </span>
            {genLoading && (
              <span
                className="text-[12px] font-medium flex items-center gap-1.5"
                style={{ color: 'var(--wb-accent)' }}
              >
                <Loader2 size={13} className="animate-spin" />
                <span>{t('ai.thinking')}</span>
              </span>
            )}
          </div>

          {genError && (
            <div
              className="mb-2.5 p-2.5 rounded-ctl border text-[12.5px] shrink-0"
              style={{
                background: 'var(--wb-danger-soft)',
                borderColor: 'var(--wb-danger-border)',
                color: 'var(--wb-danger)'
              }}
            >
              {genError}
            </div>
          )}

          <div
            className="flex-1 rounded-card border p-3.5 overflow-y-auto"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            {genDraftParsed ? (
              <div className="space-y-2">
                <div
                  className="px-3 py-1 rounded-ctl text-[12.5px] font-semibold inline-block text-white"
                  style={{ background: 'var(--wb-accent)' }}
                >
                  {genDraftParsed.rootTitle}
                </div>
                <PreviewTreeNodes nodes={genDraftParsed.nodes} />
              </div>
            ) : (
              <div
                className="h-full flex items-center justify-center text-center text-[12.5px] px-4 leading-relaxed"
                style={{ color: 'var(--wb-text-muted)' }}
              >
                {t('ai.genPreviewEmpty')}
              </div>
            )}
          </div>
        </div>
      </div>

      <ModalFooter>
        <button
          onClick={closeModal}
          className="wb-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
          style={{ color: 'var(--wb-text-secondary)' }}
        >
          {t('common.cancel')}
        </button>

        <div className="flex items-center gap-2">
          {genLoading ? (
            <button
              onClick={abortActiveRequest}
              className="h-8 px-3.5 rounded-ctl text-[12.5px] font-medium text-white flex items-center gap-1.5"
              style={{ background: 'var(--wb-danger)' }}
            >
              <Square size={13} />
              <span>{t('ai.stop')}</span>
            </button>
          ) : (
            <button
              disabled={!inputText.trim()}
              onClick={handleGenerate}
              className="wb-btn h-8 px-3.5 rounded-ctl border text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-40"
              style={{
                borderColor: 'var(--wb-accent-border)',
                background: 'var(--wb-accent-soft)',
                color: 'var(--wb-accent)'
              }}
            >
              <Sparkles size={14} />
              <span>{genDraftParsed ? t('ai.genRegenerate') : t('ai.genStartBtn')}</span>
            </button>
          )}

          <button
            disabled={!genDraftParsed || genDraftParsed.nodes.length === 0 || genLoading}
            onClick={() => {
              if (genDraftParsed) {
                applyGeneratedMap(genDraftParsed, applyTarget);
              }
            }}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-40"
          >
            {t('ai.genApplyBtn')}
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
