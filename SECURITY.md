# Security Policy

## Supported versions

Only the latest release receives security updates.

| Version | Supported |
|---|---|
| latest release | Yes |
| older releases | No |

## Reporting a vulnerability

**Do not report security vulnerabilities through public GitHub issues.**

Report vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/ZeroVoidNull/MindFlowy/security/advisories/new).

Include the following details:

- Affected component (desktop app, self-hosted server, web UI, MCP server, or plugin system) and version
- Steps to reproduce or a proof of concept
- Expected security impact

We aim to acknowledge reports within **7 days** and provide an assessment and remediation timeline. Please allow reasonable time to release a fix before public disclosure.

## Security model and known limitations

Review these points before deploying MindFlowy or reporting vulnerabilities.

### Plugins are fully trusted

External plugins (in the desktop `userData/plugins` directory or the server `DATA_DIR/plugins` directory) execute as JavaScript **inside the application renderer process with the same privileges as the application**.
The `permissions` field in `manifest.json` is **informational only and is not enforced**.
A malicious plugin can read and modify documents and invoke any API exposed to the renderer.

**Only install plugins from trusted sources.** Plugin sandboxing is not currently implemented.

### Self-hosted server authentication and transport

- **Multi-user mode (`MINDFLOWY_AUTH_MODE=multi-user`, default)**: each user has an isolated data space, with optional team shared spaces (Owner / Admin / Editor / Viewer roles), invite codes, TOTP 2FA, OIDC/OAuth2 SSO, and an append-only audit log.
- **Single-token mode (`MINDFLOWY_AUTH_MODE=token`, or when `MINDFLOWY_ACCESS_TOKEN` is set without `MINDFLOWY_AUTH_MODE`)**: uses one shared bearer secret for all `/api/*` requests, without per-user isolation.
- **Account-free mode (`MINDFLOWY_AUTH_MODE=none`)**: accepts all API requests without authentication. Only use this mode on trusted personal LAN/NAS networks; never expose it to the public internet.
- The server serves plain HTTP only. Always deploy it behind a TLS-terminating reverse proxy (see [docs/self-hosting.md](docs/self-hosting.md)) before exposing it beyond localhost.

### AI API keys

- **Client-configured keys** are stored locally on the user's device and sent directly to the configured AI endpoint.
- **Server-managed keys** (`MINDFLOWY_AI_API_KEY`) are never sent to clients; the server proxies requests instead, meaning any authorized user (with AI permission enabled) can use the configured key.

### Encrypted documents (`.mfenc`)

`.mfenc` files use AES-256-GCM with PBKDF2-SHA256 key derivation (120,000 iterations) via the Web Crypto API.
Lost passwords cannot be recovered. The optional password hint is stored **unencrypted**.

### Share links

Share pages on the self-hosted server support optional password protection and expiration. Without a password, anyone with the URL can view the shared page.
