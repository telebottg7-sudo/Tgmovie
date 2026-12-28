# Tgmovie

A Telegram Mini App and bot for browsing a catalog of media that you own or are authorized to distribute. The Mini App displays organized availability by quality, language, season, and episode; users can also send selected catalog links into their Telegram chat.

## Architecture

- **Cloudflare Worker**: API, Telegram webhook, Telegram Web App authentication, and static asset hosting.
- **Cloudflare D1**: catalog, seasons, episodes, link records, and minimal user preferences.
- **Telegram Bot API**: launch keyboard, search, and link delivery.
- **Vite + React + TypeScript**: responsive Telegram Mini App frontend.

This project is designed for Cloudflare's free plan. It does not provision paid services or enable paid fallbacks. Free-plan quotas still apply; check current Cloudflare limits before deployment.

## Local development

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

The frontend dev server runs separately from the Worker. For Worker development:

```bash
npx wrangler dev
```

Create a local D1 database and apply migrations:

```bash
npx wrangler d1 create tgmovie-db
npx wrangler d1 migrations apply tgmovie-db --local
```

Update the D1 database ID in `wrangler.toml` after creating it.

## Cloudflare deployment

1. Create a **Workers Free** account; do not enable Workers Paid or paid add-ons.
2. Create a D1 database named `tgmovie-db` and copy its database ID into `wrangler.toml`.
3. Apply migrations: `npx wrangler d1 migrations apply tgmovie-db --remote`.
4. Set Worker secrets:
   - `BOT_TOKEN`: Telegram bot token from BotFather.
   - `TELEGRAM_WEBHOOK_SECRET`: random secret used to authenticate Telegram webhook requests.
   - `ADMIN_TOKEN`: long random token for protected catalog-management endpoints.
   - `APP_URL`: deployed HTTPS URL of this Worker.
5. Build and deploy: `npm run build && npx wrangler deploy`.
6. Register the webhook using Telegram's `setWebhook` API, with the Worker URL plus `/telegram/webhook`, and pass the same webhook secret as `secret_token`.
7. Configure the bot's Main Mini App URL in BotFather to the deployed Worker URL.

Never commit bot tokens or admin secrets. Use `wrangler secret put` for secrets.

## Free-tier guardrails

- No R2, paid database, paid queue, paid analytics, or paid Workers features are required.
- No paid fallback is configured.
- Keep catalog images on trusted public image URLs or omit them; this app does not proxy arbitrary image URLs.
- Cloudflare free quotas and Telegram Bot API limits apply. The app should return clear errors rather than silently moving to a paid service.

## Content and link policy

Only add media and links that you own, are licensed to distribute, are public domain, or are otherwise authorized for sharing. Tgmovie is a catalog and delivery interface; it does not scrape third-party streaming sites, bypass access controls, or resolve protected download pages.

## Project status

Initial scaffold. Configure Telegram and Cloudflare secrets before expecting bot delivery to work.
