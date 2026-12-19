import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  computeOutlineCumulativeIndentPx,
  computeSplitLayoutGeometry,
  getOutlineIndentMetrics
} from '../src/core/ui/panelLayout';

const ROOT = path.resolve(__dirname, '..');

describe('GitHub Actions workflows Node 24 runtime compliance', () => {
  const workflowFiles = [
    path.join(ROOT, '.github/workflows/ci.yml'),
    path.join(ROOT, '.github/workflows/build-release.yml')
  ];

  const deprecatedNode20ActionRefs = [
    'actions/checkout@v4',
    'actions/setup-node@v4',
    'pnpm/action-setup@v4',
    'actions/upload-artifact@v4',
    'actions/download-artifact@v4',
    'softprops/action-gh-release@v2',
    'docker/setup-qemu-action@v3',
    'docker/setup-buildx-action@v3',
    'docker/login-action@v3',
    'docker/metadata-action@v5',
    'docker/build-push-action@v6'
  ];

  it('uses Node 24 compatible GitHub Actions with no deprecated Node 20 major versions', () => {
    for (const filePath of workflowFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      for (const legacyRef of deprecatedNode20ActionRefs) {
        expect(content, `${path.basename(filePath)} must not reference ${legacyRef}`).not.toContain(
          legacyRef
        );
      }

      const nodeVersionMatches = [...content.matchAll(/node-version:\s*(\d+)/g)];
      for (const m of nodeVersionMatches) {
        expect(Number(m[1])).toBeGreaterThanOrEqual(24);
      }
    }

    const releaseYml = fs.readFileSync(workflowFiles[1], 'utf8');
    expect(releaseYml).toContain('docker/build-push-action@v7');
  });
});

describe('Split outline deep-hierarchy indentation & sidebar geometry', () => {
  it('computes strictly linear O(depth) outline indentation instead of quadratic nesting', () => {
    const emb = getOutlineIndentMetrics(true);
    const full = getOutlineIndentMetrics(false);

    expect(emb.stepPx).toBe(emb.guideMarginLeft + 1 + emb.childrenPaddingLeft);
    expect(full.stepPx).toBe(full.guideMarginLeft + 1 + full.childrenPaddingLeft);

    // Embedded split mode: depth 0..10 must stay compact & strictly linear
    expect(computeOutlineCumulativeIndentPx(0, true)).toBe(0);
    expect(computeOutlineCumulativeIndentPx(1, true)).toBe(emb.stepPx);
    expect(computeOutlineCumulativeIndentPx(6, true)).toBe(6 * emb.stepPx);
    expect(computeOutlineCumulativeIndentPx(10, true)).toBe(10 * emb.stepPx);
    // Depth 6 must leave generous readable width inside the default 340px split pane
    expect(340 - computeOutlineCumulativeIndentPx(6, true)).toBeGreaterThanOrEqual(220);

    // Full outline mode
    expect(computeOutlineCumulativeIndentPx(0, false)).toBe(0);
    expect(computeOutlineCumulativeIndentPx(8, false)).toBe(8 * full.stepPx);

    // Invalid depths clamp safely
    expect(computeOutlineCumulativeIndentPx(-3, true)).toBe(0);
    expect(computeOutlineCumulativeIndentPx(Number.NaN, true)).toBe(0);
  });

  it('avoids WorkspaceSidebar overlap in split mode on wide viewports and preserves canvas room', () => {
    // Wide viewport with sidebar closed
    expect(
      computeSplitLayoutGeometry(
        {
          workspaceSidebarOpen: false,
          workspaceSidebarWidth: 288,
          splitOutlineWidth: 340
        },
        1440
      )
    ).toEqual({ leftOffset: 0, outlineWidth: 340 });

    // Wide viewport with sidebar open -> shifts split pane right of docked sidebar
    const wideWithSidebar = computeSplitLayoutGeometry(
      {
        workspaceSidebarOpen: true,
        workspaceSidebarWidth: 288,
        splitOutlineWidth: 340
      },
      1440
    );
    expect(wideWithSidebar).toEqual({ leftOffset: 304, outlineWidth: 340 });

    // Medium viewport with wide requested outline -> clamps outline so canvas keeps >= 360px
    const mediumClamped = computeSplitLayoutGeometry(
      {
        workspaceSidebarOpen: true,
        workspaceSidebarWidth: 288,
        splitOutlineWidth: 600
      },
      1080
    );
    expect(mediumClamped.leftOffset).toBe(304);
    expect(mediumClamped.outlineWidth).toBe(416);
    expect(1080 - mediumClamped.leftOffset - mediumClamped.outlineWidth).toBeGreaterThanOrEqual(
      360
    );

    // Narrow viewport -> sidebar acts as overlay drawer, split starts at left edge
    expect(
      computeSplitLayoutGeometry(
        {
          workspaceSidebarOpen: true,
          workspaceSidebarWidth: 288,
          splitOutlineWidth: 340
        },
        880
      ).leftOffset
    ).toBe(0);

    // Zen mode ignores sidebar offset
    expect(
      computeSplitLayoutGeometry(
        {
          workspaceSidebarOpen: true,
          workspaceSidebarWidth: 288,
          splitOutlineWidth: 340,
          zenMode: true
        },
        1440
      ).leftOffset
    ).toBe(0);
  });

  it('keeps OutlineView free of quadratic nested padding and enables bidirectional scroll in split mode', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/outline/OutlineView.tsx'), 'utf8');
    expect(src).not.toMatch(/paddingLeft:\s*`\$\{depth\s*\*/);
    expect(src).toContain('data-outline-children-rail="true"');
    expect(src).toContain('data-outline-scroll-body="true"');
    expect(src).toContain('overflow-auto');
  });
});
