# Standalone image: Node server + built app. Postgres runs as a separate service (deploy/docker/docker-compose.yml).
# Mirrors (e.g. servers in Iran): --build-arg NODE_IMAGE=<mirror>/library/node:22-bookworm-slim --build-arg NPM_REGISTRY=<url>
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS build
ARG NPM_REGISTRY=
WORKDIR /app
COPY package.json package-lock.json ./
RUN if [ -n "$NPM_REGISTRY" ]; then npm config set registry "$NPM_REGISTRY"; fi \
 && npm ci --no-audit --no-fund --ignore-scripts
COPY . .
RUN npm run build:node && npm prune --omit=dev

FROM ${NODE_IMAGE}
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
RUN useradd --system --home /app vetpharm
COPY --from=build --chown=vetpharm /app/node_modules ./node_modules
COPY --from=build --chown=vetpharm /app/dist ./dist
COPY --chown=vetpharm package.json ./
COPY --chown=vetpharm server ./server
COPY --chown=vetpharm db ./db
COPY --chown=vetpharm scripts ./scripts
USER vetpharm
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3000/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# Apply migrations, then serve.
CMD ["sh", "-c", "node scripts/migrate.mjs && node server/index.mjs"]
