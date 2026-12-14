# Multi-stage production Dockerfile for Nexora AI · JARVIS AI Team Studio
FROM node:22-slim AS builder

WORKDIR /app

# Native build toolchain required for better-sqlite3 on Linux
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --legacy-peer-deps

COPY tsconfig.json vite.config.ts index.html metadata.json ./
COPY .env.example README.md ./
COPY docs ./docs
COPY src ./src
COPY server ./server
COPY server.ts ./

RUN npm run build && npm run build:server && npm prune --omit=dev

FROM node:22-slim AS runner

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV DB_PATH=/app/data/jarvis_studio.db

COPY --from=builder /app/package.json ./
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/dist-server ./dist-server
COPY --from=builder /app/docs ./docs
COPY --from=builder /app/.env.example ./
COPY --from=builder /app/README.md ./

RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 8080

CMD ["node", "dist-server/server.mjs"]
