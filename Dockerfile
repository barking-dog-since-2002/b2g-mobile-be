# syntax=docker/dockerfile:1
# Node 26: the app relies on the built-in Temporal API.
ARG NODE_IMAGE=node:26-alpine

# ── Dependencies (dev included: the build and drizzle-kit need them) ──────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# ── Build ─────────────────────────────────────────────────────────────────
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npm run build

# ── Migrations: a one-shot release step, never at app boot ────────────────
FROM deps AS migrate
COPY drizzle.config.ts ./
COPY drizzle ./drizzle
COPY src/database ./src/database
USER node
CMD ["npx", "drizzle-kit", "migrate"]

# ── Runtime: the API and the sync worker (one process) ────────────────────
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8000
CMD ["node", "dist/main.js"]
