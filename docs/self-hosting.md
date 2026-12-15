# Self-hosting Guide

The self-hosted edition runs as a single Node.js process. It serves the web UI and a REST API, and stores all data as files under `DATA_DIR`.

## Quick start (Docker)

Prebuilt multi-architecture images (`linux/amd64`, `linux/arm64`) are published to GHCR on each release:

```bash
docker run -d --name mindflowy \
  -p 3000:3000 \
  -v $(pwd)/data:/data \
  ghcr.io/zerovoidnull/mindflowy:latest
```

Or build from source with Docker Compose:

```bash
git clone https://github.com/ZeroVoidNull/MindFlowy.git
cd MindFlowy
docker compose up -d --build
```

Open <http://localhost:3000>. Data is stored in `./data` on the host.

### Recommended production `docker-compose.yml`

```yaml
services:
  mindflowy:
    image: ghcr.io/zerovoidnull/mindflowy:latest
    container_name: mindflowy
    restart: unless-stopped
    ports:
      - "127.0.0.1:3000:3000"   # only expose to the reverse proxy
    environment:
      - MINDFLOWY_ACCESS_TOKEN=${MINDFLOWY_ACCESS_TOKEN:?set a strong token}
    volumes:
      - ./data:/data
```

Generate a token with `openssl rand -hex 32` and place it in a `.env` file next to the Compose file.

## Running without Docker

```bash
pnpm install --frozen-lockfile
pnpm build:web && pnpm build:server
PORT=3000 DATA_DIR=/var/lib/mindflowy WEB_DIR=./dist-web node dist-server/index.mjs
```

The server bundle is self-contained. At runtime it only needs `dist-server/` and `dist-web/`.

## Configuration

| Variable | Default | Description |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `DATA_DIR` | `./data` | Data directory |
| `WEB_DIR` | `./dist-web` | Built web UI |
| `MINDFLOWY_AUTH_MODE` | `multi-user` (or `token` if `MINDFLOWY_ACCESS_TOKEN` is set) | `multi-user`, `token`, or `none`. Set `none` for account-free personal LAN/NAS deployments. |
| `MINDFLOWY_ALLOW_REGISTRATION` | `false` | Set `true` to allow open self-registration; invite-code registration works even when `false`. |
| `MINDFLOWY_ADMIN_USERNAME` | — | Optional headless bootstrap username for initial admin account. |
| `MINDFLOWY_ADMIN_PASSWORD` | — | Optional headless bootstrap password (≥6 chars) for initial admin account. |
| `MINDFLOWY_OIDC_ENABLED` | `false` | Optional env bootstrap for OIDC/OAuth2 SSO (also live-configurable in **Settings → Account & Cloud**). |
| `MINDFLOWY_OIDC_PROVIDER_NAME` | `SSO` | Display name on the SSO login button (e.g. `Authentik`, `Keycloak`, `GitHub`). |
| `MINDFLOWY_OIDC_ISSUER_URL` | — | OIDC Issuer URL supporting `.well-known/openid-configuration` discovery. |
| `MINDFLOWY_OIDC_CLIENT_ID` | — | OIDC / OAuth2 Client ID. |
| `MINDFLOWY_OIDC_CLIENT_SECRET` | — | OIDC / OAuth2 Client Secret (stored server-side only). |
| `MINDFLOWY_OIDC_AUTO_PROVISION` | `true` | Automatically create MindFlowy accounts on first SSO login. |
| `MINDFLOWY_ACCESS_TOKEN` | — | Legacy shared access token (activates single-token mode when `MINDFLOWY_AUTH_MODE` is unset). |
| `MINDFLOWY_AI_API_KEY` | — | Enables server-managed AI. Clients use the server as a proxy and never see the key. |
| `MINDFLOWY_AI_PROTOCOL` | `openai` | `openai` (any OpenAI-compatible API) or `anthropic` |
| `MINDFLOWY_AI_BASE_URL` | `https://api.openai.com/v1` / `https://api.anthropic.com` | API base URL |
| `MINDFLOWY_AI_MODEL` | — | Model name |
| `MINDFLOWY_AI_PROVIDER` | `openai` | Provider label shown in the UI |

## Authentication & Optional Account-Free Mode

- **Account-free personal use**:
  - **Desktop App**: Account & cloud features live in their own **Settings → Account & Cloud** section behind an independent opt-in toggle (off by default for fresh local-only users), hiding all login, sync, and collaboration UI when disabled.
  - **Self-Hosted Server**: Set `MINDFLOWY_AUTH_MODE=none` for trusted personal/LAN instances that require no accounts or login wall.
- **Multi-user mode** (`MINDFLOWY_AUTH_MODE=multi-user`, default):
  - On first startup with an empty user store, open the Web UI (or connect from the desktop client) to create the initial administrator account. Any legacy files under `DATA_DIR/mindmaps` and `DATA_DIR/markers` are automatically migrated into the first admin's space.
  - Each user receives an isolated space under `DATA_DIR/spaces/<userId>/`, alongside optional **Team Shared Spaces** (`DATA_DIR/spaces/team_<id>/`) with Owner / Space Admin / Editor / Viewer roles.
  - Supports **Invite Codes**, per-user **Storage Quotas** & fine-grained permissions (`canUseAI`, `canShare`, `canCreateSpaces`), **Device Session Management**, **RFC 6238 TOTP 2FA** (with single-use recovery codes and admin emergency reset), **OIDC / OAuth2 PKCE SSO** (for both Web and Desktop via `mindflowy://sso`), and an **Admin Audit Log** (`DATA_DIR/auth/audit.jsonl`) inside **Settings → Account & Cloud**.
  - Legacy single-token mode (`MINDFLOWY_ACCESS_TOKEN`) remains fully supported for backward compatibility.
  - Share pages under `/s/:id` remain publicly accessible (with optional per-share password); managing share links is scoped to each user's own shares.

## Reverse proxy and HTTPS

The server serves plain HTTP only. Always terminate TLS at a reverse proxy when exposing the service beyond localhost.

**Caddy**:

```caddyfile
mindmap.example.com {
  reverse_proxy 127.0.0.1:3000
}
```

**Nginx**:

```nginx
server {
  listen 443 ssl http2;
  server_name mindmap.example.com;

  ssl_certificate     /etc/letsencrypt/live/mindmap.example.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/mindmap.example.com/privkey.pem;

  client_max_body_size 64m;   # large maps with embedded images

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;          # stream AI responses
  }
}
```

## Data directory layout

```
DATA_DIR/
  auth/
    users.json       User accounts, scrypt hashes, permissions, quotas, 2FA & OIDC links
    sessions.json    Hashed Bearer session tokens & device activity
    invites.json     Admin-issued invite codes
    spaces.json      Team shared spaces & collaborator RBAC
    oidc.json        OIDC / OAuth2 SSO configuration
    audit.jsonl      Append-only security & admin audit log
  spaces/
    <userId>/
      mindmaps/      User's isolated documents (.mm, .xmind, …) & subfolders
      markers/
        library.json User's custom marker library
      themes/
        themes.json  User's custom themes
      templates/     User's custom templates (.mm)
      history/       User's cloud version snapshots
  plugins/           Server-wide external plugins
  shares/
    index.json       Share metadata (owner, password hashes, expiry)
    …                Generated share pages
```

## Backups

All persistent state is stored as files under `DATA_DIR` and can be backed up with standard file-level tools:

```bash
tar czf mindflowy-backup-$(date +%F).tgz -C /path/to data
```

## Health check

`GET /api/health` returns JSON with `ok: true` and `mode: "self-hosted"`. Use it for container or load balancer health checks.

## Upgrading

When using the GHCR image:

```bash
docker compose pull
docker compose up -d
```

When building from source:

```bash
git pull
docker compose up -d --build
```

Data in `DATA_DIR` is preserved across upgrades. Check [CHANGELOG.md](../CHANGELOG.md) for breaking changes.
