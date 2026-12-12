FROM node:22-alpine AS builder
WORKDIR /app

ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN corepack enable && corepack prepare pnpm@10 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build:web && pnpm build:server

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DATA_DIR=/data
ENV WEB_DIR=/app/dist-web

COPY --from=builder /app/dist-web ./dist-web
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/package.json ./package.json

RUN mkdir -p /data/mindmaps /data/markers /data/plugins

EXPOSE 3000
VOLUME ["/data"]

CMD ["node", "dist-server/index.mjs"]
