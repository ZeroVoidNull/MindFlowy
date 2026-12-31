# File Formats

## FreeMind `.mm` (default)

MindFlowy saves documents as standard [FreeMind](https://freemind.sourceforge.io/) XML (`<map version="1.0.1">`), which can be opened in FreeMind-compatible applications such as FreeMind and Freeplane.

### Mapped to standard FreeMind elements

| MindFlowy | FreeMind |
|---|---|
| Topic title | `<node TEXT>` |
| Topic ID | `<node ID>` |
| Folded | `FOLDED="true"` |
| Left/right side of root children | `POSITION="left\|right"` |
| Hyperlink | `LINK` |
| Text / fill color | `COLOR`, `BACKGROUND_COLOR` |
| Font size / bold / italic | `<font SIZE BOLD ITALIC>` |
| Branch line color / width | `<edge COLOR WIDTH>` |
| Built-in markers | `<icon BUILTIN>` (where a FreeMind equivalent exists) |
| Notes | `<richcontent TYPE="NOTE">` |
| Relationships | `<arrowlink DESTINATION MIDDLE_LABEL COLOR>` |

### Lossless extension

Many MindFlowy features have no FreeMind equivalent, including multiple sheets, layout structures, themes, boundaries, summaries, custom markers, and floating topics.
To preserve them, MindFlowy embeds the full document model as JSON inside a FreeMind hook element:

```xml
<map version="1.0.1">
  <node TEXT="Root"> ... </node>
  <hook NAME="mindflowy/workbook"><![CDATA[{ ...Workbook JSON... }]]></hook>
</map>
```

- **MindFlowy** reads the hook first and falls back to the standard nodes if the hook is absent, allowing lossless restoration of the document.
- **Other tools** ignore the unknown hook and show the standard node tree. Notes:
  - Only the **active sheet** is written as standard nodes.
  - If another tool edits the file, MindFlowy may prefer the stale hook data. Removing the hook forces a re-import from the nodes.
- Custom marker images used by the document are embedded (`embeddedCustomMarkers`), so the file is portable.

## XMind `.xmind`

- **Import**: both XMind Zen / 2020+ (`content.json`) and legacy XMind 8 (`content.xml`) packages.
- **Export**: XMind Zen format, including multiple sheets, structures, markers (custom markers are embedded as resources), notes, labels, boundaries, summaries, and relationships.
- Some advanced XMind features (e.g. specific styling attributes, audio notes, matrix/table structures) may not round-trip completely. If data loss occurs during conversion, please [open an issue](https://github.com/ZeroVoidNull/MindFlowy/issues) with a minimal sample file.

## Encrypted `.mfenc`

A JSON envelope:

```json
{
  "format": "mindflowy-encrypted-v1",
  "alg": "AES-256-GCM",
  "kdf": "PBKDF2-SHA256",
  "iterations": 120000,
  "salt": "<base64>",
  "iv": "<base64>",
  "ciphertext": "<base64>",
  "hint": "optional plaintext password hint"
}
```

The plaintext is the serialized document. Encryption and decryption are performed on the client using the Web Crypto API; passwords are not transmitted to any server.

## Other formats

| Format | Import | Export |
|---|---|---|
| Obsidian JSON Canvas `.canvas` | Yes | Yes (JSON Canvas 1.0) |
| MindManager `.mmap` | Yes | — |
| OPML `.opml` | Yes | Yes |
| Markdown `.md` | Yes (headings / lists) | Yes (headings or lists) |
| Mermaid `.mmd`, `.mermaid` | Yes | Via the built-in Mermaid exporter plugin |
| PNG / SVG / PDF | — | Yes |
| PPTX / DOCX / HTML | — | Yes |
| CSV / TXT | — | Yes |
| iCalendar `.ics` | — | Yes (scheduled tasks & milestones, RFC 5545) |
| Custom marker packs `.mfmarkers.json` | Yes | Yes |

Plugins can register more importers and exporters. See [plugin-development.md](plugin-development.md).
