# MindFlowy Development & Git Workflow Rules

All contributors and AI coding agents working in this repository MUST follow these rules:

## 1. Branch-First Workflow (Mandatory)
- **Never commit or develop directly on `main`.**
- Before making any code, configuration, test, or documentation changes, always create a dedicated branch from the latest `main` using a clear prefix:
  - `feat/<short-topic>` for new features
  - `fix/<short-topic>` for bug fixes
  - `ci/<short-topic>` for CI/CD and tooling changes
  - `chore/<short-topic>` or `docs/<short-topic>` for maintenance or docs
- Merge back into `main` only via Pull Request (or after full test verification if explicitly requested by the maintainer).

## 2. Test-Before-Merge Gate (Mandatory)
- **Every merge into `main` must pass the full verification suite first**:
  ```bash
  pnpm typecheck
  pnpm test
  pnpm build
  pnpm build:web && pnpm build:server
  ```
- GitHub Actions (`.github/workflows/ci.yml`) runs cross-OS typecheck & Vitest tests (`ubuntu-latest`, `macos-latest`, `windows-latest`) plus Electron/Web/Server builds, aggregated under the **`CI Gate`** required status check. Do not merge into `main` unless `CI Gate` is green.

## 3. Testing & Quality Expectations
- Add or update focused Vitest regression tests under `tests/` whenever introducing new behavior, fixing bugs, or changing shortcuts, layout, IO codecs, or inspector panels.
- Keep all four i18n locales (`zh-CN`, `en`, `zh-TW`, `ja`) in sync with matching placeholders (`tests/i18n.test.ts` enforces parity).
- Keep `src/core/` free of React and Electron/DOM-only dependencies so core logic remains testable in Node.js across all platforms.
