# syntax=docker/dockerfile:1
# Node 26: the app relies on the built-in Temporal API.
ARG NODE_IMAGE=node:26-alpine

# ── Base: settings shared by every stage ──────────────────────────────────
FROM ${NODE_IMAGE} AS base
# Supabase's pooler has several addresses; Node tries them in turn and gives each
# only 500 ms by default. From far away (e.g. Asia → Frankfurt) a slow moment
# fails every attempt with ETIMEDOUT, so allow 3 s per address.
ENV NODE_OPTIONS=--network-family-autoselection-attempt-timeout=3000
WORKDIR /app

# ── Dependencies (dev included: the build and drizzle-kit need them) ──────
FROM base AS deps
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
# Retried: one network hiccup shouldn't block the release.
CMD ["sh", "-c", "for attempt in 1 2 3; do npx drizzle-kit migrate && exit 0; echo \"migrate: attempt $attempt failed, retrying in 5s\"; sleep 5; done; exit 1"]

# ── Runtime: the API and the sync worker (one process) ────────────────────
FROM base AS runtime
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8000
CMD ["node", "dist/main.js"]
