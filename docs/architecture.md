# Architecture Overview

MindFlowy is a single React + TypeScript codebase that runs as three editions:

| Edition | Shell | Storage |
|---|---|---|
| Desktop | Electron (`electron/`) | Local file system through IPC |
| Self-hosted | Node HTTP server (`server/`) serving the web build | Server `DATA_DIR` through a REST API |
| Static web | Any static host | Browser `localStorage` / downloads |

## High-level structure

```mermaid
flowchart TD
  subgraph Renderer["Renderer (React UI)"]
    C["components/*"] --> S["store/* (Zustand)"]
    S --> CORE["core/* (pure TS)"]
    S --> PA["platform/adapter.ts (PlatformAdapter)"]
  end

  PA --> EA["electronAdapter"]
  PA --> SA["serverAdapter"]
  PA --> BA["browserLocalAdapter"]

  EA -- "window.electronAPI (preload)" --> IPC["electron/ipc/* handlers"]
  IPC --> FS[("Local files / userData")]

  SA -- "fetch /api/*" --> SRV["server/index.ts"]
  SRV --> ST["server/storage.ts"]
  SRV --> AUTH["server/auth.ts"]
  SRV --> AIP["server/aiProxy.ts"]
  ST --> DD[("DATA_DIR")]

  BA --> LS[("localStorage")]
```

### Platform detection

`src/platform/index.ts` selects an adapter at startup:

1. If `window.electronAPI` exists, it uses **ElectronPlatformAdapter**.
2. Otherwise, if `GET /api/health` returns `{ ok: true, mode: "self-hosted" }`, it uses **ServerPlatformAdapter**.
3. Otherwise it falls back to **BrowserLocalPlatformAdapter**.

Features that access files, recent documents, markers, plugins, AI proxying, or sharing go through the `PlatformAdapter` interface (`src/platform/adapter.ts`).
To add a platform capability, extend the interface and implement it in all three adapters (browser-local mode may degrade gracefully where needed).

## `src/core/`: framework-agnostic logic

| Module | Responsibility |
|---|---|
| `model/` | Document model (`Workbook → Sheet → Topic`), factories, tree utilities |
| `layout/` | Layout engine and structures (mind map, logic chart, tree chart, org chart, tree table, brace map, fishbone, timelines), plus routing for edges and relationships, boundaries, summaries, and callouts |
| `io/` | Codecs: FreeMind `.mm`, XMind (Zen and 8), MindManager `.mmap`, OPML, Markdown, Mermaid, plus exporters (PNG, SVG, PDF, PPTX, DOCX, HTML, CSV, TXT) and `.mfenc` encryption. `codecRegistry.ts` combines built-in and plugin codecs. |
| `history/` | Undo/redo |
| `plugins/` | `PluginManager`, plugin API types, built-in plugins |
| `markers/` | Built-in and custom marker definitions |
| `ai/` | AI provider presets, request building (OpenAI and Anthropic protocols), prompt templates, response-to-tree parsing |
| `themes/` | Theme definitions |
| `i18n/` | Lightweight i18n with `en`, `zh-CN`, `zh-TW`, `ja` locales |
| `pitch/` | Building slides for pitch mode |
| `viewport/`, `math/`, `ui/`, `meta/` | Viewport math, geometry helpers, UI helpers, license metadata |

`core/` must not import React, Electron, or Node-only APIs. This keeps it testable with Vitest in plain Node.

## State (`src/store/`)

Zustand stores:

- `useWorkbookStore`: the open document. Mutations go through Immer and feed the undo history.
- `useUIStore`, `useWorkspaceStore`, `useMarkerStore`, `usePluginStore`, `useAIStore`.

## Electron (`electron/`)

- `main.ts`: app lifecycle and the main window (`contextIsolation: true`, `nodeIntegration: false`).
- `preload.ts`: exposes a narrow `window.electronAPI` through `contextBridge`.
- `windowManager.ts`: secondary windows (modal windows are kept in sync through `src/window/windowSync.ts`).
- `menu.ts`: native menu.
- `ipc/`: file, export, AI, plugin, and marker handlers.

## Self-hosted server (`server/`)

A standalone Node.js `http` server (no third-party runtime dependencies) bundled with esbuild into `dist-server/index.mjs`:

- Serves static files from `WEB_DIR`.
- REST API under `/api/*` (files, folders, markers, plugins, shares, AI proxy), guarded by an optional bearer token (`MINDFLOWY_ACCESS_TOKEN`).
- Public read-only share pages at `/s/:shareId`.
- Path inputs are sanitized (`sanitizeRelativeSegments`) so they cannot escape `DATA_DIR`.

## Tests

Tests live in `tests/*.test.ts` and run with Vitest in a Node environment. They cover the model, layout, IO round-trips, plugins, i18n parity, server storage, AI parsing, and UI logic helpers.
