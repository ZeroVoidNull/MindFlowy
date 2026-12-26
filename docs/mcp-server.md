# MindFlowy MCP Server & CLI

MindFlowy ships a native **Model Context Protocol (MCP)** JSON-RPC 2.0 server over `stdio` so AI assistants and coding agents (Claude Desktop, Cursor, Antigravity, and other MCP clients) can inspect, create, edit, search, export, and diff your mind maps directly.

## Highlights

- **Zero extra runtime dependencies** — bundled into a single ESM CLI (`dist-mcp/index.mjs`) using Node.js `>= 22` built-ins and MindFlowy's core codecs.
- **Dual stdio framing** — supports both newline-delimited JSON-RPC (**NDJSON**, MCP `2025-03-26`+) and **`Content-Length`** framed JSON-RPC messages (`2024-11-05` / LSP style).
- **Dual storage backends**:
  - **Local workspace mode**: reads and writes `.mm`, `.xmind`, `.md`, `.opml`, and `.canvas` files directly on disk with strict path containment and traversal protection.
  - **Self-hosted server mode**: connects to any MindFlowy self-hosted HTTP server (`/api/files`) with optional Bearer token and Team Space scoping.
- **8 structured MCP tools** plus read-only **MCP Resources** (`mindflowy://map/<relPath>`).

---

## Build & Run

Requirements: **Node.js ≥ 22** and `pnpm`.

```bash
pnpm install
pnpm build:mcp
```

This outputs the standalone executable bundle at `dist-mcp/index.mjs` (also exposed via `"bin": { "mindflowy-mcp": "./dist-mcp/index.mjs" }`).

Verify the CLI:

```bash
node dist-mcp/index.mjs --help
node dist-mcp/index.mjs --version
```

Start against a local directory:

```bash
pnpm start:mcp -- --dir ./data/mindmaps
```

Start against a self-hosted MindFlowy server:

```bash
node dist-mcp/index.mjs \
  --server https://mindflowy.example.com \
  --token mf_your_access_token \
  --space team-space-id
```

> **Note on stdio hygiene**: All protocol frames are written exclusively to `stdout`. Operational logs and errors are written only to `stderr`.

---

## CLI Flags & Environment Variables

CLI flags take precedence over environment variables. When `--server` / `MINDFLOWY_SERVER_URL` is set, the server operates in **Self-hosted server mode**; otherwise it operates in **Local workspace mode**.

| CLI Flag | Environment Variable | Default | Description |
| --- | --- | --- | --- |
| `--dir <path>` | `MINDFLOWY_WORKSPACE_DIR` | `./data/mindmaps` | Local workspace root directory for mind maps |
| `--server <url>` | `MINDFLOWY_SERVER_URL` | _(unset)_ | Base URL of a self-hosted MindFlowy server (enables server mode) |
| `--token <token>` | `MINDFLOWY_ACCESS_TOKEN` | _(unset)_ | Bearer access token (or multi-user session token) for server mode |
| `--space <spaceId>` | `MINDFLOWY_SPACE_ID` | _(unset)_ | Optional team space ID (`X-MindFlowy-Space-Id`) for server mode |
| `-h`, `--help` | — | — | Print usage information and exit |
| `-v`, `--version` | — | — | Print server version and exit |

---

## MCP Tools Reference

All tools return structured JSON payloads inside MCP `content[0].text`.

### 1. `list_mindmaps`

List mind map files in the workspace (`.mm`, `.xmind`, `.md`, `.opml`, `.canvas`).

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `folder` | `string` | No | Optional relative subfolder path (e.g. `"projects/2026"`) |

### 2. `read_mindmap`

Read a mind map as a compact JSON topic tree or Markdown outline.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `path` | `string` | Yes | Workspace-relative path (e.g. `"roadmap.mm"`) |
| `format` | `"json" \| "markdown"` | No | Output format (default `"json"`) |
| `sheetIndex` | `integer >= 0` | No | 0-based sheet index (default: active sheet) |
| `maxDepth` | `integer >= 0` | No | Maximum tree depth (`0` = root only, `1` = root + main branches) |

### 3. `create_mindmap`

Create a new FreeMind `.mm` mind map from `rootTitle` + nested `nodes`, a `markdown` outline, or a built-in `templateId`. Refuses to overwrite existing files unless `overwrite: true` is passed.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `path` | `string` | Yes | Workspace-relative `.mm` path (`.mm` is auto-appended if no extension is supplied) |
| `rootTitle` | `string` | Conditional | Root topic title (required unless `markdown` or `templateId` is provided) |
| `nodes` | `TopicNodeInput[]` | No | Nested child topic nodes (`title`, `notes`, `labels`, `markers`, `href`, `folded`, `callout`, `task`, `children`) |
| `markdown` | `string` | Conditional | Markdown outline to convert into a mind map |
| `templateId` | `string` | Conditional | Built-in template ID: `classic-mindmap`, `product-roadmap`, `project-timeline`, `org-chart`, `fishbone-rca`, `swot-matrix`, `comparison-matrix`, `weekly-meeting`, `book-notes` |
| `structure` | `StructureType` | No | Root layout structure (e.g. `mind-map`, `logic-right`, `org-down`, `timeline-horizontal`, `fishbone-left`, `quadrant`, `matrix`) |
| `overwrite` | `boolean` | No | Allow replacing an existing file (default `false`) |

### 4. `add_topics`

Append one or more child topic trees under `parentTopicId` (or the root topic if omitted) and save cleanly.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `path` | `string` | Yes | Workspace-relative mind map path |
| `topics` | `TopicNodeInput[]` | Yes | Non-empty array of topic trees to append |
| `parentTopicId` | `string` | No | Target parent topic ID (defaults to root topic) |
| `sheetIndex` | `integer >= 0` | No | Optional 0-based sheet index |

### 5. `update_topic`

Update one or more fields on an existing topic by `topicId`.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `path` | `string` | Yes | Workspace-relative mind map path |
| `topicId` | `string` | Yes | Target topic ID |
| `sheetIndex` | `integer >= 0` | No | Optional 0-based sheet index (searches all sheets if omitted) |
| `title` | `string` | No | Replacement topic title |
| `notes` | `string \| null` | No | Plain-text / Markdown note (`""` or `null` clears notes) |
| `labels` | `string[]` | No | Replacement tag labels (`[]` clears labels) |
| `markers` | `string[]` | No | Replacement marker IDs (`[]` clears markers) |
| `task` | `TopicTask \| null` | No | Task fields to merge (`status`, `progress`, `startDate`, `dueDate`, `assignee`, `priority`, `effortHours`, `autoRollup`), or `null` to clear |
| `folded` | `boolean` | No | Collapsed / expanded branch state |

### 6. `search_mindmaps`

Search across all mind maps in the workspace by query string across topic titles, notes, labels, and callouts.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `query` | `string` | Yes | Substring or regex pattern |
| `folder` | `string` | No | Optional relative folder filter |
| `caseSensitive` | `boolean` | No | Case-sensitive search (default `false`) |
| `useRegex` | `boolean` | No | Interpret `query` as a regular expression (default `false`) |
| `includeNotes` | `boolean` | No | Search inside topic notes (default `true`) |
| `includeLabels` | `boolean` | No | Search inside topic labels (default `true`) |
| `includeCallouts` | `boolean` | No | Search inside topic callouts (default `true`) |
| `maxResults` | `integer (1..500)` | No | Maximum matches returned (default `50`) |

### 7. `export_mindmap`

Export a mind map to a text or vector format.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `path` | `string` | Yes | Workspace-relative mind map path |
| `format` | `"md" \| "opml" \| "csv" \| "txt" \| "canvas" \| "svg"` | Yes | Output format (`canvas` = Obsidian JSON Canvas 1.0) |
| `sheetIndex` | `integer >= 0` | No | Optional 0-based sheet index |
| `mdMode` | `"heading" \| "list"` | No | Markdown style when `format` is `"md"` |
| `svgTransparent` | `boolean` | No | Transparent background when `format` is `"svg"` |

### 8. `diff_mindmaps`

Compare two mind map files using MindFlowy's `diffWorkbooks` engine and return added, removed, and modified topic entries.

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `basePath` | `string` | Yes | Workspace-relative path to the older/base mind map |
| `targetPath` | `string` | Yes | Workspace-relative path to the newer/target mind map |

---

## MCP Resources

The server also exposes read-only MCP resources via `resources/list` and `resources/read`:

- **URI scheme**: `mindflowy://map/<relPath>` (e.g. `mindflowy://map/projects/roadmap.mm`)
- **MIME type**: `application/json`
- **Payload**: Compact JSON workbook metadata and topic tree for the active sheet.

---

## Client Configuration Snippets

Replace `/absolute/path/to/MindFlowy/dist-mcp/index.mjs` with the actual path to your built bundle (or use `mindflowy-mcp` if installed globally via `npm link` / `pnpm link --global`).

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "mindflowy": {
      "command": "node",
      "args": [
        "/absolute/path/to/MindFlowy/dist-mcp/index.mjs",
        "--dir",
        "/absolute/path/to/your/mindmaps"
      ]
    }
  }
}
```

### Cursor

Add to `.cursor/mcp.json` (project-level) or `~/.cursor/mcp.json` (global):

```json
{
  "mcpServers": {
    "mindflowy": {
      "command": "node",
      "args": [
        "/absolute/path/to/MindFlowy/dist-mcp/index.mjs"
      ],
      "env": {
        "MINDFLOWY_WORKSPACE_DIR": "/absolute/path/to/your/mindmaps"
      }
    }
  }
}
```

### Antigravity

Add to your Antigravity MCP server configuration (`~/.gemini/antigravity/mcp_config.json`):

```json
{
  "mcpServers": {
    "mindflowy": {
      "command": "node",
      "args": [
        "/absolute/path/to/MindFlowy/dist-mcp/index.mjs"
      ],
      "env": {
        "MINDFLOWY_WORKSPACE_DIR": "/absolute/path/to/your/mindmaps"
      }
    }
  }
}
```

### Self-Hosted Server Mode (Any Client)

To connect to a remote self-hosted MindFlowy instance instead of a local folder, set `MINDFLOWY_SERVER_URL` (and optionally `MINDFLOWY_ACCESS_TOKEN` / `MINDFLOWY_SPACE_ID`):

```json
{
  "mcpServers": {
    "mindflowy-remote": {
      "command": "node",
      "args": [
        "/absolute/path/to/MindFlowy/dist-mcp/index.mjs"
      ],
      "env": {
        "MINDFLOWY_SERVER_URL": "https://mindflowy.example.com",
        "MINDFLOWY_ACCESS_TOKEN": "mf_your_access_token",
        "MINDFLOWY_SPACE_ID": "optional-team-space-id"
      }
    }
  }
}
```

---

## Security Notes

- **Strict path containment**: Local mode rejects `..` segments, absolute paths, Windows drive letters, hidden dot-files, null bytes, unsupported extensions, and symlinks pointing outside the configured workspace root.
- **Overwrite protection**: `create_mindmap` refuses to overwrite existing files unless `overwrite: true` is explicitly provided (and sends `If-None-Match: *` in self-hosted server mode).
- **Atomic writes**: Local saves write to a temporary file and atomically rename into place to prevent partial-write corruption.
