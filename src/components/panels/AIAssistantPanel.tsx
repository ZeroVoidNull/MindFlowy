import React, { useEffect, useRef, useState } from 'react';
import {
  Braces,
  Check,
  CheckSquare,
  Copy,
  FileText,
  GitBranchPlus,
  GitCompare,
  Languages,
  LayoutTemplate,
  Loader2,
  Network,
  Plus,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X
} from 'lucide-react';
import { LOCALE_OPTIONS, useI18n, type LocaleId } from '../../core/i18n';
import { findTopicWithParent } from '../../core/model/treeUtils';
import { clampPanelWidth } from '../../core/ui/panelLayout';
import { isImeComposingKeyEvent } from '../../hooks/useKeyboardShortcuts';
import { useWindowWidth } from '../../hooks/useWindowWidth';
import { isAIConfigReady, useAIStore } from '../../store/useAIStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { FluidSegmentedControl } from '../common/FluidSegmentedControl';
import { ResizeHandle } from '../common/ResizeHandle';
import { SelectControl } from '../common/SelectControl';

export const AIAssistantPanel: React.FC = () => {
  const { locale, t } = useI18n();
  const aiPanelOpen = useUIStore((s) => s.aiPanelOpen);
  const aiPanelWidth = useUIStore((s) => s.aiPanelWidth);
  const setAiPanelOpen = useUIStore((s) => s.setAiPanelOpen);
  const setPanelWidth = useUIStore((s) => s.setPanelWidth);
  const resetPanelWidth = useUIStore((s) => s.resetPanelWidth);
  const windowWidth = useWindowWidth();
  const viewMode = useUIStore((s) => s.viewMode);
  const showMiniMap = useUIStore((s) => s.showMiniMap);
  const openModal = useUIStore((s) => s.openModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);
  const showToast = useUIStore((s) => s.showToast);

  const workbook = useWorkbookStore((s) => s.workbook);
  const selectedTopicIds = useWorkbookStore((s) => s.selectedTopicIds);
  const setNotes = useWorkbookStore((s) => s.setNotes);

  const config = useAIStore((s) => s.config);
  const messages = useAIStore((s) => s.messages);
  const isGenerating = useAIStore((s) => s.isGenerating);
  const streamingContent = useAIStore((s) => s.streamingContent);
  const error = useAIStore((s) => s.error);
  const clearMessages = useAIStore((s) => s.clearMessages);
  const abortActiveRequest = useAIStore((s) => s.abortActiveRequest);
  const sendChatMessage = useAIStore((s) => s.sendChatMessage);
  const runExpandTopic = useAIStore((s) => s.runExpandTopic);
  const runExtractActionItems = useAIStore((s) => s.runExtractActionItems);
  const runGenerateNote = useAIStore((s) => s.runGenerateNote);
  const runSummarizeBranch = useAIStore((s) => s.runSummarizeBranch);
  const runRewriteTopic = useAIStore((s) => s.runRewriteTopic);
  const runTranslate = useAIStore((s) => s.runTranslate);
  const applyNodesAsChildren = useAIStore((s) => s.applyNodesAsChildren);
  const applyNodesAsNewSheet = useAIStore((s) => s.applyNodesAsNewSheet);

  const [scope, setScope] = useState<'selected' | 'sheet'>('selected');
  const [translateTarget, setTranslateTarget] = useState<LocaleId>(() =>
    locale === 'en' ? 'zh-CN' : 'en'
  );
  const [draft, setDraft] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, streamingContent, isGenerating]);

  if (!aiPanelOpen) return null;

  const sheet = getActiveSheetFromWorkbook(workbook);
  const selectedId = selectedTopicIds[0] || sheet.rootTopic.id;
  const selectedTopic =
    findTopicWithParent(sheet.rootTopic, selectedId)?.topic || sheet.rootTopic;
  const ready = isAIConfigReady(config);

  const handleSend = () => {
    const clean = draft.trim();
    if (!clean || isGenerating) return;
    setDraft('');
    void sendChatMessage(clean, scope);
  };

  const effectiveWidth = clampPanelWidth('aiPanel', aiPanelWidth, windowWidth);

  return (
    <aside
      id="ai-assistant-panel"
      className={`absolute right-[8px] ${
        viewMode === 'mindmap' ? (showMiniMap ? 'bottom-[178px]' : 'bottom-[60px]') : 'bottom-[8px]'
      } max-w-[calc(100vw-16px)] z-20 wb-glass-drawer rounded-panel flex flex-col overflow-hidden mf-animate-in transition-[top] duration-150`}
      style={{
        width: `${effectiveWidth}px`,
        top: 'calc(60px + var(--wb-doc-tabs-offset, 0px))'
      }}
    >
      <ResizeHandle
        panel="aiPanel"
        side="left"
        width={effectiveWidth}
        onResize={(nextW) => setPanelWidth('aiPanel', nextW, windowWidth)}
        onReset={() => resetPanelWidth('aiPanel')}
        ariaLabel={t('titlebar.aiAssistant')}
      />
      {/* Header */}
      <div
        className="px-3.5 py-2.5 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles size={15} className="shrink-0" style={{ color: 'var(--wb-accent)' }} />
          <span className="text-[13px] font-semibold truncate">{t('titlebar.aiAssistant')}</span>
          <button
            onClick={() => openSettingsSection('ai')}
            className="wb-btn text-[11px] font-mono px-2 py-0.5 rounded-chip truncate max-w-[136px] border"
            style={{
              background: 'var(--wb-surface-muted)',
              color: 'var(--wb-text-secondary)',
              borderColor: 'var(--wb-border)'
            }}
            title={t('ai.openAiSettings')}
          >
            {config.model.trim() || t('ai.modelUnset')}
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={() => openSettingsSection('ai')}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
            style={{ color: 'var(--wb-text-secondary)' }}
            title={t('ai.openAiSettings')}
          >
            <Settings size={14} />
          </button>
          {messages.length > 0 && (
            <button
              onClick={clearMessages}
              className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
              style={{ color: 'var(--wb-text-secondary)' }}
              title={t('ai.clearChat')}
            >
              <Trash2 size={14} />
            </button>
          )}
          <button
            onClick={() => setAiPanelOpen(false)}
            className="wb-btn w-7 h-7 rounded-ctl flex items-center justify-center"
            style={{ color: 'var(--wb-text-secondary)' }}
            aria-label={t('common.close')}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Unconfigured Onboarding Banner */}
      {!ready && (
        <div className="m-2.5 p-3 rounded-card wb-card space-y-2 shrink-0">
          <div className="text-[12.5px] font-semibold flex items-center gap-1.5">
            <Sparkles size={14} style={{ color: 'var(--wb-accent)' }} />
            <span>{t('ai.notConfiguredTitle')}</span>
          </div>
          <p className="text-[12px] leading-relaxed" style={{ color: 'var(--wb-text-secondary)' }}>
            {t('ai.notConfiguredDesc')}
          </p>
          <button
            onClick={() => openSettingsSection('ai')}
            className="wb-primary-btn w-full h-8 px-3 rounded-ctl text-[12.5px] font-medium flex items-center justify-center gap-1.5"
          >
            <Settings size={14} />
            <span>{t('ai.openAiSettings')}</span>
          </button>
        </div>
      )}

      {/* Target Node & Quick Actions */}
      <div
        className="wb-well px-3 py-2.5 border-b space-y-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="shrink-0" style={{ color: 'var(--wb-text-muted)' }}>
              {t('ai.contextScope')}
            </span>
            <span
              className="font-semibold truncate px-1.5 py-0.5 rounded-chip"
              style={{ background: 'var(--wb-surface)', color: 'var(--wb-text)' }}
              title={selectedTopic.title}
            >
              {scope === 'selected' ? selectedTopic.title : sheet.title}
            </span>
          </div>

          <FluidSegmentedControl
            variant="rounded"
            size="xs"
            accentActive
            value={scope}
            onChange={setScope}
            options={[
              { id: 'selected', label: t('ai.scopeSelected') },
              { id: 'sheet', label: t('ai.scopeSheet') }
            ]}
          />
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            disabled={isGenerating}
            onClick={() => void runExpandTopic(selectedId, { depth: 1 })}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <GitBranchPlus size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actExpand')}</span>
          </button>
          <button
            disabled={isGenerating}
            onClick={() => void runExpandTopic(selectedId, { depth: 2 })}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <Network size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actBreakdown')}</span>
          </button>
          <button
            disabled={isGenerating}
            onClick={() => void runGenerateNote(selectedId)}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <FileText size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actNote')}</span>
          </button>
          <button
            disabled={isGenerating}
            onClick={() => void runSummarizeBranch(selectedId)}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <Braces size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actSummary')}</span>
          </button>
          <button
            disabled={isGenerating}
            onClick={() => void runRewriteTopic(selectedId, 'concise')}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <Wand2 size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actRewrite')}</span>
          </button>
          <button
            disabled={isGenerating}
            onClick={() => void runExtractActionItems(selectedId)}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <CheckSquare size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
            <span className="truncate">{t('ai.actActions')}</span>
          </button>
        </div>

        {/* Translate Row + Generate / Reorganize Studio Buttons */}
        <div className="flex items-center gap-1.5">
          <div
            className="flex-1 h-8 flex items-center rounded-ctl border overflow-hidden"
            style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
          >
            <button
              disabled={isGenerating}
              onClick={() =>
                void runTranslate(
                  selectedId,
                  scope === 'sheet' ? 'sheet' : 'branch',
                  translateTarget
                )
              }
              className="wb-btn flex-1 h-full px-2.5 text-[12px] font-medium flex items-center gap-1.5 disabled:opacity-45 truncate"
            >
              <Languages size={14} style={{ color: 'var(--wb-text-secondary)' }} className="shrink-0" />
              <span>{t('ai.actTranslate')}</span>
            </button>
            <SelectControl
              value={translateTarget}
              onChange={(val) => setTranslateTarget(val as LocaleId)}
              className="h-full px-2 text-[11.5px] !rounded-none !border-0 !border-l !bg-transparent shrink-0"
              style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-secondary)' }}
              ariaLabel={t('ai.translateTarget')}
              align="right"
              menuMinWidth={136}
              options={LOCALE_OPTIONS.map((opt) => ({ value: opt.id, label: opt.nativeName }))}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            onClick={() => openModal('aiReorganize')}
            className="wb-btn h-8 px-2.5 rounded-ctl border text-[12px] font-medium flex items-center justify-center gap-1.5"
            style={{
              borderColor: 'var(--wb-accent-border)',
              background: 'var(--wb-accent-soft)',
              color: 'var(--wb-accent)'
            }}
          >
            <GitCompare size={14} className="shrink-0" />
            <span className="truncate">{t('ai.actReorganize')}</span>
          </button>

          <button
            onClick={() => openModal('aiGenerate')}
            className="wb-primary-btn h-8 px-2.5 rounded-ctl text-[12px] font-medium flex items-center justify-center gap-1.5"
          >
            <LayoutTemplate size={14} className="shrink-0" />
            <span className="truncate">{t('ai.actGenerateMap')}</span>
          </button>
        </div>
      </div>

      {/* Chat Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-2.5 min-h-0">
        {messages.length === 0 && !isGenerating && (
          <div
            className="p-4 rounded-card border border-dashed text-center text-[12.5px] leading-relaxed"
            style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-muted)' }}
          >
            {t('ai.emptyChatHint')}
          </div>
        )}

        {messages.map((msg) => {
          const isUser = msg.role === 'user';
          return (
            <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} gap-1.5`}>
              <div
                className="max-w-[92%] rounded-card px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words border"
                style={
                  isUser
                    ? {
                        background: 'var(--wb-accent-soft)',
                        borderColor: 'var(--wb-accent-border)',
                        color: 'var(--wb-text)'
                      }
                    : {
                        background: 'var(--wb-surface)',
                        borderColor: 'var(--wb-border)',
                        color: 'var(--wb-text)'
                      }
                }
              >
                {msg.content}
              </div>

              {!isUser && (
                <div className="flex flex-wrap items-center gap-1">
                  {msg.parsedNodes && msg.parsedNodes.length > 0 && (
                    <>
                      <button
                        onClick={() => applyNodesAsChildren(selectedId, msg.parsedNodes!)}
                        className="wb-btn px-2 py-1 rounded-ctl border text-[11.5px] font-medium flex items-center gap-1"
                        style={{
                          borderColor: 'var(--wb-accent-border)',
                          background: 'var(--wb-accent-soft)',
                          color: 'var(--wb-accent)'
                        }}
                      >
                        <Plus size={12} />
                        <span>{t('ai.insertAsChildren')}</span>
                      </button>
                      <button
                        onClick={() =>
                          applyNodesAsNewSheet(
                            msg.parsedTitle || selectedTopic.title,
                            msg.parsedNodes!
                          )
                        }
                        className="wb-btn px-2 py-1 rounded-ctl border text-[11.5px] font-medium flex items-center gap-1"
                        style={{
                          borderColor: 'var(--wb-border)',
                          background: 'var(--wb-surface)',
                          color: 'var(--wb-text-secondary)'
                        }}
                      >
                        <LayoutTemplate size={12} />
                        <span>{t('ai.createNewSheet')}</span>
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => {
                      setNotes(selectedId, msg.content);
                      showToast(t('toasts.noteSaved'));
                    }}
                    className="wb-btn px-2 py-1 rounded-ctl border text-[11.5px] font-medium flex items-center gap-1"
                    style={{
                      borderColor: 'var(--wb-border)',
                      background: 'var(--wb-surface)',
                      color: 'var(--wb-text-secondary)'
                    }}
                  >
                    <FileText size={12} />
                    <span>{t('ai.writeToNote')}</span>
                  </button>
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(msg.content);
                      setCopiedMsgId(msg.id);
                      setTimeout(() => setCopiedMsgId(null), 1500);
                    }}
                    className="wb-btn px-2 py-1 rounded-ctl border text-[11.5px] font-medium flex items-center gap-1"
                    style={{
                      borderColor: 'var(--wb-border)',
                      background: 'var(--wb-surface)',
                      color: 'var(--wb-text-secondary)'
                    }}
                  >
                    {copiedMsgId === msg.id ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedMsgId === msg.id ? t('common.copied') : t('common.copy')}</span>
                  </button>
                </div>
              )}
            </div>
          );
        })}

        {isGenerating && (
          <div className="space-y-1.5">
            <div
              className="rounded-card px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words border"
              style={{
                background: 'var(--wb-surface)',
                borderColor: 'var(--wb-accent-border)',
                color: 'var(--wb-text)'
              }}
            >
              <div className="flex items-center gap-1.5 text-[11.5px] font-semibold mb-1" style={{ color: 'var(--wb-accent)' }}>
                <Loader2 size={12} className="animate-spin shrink-0" />
                <span>{t('ai.thinking')}</span>
              </div>
              {streamingContent}
            </div>
            <button
              onClick={abortActiveRequest}
              className="wb-btn px-2.5 py-1 rounded-ctl border text-[12px] font-medium flex items-center gap-1.5"
              style={{
                borderColor: 'var(--wb-danger-border)',
                background: 'var(--wb-danger-soft)',
                color: 'var(--wb-danger)'
              }}
            >
              <Square size={11} />
              <span>{t('ai.stop')}</span>
            </button>
          </div>
        )}

        {error && (
          <div
            className="p-2.5 rounded-ctl border text-[12px]"
            style={{
              background: 'var(--wb-danger-soft)',
              borderColor: 'var(--wb-danger-border)',
              color: 'var(--wb-danger)'
            }}
          >
            {error}
          </div>
        )}
      </div>

      {/* Composer */}
      <div
        className="wb-well p-2.5 border-t shrink-0"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        <div
          className="rounded-card border p-2 flex items-end gap-2"
          style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
        >
          <textarea
            rows={2}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (isImeComposingKeyEvent(e)) return;
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                e.stopPropagation();
                handleSend();
              }
            }}
            placeholder={t('ai.chatPlaceholder')}
            className="wb-input-bare flex-1 bg-transparent outline-none text-[13px] resize-none leading-relaxed"
            style={{ color: 'var(--wb-text)' }}
          />
          {isGenerating ? (
            <button
              onClick={abortActiveRequest}
              className="w-8 h-8 rounded-ctl text-white shrink-0 flex items-center justify-center"
              style={{ background: 'var(--wb-danger)' }}
              title={t('ai.stop')}
            >
              <Square size={13} />
            </button>
          ) : (
            <button
              disabled={!draft.trim()}
              onClick={handleSend}
              className="wb-primary-btn w-8 h-8 rounded-ctl shrink-0 disabled:opacity-40 flex items-center justify-center"
              title={t('ai.send')}
            >
              <Send size={14} />
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
