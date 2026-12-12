# Security Policy

## Supported versions

Only the latest release is supported with security updates.

| Version | Supported |
|---|---|
| latest release | Yes |
| older releases | No |

## Reporting a vulnerability

**Do not report security vulnerabilities through public GitHub issues.**

Report vulnerabilities privately using [GitHub Private Vulnerability Reporting](https://github.com/ZeroVoidNull/MindFlowy/security/advisories/new).

Include the following details:

- Affected component (desktop app, self-hosted server, web UI, or plugin system) and version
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

### Self-hosted server authentication is opt-in

- If `MINDFLOWY_ACCESS_TOKEN` is **not** set, the server accepts all API requests without authentication.
- The token is a single shared secret; user accounts and per-document permissions are not supported.
- The server serves plain HTTP only. Deploy it behind a TLS-terminating reverse proxy (see [docs/self-hosting.md](docs/self-hosting.md)) before exposing it beyond localhost.

### AI API keys

- **Client-configured keys** are stored locally in `localStorage` on the user's device and sent directly to the configured AI endpoint.
- **Server-managed keys** (`MINDFLOWY_AI_API_KEY`) are never sent to clients; the server proxies requests instead, meaning any client authorized to access the server can use the configured key.

### Encrypted documents (`.mfenc`)

`.mfenc` files use AES-256-GCM with PBKDF2-SHA256 key derivation (120,000 iterations) via the Web Crypto API.
Lost passwords cannot be recovered. The optional password hint is stored **unencrypted**.

### Share links

Share pages on the self-hosted server support optional password protection and expiration. Without a password, anyone with the URL can view the shared page.
