# Contributing to MindFlowy

This guide describes the development workflow and contribution requirements for MindFlowy.

> [!NOTE]
> This project was developed with AI coding assistants under human direction.
> AI-assisted contributions are accepted, provided that contributors review, test, and take responsibility for all submitted code.

## Ways to contribute

- Report defects and submit feature proposals through [GitHub Issues](https://github.com/ZeroVoidNull/MindFlowy/issues).
- Improve documentation and translations.
- Fix bugs or implement features.
- Develop plugins.
- Review open pull requests.

## Development setup

Requirements: **Node.js ≥ 22** (see `.nvmrc`) and **pnpm**.

```bash
git clone https://github.com/ZeroVoidNull/MindFlowy.git
cd MindFlowy
pnpm install

pnpm dev        # Electron application
pnpm dev:web    # Web UI only (browser-local storage)
```

To run the self-hosted server locally:

```bash
pnpm build:web && pnpm build:server
DATA_DIR=./data pnpm start:server   # http://localhost:3000
```

## Before opening a pull request

Run the same checks as CI:

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm build:web && pnpm build:server
```

Checklist:

- [ ] New behavior is covered by tests in `tests/` (Vitest).
- [ ] **UI strings are translated.** Every key added to `src/core/i18n/locales/zh-CN.ts` must also be added to `en.ts`, `zh-TW.ts`, and `ja.ts` with matching `{placeholders}` (enforced by `tests/i18n.test.ts`). If a translation cannot be provided, use the English text as a placeholder and note it in the pull request.
- [ ] Platform-specific code is abstracted behind the `PlatformAdapter` interface (`src/platform/`). Features should work or degrade gracefully across Electron, self-hosted, and browser-local modes.
- [ ] File-format changes preserve `.mm` and `.xmind` round-trips, with tests added in `tests/io.test.ts` where applicable.
- [ ] No secrets, personal data, or large binaries are committed.

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(outline): support drag-and-drop reordering
fix(io): preserve xmind marker ids on export
docs: add reverse proxy example
```

Common types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`.

## Pull request process

1. Fork the repository and create a branch from `main` (e.g. `feat/xxx`, `fix/xxx`).
2. Keep pull requests focused; open separate pull requests for unrelated changes.
3. Complete the pull request template, link related issues, and attach screenshots for UI changes.
4. Ensure CI passes. A maintainer will review the pull request and merge it once approved.

## Code style

- TypeScript `strict` mode, React function components, and Zustand for state management.
- Follow the formatting of surrounding code; `.editorconfig` defines indentation (2 spaces) and line endings (`LF`).
- Keep `src/core/` free of React and platform-specific APIs so it remains testable in Node.js.

## License

By contributing, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE).
