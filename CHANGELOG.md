# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.2...HEAD
[1.0.2]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.1...v1.0.2
[1.0.1]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/ZeroVoidNull/MindFlowy/releases/tag/v1.0.0
