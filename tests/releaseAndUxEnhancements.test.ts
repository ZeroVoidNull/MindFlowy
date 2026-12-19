import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportLayoutToSVG } from '../src/core/io/imageExporter';
import { buildHorizEdgePath, buildVerticalEdgePath } from '../src/core/layout/edgeRouter';
import { computeSheetLayout } from '../src/core/layout/engine';
import { buildRelationshipLayout } from '../src/core/layout/relationshipRouter';
import {
  compareSemver,
  formatBytes,
  isTrustedGitHubDownloadUrl,
  parseGitHubRelease,
  selectReleaseAsset,
  type GitHubReleaseAsset
} from '../src/core/meta/githubUpdater';
import {
  APP_LICENSE_INFO,
  LICENSE_TEXTS,
  OPEN_SOURCE_PACKAGES
} from '../src/core/meta/openSourceLicenses';
import { createEmptyWorkbook } from '../src/core/model/factory';
import type { LineStyle, RelationshipLineType } from '../src/core/model/types';
import { getActiveSheetFromWorkbook, useWorkbookStore } from '../src/store/useWorkbookStore';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('1. Close Current Document capability', () => {
  it('resets workbook state, clears dirty/history/selection, and marks hasOpenDocument=false', () => {
    const store = useWorkbookStore.getState();
    const wb = createEmptyWorkbook('Project Alpha');
    store.loadWorkbook(wb, 'Project Alpha');
    expect(useWorkbookStore.getState().hasOpenDocument).toBe(true);

    const rootId = useWorkbookStore.getState().workbook.sheets[0].rootTopic.id;
    useWorkbookStore.getState().addChildTopic(rootId, false);
    expect(useWorkbookStore.getState().dirty).toBe(true);
    expect(useWorkbookStore.getState().canUndo).toBe(true);

    useWorkbookStore.getState().closeCurrentDocument();
    const closed = useWorkbookStore.getState();
    expect(closed.hasOpenDocument).toBe(false);
    expect(closed.dirty).toBe(false);
    expect(closed.canUndo).toBe(false);
    expect(closed.canRedo).toBe(false);
    expect(closed.selectedTopicIds).toEqual([]);
    expect(closed.editingTopicId).toBeNull();

    // Loading a new document restores hasOpenDocument=true
    useWorkbookStore.getState().loadWorkbook(createEmptyWorkbook('Next Doc'), 'Next Doc');
    expect(useWorkbookStore.getState().hasOpenDocument).toBe(true);
    expect(useWorkbookStore.getState().docTitle).toBe('Next Doc');
  });
});

describe('2. Open-source license consistency audit', () => {
  it('matches package.json, LICENSE, NOTICE, and LicensesModal with Apache-2.0 and all direct dependencies', () => {
    const pkgJson = JSON.parse(readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')) as {
      version: string;
      license: string;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    const rootLicense = readFileSync(path.join(ROOT_DIR, 'LICENSE'), 'utf8');
    const rootNotice = readFileSync(path.join(ROOT_DIR, 'NOTICE'), 'utf8');
    const modalSource = readFileSync(
      path.join(ROOT_DIR, 'src/components/panels/LicensesModal.tsx'),
      'utf8'
    );

    expect(pkgJson.license).toBe('Apache-2.0');
    expect(APP_LICENSE_INFO.spdx).toBe(pkgJson.license);
    expect(APP_LICENSE_INFO.version).toBe(pkgJson.version);
    expect(rootLicense).toContain('Apache License');
    expect(rootLicense).toContain('Version 2.0, January 2004');
    expect(rootNotice).toContain('Apache License, Version 2.0');
    expect(modalSource).not.toContain('MindFlowy · MIT License');
    expect(LICENSE_TEXTS['Apache-2.0'].body).toContain('9. Accepting Warranty or Additional Liability.');
    expect(LICENSE_TEXTS['Apache-2.0'].body).toContain('END OF TERMS AND CONDITIONS');

    const directDeps = new Set([
      ...Object.keys(pkgJson.dependencies || {}),
      ...Object.keys(pkgJson.devDependencies || {})
    ]);
    const declaredDeps = new Set(OPEN_SOURCE_PACKAGES.map((p) => p.name));
    expect(declaredDeps).toEqual(directDeps);
  });
});

describe('3. Extended branch and relationship connection line types', () => {
  const ALL_LINE_STYLES: LineStyle[] = [
    'bezier',
    'curve-tapered',
    'arc',
    'rounded-elbow',
    'polyline',
    'chamfer',
    'straight',
    'dashed',
    'dotted'
  ];

  it('generates distinct valid SVG paths for all 9 horizontal and vertical branch line styles', () => {
    const horizPaths = new Set<string>();
    for (const style of ALL_LINE_STYLES) {
      const h = buildHorizEdgePath(0, 0, 120, 60, style, false);
      expect(h.path.startsWith('M ')).toBe(true);
      expect(h.isFilledTapered).toBe(style === 'curve-tapered');
      if (style === 'dashed') expect(h.strokeDasharray).toBe('6 4');
      if (style === 'dotted') expect(h.strokeDasharray).toBe('1.5 4.5');
      horizPaths.add(`${h.path}|${h.strokeDasharray || ''}`);

      const v = buildVerticalEdgePath(0, 0, 80, 100, style, false);
      expect(v.path.startsWith('M ')).toBe(true);
      expect(v.isFilledTapered).toBe(style === 'curve-tapered');
    }
    expect(horizPaths.size).toBe(ALL_LINE_STYLES.length);
  });

  it('applies sheet-level default lineStyle and renders dashed/dotted edges into SVG export', () => {
    const wb = createEmptyWorkbook('Root');
    const sheet = wb.sheets[0];
    sheet.lineStyle = 'chamfer';
    sheet.rootTopic.children.attached.push({
      id: 'child-1',
      title: 'Child 1',
      style: { lineStyle: 'dotted' },
      children: { attached: [] }
    });
    sheet.rootTopic.children.attached.push({
      id: 'child-2',
      title: 'Child 2',
      children: { attached: [] }
    });

    const layout = computeSheetLayout(sheet);
    const edge1 = layout.edges.find((e) => e.toId === 'child-1');
    const edge2 = layout.edges.find((e) => e.toId === 'child-2');
    expect(edge1?.strokeDasharray).toBe('1.5 4.5');
    expect(edge2?.path.split('L ').length).toBeGreaterThanOrEqual(4); // chamfered elbow has 5 L segments

    const svg = exportLayoutToSVG(sheet, layout);
    expect(svg).toContain('stroke-dasharray="1.5 4.5"');
  });

  it('supports global-default branch line style, per-node override/reset, and explicit bezier over taperedLines', () => {
    const wb = createEmptyWorkbook('Root');
    useWorkbookStore.getState().loadWorkbook(wb, 'Line Scope Test');
    const sheet0 = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    const childA = sheet0.rootTopic.children.attached[0].id;
    const childB = sheet0.rootTopic.children.attached[1].id;

    // Setting explicit global 'bezier' overrides default taperedLines on root edges
    useWorkbookStore.getState().setSheetConfig({ lineStyle: 'bezier' });
    let sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    let layout = computeSheetLayout(sheet);
    expect(layout.edges.find((e) => e.toId === childA)?.isFilledTapered).toBe(false);

    // Override a single node to 'dashed', leaving siblings on global 'bezier'
    useWorkbookStore.getState().setTopicStyle([childA], { lineStyle: 'dashed' });
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    layout = computeSheetLayout(sheet);
    expect(layout.edges.find((e) => e.toId === childA)?.strokeDasharray).toBe('6 4');
    expect(layout.edges.find((e) => e.toId === childB)?.strokeDasharray).toBeUndefined();

    // Clearing single-node override with undefined cleans up topic.style cleanly
    useWorkbookStore.getState().setTopicStyle([childA], { lineStyle: undefined });
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(sheet.rootTopic.children.attached[0].style).toBeUndefined();

    // Re-override two nodes, then unify all via clearAllNodeLineStyles
    useWorkbookStore.getState().setTopicStyle([childA], { lineStyle: 'dotted' });
    useWorkbookStore.getState().setTopicStyle([childB], { lineStyle: 'polyline' });
    const cleared = useWorkbookStore.getState().clearAllNodeLineStyles();
    expect(cleared).toBe(2);
    sheet = getActiveSheetFromWorkbook(useWorkbookStore.getState().workbook);
    expect(sheet.rootTopic.children.attached[0].style?.lineStyle).toBeUndefined();
    expect(sheet.rootTopic.children.attached[1].style?.lineStyle).toBeUndefined();
  });

  it('supports straight, polyline, rounded-elbow, and bezier relationship line types with markers', () => {
    const wb = createEmptyWorkbook('Root');
    const sheet = wb.sheets[0];
    sheet.rootTopic.children.attached.push(
      { id: 'a', title: 'Node A', children: { attached: [] } },
      { id: 'b', title: 'Node B', children: { attached: [] } },
      { id: 'c', title: 'Node C', children: { attached: [] } }
    );
    const layout = computeSheetLayout(sheet);
    const n1 = layout.nodeMap['a'];
    const n2 = layout.nodeMap['b'];

    const types: RelationshipLineType[] = ['bezier', 'straight', 'polyline', 'rounded-elbow'];
    for (const lineType of types) {
      const relLayout = buildRelationshipLayout(
        {
          id: `rel-${lineType}`,
          end1Id: 'a',
          end2Id: 'b',
          title: lineType,
          lineType,
          end1Arrow: 'dot',
          end2Arrow: 'diamond',
          strokeDasharray: '2 4'
        },
        n1,
        n2,
        '#f59e0b',
        layout.nodes
      );
      expect(relLayout.path.startsWith('M ')).toBe(true);
      if (lineType === 'bezier') expect(relLayout.path).toContain(' C ');
      if (lineType === 'straight') expect(relLayout.path).not.toContain(' C ');
      if (lineType === 'rounded-elbow') expect(relLayout.path).toContain(' Q ');
    }

    sheet.relationships.push({
      id: 'rel-1',
      end1Id: 'a',
      end2Id: 'c',
      lineType: 'polyline',
      end1Arrow: 'dot',
      end2Arrow: 'diamond',
      strokeDasharray: 'none'
    });
    const layoutWithRel = computeSheetLayout(sheet);
    const svg = exportLayoutToSVG(sheet, layoutWithRel);
    expect(svg).toContain('marker-start="url(#mf-rel-dot)"');
    expect(svg).toContain('marker-end="url(#mf-rel-diamond)"');
  });
});

describe('4. GitHub Releases self-updater core logic', () => {
  it('compares SemVer versions accurately including v-prefix and prereleases', () => {
    expect(compareSemver('1.0.3', '1.0.2')).toBeGreaterThan(0);
    expect(compareSemver('v1.2.0', '1.1.9')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.2', '1.0.2')).toBe(0);
    expect(compareSemver('1.0.1', '1.0.2')).toBeLessThan(0);
    expect(compareSemver('1.1.0', '1.1.0-beta.1')).toBeGreaterThan(0);
    expect(compareSemver('1.1.0-beta.2', '1.1.0-beta.1')).toBeGreaterThan(0);
  });

  it('selects platform and architecture matched release assets while ignoring metadata files', () => {
    const assets: GitHubReleaseAsset[] = [
      {
        name: 'latest-mac.yml',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/latest-mac.yml',
        size: 320
      },
      {
        name: 'MindFlowy-1.1.0-arm64.dmg.blockmap',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-arm64.dmg.blockmap',
        size: 1024
      },
      {
        name: 'MindFlowy-1.1.0-arm64.dmg',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-arm64.dmg',
        size: 85_000_000
      },
      {
        name: 'MindFlowy-1.1.0-x64.dmg',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-x64.dmg',
        size: 88_000_000
      },
      {
        name: 'MindFlowy-1.1.0-win-x64-setup.exe',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-win-x64-setup.exe',
        size: 72_000_000
      },
      {
        name: 'MindFlowy-1.1.0-win-x64-portable.exe',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-win-x64-portable.exe',
        size: 70_000_000
      },
      {
        name: 'MindFlowy-1.1.0-x86_64.AppImage',
        browserDownloadUrl: 'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-x86_64.AppImage',
        size: 92_000_000
      }
    ];

    expect(selectReleaseAsset(assets, 'darwin', 'arm64')?.name).toBe('MindFlowy-1.1.0-arm64.dmg');
    expect(selectReleaseAsset(assets, 'darwin', 'x64')?.name).toBe('MindFlowy-1.1.0-x64.dmg');
    expect(selectReleaseAsset(assets, 'win32', 'x64')?.name).toBe('MindFlowy-1.1.0-win-x64-setup.exe');
    expect(selectReleaseAsset(assets, 'linux', 'x64')?.name).toBe('MindFlowy-1.1.0-x86_64.AppImage');
  });

  it('validates trusted GitHub HTTPS hosts and parses GitHub release payloads safely', () => {
    expect(
      isTrustedGitHubDownloadUrl('https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/app.dmg')
    ).toBe(true);
    expect(
      isTrustedGitHubDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123')
    ).toBe(true);
    expect(isTrustedGitHubDownloadUrl('http://github.com/ZeroVoidNull/MindFlowy')).toBe(false);
    expect(isTrustedGitHubDownloadUrl('https://evil.example.com/MindFlowy.dmg')).toBe(false);

    const parsed = parseGitHubRelease(
      {
        tag_name: 'v1.1.0',
        name: 'MindFlowy v1.1.0',
        body: '## Highlights\n- New line styles',
        published_at: '2026-12-18T00:00:00Z',
        html_url: 'https://github.com/ZeroVoidNull/MindFlowy/releases/tag/v1.1.0',
        assets: [
          {
            name: 'MindFlowy-1.1.0-arm64.dmg',
            browser_download_url:
              'https://github.com/ZeroVoidNull/MindFlowy/releases/download/v1.1.0/MindFlowy-1.1.0-arm64.dmg',
            size: 12_345_678
          }
        ]
      },
      '1.0.2',
      'darwin',
      'arm64'
    );
    expect(parsed?.hasUpdate).toBe(true);
    expect(parsed?.version).toBe('1.1.0');
    expect(parsed?.asset?.name).toBe('MindFlowy-1.1.0-arm64.dmg');
    expect(formatBytes(1536)).toBe('1.5 KB');
  });
});
