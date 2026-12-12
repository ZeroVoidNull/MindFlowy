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
| `MINDFLOWY_ACCESS_TOKEN` | — | Shared access token. If unset, **the API is open to everyone**. |
| `MINDFLOWY_AI_API_KEY` | — | Enables server-managed AI. Clients use the server as a proxy and never see the key. |
| `MINDFLOWY_AI_PROTOCOL` | `openai` | `openai` (any OpenAI-compatible API) or `anthropic` |
| `MINDFLOWY_AI_BASE_URL` | `https://api.openai.com/v1` / `https://api.anthropic.com` | API base URL |
| `MINDFLOWY_AI_MODEL` | — | Model name |
| `MINDFLOWY_AI_PROVIDER` | `openai` | Provider label shown in the UI |

## Authentication

When `MINDFLOWY_ACCESS_TOKEN` is set:

- Every `/api/*` request (except `/api/health`) must send `Authorization: Bearer <token>`.
- The web UI prompts for the token once and stores it in browser `localStorage`.
- Share pages under `/s/:id` remain publicly accessible; protect them with a per-share password if required.

There are no user accounts; any client presenting the token has full access.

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
  mindmaps/        Your documents (.mm, .xmind, …). Subfolders are supported.
  markers/
    library.json   Custom marker library
  plugins/         External plugins. Served to all clients (see docs/plugin-development.md).
  shares/
    index.json     Share metadata (password hashes, expiry)
    …              Generated share pages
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
