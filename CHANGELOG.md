# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.0] - 2026-12-20

### Added
- **Per-node custom wrap width & sheet layout density**: drag-to-resize handle on selected canvas nodes (with live width readout and double-click auto reset), `StyleTab` max-width slider (`120–640px`), and `MapTab` sheet-level layout density (`compact` / `normal` / `relaxed`) across all 14 layout structures, persisted losslessly in `.mm` and `.xmind` (`tests/layoutDensityAndWidth.test.ts`).
- **Quadrant & Matrix 2D structures**: added `'quadrant'` (2×2 aligned grid with decorative non-interactive frames and graceful overflow) and `'matrix'` (row-header + uniform column grid) layouts, upgraded the SWOT template to Quadrant, added a Comparison Matrix template, exposed both in AI generation/structure pickers, and added `.mm`/`.xmind`/SVG export support (`tests/quadrantAndMatrixLayout.test.ts`).
- **Workflow ergonomics & drag-and-drop**: added undoable depth folding 1–5 (`foldToLevel`, `Mod+Alt+1..5` shortcuts, Outline `L1–L5` strip, ContextMenu, Command Palette), multi-select batch task editing in `TaskTab` (`setTopicsTask`), 8-mode floating topic alignment & distribution (`floatingAlign.ts`), Outline drag-and-drop reparenting/reordering, `SheetTabs` drag reordering (`reorderSheet`), and WorkspaceSidebar drag-to-folder moves with uniform path-safety & overwrite guards across Electron/Server/Browser (`tests/levelFoldBatchAndDnd.test.ts`).
- **Advanced Search & Replace 2.0 + Scoped/Batch Export**: pure search/replace engine (`topicSearch.ts`) with Match Case (`Aa`), Regex (`.*`), Current/All Sheets scope, Notes/Labels/Callouts field parity, single & bulk undoable replace, and cross-sheet navigation; `ExportModal` now supports Current Sheet, Selected Branch / Drilled Subtree, and All Sheets batch `.zip` archive export with `manifest.json` (`tests/advancedSearchAndExport.test.ts`).
- **Pitch Mode Pro & Obsidian JSON Canvas (`.canvas`) codec**: added progressive item reveal (`P`, including full-subtree spotlight dimming), speaker timer HUD (`T`), non-blocking laser pointer (`L`), per-branch pitch hiding (`toggleTopicPitchHidden`), and a zero-dependency Obsidian JSON Canvas 1.0 bidirectional importer/exporter (`jsonCanvasIO.ts`) across Electron, Web, and Server (`tests/pitchAndJsonCanvas.test.ts`).

### Changed
- Upgraded GitHub Actions CI & release workflows (`.github/workflows/ci.yml`, `.github/workflows/build-release.yml`) to native Node 24 (`docker/build-push-action@v7`, `node-version: 24`), eliminating `Node.js 20 is deprecated` warnings (`tests/ciAndSplitOutline.test.ts`).

### Fixed
- Fixed deep-hierarchy display bugs in Split Mode's left Outline pane by replacing quadratic nested indentation with strictly linear tree guide rails (`getOutlineIndentMetrics`), converting hover row actions to zero-width floating overlays, enabling bidirectional scroll (`overflow-auto`) with pinned header, and offsetting Split Mode cleanly beside an open `WorkspaceSidebar` (`computeSplitLayoutGeometry`).

## [1.0.4] - 2026-12-19

### Added
- Global-default branch connection line style switching in `StyleTab`, with an explicit `This Node` override scope, per-node `Follow Global` / `Follow Theme` reset actions, and one-click `Unify All` override clearing (`clearAllNodeLineStyles`).
- Reusable `CollapsibleSection` component with `localStorage`-persisted fold states (`mf_inspector_collapsed_v1`) and collapsed value summaries across all four right-sidebar inspector tabs (`StyleTab`, `MapTab`, `TaskTab`, and `MarkerPanel`).
- Structured cross-OS `<ShortcutKeys />` keycap renderer and `parseShortcutTokens` helper for `ShortcutsModal`.
- Cross-OS GitHub Actions CI matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`), full Electron + Web + Server build checks, unified `check` required status gate, and repository workflow rules in `AGENTS.md`.
- Regression test suite (`tests/inspectorAndShortcuts.test.ts`) covering global/node line styles, `.mm`/`.xmind` round-trip persistence, collapsible inspector state, and cross-OS/4-locale shortcut symbol rendering.

### Changed
- Persisted sheet-level `lineStyle` through XMind (`.xmind`) export and import metadata (`xmindExporter.ts`, `xmindZenParser.ts`).
- Coordinated explicit `lineStyle` choices (`bezier`, `curve-tapered`, etc.) with `taperedLines` in `mindMap` and `logicChart` layouts so switching global styles updates depth-1 branches immediately.

### Fixed
- Fixed macOS and cross-platform keyboard shortcut symbol rendering by replacing `font-mono` with native system UI typography (`.wb-shortcut` and `.wb-kbd-cap`), normalizing macOS special keys (`⌘↩`, `⇧↩`, `⌫`, `⇥`, `⎋`) and modifier+gesture spacing (`⌘ + 滚轮`, `⇧ + 左键拖拽`), and eliminating hardcoded `Del`/`Enter`/`Tab`/`Esc` strings in `ContextMenu`.

## [1.0.3] - 2026-12-18

### Added
- Close current document workflow (`Cmd/Ctrl+W` on Desktop, `Mod+Shift+W` on Web, TitleBar button, File menu, and Command Palette) with unsaved-change protection and a dedicated `EmptyDocumentState` landing view.
- Extended branch connection line styles to 9 types (`bezier`, `curve-tapered`, `arc`, `rounded-elbow`, `polyline`, `chamfer`, `straight`, `dashed`, `dotted`) with visual SVG previews in `StyleTab`, sheet-level default selection in `MapTab`, and SVG export support.
- Extended relationship connector types (`bezier`, `straight`, `rounded-elbow`, `polyline`), dash patterns (`dashed`, `dotted`, `solid`), and start/end endpoint markers (`none`, `arrow`, `dot`, `diamond`).
- Built-in GitHub Releases self-updater (`electron/ipc/updateHandlers.ts`, `src/core/meta/githubUpdater.ts`, `src/store/useUpdateStore.ts`) supporting SemVer comparison, platform/architecture asset matching, trusted HTTPS host validation, in-app download progress with cancellation, one-click installer launch, and automatic startup checks.

### Changed
- Consolidated and shortened right-click context menus (`ContextMenu.tsx`) with categorized submenus (Insert & Attach, AI Assistant, Branch & Order, Style & Format, View & Display, Export & Generate) and compact horizontal Clipboard / Undo-Redo strips.
- Updated `electron-builder.yml` with GitHub release publisher metadata.

### Fixed
- Aligned in-app license declaration in `LicensesModal` and `openSourceLicenses.ts` with the repository's actual `Apache-2.0` license (`Apache License 2.0`, `Copyright 2026 ZeroVoidNull`), embedded the full verbatim Apache-2.0 text, and synced all 21 direct dependency versions and copyright notices with `package.json` and `node_modules`.

## [1.0.2] - 2026-12-17

### Added
- Custom cross-platform frosted-glass `SelectControl` replacing all 22 native `<select>` dropdowns across Windows, macOS, Linux, and Web.
- One-line macOS installer script (`install.sh`) with automatic Apple Silicon / Intel detection, SHA-256 checksum verification, and Gatekeeper quarantine removal (`xattr`).
- Recent files clearing and single-item removal across Document Library, File menu, and Workspace Sidebar, synchronized across windows.

### Changed
- Streamlined the top-right TitleBar by consolidating secondary tools (Pitch, Zen, Filter, Share, Appearance, Language, Plugins, Shortcuts, Settings) into a single `More (…)` frosted menu.
- Startup now reopens unsaved drafts or the last opened file, or opens the Document Library directly instead of loading a sample roadmap.
- Replaced Electron's native close confirmation dialog with the themed in-app `UnsavedGuardModal`.
- Increased light and dark glass/frosted surface opacities and restrained backdrop saturation for significantly better readability.

### Fixed
- Fixed Windows and Linux keyboard shortcut labels and modifier handling (removed leaked macOS `⌘`/`⇧`/`⌥`/`⌃` glyphs, mapped platform-idiomatic Redo and Delete labels, guarded against Win/Super and European `AltGr` keys, added physical `e.code` fallback for macOS `⌘⌥C`/`⌘⌥V` and non-Latin IME layouts, and prevented Electron menu Undo/Redo from overriding active text inputs).

## [1.0.1] - 2026-12-15

### Added
- Self-hosted multi-user cloud workspaces, team spaces, live SSE sync, 3-way conflict resolution, OIDC/SSO, TOTP 2FA, audit logs, deep links (`mindflowy://`), and user-configurable local storage policies.
- Refreshed MindFlowy brand icons (`resources/icon*.png`, `resources/icon*.svg`, `public/favicon*.svg`, and `BrandLogo`).

### Changed
- Upgraded Electron (`34` → `45`), `electron-vite` (`3` → `6`), `vitest` (`3` → `5`), `lucide-react` (`0.475` → `1.91`), `fast-xml-parser` (`4` → `5`), `nanoid` (`5` → `6`), `@vitejs/plugin-react` (`4` → `5`), `esbuild` (`0.25` → `0.28`), `@types/react` (`19.3.3`), Docker base image (`node:25-alpine`), and GitHub Actions workflows.

### Fixed
- Fixed Windows TitleBar layout collision where right-side controls and window buttons overlapped the centered view switcher ("Kanban" / "AI Assistant") on `1280px` and `1536px` viewports.
- Fixed right InspectorPanel segmented tab truncation (`样.` / `任.` / `画.` / `标.`) by compacting full-width segmented tab padding and sizing.
- Hardened Windows standalone Settings window layout with explicit `@layer base` block defaults, flex-column card/row structures, provider card overflow containment, uniform `h-9` input alignment, and cross-platform custom `.wb-range` slider styling.

## [1.0.0] - 2026-12-12

### Added
- Cross-platform Electron desktop application (macOS, Windows `x64`/`arm64`, Linux `x64`/`arm64`), self-hosted Node.js/Docker server (`linux/amd64`, `linux/arm64`), and static browser-local edition.
- Native FreeMind (`.mm`) document format with lossless workbook hook extension, plus XMind (`.xmind` Zen and XMind 8), MindManager (`.mmap`), OPML, Markdown, and Mermaid import/export support.
- Local document encryption (`.mfenc`, AES-256-GCM + PBKDF2-SHA256), multiple views (canvas, outline, Kanban, Gantt), Pitch mode, Zen mode, custom markers, plugin system, optional AI assistance, themes, dark mode, and four locales (`en`, `zh-CN`, `zh-TW`, `ja`).
- Apache-2.0 licensing, repository documentation, CI checks, automated GitHub Releases with `SHA256SUMS.txt`, and GHCR multi-architecture image publishing.

[Unreleased]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.4...v1.1.0
[1.0.4]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.3...v1.0.4
[1.0.3]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.2...v1.0.3
[1.0.2]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/ZeroVoidNull/MindFlowy/releases/tag/v1.0.0
