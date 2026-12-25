import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyProposalsToSheet,
  buildReorganizeMessages,
  getTopicBreadcrumb,
  normalizeProposalTask,
  parseReorganizeProposals,
  previewProposalsDiff,
  serializeSheetForReorganize,
  type AIReorganizeProposal
} from '../src/core/ai/reorganize';
import { createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import type { Sheet, Workbook } from '../src/core/model/types';
import { useAIStore } from '../src/store/useAIStore';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

function buildFixtureWorkbook(): { workbook: Workbook; sheet: Sheet } {
  const wb = createEmptyWorkbook('Q3 Product Roadmap');
  const sheet = wb.sheets[0];
  sheet.id = 'sheet-main';
  sheet.title = 'Roadmap';
  sheet.rootTopic.id = 'root-1';
  sheet.rootTopic.title = 'Q3 Product Roadmap';

  const eng = createTopic('Engineering', {
    id: 'branch-eng',
    labels: ['core'],
    children: {
      attached: [
        createTopic('Auth Service', {
          id: 'topic-auth',
          notes: { plain: 'OAuth2 + SSO' },
          children: {
            attached: [createTopic('Token Refresh', { id: 'topic-token' })]
          }
        })
      ]
    }
  });

  const gtm = createTopic('Go To Market', {
    id: 'branch-gtm',
    children: {
      attached: [createTopic('Launch Blog', { id: 'topic-blog' })]
    }
  });

  const floating1 = createTopic('Redis Rate Limiter', {
    id: 'float-redis',
    position: { x: 320, y: -140 }
  });

  const floating2 = createTopic('Pricing Tiers Draft', {
    id: 'float-pricing',
    position: { x: -280, y: 180 }
  });

  sheet.rootTopic.children = {
    attached: [eng, gtm],
    detached: [floating1, floating2]
  };

  return { workbook: wb, sheet };
}

describe('AI Reorganize Prompt Builders & Sheet Serializer', () => {
  it('serializes attached hierarchy and detached floating topics with exact [id] tags', () => {
    const { sheet } = buildFixtureWorkbook();
    const serialized = serializeSheetForReorganize(sheet);

    expect(serialized).toContain('- [root-1] Q3 Product Roadmap (root)');
    expect(serialized).toContain('- [branch-eng] Engineering {core}');
    expect(serialized).toContain('- [topic-auth] Auth Service [Note: OAuth2 + SSO]');
    expect(serialized).toContain('- [topic-token] Token Refresh');
    expect(serialized).toContain('Floating / Detached Topics:');
    expect(serialized).toContain('- [float-redis] Redis Rate Limiter (floating)');
    expect(serialized).toContain('- [float-pricing] Pricing Tiers Draft (floating)');
  });

  it('builds distinct grounded prompts for all 3 reorganize modes and respects outputLanguage', () => {
    const { sheet } = buildFixtureWorkbook();

    const floatingMsgs = buildReorganizeMessages(sheet, 'reorganize-floating', 'en');
    expect(floatingMsgs).toHaveLength(2);
    expect(floatingMsgs[0].role).toBe('system');
    expect(floatingMsgs[0].content).toContain('Reorganize & Classify');
    expect(floatingMsgs[0].content).toContain('move-topic');
    expect(floatingMsgs[0].content).toContain('English');
    expect(floatingMsgs[1].content).toContain('[float-redis]');
    expect(floatingMsgs[1].content).toContain('[branch-eng]');

    const gapsMsgs = buildReorganizeMessages(sheet, 'fill-gaps', 'zh-CN');
    expect(gapsMsgs[0].content).toContain('Fill Knowledge Gaps');
    expect(gapsMsgs[0].content).toContain('Simplified Chinese');
    expect(gapsMsgs[1].content).toContain('[root-1]');

    const tasksMsgs = buildReorganizeMessages(sheet, 'plan-tasks', 'ja');
    expect(tasksMsgs[0].content).toContain('Smart Task Planning');
    expect(tasksMsgs[0].content).toContain('update-task');
    expect(tasksMsgs[0].content).toContain('Japanese');
    expect(tasksMsgs[1].content).toContain('[topic-auth]');
  });
});

describe('AI Reorganize Fault-Tolerant Parser & Safety Guards', () => {
  it('parses markdown-fenced JSON with <think> blocks, trailing commas, and flat/nested payloads', () => {
    const { sheet } = buildFixtureWorkbook();
    const raw = `
<think>Let's classify floating items and plan tasks carefully.</think>
Here are my recommended changes:
\`\`\`json
{
  "proposals": [
    {
      "id": "p-move",
      "kind": "move-topic",
      "targetTopicId": "float-redis",
      "payload": { "newParentId": "branch-eng" },
      "reason": "Rate limiting belongs under Engineering."
    },
    {
      "kind": "add-child",
      "targetTopicId": "branch-gtm",
      "title": "Customer Case Studies",
      "note": "Prepare 3 beta launch testimonials",
      "reason": "Strengthen social proof before launch."
    },
    {
      "kind": "rename-topic",
      "targetTopicId": "topic-blog",
      "payload": { "newTitle": "GA Launch Announcement Post" },
      "reason": "Clearer deliverable naming."
    },
    {
      "kind": "update-task",
      "targetTopicId": "topic-auth",
      "payload": {
        "task": {
          "status": "in_progress",
          "priority": "P1",
          "progress": "65%",
          "startDate": "2026-07-01",
          "dueDate": "2026-07-15",
          "effortHours": "12h",
          "assignee": "Alice"
        }
      },
      "reason": "Auth is on the critical path."
    },
    {
      "kind": "add-label",
      "targetTopicId": "topic-auth",
      "payload": { "label": "security" },
      "reason": "Flag for security review.",
    },
  ]
}
\`\`\`
`;

    const proposals = parseReorganizeProposals(raw, sheet);
    expect(proposals).toHaveLength(5);

    expect(proposals[0]).toMatchObject({
      id: 'p-move',
      kind: 'move-topic',
      targetTopicId: 'float-redis',
      targetTitle: 'Redis Rate Limiter',
      payload: { newParentId: 'branch-eng', newParentTitle: 'Engineering' }
    });
    expect(proposals[1]).toMatchObject({
      kind: 'add-child',
      targetTopicId: 'branch-gtm',
      payload: {
        title: 'Customer Case Studies',
        note: 'Prepare 3 beta launch testimonials'
      }
    });
    expect(proposals[2]).toMatchObject({
      kind: 'rename-topic',
      targetTopicId: 'topic-blog',
      payload: { newTitle: 'GA Launch Announcement Post' }
    });
    expect(proposals[3]).toMatchObject({
      kind: 'update-task',
      targetTopicId: 'topic-auth',
      payload: {
        task: {
          status: 'in-progress',
          priority: 1,
          progress: 65,
          startDate: '2026-07-01',
          dueDate: '2026-07-15',
          effortHours: 12,
          assignee: 'Alice'
        }
      }
    });
    expect(proposals[4]).toMatchObject({
      kind: 'add-label',
      targetTopicId: 'topic-auth',
      payload: { label: 'security' }
    });
  });

  it('filters invalid IDs, root moves, self/descendant cyclic moves, no-ops, and duplicates', () => {
    const { sheet } = buildFixtureWorkbook();
    const raw = JSON.stringify([
      // Invalid target ID
      { kind: 'rename-topic', targetTopicId: 'does-not-exist', newTitle: 'X', reason: 'bad' },
      // Invalid newParentId
      { kind: 'move-topic', targetTopicId: 'float-redis', newParentId: 'ghost-parent', reason: 'bad' },
      // Moving root topic (must be rejected)
      { kind: 'move-topic', targetTopicId: 'root-1', newParentId: 'branch-eng', reason: 'bad root move' },
      // Moving topic into itself (cyclic)
      { kind: 'move-topic', targetTopicId: 'branch-eng', newParentId: 'branch-eng', reason: 'self cycle' },
      // Moving ancestor into its own descendant (cyclic: branch-eng -> topic-token)
      { kind: 'move-topic', targetTopicId: 'branch-eng', newParentId: 'topic-token', reason: 'descendant cycle' },
      // No-op move (topic-auth is already attached directly under branch-eng)
      { kind: 'move-topic', targetTopicId: 'topic-auth', newParentId: 'branch-eng', reason: 'already there' },
      // Valid move: attaching floating topic directly under root IS allowed (detached -> attached)
      { kind: 'move-topic', targetTopicId: 'float-pricing', newParentId: 'root-1', reason: 'promote to main branch' },
      // Duplicate move for same targetTopicId (must be deduped)
      { kind: 'move-topic', targetTopicId: 'float-pricing', newParentId: 'branch-gtm', reason: 'duplicate move' },
      // No-op rename (identical title)
      { kind: 'rename-topic', targetTopicId: 'branch-eng', newTitle: 'Engineering', reason: 'unchanged' },
      // Existing label on branch-eng ('core') must be filtered
      { kind: 'add-label', targetTopicId: 'branch-eng', label: 'CORE', reason: 'already exists' },
      // Invalid task payload (no valid fields)
      { kind: 'update-task', targetTopicId: 'topic-blog', task: { status: 'bogus', priority: 9, dueDate: 'not-a-date' }, reason: 'invalid' },
      // Duplicate add-child under same parent
      { kind: 'add-child', targetTopicId: 'branch-eng', title: 'Observability', reason: 'first' },
      { kind: 'add-child', targetTopicId: 'branch-eng', title: 'observability', reason: 'dup' }
    ]);

    const parsed = parseReorganizeProposals(raw, sheet);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]).toMatchObject({
      kind: 'move-topic',
      targetTopicId: 'float-pricing',
      payload: { newParentId: 'root-1' }
    });
    expect(parsed[1]).toMatchObject({
      kind: 'add-child',
      targetTopicId: 'branch-eng',
      payload: { title: 'Observability' }
    });
  });

  it('returns empty array for unparseable text and normalizes task edge cases', () => {
    const { sheet } = buildFixtureWorkbook();
    expect(parseReorganizeProposals('Sorry, I cannot help with that.', sheet)).toEqual([]);
    expect(normalizeProposalTask({ status: 'completed', progress: 150 })).toEqual({
      status: 'done',
      progress: 100
    });
    expect(normalizeProposalTask({ status: 'done' })).toEqual({
      status: 'done',
      progress: 100
    });
    expect(normalizeProposalTask({ status: 'unknown', priority: 99 })).toBeNull();
  });
});

describe('Selective Application, Live Visual Diff & Single-Step Undo', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    useAIStore.getState().clearReorgProposals();
    useUIStore.getState().closeAllModals();
  });

  it('computes live diffWorkbooks counts as checkboxes toggle without mutating the source workbook', () => {
    const { workbook, sheet } = buildFixtureWorkbook();
    const snapshotBefore = JSON.stringify(workbook);

    const proposals: AIReorganizeProposal[] = [
      {
        id: 'p1',
        kind: 'move-topic',
        targetTopicId: 'float-redis',
        targetTitle: 'Redis Rate Limiter',
        reason: 'Attach under Engineering',
        payload: { newParentId: 'branch-eng', newParentTitle: 'Engineering' }
      },
      {
        id: 'p2',
        kind: 'add-child',
        targetTopicId: 'branch-gtm',
        targetTitle: 'Go To Market',
        reason: 'Add launch checklist',
        payload: { title: 'Press Kit', note: 'Logos + screenshots' }
      },
      {
        id: 'p3',
        kind: 'rename-topic',
        targetTopicId: 'topic-blog',
        targetTitle: 'Launch Blog',
        reason: 'Sharper title',
        payload: { newTitle: 'Product Hunt & Launch Blog' }
      },
      {
        id: 'p4',
        kind: 'update-task',
        targetTopicId: 'topic-auth',
        targetTitle: 'Auth Service',
        reason: 'Schedule work',
        payload: { task: { status: 'in-progress', priority: 1, progress: 40, dueDate: '2026-08-01' } }
      },
      {
        id: 'p5',
        kind: 'add-label',
        targetTopicId: 'topic-token',
        targetTitle: 'Token Refresh',
        reason: 'Categorize security work',
        payload: { label: 'security' }
      }
    ];

    // 0 selected -> zero diff
    const none = previewProposalsDiff(workbook, sheet.id, proposals, []);
    expect(none.appliedCount).toBe(0);
    expect(none.diffSummary.addedCount).toBe(0);
    expect(none.diffSummary.modifiedCount).toBe(0);
    expect(none.diffSummary.removedCount).toBe(0);

    // Only add-child selected -> +1 added, 0 modified
    const onlyAdd = previewProposalsDiff(workbook, sheet.id, proposals, ['p2']);
    expect(onlyAdd.appliedCount).toBe(1);
    expect(onlyAdd.diffSummary.addedCount).toBe(1);
    expect(onlyAdd.diffSummary.modifiedCount).toBe(0);
    expect(onlyAdd.diffSummary.removedCount).toBe(0);

    // Only move-topic selected -> +0 added, ~1 modified (moved from detached to branch-eng)
    const onlyMove = previewProposalsDiff(workbook, sheet.id, proposals, ['p1']);
    expect(onlyMove.appliedCount).toBe(1);
    expect(onlyMove.diffSummary.addedCount).toBe(0);
    expect(onlyMove.diffSummary.modifiedCount).toBe(1);
    const movedFound = findTopicWithParent(onlyMove.nextSheet.rootTopic, 'float-redis');
    expect(movedFound?.container).toBe('attached');
    expect(movedFound?.parent?.id).toBe('branch-eng');

    // All 5 selected -> +1 added (p2), ~4 modified (p1, p3, p4, p5), -0 removed
    const all = applyProposalsToSheet(sheet, proposals, ['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(all.appliedCount).toBe(5);
    expect(all.diffSummary.addedCount).toBe(1);
    expect(all.diffSummary.modifiedCount).toBe(4);
    expect(all.diffSummary.removedCount).toBe(0);

    // Verify original workbook was untouched (pure function)
    expect(JSON.stringify(workbook)).toBe(snapshotBefore);

    // Verify breadcrumb helper
    expect(getTopicBreadcrumb(sheet, 'topic-token')).toEqual([
      'Q3 Product Roadmap',
      'Engineering',
      'Auth Service',
      'Token Refresh'
    ]);
  });

  it('prevents mutual cyclic moves when two individually valid move proposals are both selected', () => {
    const { sheet } = buildFixtureWorkbook();
    // Moving branch-eng under branch-gtm is valid alone; moving branch-gtm under branch-eng is valid alone;
    // selecting BOTH must only apply the first and safely skip the second to avoid a cycle.
    const cyclicPair: AIReorganizeProposal[] = [
      {
        id: 'm1',
        kind: 'move-topic',
        targetTopicId: 'branch-eng',
        targetTitle: 'Engineering',
        reason: 'Nest under GTM',
        payload: { newParentId: 'branch-gtm' }
      },
      {
        id: 'm2',
        kind: 'move-topic',
        targetTopicId: 'branch-gtm',
        targetTitle: 'Go To Market',
        reason: 'Nest under Eng',
        payload: { newParentId: 'branch-eng' }
      }
    ];

    const res = applyProposalsToSheet(sheet, cyclicPair, ['m1', 'm2']);
    expect(res.appliedCount).toBe(1);
    const engFound = findTopicWithParent(res.nextSheet.rootTopic, 'branch-eng');
    const gtmFound = findTopicWithParent(res.nextSheet.rootTopic, 'branch-gtm');
    expect(engFound?.parent?.id).toBe('branch-gtm');
    expect(gtmFound?.parent?.id).toBe('root-1');
  });

  it('rejects moving a topic into a summary topic inside applyProposalsToSheet', () => {
    const { sheet } = buildFixtureWorkbook();
    const summaryTopic = createTopic('Executive Summary', { id: 'sum-topic-1' });
    sheet.rootTopic.children.summary = [summaryTopic];
    sheet.rootTopic.summaries = [{ id: 'sum-1', range: [0, 1], topicId: 'sum-topic-1' }];

    const invalidMove: AIReorganizeProposal[] = [
      {
        id: 'm-sum',
        kind: 'move-topic',
        targetTopicId: 'float-redis',
        targetTitle: 'Redis Rate Limiter',
        reason: 'Invalid move into summary node',
        payload: { newParentId: 'sum-topic-1' }
      }
    ];

    const res = applyProposalsToSheet(sheet, invalidMove, ['m-sum']);
    expect(res.appliedCount).toBe(0);
    expect(res.diffSummary.modifiedCount).toBe(0);
    const stillFloating = findTopicWithParent(res.nextSheet.rootTopic, 'float-redis');
    expect(stillFloating?.container).toBe('detached');
  });

  it('runs reorganize through useAIStore, selectively applies checked proposals, and restores cleanly in a single undo step', async () => {
    const { workbook } = buildFixtureWorkbook();
    useWorkbookStore.getState().loadWorkbook(workbook, 'Roadmap Test');

    const aiPayload = JSON.stringify({
      proposals: [
        {
          id: 's1',
          kind: 'move-topic',
          targetTopicId: 'float-redis',
          payload: { newParentId: 'branch-eng' },
          reason: 'Group infrastructure under Engineering'
        },
        {
          id: 's2',
          kind: 'add-child',
          targetTopicId: 'branch-gtm',
          payload: { title: 'Webinar Demo', note: 'Live walkthrough' },
          reason: 'Add launch event'
        },
        {
          id: 's3',
          kind: 'rename-topic',
          targetTopicId: 'topic-blog',
          payload: { newTitle: 'Launch Announcement Blog' },
          reason: 'Clarify title'
        },
        {
          id: 's4',
          kind: 'update-task',
          targetTopicId: 'topic-auth',
          payload: { task: { status: 'in-progress', priority: 1, progress: 50 } },
          reason: 'Track engineering priority'
        },
        {
          id: 's5',
          kind: 'add-label',
          targetTopicId: 'topic-auth',
          payload: { label: 'blocker' },
          reason: 'Highlight launch dependency'
        }
      ]
    });

    // Mock OpenAI non-streaming / SSE response
    const sseBody = `data: ${JSON.stringify({
      choices: [{ delta: { content: aiPayload } }]
    })}\n\ndata: [DONE]\n\n`;

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(sseBody, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' }
      })
    );

    const aiStore = useAIStore.getState();
    aiStore.selectProvider('openai');
    aiStore.updateConfig({ apiKey: 'sk-test-key', model: 'gpt-4.1-mini' });
    useUIStore.getState().openModal('aiReorganize');

    const parsed = await useAIStore.getState().runReorganizeSheet('reorganize-floating');
    expect(parsed).toHaveLength(5);
    expect(useAIStore.getState().reorgSelectedIds).toEqual(['s1', 's2', 's3', 's4', 's5']);

    // Uncheck s3 (rename) and s5 (add-label) so only s1, s2, s4 are applied
    useAIStore.getState().toggleReorgProposal('s3');
    useAIStore.getState().toggleReorgProposal('s5');
    expect(useAIStore.getState().reorgSelectedIds).toEqual(['s1', 's2', 's4']);

    const beforeCommitJson = JSON.stringify(useWorkbookStore.getState().workbook);
    const appliedCount = useAIStore.getState().applySelectedReorganizeProposals();
    expect(appliedCount).toBe(3);

    // Verify modal closed, proposals cleared, and toast shown
    expect(useUIStore.getState().activeModal).toBe('none');
    expect(useAIStore.getState().reorgProposals).toEqual([]);
    expect(useUIStore.getState().toast).toContain('3');

    // Verify only selected changes took effect
    const afterSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const movedRedis = findTopicWithParent(afterSheet.rootTopic, 'float-redis');
    expect(movedRedis?.container).toBe('attached');
    expect(movedRedis?.parent?.id).toBe('branch-eng');

    const gtm = findTopicWithParent(afterSheet.rootTopic, 'branch-gtm')?.topic;
    expect(gtm?.children.attached.some((c) => c.title === 'Webinar Demo')).toBe(true);

    const blog = findTopicWithParent(afterSheet.rootTopic, 'topic-blog')?.topic;
    expect(blog?.title).toBe('Launch Blog'); // s3 was unchecked!

    const auth = findTopicWithParent(afterSheet.rootTopic, 'topic-auth')?.topic;
    expect(auth?.task).toMatchObject({ status: 'in-progress', priority: 1, progress: 50 });
    expect(auth?.labels || []).not.toContain('blocker'); // s5 was unchecked!

    // Single-step undo MUST restore the exact pre-reorganize state atomically!
    expect(useWorkbookStore.getState().canUndo).toBe(true);
    useWorkbookStore.getState().undo();
    const afterUndoJson = JSON.stringify(useWorkbookStore.getState().workbook);
    expect(afterUndoJson).toBe(beforeCommitJson);
  });
});
