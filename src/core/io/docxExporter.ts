import JSZip from 'jszip';
import type { Sheet, Topic, Workbook } from '../model/types';

function escapeXml(str: string): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function exportToDocx(
  workbook: Workbook,
  options: { pngBytes?: Uint8Array; sheet?: Sheet } = {}
): Promise<Uint8Array> {
  const sheet =
    options.sheet ||
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) ||
    workbook.sheets[0];

  const zip = new JSZip();
  const hasImage = Boolean(options.pngBytes && options.pngBytes.length > 0);

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasImage ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${hasImage ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/mindmap.png"/>' : ''}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:rPr><w:sz w:val="22"/><w:szCs w:val="22"/></w:rPr>
  </w:style>
  ${[1, 2, 3, 4, 5, 6]
    .map(
      (lvl) => `<w:style w:type="paragraph" w:styleId="Heading${lvl}">
    <w:name w:val="heading ${lvl}"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:outlineLvl w:val="${lvl - 1}"/><w:spacing w:before="140" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="${Math.max(22, 40 - lvl * 3)}"/><w:szCs w:val="${Math.max(22, 40 - lvl * 3)}"/></w:rPr>
  </w:style>`
    )
    .join('\n  ')}
</w:styles>`;

  const bodyBlocks: string[] = [];

  if (hasImage) {
    bodyBlocks.push(`<w:p>
      <w:r>
        <w:drawing>
          <wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing">
            <wp:extent cx="5486400" cy="3429000"/>
            <wp:docPr id="1" name="MindMap"/>
            <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
              <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
                <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
                  <pic:nvPicPr><pic:cNvPr id="1" name="mindmap.png"/><pic:cNvPicPr/></pic:nvPicPr>
                  <pic:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
                  <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="5486400" cy="3429000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
                </pic:pic>
              </a:graphicData>
            </a:graphic>
          </wp:inline>
        </w:drawing>
      </w:r>
    </w:p>`);
  }

  function walk(topic: Topic, depth: number): void {
    if (depth < 6) {
      const styleId = `Heading${depth + 1}`;
      bodyBlocks.push(
        `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr><w:r><w:t>${escapeXml(topic.title)}</w:t></w:r></w:p>`
      );
    } else {
      const indent = '  '.repeat(depth - 5);
      bodyBlocks.push(
        `<w:p><w:r><w:t>${escapeXml(`${indent}• ${topic.title}`)}</w:t></w:r></w:p>`
      );
    }

    if (topic.labels && topic.labels.length > 0) {
      bodyBlocks.push(
        `<w:p><w:r><w:rPr><w:color w:val="4F46E5"/></w:rPr><w:t>${escapeXml('标签: ' + topic.labels.join(', '))}</w:t></w:r></w:p>`
      );
    }

    if (topic.notes?.plain) {
      for (const line of topic.notes.plain.split(/\r?\n/)) {
        bodyBlocks.push(
          `<w:p><w:r><w:rPr><w:color w:val="475569"/></w:rPr><w:t>${escapeXml(line)}</w:t></w:r></w:p>`
        );
      }
    }

    for (const c of topic.children?.attached || []) {
      walk(c, depth + 1);
    }
  }

  walk(sheet.rootTopic, 0);

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyBlocks.join('\n    ')}
    <w:sectPr/>
  </w:body>
</w:document>`;

  zip.file('[Content_Types].xml', contentTypes);
  zip.file('_rels/.rels', rootRels);
  zip.file('word/_rels/document.xml.rels', docRels);
  zip.file('word/styles.xml', stylesXml);
  zip.file('word/document.xml', documentXml);
  if (hasImage && options.pngBytes) {
    zip.file('word/media/mindmap.png', options.pngBytes);
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
