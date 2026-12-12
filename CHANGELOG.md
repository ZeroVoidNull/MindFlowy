# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Open-source repository files: Apache-2.0 `LICENSE` and `NOTICE`, English and Simplified Chinese READMEs, contributing guide, code of conduct, security policy, and GitHub issue/PR templates.
- CI workflow for type checking, unit tests, and web/server builds on pushes to `main` and pull requests.
- Automated GitHub Release publishing (with `SHA256SUMS.txt`), GHCR multi-architecture Docker image publishing (`linux/amd64`, `linux/arm64`), and Windows `arm64` builds.
- Dependabot configuration for npm, GitHub Actions, and Docker.
- Documentation for self-hosting, plugin development, architecture, and file formats.
- Example external plugin under `examples/plugins/hello-world`.

### Changed
- Changed project license from MIT to Apache-2.0.

## [1.0.0]

- Initial version.

[Unreleased]: https://github.com/ZeroVoidNull/MindFlowy/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/ZeroVoidNull/MindFlowy/releases/tag/v1.0.0
