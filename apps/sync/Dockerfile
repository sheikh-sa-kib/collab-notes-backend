# Production image for the Marginalia sync server (hand-written `ws` + Yjs) and the migration
# runner. Build context: the 02-collab-notes folder.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/sync/package.json apps/sync/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
# shortcut: devDependencies kept because the server runs TypeScript through tsx; bundle with esbuild to slim it
RUN npm ci -w apps/sync -w packages/shared --include-workspace-root --no-audit --no-fund && npm cache clean --force
COPY packages/shared packages/shared
COPY apps/sync apps/sync
# Migrations + their runner live in the web app; copied so `migrate` can use this small image
COPY apps/web/migrations apps/web/migrations
COPY apps/web/scripts/migrate.ts apps/web/scripts/migrate.ts
COPY apps/web/lib/db.ts apps/web/lib/db.ts
ENV NODE_ENV=production
USER node
EXPOSE 4100
HEALTHCHECK --interval=15s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4100/healthz >/dev/null || exit 1
WORKDIR /app/apps/sync
CMD ["node", "--import", "tsx", "src/index.ts"]
