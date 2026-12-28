# Deploying to a server

Target: one Linux server (Ubuntu 22.04/24.04) with Docker. `docker-compose.prod.yml` runs four
containers:

```
Internet ──443──▶ caddy (HTTPS) ──▶ app (API + sync worker) ──▶ Supabase Postgres
                                        └──▶ redis (cache, not public)
migrate: runs pending migrations before the app starts, then exits
```

## What you need first

- **A server:** 1 vCPU and 2 GB RAM is enough. With 1 GB, add swap (step 2), because building the
  image needs about 1 GB.
- **A domain name for the API**, e.g. `mobile-api.bluetogold.com`, with a DNS **A record** pointing at the
  server's IP address. Caddy needs it to get the HTTPS certificate.
- **Your decision on the WordPress source.** The server can't see the local copy (`bluegold.local`), so
  it must sync from the live site, `https://portal.bluetogold.com/wp-json`. That is about 160 paced
  requests every 10 minutes.

## 1. Open the firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80,443/tcp
sudo ufw allow 443/udp
sudo ufw enable
```

Don't open 6379 (Redis) or 8000 (the app): only Caddy is public.

## 2. Install Docker (and swap on a 1 GB server)

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER      # then log out and back in

# Only with 1 GB RAM:
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile
sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

## 3. Put the code on the server

With git (recommended; the repo needs a remote such as a private GitHub repository):

```bash
git clone <repo-url> ~/b2g-mobile-be
cd ~/b2g-mobile-be
```

Without git, copy the project folder from your PC, without `node_modules`, `dist` and `.env`:

```bash
# on your PC
scp -r Dockerfile .dockerignore docker-compose.prod.yml Caddyfile package.json package-lock.json \
  tsconfig.json tsconfig.build.json nest-cli.json drizzle.config.ts drizzle src \
  user@server:~/b2g-mobile-be/
```

## 4. Create `.env` on the server

Create `~/b2g-mobile-be/.env` (`nano .env`). Write it on the server, never commit it, and make it
readable only by you (`chmod 600 .env`).

```bash
API_DOMAIN=mobile-api.bluetogold.com

# Supabase
DATABASE_URL=postgresql://...:6543/postgres          # transaction pooler
MIGRATION_DATABASE_URL=postgresql://...:5432/postgres # session pooler

# WordPress: the live site (the server can't reach bluegold.local)
WP_BASE_URL=https://portal.bluetogold.com/wp-json
WP_TIMEOUT_MS=15000
PUBLIC_SITE_URL=https://bluetogold.com

# Browser origins of the app's web build; leave empty if there's none
CORS_ORIGINS=

# Optional
# DOCS_ENABLED=true          # Swagger at https://API_DOMAIN/docs (off by default in production)
# OBSERVE_APP_KEY=...        # a production key from the NestJS Observe dashboard
# OBSERVE_APP_SECRET=...
```

`NODE_ENV`, `REDIS_URL` and `PORT` are set by the compose file. The sync settings (`SYNC_*`) and
cache settings (`CACHE_*`) have production defaults; see `.env.example`.

## 5. Start

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

The first start takes a few minutes: it builds the image, runs migrations, gets the HTTPS
certificate, and the first sync fills the database from the live site (about 2–8 minutes).

## 6. Check

```bash
docker compose -f docker-compose.prod.yml ps              # app, redis, caddy: running; migrate: exited (0)
docker compose -f docker-compose.prod.yml logs -f app     # "Redis connected", then "Sync (boot) finished: success"
curl https://mobile-api.bluetogold.com/v1/trainings?perPage=1    # from your PC
```

Open `https://mobile-api.bluetogold.com/privacy` on a phone too: it is the app's privacy policy, which the App Store links to.
Before it goes public, set `PRIVACY_LAST_UPDATED` in `src/legal/privacy-policy.html.ts`; until then the page says "Draft".

Then give the app developers the base URL `https://mobile-api.bluetogold.com` (and update the table in
`docs/mobile-api-guide.md`).

## Updating

```bash
cd ~/b2g-mobile-be
git pull                                              # or copy the changed files again
docker compose -f docker-compose.prod.yml up -d --build
```

Pending migrations run before the new version starts. If a migration fails, the command stops with an
error and the new version isn't started: read `docker compose -f docker-compose.prod.yml logs migrate`.

## Day to day

| Task | Command (add `-f docker-compose.prod.yml` after `docker compose`) |
|---|---|
| Logs | `docker compose logs -f app` (or `caddy`) |
| Restart the app | `docker compose restart app` |
| Stop everything | `docker compose down` (keeps the HTTPS certificates) |
| One sync now | `docker compose exec app node dist/sync/sync-once.js` |
| Clean up old images | `docker image prune -f` |

Containers restart on their own after a crash or a server reboot (`restart: unless-stopped`).

## Troubleshooting

- **Caddy can't get a certificate:** the DNS record doesn't point at this server yet, or ports 80/443
  are closed (firewall, or the hosting provider's security group).
- **`migrate` exits with ETIMEDOUT:** the server can't reach Supabase on port 5432. Check the provider's
  outbound firewall, then run `docker compose -f docker-compose.prod.yml up -d` again.
- **The sync fails with timeouts:** check `WP_BASE_URL`, and that the live site doesn't block the
  server's IP address.
- **Out of memory during the build:** add swap (step 2), or build on a bigger machine and push the
  image to a registry.
