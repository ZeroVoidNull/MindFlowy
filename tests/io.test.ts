import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { exportToDocx } from '../src/core/io/docxExporter';
import { exportToFreeMindMM, importFromFreeMindMM } from '../src/core/io/freemindIO';
import { exportToInteractiveHTML } from '../src/core/io/htmlExporter';
import { exportLayoutToSVG } from '../src/core/io/imageExporter';
import { exportToMarkdown, importFromMarkdown } from '../src/core/io/markdownIO';
import { exportToOPML, importFromOPML } from '../src/core/io/opmlIO';
import { exportToCSV, exportToTXT } from '../src/core/io/textTableExporter';
import { exportToXMind } from '../src/core/io/xmindExporter';
import { importFromXMind } from '../src/core/io/xmindImporter';
import { computeSheetLayout } from '../src/core/layout/engine';
import { createWorkbookFromTemplate } from '../src/core/model/factory';
import { serializeSheetToMermaid } from '../src/core/plugins/builtins/mermaidExporterPlugin';

describe('IO Codecs & Lossless Format Roundtrips', () => {
  it('roundtrips default .mm format losslessly including multi-sheet, boundaries, summaries & custom markers', () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    wb.resources['resources/sample.png'] = {
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    };
    wb.sheets[0].rootTopic.children.attached[0].image = {
      resourceId: 'resources/sample.png',
      width: 100,
      height: 80,
      align: 'top'
    };

    const xml = exportToFreeMindMM(wb, {
      includeHook: true,
      availableCustomGroups: wb.embeddedCustomMarkers
    });

    expect(xml).toContain('<map version="1.0.1">');
    expect(xml).toContain('<icon BUILTIN="full-1" />');
    expect(xml).toContain('<cloud COLOR=');
    expect(xml).toContain('<arrowlink DESTINATION=');
    expect(xml).toContain('<richcontent TYPE="NOTE">');
    expect(xml).toContain('<hook NAME="mindflowy/workbook">');

    const restored = importFromFreeMindMM(xml, 'roadmap.mm');
    expect(restored.sourceFormat).toBe('mm');
    expect(restored.sheets.length).toBe(2);
    expect(restored.sheets[1].rootTopic.structure).toBe('fishbone-left');
    expect(restored.sheets[0].rootTopic.children.attached[0].boundaries?.length).toBe(1);
    expect(restored.sheets[0].rootTopic.children.attached[0].summaries?.length).toBe(1);
    expect(restored.sheets[0].relationships.length).toBe(1);
    expect(restored.embeddedCustomMarkers.length).toBeGreaterThan(0);
    expect(restored.resources['resources/sample.png']).toBeDefined();
  });

  it('imports pure third-party FreeMind .mm XML without MindFlowy hook', () => {
    const pureMm = `<?xml version="1.0" encoding="UTF-8"?>
<map version="1.0.1">
  <node TEXT="第三方导图" ID="r1">
    <node TEXT="右分支" ID="c1" POSITION="right" LINK="https://example.com">
      <icon BUILTIN="full-2" />
      <richcontent TYPE="NOTE"><html><body><p>测试备注内容</p></body></html></richcontent>
    </node>
    <node TEXT="左分支" ID="c2" POSITION="left" FOLDED="true">
      <cloud COLOR="#cccccc" />
    </node>
    <arrowlink DESTINATION="c2" MIDDLE_LABEL="关联" />
  </node>
</map>`;
    const wb = importFromFreeMindMM(pureMm, 'thirdparty.mm');
    const root = wb.sheets[0].rootTopic;
    expect(root.title).toBe('第三方导图');
    expect(root.children.attached.length).toBe(2);
    expect(root.children.attached[0].markers).toContain('priority-2');
    expect(root.children.attached[0].href).toBe('https://example.com');
    expect(root.children.attached[0].notes?.plain).toContain('测试备注内容');
    expect(root.children.attached[1].folded).toBe(true);
    expect(root.boundaries?.length).toBe(1);
    expect(wb.sheets[0].relationships.length).toBe(1);
  });

  it('roundtrips XMind ZEN (.xmind) ZIP preserving sheets, images & custom markers', async () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    wb.resources['resources/demo.png'] = {
      mimeType: 'image/png',
      dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    };
    wb.sheets[0].rootTopic.image = {
      resourceId: 'resources/demo.png',
      width: 120,
      height: 80
    };

    const bytes = await exportToXMind(wb, wb.embeddedCustomMarkers);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('content.json')).not.toBeNull();
    expect(zip.file('metadata.json')).not.toBeNull();
    expect(zip.file('manifest.json')).not.toBeNull();
    expect(zip.file('resources/demo.png')).not.toBeNull();

    const imported = await importFromXMind(bytes, 'test.xmind');
    expect(imported.sheets.length).toBe(2);
    expect(imported.sheets[0].rootTopic.image?.resourceId).toBe('resources/demo.png');
    expect(imported.sheets[0].rootTopic.children.attached[0].boundaries?.length).toBe(1);
    expect(imported.sheets[0].rootTopic.children.attached[0].summaries?.length).toBe(1);
    expect(imported.sheets[0].relationships.length).toBe(1);
    expect(imported.embeddedCustomMarkers.length).toBeGreaterThan(0);
  });

  it('imports XMind 8 XML package including styles.xml, markers/markerSheet.xml & attachments', async () => {
    const zip = new JSZip();
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8"?>
<xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:svg="http://www.w3.org/2000/svg">
  <sheet id="s1">
    <title>XMind 8 画布</title>
    <topic id="t0" structure-class="org.xmind.ui.logic.right" style-id="st1">
      <title>XMind 8 中心</title>
      <marker-refs><marker-ref marker-id="custom-badge-1"/></marker-refs>
      <children>
        <topics type="attached">
          <topic id="t1">
            <title>子主题 A</title>
            <xhtml:img xhtml:src="xap:attachments/pic.png" svg:width="100" svg:height="80"/>
            <notes><plain>XMind8 备注</plain></notes>
          </topic>
          <topic id="t2"><title>子主题 B</title></topic>
        </topics>
        <topics type="summary">
          <topic id="ts1"><title>X8 概要</title></topic>
        </topics>
      </children>
      <boundaries><boundary id="b1" range="(0,1)"><title>分组外框</title></boundary></boundaries>
      <summaries><summary id="sm1" range="(0,1)" topic-id="ts1"/></summaries>
    </topic>
    <relationships><relationship id="rel1" end1="t1" end2="t2"><title>X8 联系</title></relationship></relationships>
  </sheet>
</xmap-content>`
    );
    zip.file(
      'styles.xml',
      `<xmap-styles><styles><style id="st1"><topic-properties svg:fill="#2563eb" fo:color="#ffffff"/></style></styles></xmap-styles>`
    );
    zip.file(
      'markers/markerSheet.xml',
      `<marker-sheet><marker-group id="mg1" name="X8 自定义" singleton="true"><marker id="custom-badge-1" name="批准" resource="approved.svg"/></marker-group></marker-sheet>`
    );
    zip.file('markers/approved.svg', '<svg viewBox="0 0 18 18"><circle cx="9" cy="9" r="8" fill="#10b981"/></svg>');
    zip.file('attachments/pic.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]));

    const bytes = await zip.generateAsync({ type: 'uint8array' });
    const wb = await importFromXMind(bytes, 'legacy.xmind');

    expect(wb.sheets[0].title).toBe('XMind 8 画布');
    const root = wb.sheets[0].rootTopic;
    expect(root.structure).toBe('logic-right');
    expect(root.style?.fill).toBe('#2563eb');
    expect(root.markers).toContain('custom-badge-1');
    expect(root.children.attached[0].image?.resourceId).toBe('attachments/pic.png');
    expect(root.children.attached[0].notes?.plain).toBe('XMind8 备注');
    expect(root.boundaries?.length).toBe(1);
    expect(root.summaries?.length).toBe(1);
    expect(wb.sheets[0].relationships.length).toBe(1);
    expect(wb.embeddedCustomMarkers.length).toBe(1);
    expect(wb.embeddedCustomMarkers[0].markers[0].kind).toBe('svg');
  });

  it('exports & imports OPML, Markdown and exports valid SVG, HTML, DOCX, CSV, TXT, Mermaid', async () => {
    const wb = createWorkbookFromTemplate('product-roadmap');
    const sheet = wb.sheets[0];
    const customMarkers = wb.embeddedCustomMarkers.flatMap((g) => g.markers);

    // OPML roundtrip
    const opml = exportToOPML(wb, sheet);
    expect(opml).toContain('<opml version="2.0">');
    const wbFromOpml = importFromOPML(opml, 'demo.opml');
    expect(wbFromOpml.sheets[0].rootTopic.title).toBe(sheet.rootTopic.title);

    // Markdown roundtrip
    const md = exportToMarkdown(wb, { mode: 'heading' }, sheet);
    expect(md).toContain(`# ${sheet.rootTopic.title}`);
    const wbFromMd = importFromMarkdown(md, 'demo.md');
    expect(wbFromMd.sheets[0].rootTopic.title).toContain('产品研发规划');
    expect(wbFromMd.sheets[0].rootTopic.children.attached.length).toBe(4);

    // SVG
    const layout = computeSheetLayout(sheet, { customMarkers });
    const svg = exportLayoutToSVG(sheet, layout, { customMarkers });
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('<svg ');

    // Interactive HTML
    const html = exportToInteractiveHTML(wb, customMarkers, sheet);
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<svg ');

    // DOCX OOXML ZIP
    const docxBytes = await exportToDocx(wb, { sheet });
    const docxZip = await JSZip.loadAsync(docxBytes);
    expect(docxZip.file('[Content_Types].xml')).not.toBeNull();
    const docXml = await docxZip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('产品研发规划');

    // CSV with UTF-8 BOM
    const csv = exportToCSV(wb, sheet);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('系统架构');

    // TXT
    const txt = exportToTXT(wb, sheet);
    expect(txt).toContain('产品研发规划');

    // Mermaid (.mmd)
    const mmd = serializeSheetToMermaid(sheet);
    expect(mmd.startsWith('mindmap')).toBe(true);
    expect(mmd).toContain('root((产品研发规划))');
  });
});
