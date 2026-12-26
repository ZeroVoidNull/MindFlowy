import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { parseXMindZenZip } from '../src/core/io/xmindZenParser';
import { computeSheetLayout } from '../src/core/layout/engine';
import {
  collectMentionCandidates,
  collectWorkbookComments,
  extractMentions,
  filterWorkbookComments,
  getActiveMentionQuery,
  insertMentionAtCursor,
  tokenizeCommentContent
} from '../src/core/model/comments';
import { createDefaultSheet, createEmptyWorkbook, createTopic } from '../src/core/model/factory';
import { findTopicWithParent } from '../src/core/model/treeUtils';
import type { Workbook } from '../src/core/model/types';
import { useUIStore } from '../src/store/useUIStore';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

function buildMultiSheetCommentWorkbook(): Workbook {
  const wb = createEmptyWorkbook('Product Roadmap');
  const sheet1 = wb.sheets[0];
  sheet1.title = 'Architecture';

  const apiNode = createTopic('API Gateway');
  apiNode.task = { status: 'in-progress', assignee: 'bob.chen, Charlie' };
  apiNode.comments = [
    {
      id: 'c1',
      author: 'Alice',
      content: 'Please review the rate limiter with @bob.chen and @张三',
      createdAt: '2026-05-01T10:00:00.000Z',
      resolved: false,
      mentions: ['bob.chen', '张三']
    },
    {
      id: 'c1-r2',
      author: '张三',
      content: 'LGTM! Looping in @田中 for Tokyo region.',
      createdAt: '2026-05-01T12:00:00.000Z',
      resolved: false,
      parentId: 'c1',
      mentions: ['田中']
    },
    {
      id: 'c1-r1',
      author: 'bob.chen',
      content: 'Checking burst quota now @Alice',
      createdAt: '2026-05-01T11:00:00.000Z',
      resolved: false,
      parentId: 'c1',
      mentions: ['Alice']
    },
    {
      id: 'c2',
      author: 'Charlie',
      content: 'Legacy auth endpoint removed.',
      createdAt: '2026-05-03T09:00:00.000Z',
      updatedAt: '2026-05-03T10:30:00.000Z',
      resolved: true
    }
  ];

  const authChild = createTopic('OAuth2 Flow');
  authChild.comments = [
    {
      id: 'c3',
      author: 'Dana',
      content: 'Need PKCE verification @team-lead',
      createdAt: '2026-05-02T08:00:00.000Z',
      resolved: false,
      mentions: ['team-lead']
    }
  ];
  apiNode.children.attached.push(authChild);
  sheet1.rootTopic.children.attached.push(apiNode);

  const sheet2 = createDefaultSheet('Release Checklist');
  const launchNode = createTopic('Launch Day');
  launchNode.task = { status: 'todo', assignee: '田中' };
  launchNode.comments = [
    {
      id: 'c4',
      author: 'Eve',
      content: 'Confirm rollback runbook @Alice',
      createdAt: '2026-05-04T15:00:00.000Z',
      resolved: false,
      mentions: ['Alice']
    }
  ];
  sheet2.rootTopic.children.attached.push(launchNode);
  wb.sheets.push(sheet2);

  return wb;
}

describe('Comment Center & @Mentions Engine', () => {
  describe('extractMentions', () => {
    it('extracts ASCII handles with dots/hyphens/underscores and CJK names with deduplication', () => {
      const content =
        'Hi @alice, please sync with @bob.chen, @team-lead, @dev_01, @张三, and @田中. Ping @ALICE and @张三 again!';
      expect(extractMentions(content)).toEqual([
        'alice',
        'bob.chen',
        'team-lead',
        'dev_01',
        '张三',
        '田中'
      ]);
    });

    it('never matches email addresses or double-at prefixes', () => {
      const content =
        'Send logs to alice@example.com, bob.chen@sub.domain.org, ops+alert@acme.io, mailto:help@test.co, @@ghost, or @foo@bar.com — cc @real-user.';
      expect(extractMentions(content)).toEqual(['real-user']);
    });

    it('handles punctuation boundaries and CJK inline prose cleanly', () => {
      expect(extractMentions('(@alice), check @bob.chen. 请@张三，核对@田中！')).toEqual([
        'alice',
        'bob.chen',
        '张三',
        '田中'
      ]);
      expect(extractMentions('No mentions here @ !')).toEqual([]);
    });
  });

  describe('tokenizeCommentContent', () => {
    it('splits content into exact text and mention tokens preserving every character', () => {
      const text = 'Hi @alice, email support@example.com or ask @张三.\nThanks @team-lead!';
      const tokens = tokenizeCommentContent(text);

      expect(tokens.map((t) => t.text).join('')).toBe(text);
      expect(tokens.filter((t) => t.type === 'mention')).toEqual([
        { type: 'mention', text: '@alice', handle: 'alice' },
        { type: 'mention', text: '@张三', handle: '张三' },
        { type: 'mention', text: '@team-lead', handle: 'team-lead' }
      ]);
    });

    it('returns empty array for empty text and single text token when no mentions exist', () => {
      expect(tokenizeCommentContent('')).toEqual([]);
      expect(tokenizeCommentContent('Plain review note alice@example.com')).toEqual([
        { type: 'text', text: 'Plain review note alice@example.com' }
      ]);
    });
  });

  describe('getActiveMentionQuery & insertMentionAtCursor', () => {
    it('detects active @ queries at start, mid-string, and CJK contexts while ignoring emails', () => {
      expect(getActiveMentionQuery('@', 1)).toEqual({ query: '', startIndex: 0 });
      expect(getActiveMentionQuery('Hi @bo', 6)).toEqual({ query: 'bo', startIndex: 3 });
      expect(getActiveMentionQuery('Hi @al world', 6)).toEqual({ query: 'al', startIndex: 3 });
      expect(getActiveMentionQuery('请@张', 3)).toEqual({ query: '张', startIndex: 1 });

      // Completed mention or email should return null
      expect(getActiveMentionQuery('Hi @alice ', 10)).toBeNull();
      expect(getActiveMentionQuery('Contact alice@ex', 16)).toBeNull();
      expect(getActiveMentionQuery('No at sign here', 15)).toBeNull();
      expect(getActiveMentionQuery('Hi @alice!', 10)).toBeNull();
    });

    it('inserts chosen handle at active mention query and moves cursor past trailing space', () => {
      const inserted = insertMentionAtCursor('Hi @bo please check', 6, 'bob.chen');
      expect(inserted.text).toBe('Hi @bob.chen please check');
      expect(inserted.cursorPos).toBe(13);

      const atEnd = insertMentionAtCursor('Ping @张', 7, '张三');
      expect(atEnd.text).toBe('Ping @张三 ');
      expect(atEnd.cursorPos).toBe(9);
    });
  });

  describe('collectWorkbookComments & filterWorkbookComments', () => {
    it('aggregates top-level threads across sheets, attaches sorted replies, and orders open then newest first', () => {
      const wb = buildMultiSheetCommentWorkbook();
      const entries = collectWorkbookComments(wb);

      expect(entries).toHaveLength(4);
      // Unresolved first (newest -> oldest): c4 (May 4), c3 (May 2), c1 (May 1); then resolved: c2 (May 3)
      expect(entries.map((e) => e.comment.id)).toEqual(['c4', 'c3', 'c1', 'c2']);

      const c1Entry = entries.find((e) => e.comment.id === 'c1')!;
      expect(c1Entry.sheetTitle).toBe('Architecture');
      expect(c1Entry.topicTitle).toBe('API Gateway');
      expect(c1Entry.breadcrumb).toEqual(['Product Roadmap']);
      // Replies sorted chronologically ascending
      expect(c1Entry.replies.map((r) => r.id)).toEqual(['c1-r1', 'c1-r2']);

      const c3Entry = entries.find((e) => e.comment.id === 'c3')!;
      expect(c3Entry.breadcrumb).toEqual(['Product Roadmap', 'API Gateway']);
    });

    it('filters by status, mention (including replies), query, and sheetId', () => {
      const wb = buildMultiSheetCommentWorkbook();
      const entries = collectWorkbookComments(wb);

      expect(filterWorkbookComments(entries, { status: 'open' }).map((e) => e.comment.id)).toEqual([
        'c4',
        'c3',
        'c1'
      ]);
      expect(
        filterWorkbookComments(entries, { status: 'resolved' }).map((e) => e.comment.id)
      ).toEqual(['c2']);

      // Mention in top-level OR reply (case-insensitive, with or without '@')
      expect(
        filterWorkbookComments(entries, { mention: '@alice' }).map((e) => e.comment.id)
      ).toEqual(['c4', 'c1']);
      expect(
        filterWorkbookComments(entries, { mention: '田中' }).map((e) => e.comment.id)
      ).toEqual(['c1']);

      // Keyword search matches topic title, sheet title, comment body, and reply body
      expect(
        filterWorkbookComments(entries, { query: 'tokyo' }).map((e) => e.comment.id)
      ).toEqual(['c1']);
      expect(
        filterWorkbookComments(entries, { query: 'oauth2' }).map((e) => e.comment.id)
      ).toEqual(['c3']);

      // Sheet filter
      const sheet2Id = wb.sheets[1].id;
      expect(
        filterWorkbookComments(entries, { sheetId: sheet2Id }).map((e) => e.comment.id)
      ).toEqual(['c4']);
    });
  });

  describe('collectMentionCandidates', () => {
    it('deduplicates authors, mentions, task assignees, and extra names across all sheets', () => {
      const wb = buildMultiSheetCommentWorkbook();
      const candidates = collectMentionCandidates(wb, ['alice', 'Grace', '@team-lead']);
      const lowerSet = new Set(candidates.map((c) => c.toLowerCase()));

      expect(candidates.length).toBe(lowerSet.size);
      expect(lowerSet.has('alice')).toBe(true);
      expect(lowerSet.has('bob.chen')).toBe(true);
      expect(lowerSet.has('charlie')).toBe(true);
      expect(lowerSet.has('dana')).toBe(true);
      expect(lowerSet.has('eve')).toBe(true);
      expect(lowerSet.has('grace')).toBe(true);
      expect(lowerSet.has('team-lead')).toBe(true);
      expect(lowerSet.has('张三')).toBe(true);
      expect(lowerSet.has('田中')).toBe(true);
    });
  });

  describe('Store actions & IO round-trip', () => {
    it('extracts mentions, threads replies, cascades parent delete, and toggles UI commentCenterOpen', () => {
      const wb = createEmptyWorkbook('Store Test');
      const target = createTopic('Spec Review');
      wb.sheets[0].rootTopic.children.attached.push(target);
      useWorkbookStore.getState().loadWorkbook(wb, 'Store Test');

      useWorkbookStore
        .getState()
        .addTopicComment(target.id, 'Please check @alice and @张三 (ignore ops@acme.com)', 'Bob');

      let activeSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      let topic = findTopicWithParent(activeSheet.rootTopic, target.id)!.topic;
      expect(topic.comments).toHaveLength(1);
      expect(topic.comments![0].mentions).toEqual(['alice', '张三']);

      const parentId = topic.comments![0].id;
      useWorkbookStore
        .getState()
        .addTopicComment(target.id, 'Looks good @Bob!', 'alice', { parentId });

      activeSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      topic = findTopicWithParent(activeSheet.rootTopic, target.id)!.topic;
      expect(topic.comments).toHaveLength(2);
      expect(topic.comments![1].parentId).toBe(parentId);
      expect(topic.comments![1].mentions).toEqual(['Bob']);

      // Layout badge counts open top-level threads (1 thread, not 2)
      let layout = computeSheetLayout(activeSheet);
      expect(layout.nodeMap[target.id].commentCount).toBe(1);

      // Resolving parent sets updatedAt and drops open badge to 0
      useWorkbookStore.getState().toggleResolveComment(target.id, parentId);
      activeSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      topic = findTopicWithParent(activeSheet.rootTopic, target.id)!.topic;
      expect(topic.comments![0].resolved).toBe(true);
      expect(topic.comments![0].updatedAt).toBeTruthy();
      layout = computeSheetLayout(activeSheet);
      expect(layout.nodeMap[target.id].commentCount).toBe(0);

      // Deleting parent cascades to remove its replies cleanly
      useWorkbookStore.getState().deleteTopicComment(target.id, parentId);
      activeSheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
      topic = findTopicWithParent(activeSheet.rootTopic, target.id)!.topic;
      expect(topic.comments).toBeUndefined();

      // UI store Comment Center toggle
      useUIStore.getState().setCommentCenterOpen(false);
      expect(useUIStore.getState().commentCenterOpen).toBe(false);
      useUIStore.getState().toggleCommentCenter();
      expect(useUIStore.getState().commentCenterOpen).toBe(true);
      useUIStore.getState().setCommentCenterOpen(false);
      expect(useUIStore.getState().commentCenterOpen).toBe(false);
    });

    it('round-trips mentions, parentId, and updatedAt cleanly through FreeMind .mm and XMind .xmind', async () => {
      const wb = buildMultiSheetCommentWorkbook();
      const apiTopicId = wb.sheets[0].rootTopic.children.attached.find(
        (t) => t.title === 'API Gateway'
      )!.id;

      // FreeMind .mm round-trip (lossless hook)
      const mmXml = exportToFreeMindMM(wb, { includeHook: true });
      const fromMm = importFromFreeMindMM(mmXml);
      const mmComments = findTopicWithParent(fromMm.sheets[0].rootTopic, apiTopicId)!.topic
        .comments!;
      expect(mmComments).toHaveLength(4);
      expect(mmComments[0].mentions).toEqual(['bob.chen', '张三']);
      expect(mmComments[1].parentId).toBe('c1');
      expect(mmComments[1].mentions).toEqual(['田中']);
      expect(mmComments[3].updatedAt).toBe('2026-05-03T10:30:00.000Z');
      expect(mmComments[3].resolved).toBe(true);

      // XMind .xmind round-trip (mindflowy.comments extension)
      const xmindBytes = await exportToXMind(wb);
      const zip = await JSZip.loadAsync(xmindBytes);
      const fromXmind = await parseXMindZenZip(zip);
      const xmindComments = findTopicWithParent(fromXmind.sheets[0].rootTopic, apiTopicId)!.topic
        .comments!;
      expect(xmindComments).toHaveLength(4);
      expect(xmindComments[0].mentions).toEqual(['bob.chen', '张三']);
      expect(xmindComments[1].parentId).toBe('c1');
      expect(xmindComments[1].mentions).toEqual(['田中']);
      expect(xmindComments[3].updatedAt).toBe('2026-05-03T10:30:00.000Z');
      expect(xmindComments[3].resolved).toBe(true);
    });
  });
});
