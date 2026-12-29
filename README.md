# Tgmovie

A Telegram Mini App and bot-powered movie/series catalogue built for Cloudflare Workers.

## Features

- Pirate69-inspired responsive catalogue interface.
- Hollywood and Bollywood catalogues.
- Search, pagination, random discovery, watchlist and recent history.
- Movie and series detail pages with grouped source links, provider-aware link cards and season/episode metadata.
- Standalone Nexdrive solver with episode/mirror results and direct-download links when supplied by the resolver.
- API reference and live search tester.
- Telegram bot entry point and Mini App launch.
- Admin-only `/sync` command to import catalogue metadata from the configured GitHub database into Cloudflare D1.
- Cloudflare Worker API and static frontend served from one deployment.

## Architecture

- **Frontend:** React, TypeScript, Vite and Tailwind CSS.
- **Backend:** Cloudflare Workers.
- **Database:** Cloudflare D1.
- **Catalogue source:** `7xmovies/database` JSON indexes and chunk files.
- **Bot:** Telegram Bot API webhook.

The Mini App reads catalogue records through the Worker API. It does not call the GitHub repository directly from the browser. The bot's admin-only `/sync` command imports the source indexes and chunks into D1.

## API

- `GET /api/` or `GET /api/docs` — API reference.
- `GET /api/health` and `GET /api/github/info` — service and catalogue status.
- `GET /api/search?q=batman&source=hollywood&page=1` — supports all, Hollywood, Bollywood, random discovery and imported genre filters.
- `GET /api/details?url=tgmovie%3A%2F%2Fhollywood%2F<source-id>` — metadata, genres, screenshots and download links.
- `GET /api/nexdrive/solve?url=<https-url>&deep=true` and `POST /api/nexdrive/solve` — Nexdrive resolver.
- `GET /api/resolve-link?url=<https-url>` — Pirate69-compatible resolver response.
- `GET /api/json/search` and `GET /api/json/movie/<id>` — compatibility routes for imported Hollywood/Bollywood records.
- Structured catalogue API: `/api/unified`, `/api/v1/unified`, `/api/v1/search`, `/api/v1/media`.

## Cloudflare configuration

Configure these Worker bindings:

- `DB`: D1 database binding.
- `BOT_TOKEN`: Telegram bot token secret.
- `TELEGRAM_WEBHOOK_SECRET`: Telegram webhook secret.
- `ADMIN_IDS`: comma-separated Telegram admin user IDs.
- `APP_URL`: public Mini App URL.

Apply D1 migrations before using the catalogue. Configure the Telegram webhook with `/telegram/setup`, then open the bot and use `/start`.

Use `/sync` from an authorized Telegram admin account to import the catalogue. The initial import can take time because it processes the source repository's JSON chunks.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm run build
```

Pull-request CI also runs Wrangler's dry-run bundler to validate the Cloudflare Worker package.

## Responsible use

Only publish or distribute media and download links that you have the rights and permission to share. Tgmovie stores and presents source-provided link records; it does not bypass third-party access controls or protected link pages.
