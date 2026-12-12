# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.0] - 2026-12-12

### Added
- Cross-platform Electron desktop application (macOS, Windows `x64`/`arm64`, Linux `x64`/`arm64`), self-hosted Node.js/Docker server (`linux/amd64`, `linux/arm64`), and static browser-local edition.
- Native FreeMind (`.mm`) document format with lossless workbook hook extension, plus XMind (`.xmind` Zen and XMind 8), MindManager (`.mmap`), OPML, Markdown, and Mermaid import/export support.
- Local document encryption (`.mfenc`, AES-256-GCM + PBKDF2-SHA256), multiple views (canvas, outline, Kanban, Gantt), Pitch mode, Zen mode, custom markers, plugin system, optional AI assistance, themes, dark mode, and four locales (`en`, `zh-CN`, `zh-TW`, `ja`).
- Apache-2.0 licensing, repository documentation, CI checks, automated GitHub Releases with `SHA256SUMS.txt`, and GHCR multi-architecture image publishing.

[Unreleased]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ZeroVoidNull/MindFlowy/releases/tag/v1.0.0
