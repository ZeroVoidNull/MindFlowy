import React, { useMemo } from 'react';
import {
  ArrowRight,
  CalendarCheck2,
  Check,
  CheckSquare,
  FolderTree,
  GitBranchPlus,
  GitCompare,
  Lightbulb,
  Loader2,
  MoveRight,
  PenLine,
  Settings,
  Sparkles,
  Square,
  Tag
} from 'lucide-react';
import {
  getTopicBreadcrumb,
  previewProposalsDiff,
  type AIReorganizeMode,
  type AIReorganizeProposal,
  type AIReorganizeProposalKind
} from '../../core/ai/reorganize';
import { useI18n } from '../../core/i18n';
import { countTopics, findTopicWithParent } from '../../core/model/treeUtils';
import type { Sheet, TopicTask } from '../../core/model/types';
import { isAIConfigReady, useAIStore } from '../../store/useAIStore';
import { useUIStore } from '../../store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../../store/useWorkbookStore';
import { ModalFooter, ModalHeader, ModalShell } from '../common/ModalShell';

function formatTaskStatus(
  status: NonNullable<TopicTask['status']>,
  t: ReturnType<typeof useI18n>['t']
): string {
  switch (status) {
    case 'todo':
      return t('task.statusTodo');
    case 'in-progress':
      return t('task.statusInProgress');
    case 'blocked':
      return t('task.statusBlocked');
    case 'done':
      return t('task.statusDone');
  }
}

function formatTaskSummary(
  task: Partial<TopicTask> | undefined,
  t: ReturnType<typeof useI18n>['t']
): string {
  const emptyLabel = t('ai.reorgNoTask');
  if (!task) return emptyLabel;
  const parts: string[] = [];
  if (task.status) parts.push(formatTaskStatus(task.status, t));
  if (typeof task.priority === 'number') parts.push(`P${task.priority}`);
  if (typeof task.progress === 'number') parts.push(`${task.progress}%`);
  if (task.startDate && task.dueDate) {
    parts.push(`${task.startDate} → ${task.dueDate}`);
  } else if (task.dueDate) {
    parts.push(`${t('task.dueDate')}: ${task.dueDate}`);
  } else if (task.startDate) {
    parts.push(`${t('task.startDate')}: ${task.startDate}`);
  }
  if (typeof task.effortHours === 'number') parts.push(`${task.effortHours}h`);
  if (task.assignee) parts.push(`@${task.assignee}`);
  return parts.length > 0 ? parts.join(' · ') : emptyLabel;
}

function getKindMeta(
  kind: AIReorganizeProposalKind,
  t: ReturnType<typeof useI18n>['t']
): {
  label: string;
  bg: string;
  border: string;
  color: string;
  icon: React.ReactNode;
} {
  switch (kind) {
    case 'add-child':
      return {
        label: t('ai.reorgKindAddChild'),
        bg: 'rgba(16, 185, 129, 0.12)',
        border: 'rgba(16, 185, 129, 0.3)',
        color: '#10b981',
        icon: <GitBranchPlus size={12} />
      };
    case 'move-topic':
      return {
        label: t('ai.reorgKindMoveTopic'),
        bg: 'rgba(59, 130, 246, 0.12)',
        border: 'rgba(59, 130, 246, 0.3)',
        color: '#3b82f6',
        icon: <MoveRight size={12} />
      };
    case 'rename-topic':
      return {
        label: t('ai.reorgKindRenameTopic'),
        bg: 'rgba(245, 158, 11, 0.12)',
        border: 'rgba(245, 158, 11, 0.32)',
        color: '#d97706',
        icon: <PenLine size={12} />
      };
    case 'update-task':
      return {
        label: t('ai.reorgKindUpdateTask'),
        bg: 'rgba(139, 92, 246, 0.12)',
        border: 'rgba(139, 92, 246, 0.32)',
        color: '#8b5cf6',
        icon: <CheckSquare size={12} />
      };
    case 'add-label':
      return {
        label: t('ai.reorgKindAddLabel'),
        bg: 'rgba(6, 182, 212, 0.12)',
        border: 'rgba(6, 182, 212, 0.32)',
        color: '#0891b2',
        icon: <Tag size={12} />
      };
  }
}

const ProposalDiffPreview: React.FC<{
  proposal: AIReorganizeProposal;
  sheet: Sheet;
}> = ({ proposal, sheet }) => {
  const { t } = useI18n();
  const found = findTopicWithParent(sheet.rootTopic, proposal.targetTopicId);

  if (proposal.kind === 'add-child') {
    return (
      <div className="space-y-1 text-[12.5px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className="px-2 py-0.5 rounded-chip text-[11.5px]"
            style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-secondary)' }}
          >
            {t('ai.reorgUnderParent', { title: proposal.targetTitle })}
          </span>
          <ArrowRight size={12} className="shrink-0 opacity-60" />
          <span
            className="px-2 py-0.5 rounded-chip font-medium"
            style={{ background: 'rgba(16, 185, 129, 0.14)', color: '#10b981' }}
          >
            + {proposal.payload.title}
          </span>
        </div>
        {proposal.payload.note && (
          <div className="text-[11.5px] pl-1 leading-snug" style={{ color: 'var(--wb-text-muted)' }}>
            {proposal.payload.note}
          </div>
        )}
      </div>
    );
  }

  if (proposal.kind === 'move-topic') {
    const prevParentLabel =
      found?.container === 'detached'
        ? t('ai.reorgFloatingTag')
        : found?.parent?.title || sheet.rootTopic.title;
    const destParentLabel =
      proposal.payload.newParentTitle ||
      findTopicWithParent(sheet.rootTopic, proposal.payload.newParentId)?.topic.title ||
      proposal.payload.newParentId;
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        <span className="font-semibold">{proposal.targetTitle}</span>
        <span
          className="px-2 py-0.5 rounded-chip text-[11.5px]"
          style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--wb-text-secondary)' }}
        >
          {prevParentLabel}
        </span>
        <ArrowRight size={12} className="shrink-0 opacity-60" />
        <span
          className="px-2 py-0.5 rounded-chip text-[11.5px] font-medium"
          style={{ background: 'rgba(59, 130, 246, 0.14)', color: '#3b82f6' }}
        >
          {destParentLabel}
        </span>
      </div>
    );
  }

  if (proposal.kind === 'rename-topic') {
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
        <span
          className="px-2 py-0.5 rounded-chip line-through"
          style={{ background: 'rgba(239, 68, 68, 0.1)', color: 'var(--wb-text-muted)' }}
        >
          {proposal.targetTitle}
        </span>
        <ArrowRight size={12} className="shrink-0 opacity-60" />
        <span
          className="px-2 py-0.5 rounded-chip font-semibold"
          style={{ background: 'rgba(245, 158, 11, 0.14)', color: 'var(--wb-text)' }}
        >
          {proposal.payload.newTitle}
        </span>
      </div>
    );
  }

  if (proposal.kind === 'update-task') {
    const beforeStr = formatTaskSummary(found?.topic.task, t);
    const mergedTask: TopicTask = {
      ...(found?.topic.task || {}),
      ...proposal.payload.task
    };
    const afterStr = formatTaskSummary(mergedTask, t);
    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
        <span
          className="px-2 py-0.5 rounded-chip font-mono text-[11px]"
          style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
        >
          {beforeStr}
        </span>
        <ArrowRight size={12} className="shrink-0 opacity-60" />
        <span
          className="px-2 py-0.5 rounded-chip font-mono text-[11px] font-medium"
          style={{ background: 'rgba(139, 92, 246, 0.14)', color: '#8b5cf6' }}
        >
          {afterStr}
        </span>
      </div>
    );
  }

  // add-label
  const existingLabels = found?.topic.labels || [];
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
      <span
        className="px-2 py-0.5 rounded-chip text-[11.5px]"
        style={{ background: 'var(--wb-surface-muted)', color: 'var(--wb-text-muted)' }}
      >
        {existingLabels.length > 0
          ? existingLabels.map((l) => `#${l}`).join(' ')
          : t('ai.reorgNoLabels')}
      </span>
      <ArrowRight size={12} className="shrink-0 opacity-60" />
      <span
        className="px-2 py-0.5 rounded-chip text-[11.5px] font-medium"
        style={{ background: 'rgba(6, 182, 212, 0.14)', color: '#0891b2' }}
      >
        + #{proposal.payload.label}
      </span>
    </div>
  );
};

export const AIReorganizeModal: React.FC = () => {
  const { t } = useI18n();
  const activeModal = useUIStore((s) => s.activeModal);
  const closeModal = useUIStore((s) => s.closeModal);
  const openSettingsSection = useUIStore((s) => s.openSettingsSection);

  const workbook = useWorkbookStore((s) => s.workbook);

  const config = useAIStore((s) => s.config);
  const reorgMode = useAIStore((s) => s.reorgMode);
  const reorgProposals = useAIStore((s) => s.reorgProposals);
  const reorgSelectedIds = useAIStore((s) => s.reorgSelectedIds);
  const reorgSheetId = useAIStore((s) => s.reorgSheetId);
  const reorgLoading = useAIStore((s) => s.reorgLoading);
  const reorgRaw = useAIStore((s) => s.reorgRaw);
  const reorgError = useAIStore((s) => s.reorgError);
  const reorgHasAnalyzed = useAIStore((s) => s.reorgHasAnalyzed);

  const setReorgMode = useAIStore((s) => s.setReorgMode);
  const toggleReorgProposal = useAIStore((s) => s.toggleReorgProposal);
  const selectAllReorgProposals = useAIStore((s) => s.selectAllReorgProposals);
  const deselectAllReorgProposals = useAIStore((s) => s.deselectAllReorgProposals);
  const runReorganizeSheet = useAIStore((s) => s.runReorganizeSheet);
  const applySelectedReorganizeProposals = useAIStore((s) => s.applySelectedReorganizeProposals);
  const abortActiveRequest = useAIStore((s) => s.abortActiveRequest);

  const activeSheet = getActiveSheetFromWorkbook(workbook);
  const targetSheet =
    (reorgProposals.length > 0 &&
      reorgSheetId &&
      workbook.sheets.find((s) => s.id === reorgSheetId)) ||
    activeSheet;

  const selectedIdSet = useMemo(() => new Set(reorgSelectedIds), [reorgSelectedIds]);

  const livePreview = useMemo(
    () => previewProposalsDiff(workbook, targetSheet.id, reorgProposals, selectedIdSet),
    [workbook, targetSheet.id, reorgProposals, selectedIdSet]
  );

  const totalTopicCount = useMemo(
    () => countTopics(targetSheet.rootTopic, true),
    [targetSheet.rootTopic]
  );
  const floatingCount = targetSheet.rootTopic.children?.detached?.length || 0;

  if (activeModal !== 'aiReorganize') return null;

  const ready = isAIConfigReady(config);

  const modeCards: Array<{
    id: AIReorganizeMode;
    title: string;
    desc: string;
    icon: React.ReactNode;
    badge?: string;
  }> = [
    {
      id: 'reorganize-floating',
      title: t('ai.reorgModeFloatingTitle'),
      desc: t('ai.reorgModeFloatingDesc'),
      icon: <FolderTree size={16} />,
      ...(floatingCount > 0
        ? { badge: t('ai.reorgFloatingBadge', { count: floatingCount }) }
        : {})
    },
    {
      id: 'fill-gaps',
      title: t('ai.reorgModeGapsTitle'),
      desc: t('ai.reorgModeGapsDesc'),
      icon: <Lightbulb size={16} />
    },
    {
      id: 'plan-tasks',
      title: t('ai.reorgModeTasksTitle'),
      desc: t('ai.reorgModeTasksDesc'),
      icon: <CalendarCheck2 size={16} />
    }
  ];

  const allSelected =
    reorgProposals.length > 0 && reorgSelectedIds.length === reorgProposals.length;

  return (
    <ModalShell
      modalId="aiReorganize"
      ariaLabel={t('ai.reorgModalTitle')}
      onClose={() => {
        if (!reorgLoading) closeModal();
      }}
      closeOnBackdrop={!reorgLoading}
      resizable
      minSize={{ width: 680, height: 480 }}
      maxWidthClass="max-w-4xl"
      heightClass="max-h-[86vh]"
    >
      <ModalHeader
        icon={<GitCompare size={16} />}
        title={t('ai.reorgModalTitle')}
        subtitle={t('ai.reorgModalSubtitle')}
        onClose={() => {
          if (reorgLoading) abortActiveRequest();
          closeModal();
        }}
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

      {/* Mode Selector & Unconfigured Banner */}
      <div
        className="px-5 py-3.5 border-b space-y-3 shrink-0 wb-well"
        style={{ borderColor: 'var(--wb-border)' }}
      >
        {!ready && (
          <div
            className="p-2.5 rounded-card border flex items-center justify-between gap-2 text-[12.5px]"
            style={{
              background: 'var(--wb-surface)',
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

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {modeCards.map((card) => {
            const active = reorgMode === card.id;
            return (
              <button
                key={card.id}
                type="button"
                disabled={reorgLoading}
                onClick={() => setReorgMode(card.id)}
                className="text-left p-3 rounded-card border transition-all cursor-pointer disabled:opacity-60"
                style={{
                  borderColor: active ? 'var(--wb-accent)' : 'var(--wb-border)',
                  background: active ? 'var(--wb-accent-soft)' : 'var(--wb-surface)',
                  boxShadow: active ? '0 0 0 1px var(--wb-accent-border)' : undefined
                }}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div
                    className="flex items-center gap-1.5 text-[13px] font-semibold"
                    style={{ color: active ? 'var(--wb-accent)' : 'var(--wb-text)' }}
                  >
                    {card.icon}
                    <span>{card.title}</span>
                  </div>
                  {card.badge && (
                    <span
                      className="text-[10.5px] font-medium px-1.5 py-0.5 rounded-chip shrink-0"
                      style={{
                        background: 'rgba(59, 130, 246, 0.14)',
                        color: '#3b82f6'
                      }}
                    >
                      {card.badge}
                    </span>
                  )}
                </div>
                <p
                  className="text-[11.5px] leading-relaxed"
                  style={{ color: 'var(--wb-text-secondary)' }}
                >
                  {card.desc}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Visual Diff Summary Banner */}
      <div
        className="px-5 py-2.5 border-b flex flex-wrap items-center justify-between gap-2 shrink-0"
        style={{ borderColor: 'var(--wb-border)', background: 'var(--wb-surface)' }}
      >
        <div className="flex flex-wrap items-center gap-2.5 text-[12px]">
          <span className="font-semibold flex items-center gap-1.5">
            <GitCompare size={14} style={{ color: 'var(--wb-accent)' }} />
            <span>{t('ai.reorgDiffBannerTitle')}</span>
          </span>
          <div className="flex items-center gap-1.5 font-mono text-[11.5px]">
            <span
              className="px-2 py-0.5 rounded-chip font-semibold"
              style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981' }}
            >
              {t('ai.reorgDiffAdded', { count: livePreview.diffSummary.addedCount })}
            </span>
            <span
              className="px-2 py-0.5 rounded-chip font-semibold"
              style={{ background: 'rgba(245, 158, 11, 0.12)', color: '#d97706' }}
            >
              {t('ai.reorgDiffModified', { count: livePreview.diffSummary.modifiedCount })}
            </span>
            <span
              className="px-2 py-0.5 rounded-chip font-semibold"
              style={{ background: 'rgba(239, 68, 68, 0.12)', color: '#ef4444' }}
            >
              {t('ai.reorgDiffRemoved', { count: livePreview.diffSummary.removedCount })}
            </span>
          </div>
        </div>

        {reorgProposals.length > 0 && (
          <div className="flex items-center gap-2 text-[12px]">
            <span style={{ color: 'var(--wb-text-muted)' }}>
              {t('ai.reorgSelectedSummary', {
                selected: reorgSelectedIds.length,
                total: reorgProposals.length
              })}
            </span>
            <button
              type="button"
              disabled={allSelected}
              onClick={selectAllReorgProposals}
              className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11.5px] disabled:opacity-45"
            >
              {t('ai.reorgSelectAll')}
            </button>
            <button
              type="button"
              disabled={reorgSelectedIds.length === 0}
              onClick={deselectAllReorgProposals}
              className="wb-secondary-btn h-6 px-2 rounded-ctl text-[11.5px] disabled:opacity-45"
            >
              {t('ai.reorgDeselectAll')}
            </button>
          </div>
        )}
      </div>

      {/* Proposal Checklist Body */}
      <div className="flex-1 overflow-y-auto p-5 space-y-2.5 min-h-[260px]">
        {reorgError && (
          <div
            className="p-3 rounded-card border text-[12.5px]"
            style={{
              background: 'var(--wb-danger-soft)',
              borderColor: 'var(--wb-danger-border)',
              color: 'var(--wb-danger)'
            }}
          >
            {reorgError}
          </div>
        )}

        {reorgLoading && (
          <div
            className="p-6 rounded-card border flex flex-col items-center justify-center gap-3 text-center"
            style={{ borderColor: 'var(--wb-accent-border)', background: 'var(--wb-well)' }}
          >
            <Loader2 size={22} className="animate-spin" style={{ color: 'var(--wb-accent)' }} />
            <div className="text-[13px] font-medium">{t('ai.reorgAnalyzing')}</div>
            {reorgRaw.length > 0 && (
              <div
                className="max-w-lg w-full max-h-24 overflow-hidden text-left font-mono text-[11px] px-3 py-2 rounded-ctl border opacity-75 whitespace-pre-wrap break-all"
                style={{ background: 'var(--wb-surface)', borderColor: 'var(--wb-border)' }}
              >
                {reorgRaw.slice(-360)}
              </div>
            )}
          </div>
        )}

        {!reorgLoading && reorgProposals.length === 0 && (
          <div
            className="h-full min-h-[200px] rounded-card border border-dashed p-6 flex flex-col items-center justify-center text-center gap-2"
            style={{ borderColor: 'var(--wb-border)', color: 'var(--wb-text-muted)' }}
          >
            <Sparkles size={22} style={{ color: 'var(--wb-accent)', opacity: 0.75 }} />
            <div className="text-[13.5px] font-semibold" style={{ color: 'var(--wb-text)' }}>
              {reorgHasAnalyzed ? t('ai.reorgNoProposals') : t('ai.reorgEmptyTitle')}
            </div>
            {!reorgHasAnalyzed && (
              <p className="text-[12px] max-w-md leading-relaxed">
                {t('ai.reorgEmptyDesc', {
                  sheet: targetSheet.title,
                  topics: totalTopicCount,
                  floating: floatingCount
                })}
              </p>
            )}
          </div>
        )}

        {!reorgLoading &&
          reorgProposals.map((proposal) => {
            const checked = selectedIdSet.has(proposal.id);
            const kindMeta = getKindMeta(proposal.kind, t);
            const breadcrumb = getTopicBreadcrumb(targetSheet, proposal.targetTopicId);
            const found = findTopicWithParent(targetSheet.rootTopic, proposal.targetTopicId);
            const isFloating = found?.container === 'detached';

            return (
              <div
                key={proposal.id}
                role="checkbox"
                aria-checked={checked}
                tabIndex={0}
                onClick={() => toggleReorgProposal(proposal.id)}
                onKeyDown={(e) => {
                  if (e.key === ' ' || e.key === 'Enter') {
                    e.preventDefault();
                    toggleReorgProposal(proposal.id);
                  }
                }}
                className="p-3.5 rounded-card border transition-all cursor-pointer flex items-start gap-3"
                style={{
                  borderColor: checked ? 'var(--wb-accent-border)' : 'var(--wb-border)',
                  background: checked ? 'var(--wb-surface)' : 'var(--wb-well)',
                  opacity: checked ? 1 : 0.72
                }}
              >
                {/* Checkbox visual */}
                <span
                  className="mt-0.5 w-4 h-4 rounded-[4px] border flex items-center justify-center shrink-0 transition-colors"
                  style={{
                    borderColor: checked ? 'var(--wb-accent)' : 'var(--wb-border)',
                    background: checked ? 'var(--wb-accent)' : 'transparent',
                    color: '#fff'
                  }}
                >
                  {checked && <Check size={12} strokeWidth={2.8} />}
                </span>

                <div className="flex-1 min-w-0 space-y-2">
                  {/* Top row: Kind Badge + Breadcrumb */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-chip border text-[11px] font-semibold shrink-0"
                      style={{
                        background: kindMeta.bg,
                        borderColor: kindMeta.border,
                        color: kindMeta.color
                      }}
                    >
                      {kindMeta.icon}
                      <span>{kindMeta.label}</span>
                    </span>

                    {isFloating && (
                      <span
                        className="px-1.5 py-0.5 rounded-chip text-[10.5px] font-medium shrink-0"
                        style={{
                          background: 'rgba(59, 130, 246, 0.12)',
                          color: '#3b82f6'
                        }}
                      >
                        {t('ai.reorgFloatingTag')}
                      </span>
                    )}

                    <span
                      className="text-[11.5px] truncate"
                      style={{ color: 'var(--wb-text-muted)' }}
                      title={breadcrumb.join(' › ')}
                    >
                      {breadcrumb.length > 0 ? breadcrumb.join(' › ') : proposal.targetTitle}
                    </span>
                  </div>

                  {/* Before -> After visual diff */}
                  <ProposalDiffPreview proposal={proposal} sheet={targetSheet} />

                  {/* AI Reason */}
                  {proposal.reason && (
                    <div
                      className="text-[11.5px] leading-relaxed flex items-start gap-1.5"
                      style={{ color: 'var(--wb-text-secondary)' }}
                    >
                      <Sparkles
                        size={11.5}
                        className="mt-0.5 shrink-0"
                        style={{ color: 'var(--wb-accent)' }}
                      />
                      <span>{proposal.reason}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
      </div>

      <ModalFooter>
        <button
          onClick={() => {
            if (reorgLoading) abortActiveRequest();
            closeModal();
          }}
          className="wb-btn h-8 px-3.5 rounded-ctl text-[12.5px] font-medium"
          style={{ color: 'var(--wb-text-secondary)' }}
        >
          {t('common.cancel')}
        </button>

        <div className="flex items-center gap-2">
          {reorgLoading ? (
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
              onClick={() => void runReorganizeSheet(reorgMode)}
              className="wb-btn h-8 px-3.5 rounded-ctl border text-[12.5px] font-medium flex items-center gap-1.5"
              style={{
                borderColor: 'var(--wb-accent-border)',
                background: 'var(--wb-accent-soft)',
                color: 'var(--wb-accent)'
              }}
            >
              <Sparkles size={14} />
              <span>
                {reorgHasAnalyzed ? t('ai.reorgReanalyzeBtn') : t('ai.reorgAnalyzeBtn')}
              </span>
            </button>
          )}

          <button
            disabled={reorgLoading || livePreview.appliedCount === 0}
            onClick={() => applySelectedReorganizeProposals()}
            className="wb-primary-btn h-8 px-4 rounded-ctl text-[12.5px] font-medium disabled:opacity-40"
          >
            {t('ai.reorgApplyBtn', { count: livePreview.appliedCount })}
          </button>
        </div>
      </ModalFooter>
    </ModalShell>
  );
};
