# Tgmovie

A Telegram Mini App and bot for browsing a catalog of movies and series you own or are authorized to distribute. Built for Cloudflare's free tier.

## Stack
- React + TypeScript + Vite
- Cloudflare Workers + static assets
- Cloudflare D1
- Telegram Bot API webhook and signed Mini App authentication

## Features
- Search and browse movies and series
- Filter by content type and catalog source
- Movie and series detail pages, including seasons and episodes
- Quality/language link selection and sending links to Telegram
- Device-local watchlist, recently opened history, and light/dark theme
- Manual catalog sync through the Telegram admin `/sync` command
- Public unified JSON API for authorized catalog records

## Local development
Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
npm run typecheck
npm run build
```

Run the Worker locally with Wrangler and configure local secrets in an untracked `.dev.vars` file. See `.dev.vars.example`.

## Cloudflare free-tier deployment
1. Create a Cloudflare D1 database named `tgmovie-db`.
2. Put its database ID in `wrangler.toml`.
3. Apply migrations: `npx wrangler d1 migrations apply tgmovie-db --remote`.
4. Set `BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` as Worker secrets.
5. Set `ADMIN_IDS` as a comma-separated list of Telegram numeric user IDs.
6. Set `APP_URL` to the deployed HTTPS Worker URL.
7. Run `npm run build && npx wrangler deploy`.
8. Register `https://YOUR_WORKER_HOST/telegram/webhook` with Telegram `setWebhook`, passing the same webhook secret as `secret_token`.
9. Configure the Mini App URL in BotFather.

No R2, paid Workers, paid databases, or paid add-ons are required. Stay on Cloudflare's free plan and monitor quotas and terms.

## Catalog API

### Existing Mini App endpoints
- `GET /api/titles?q=&type=&category=&page=` — search, filter and paginate titles.
- `GET /api/titles/:id` — title details, seasons and episodes.
- `GET /api/episodes/:id/links` — episode link variants.
- `POST /api/send-links` — send up to 10 selected link records to the signed-in Telegram chat.

### Unified public API
All endpoints return JSON and support cross-origin GET requests.

- `GET /api/unified?q=&source=&type=&page=&limit=`
- `GET /api/v1/unified?q=&source=&type=&page=&limit=`
- `GET /api/v1/media?q=&source=&type=&page=&limit=`
- `GET /api/v1/search?q=&source=&type=&page=&limit=`
- `GET /api/v1?id=TITLE_ID`

Parameters:
- `q` or `query`: title search (max 100 characters).
- `source`: `all`, `hollywood`, or `bollywood`.
- `type`: `movie` or `series`.
- `page`: page number, starting at 1.
- `limit`: results per page, capped at 50.
- `id`: numeric Tgmovie title ID to retrieve full details and authorized link records.

Search responses include `results`, `total`, `totalPages`, `hasMore`, `page`, `limit`, and catalog category counts. Detail responses include title metadata, links, seasons, and episodes. The API returns stored catalog records; it does not scrape third-party sites or resolve protected pages.

## Telegram commands
- `/start` — opens the catalog Mini App.
- `/search` — directs users to catalog search.
- `/sync` — admin-only manual catalog import; reports progress and totals in Telegram.

## 7xmovies JSON catalog connector
The connector imports the public Hollywood and Bollywood index/chunk feeds into D1. It intentionally excludes the 18+ XPrimeHub feed. Sync is manual through the Telegram admin command, not automatic and not controlled by the Mini App. The importer preserves source identity, metadata, posters, quality, language, server labels, and available season/episode information.

Only import or redistribute media and URLs for which you have the necessary rights and authorization. Tgmovie does not scrape third-party streaming sites, bypass access controls, or resolve protected download pages.

## Security
- Never commit bot tokens or webhook secrets.
- Telegram Mini App identity is verified server-side using Telegram's HMAC signature and auth timestamp.
- Admin routes require a valid Telegram session and an ID in `ADMIN_IDS`.
- Public API responses contain only catalog records already stored in D1.
