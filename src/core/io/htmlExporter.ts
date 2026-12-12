import type { CustomMarkerDef, Sheet, Topic, Workbook } from '../model/types';
import { computeSheetLayout } from '../layout/engine';
import { exportLayoutToSVG } from './imageExporter';

function escapeHtml(s: string): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderOutlineHtml(topic: Topic, depth = 0): string {
  const children = topic.children?.attached || [];
  const note = topic.notes?.plain
    ? `<div class="mf-note">${escapeHtml(topic.notes.plain)}</div>`
    : '';
  const labels = (topic.labels || [])
    .map((l) => `<span class="mf-label">${escapeHtml(l)}</span>`)
    .join('');

  if (children.length === 0) {
    return `<li class="mf-item" style="margin-left:${depth * 18}px"><span>${escapeHtml(topic.title)}</span>${labels}${note}</li>`;
  }
  return `<li class="mf-item" style="margin-left:${depth * 18}px"><details open><summary><strong>${escapeHtml(topic.title)}</strong>${labels}</summary>${note}<ul>${children.map((c) => renderOutlineHtml(c, 1)).join('')}</ul></details></li>`;
}

export function exportToInteractiveHTML(
  workbook: Workbook,
  customMarkers: CustomMarkerDef[] = [],
  sheet?: Sheet
): string {
  const targetSheet =
    sheet || workbook.sheets.find((s) => s.id === workbook.activeSheetId) || workbook.sheets[0];
  const layout = computeSheetLayout(targetSheet, { customMarkers });
  const svgMarkup = exportLayoutToSVG(targetSheet, layout, {
    resources: workbook.resources,
    customMarkers
  });
  const outlineHtml = renderOutlineHtml(targetSheet.rootTopic, 0);

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(targetSheet.title || targetSheet.rootTopic.title)} — MindFlowy 导图</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; background: #f8fafd; color: #0f172a; height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
    header { height: 48px; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; background: #ffffff; border-bottom: 1px solid #e2e8f0; }
    .tabs { display: flex; gap: 6px; }
    button { border: 1px solid #cbd5e1; background: #fff; border-radius: 8px; padding: 5px 12px; font-size: 12px; cursor: pointer; font-weight: 600; }
    button.active { background: #4f46e5; color: #fff; border-color: #4f46e5; }
    main { flex: 1; position: relative; overflow: hidden; }
    #canvas-wrap { width: 100%; height: 100%; cursor: grab; display: flex; align-items: center; justify-content: center; }
    #canvas-wrap svg { transform-origin: center center; transition: transform 40ms linear; max-width: none; max-height: none; }
    #outline-wrap { display: none; height: 100%; overflow: auto; padding: 24px; max-width: 820px; margin: 0 auto; }
    ul { list-style: none; padding-left: 0; }
    .mf-item { margin: 6px 0; }
    .mf-label { margin-left: 6px; background: #eef2ff; color: #4f46e5; padding: 2px 6px; border-radius: 4px; font-size: 11px; }
    .mf-note { margin: 4px 0 4px 16px; padding: 6px 10px; background: #f1f5f9; border-left: 3px solid #4f46e5; font-size: 12px; color: #475569; border-radius: 4px; }
  </style>
</head>
<body>
  <header>
    <div><strong>${escapeHtml(targetSheet.title || targetSheet.rootTopic.title)}</strong></div>
    <div class="tabs">
      <button id="btn-map" class="active">思维导图</button>
      <button id="btn-outline">大纲视图</button>
      <button id="btn-reset">重置缩放</button>
    </div>
  </header>
  <main>
    <div id="canvas-wrap">${svgMarkup}</div>
    <div id="outline-wrap"><ul>${outlineHtml}</ul></div>
  </main>
  <script>
    const wrap = document.getElementById('canvas-wrap');
    const svg = wrap.querySelector('svg');
    const outline = document.getElementById('outline-wrap');
    let tx = 0, ty = 0, scale = 1, dragging = false, sx = 0, sy = 0;
    const apply = () => { if (svg) svg.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')'; };
    wrap.addEventListener('mousedown', (e) => { dragging = true; sx = e.clientX - tx; sy = e.clientY - ty; });
    window.addEventListener('mousemove', (e) => { if (!dragging) return; tx = e.clientX - sx; ty = e.clientY - sy; apply(); });
    window.addEventListener('mouseup', () => { dragging = false; });
    wrap.addEventListener('wheel', (e) => { e.preventDefault(); scale = Math.max(0.2, Math.min(3, scale * (e.deltaY < 0 ? 1.08 : 0.92))); apply(); }, { passive: false });
    document.getElementById('btn-map').onclick = (e) => { wrap.style.display = 'flex'; outline.style.display = 'none'; e.target.classList.add('active'); document.getElementById('btn-outline').classList.remove('active'); };
    document.getElementById('btn-outline').onclick = (e) => { wrap.style.display = 'none'; outline.style.display = 'block'; e.target.classList.add('active'); document.getElementById('btn-map').classList.remove('active'); };
    document.getElementById('btn-reset').onclick = () => { tx = 0; ty = 0; scale = 1; apply(); };
  </script>
</body>
</html>`;
}
