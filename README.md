# Tgmovie

Telegram Mini App and bot for browsing a catalog of media you own or are authorized to distribute. Browse movies and series, explore seasons and episodes, select quality/language variants, and send selected links to the Telegram chat.

## Stack
- React + TypeScript + Vite
- Cloudflare Workers + static assets
- Cloudflare D1
- Telegram Bot API webhook and signed Mini App authentication

## Local development
Requirements: Node.js 20+ and npm.
```bash
npm install
npm run dev
```
Run the Worker locally with Wrangler and configure local secrets in an untracked `.dev.vars` file.

## Cloudflare free-tier deployment
1. Create a Cloudflare D1 database named `tgmovie-db`.
2. Put its database ID in `wrangler.toml`.
3. Apply the existing schema: `npx wrangler d1 migrations apply tgmovie-db --remote`.
4. Set `BOT_TOKEN` and `TELEGRAM_WEBHOOK_SECRET` using `npx wrangler secret put`.
5. Set `ADMIN_IDS` to comma-separated Telegram numeric user IDs in Worker variables. These IDs are authorized to manage the catalog.
6. Set `APP_URL` to the deployed HTTPS Worker URL.
7. Run `npm run build && npx wrangler deploy`.
8. Register `https://YOUR_WORKER_HOST/telegram/webhook` with Telegram `setWebhook`, passing the same webhook secret as `secret_token`.
9. Configure the bot's Mini App URL in BotFather.

This project does not require R2, paid Workers, paid databases, or paid add-ons. Stay on Cloudflare's free plan; monitor quotas and do not enable paid fallbacks. Free-plan quotas and terms can change.

## Catalog API
- `GET /api/titles?q=&type=&category=&page=` — search/filter/paginate titles.
- `GET /api/titles/:id` — title details, seasons, and episodes.
- `GET /api/episodes/:id/links` — episode quality/language variants.
- `POST /api/send-links` — send up to 10 selected link records to the signed-in user's Telegram chat.

## Admin API
All admin routes require valid Telegram Mini App `initData` and a matching ID in `ADMIN_IDS`. Send `x-telegram-init-data` with each request.
- `POST /api/admin/title` — create a movie or series.
- `POST /api/admin/season` — add a season using `title_id` and `season_number`.
- `POST /api/admin/episode` — add an episode using `season_id` and `episode_number`.
- `POST /api/admin/link` — add a link using exactly one of `title_id` or `episode_id`, plus quality, language, format, source label, and HTTPS URL.

## 7xmovies JSON catalog connector

The Telegram admin Mini App includes **Admin: Sync 7xmovies catalog**. Open Tgmovie from the authorized Telegram admin account and run the sync to import the public JSON index/chunk feed into D1. The connector imports the Hollywood and Bollywood indexes, then processes each referenced chunk, preserving title metadata, posters, quality, audio language, server labels, and available season/episode information. The 18+ XPrimeHub feed is intentionally excluded.

The sync is chunk-based so it does not try to download the entire database in one Worker request. The first sync imports all indexed chunks. Later syncs import newly published chunks and refresh the newest chunk in each category, avoiding repeated writes across the full catalog. Re-running a chunk updates its title metadata and replaces that title's imported link rows rather than creating duplicate source records. Source identity is stored separately from Tgmovie's own slug and numeric database IDs.

The source connector reads the published JSON files from the 7xmovies database repository; it does not run the source repository's scraper or resolve protected download pages. Only connect and redistribute records/URLs for which you have the necessary rights and authorization.

## Telegram commands
- `/start` — replies with an Open catalog button.
- `/search` — directs users to the Mini App search.

## Security and content policy
Never commit bot tokens or webhook secrets. Telegram Mini App identity is verified server-side using Telegram's HMAC signature and auth timestamp. Only add media and links you own, are licensed to distribute, public domain, or otherwise authorized to share. Tgmovie does not scrape third-party streaming sites, bypass access controls, or resolve protected download pages.