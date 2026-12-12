function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeUrl(url: string): string {
  const clean = url.trim();
  if (/^(https?:\/\/|mailto:)/i.test(clean)) return escapeHtml(clean);
  return '#';
}

function renderInline(text: string): string {
  let out = escapeHtml(text);
  // Inline code first so contents aren't formatted
  const codeSlots: string[] = [];
  out = out.replace(/`([^`]+)`/g, (_, code) => {
    const idx = codeSlots.length;
    codeSlots.push(
      `<code style="padding:1px 5px;border-radius:4px;background:var(--wb-surface-muted);font-family:ui-monospace,SFMono-Regular,monospace;font-size:0.9em;">${code}</code>`
    );
    return `\u0000CODE${idx}\u0000`;
  });

  // Links [label](url)
  out = out.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_, label, url) =>
      `<a href="${sanitizeUrl(url)}" target="_blank" rel="noopener noreferrer" style="color:var(--wb-accent);text-decoration:underline;">${label}</a>`
  );

  // Bold + Italic, Bold, Italic, Strikethrough
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/~~([^~]+)~~/g, '<del style="opacity:0.65;">$1</del>');
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>');

  // Restore inline code slots
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSlots[Number(idx)] || '');
  return out;
}

/**
 * Renders Markdown note content into safe, styled HTML (zero external dependencies, XSS-safe).
 */
export function renderMarkdownToSafeHtml(markdown: string): string {
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inCodeBlock = false;
  let codeLines: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) {
      html.push('</ul>');
      inUl = false;
    }
    if (inOl) {
      html.push('</ol>');
      inOl = false;
    }
  };

  for (const line of lines) {
    if (line.trim().startsWith('```')) {
      closeLists();
      if (!inCodeBlock) {
        inCodeBlock = true;
        codeLines = [];
      } else {
        html.push(
          `<pre style="padding:8px 10px;border-radius:8px;background:var(--wb-surface-muted);overflow-x:auto;font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;margin:6px 0;"><code>${escapeHtml(
            codeLines.join('\n')
          )}</code></pre>`
        );
        inCodeBlock = false;
      }
      continue;
    }

    if (inCodeBlock) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeLists();
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      closeLists();
      html.push('<hr style="border:none;border-top:1px solid var(--wb-border);margin:8px 0;" />');
      continue;
    }

    // Headings
    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeLists();
      const level = hMatch[1].length;
      const sizes = ['15.5px', '14.5px', '13.5px', '13px'];
      html.push(
        `<h${level} style="font-size:${sizes[level - 1]};font-weight:700;margin:8px 0 4px;">${renderInline(
          hMatch[2]
        )}</h${level}>`
      );
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      closeLists();
      html.push(
        `<blockquote style="border-left:3px solid var(--wb-accent);padding:3px 10px;margin:6px 0;background:var(--wb-well);border-radius:0 6px 6px 0;color:var(--wb-text-secondary);">${renderInline(
          trimmed.replace(/^>\s?/, '')
        )}</blockquote>`
      );
      continue;
    }

    // Task checklist
    const taskMatch = trimmed.match(/^[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (taskMatch) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul style="list-style:none;padding-left:2px;margin:4px 0;">');
        inUl = true;
      }
      const checked = taskMatch[1].toLowerCase() === 'x';
      html.push(
        `<li style="display:flex;align-items:flex-start;gap:6px;margin:3px 0;"><span style="display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;border-radius:3px;border:1.5px solid ${
          checked ? 'var(--wb-accent)' : 'var(--wb-border-strong)'
        };background:${checked ? 'var(--wb-accent)' : 'transparent'};color:#fff;font-size:10px;margin-top:3px;flex-shrink:0;">${
          checked ? '✓' : ''
        }</span><span style="${checked ? 'text-decoration:line-through;opacity:0.65;' : ''}">${renderInline(
          taskMatch[2]
        )}</span></li>`
      );
      continue;
    }

    // Unordered list
    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) {
        html.push('</ol>');
        inOl = false;
      }
      if (!inUl) {
        html.push('<ul style="list-style:disc;padding-left:18px;margin:4px 0;">');
        inUl = true;
      }
      html.push(`<li style="margin:2px 0;">${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    // Ordered list
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inUl) {
        html.push('</ul>');
        inUl = false;
      }
      if (!inOl) {
        html.push('<ol style="list-style:decimal;padding-left:18px;margin:4px 0;">');
        inOl = true;
      }
      html.push(`<li style="margin:2px 0;">${renderInline(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    html.push(`<p style="margin:4px 0;line-height:1.6;">${renderInline(trimmed)}</p>`);
  }

  if (inCodeBlock) {
    html.push(
      `<pre style="padding:8px 10px;border-radius:8px;background:var(--wb-surface-muted);overflow-x:auto;font-family:ui-monospace,SFMono-Regular,monospace;font-size:12px;margin:6px 0;"><code>${escapeHtml(
        codeLines.join('\n')
      )}</code></pre>`
    );
  }
  closeLists();
  return html.join('');
}

/**
 * Extracts task checklist items (`- [ ] Item` or `- [x] Item`) from Markdown notes
 * so users can convert action items into attached child topics with one click.
 */
export function extractMarkdownTodos(markdown: string, includeDone = false): string[] {
  const todos: string[] = [];
  const lines = (markdown || '').replace(/\r\n/g, '\n').split('\n');
  for (const line of lines) {
    const m = line.trim().match(/^[-*+]\s+\[([ xX])\]\s+(.+)$/);
    if (!m) continue;
    const isDone = m[1].toLowerCase() === 'x';
    if (!includeDone && isDone) continue;
    const title = m[2].trim();
    if (title) todos.push(title);
  }
  return todos;
}
