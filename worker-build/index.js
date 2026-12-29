var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker/catalog-sync.ts
var BASE = "https://raw.githubusercontent.com/7xmovies/database/main";
var indexUrl = /* @__PURE__ */ __name((category) => `${BASE}/${category}-index.json`, "indexUrl");
var chunkUrl = /* @__PURE__ */ __name((category, chunk) => `${BASE}/${category}/chunk-${chunk}.json`, "chunkUrl");
async function getImportPlan(db) {
  const categories = { hollywood: [], bollywood: [] };
  const importedRows = await db.prepare("SELECT category,chunk FROM catalog_sync_state").all();
  const imported = new Set((importedRows.results || []).map((row) => `${row.category}:${row.chunk}`));
  for (const category of ["hollywood", "bollywood"]) {
    const response2 = await fetch(indexUrl(category), { headers: { "accept": "application/json" } });
    if (!response2.ok) throw new Error(`Unable to load ${category} index (${response2.status})`);
    const index = await response2.json();
    const chunks = [...new Set(index.map((item) => Number(item.chunk)).filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    const newest = chunks[chunks.length - 1];
    categories[category] = chunks.filter((n) => !imported.has(`${category}:${n}`) || n === newest);
  }
  return categories;
}
__name(getImportPlan, "getImportPlan");
function episodeNumber(value) {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== "string" || /batch|zip/i.test(value)) return null;
  const match = value.match(/(?:episode|ep|e)[\s._-]*0*(\d+)/i) || value.match(/^\s*(\d+)\s*$/);
  return match ? Number(match[1]) : null;
}
__name(episodeNumber, "episodeNumber");
async function importChunk(db, category, chunk) {
  const response2 = await fetch(chunkUrl(category, chunk), { headers: { "accept": "application/json" } });
  if (!response2.ok) throw new Error(`Unable to load ${category} chunk ${chunk} (${response2.status})`);
  const payload = await response2.json();
  const records = Array.isArray(payload) ? payload : Object.values(payload);
  const statements = [];
  let imported = 0, linksImported = 0;
  for (const raw of records) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw;
    const sourceId = String(record.id || "").trim();
    const title = String(record.cleanTitle || record.fullTitle || record.title || "").trim();
    if (!sourceId || !title) continue;
    const isSeries = Boolean(record.isSeries || record.mediaType === "tv" || record.mediaType === "series");
    const year = Number.parseInt(String(record.year || ""), 10);
    const poster = typeof record.poster === "string" && record.poster.startsWith("https://") ? record.poster : null;
    const synopsis = String(record.overview || record.synopsis || record.description || "").slice(0, 5e3);
    const categoryName = category === "hollywood" ? "Hollywood" : "Bollywood";
    const links = Array.isArray(record.downloadLinks) ? record.downloadLinks : [];
    const genres = Array.isArray(record.categories) ? record.categories : Array.isArray(record.genres) ? record.genres : [];
    const screenshots = Array.isArray(record.screenshots) ? record.screenshots.filter((x) => typeof x === "string" && x.startsWith("https://")).slice(0, 20) : [];
    statements.push(db.prepare(`INSERT INTO titles
      (slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,source_id,source_category,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(source_category,source_id) DO UPDATE SET
      title=excluded.title, original_title=excluded.original_title, synopsis=excluded.synopsis,
      poster_url=excluded.poster_url, release_year=excluded.release_year, content_type=excluded.content_type,
      category=excluded.category, language=excluded.language, tmdb_id=excluded.tmdb_id, rating=excluded.rating,
      genres_json=excluded.genres_json, screenshots_json=excluded.screenshots_json, imdb_id=excluded.imdb_id, quality=excluded.quality`).bind(
      `${category}-${sourceId}`,
      title,
      title,
      synopsis,
      poster,
      Number.isFinite(year) ? year : null,
      isSeries ? "series" : "movie",
      categoryName,
      String(links.find((x) => x?.audio)?.audio || "Unknown"),
      sourceId,
      category,
      Number(record.tmdbId) || null,
      Number(record.rating) || null,
      JSON.stringify(genres.filter((x) => typeof x === "string").slice(0, 40)),
      JSON.stringify(screenshots),
      typeof record.imdbId === "string" ? record.imdbId : null,
      typeof record.quality === "string" ? record.quality : null
    ));
    statements.push(db.prepare("DELETE FROM media_links WHERE title_id=(SELECT id FROM titles WHERE source_category=? AND source_id=?)").bind(category, sourceId));
    statements.push(db.prepare("DELETE FROM seasons WHERE title_id=(SELECT id FROM titles WHERE source_category=? AND source_id=?)").bind(category, sourceId));
    const createdSeasons = /* @__PURE__ */ new Set();
    for (const link of links) {
      if (!link || typeof link.url !== "string") continue;
      let url;
      try {
        url = new URL(link.url);
      } catch {
        continue;
      }
      if (url.protocol !== "https:") continue;
      const season = Number(link.season || record.season) || null;
      const ep = episodeNumber(link.episode);
      if (season && season > 0 && !createdSeasons.has(season)) {
        createdSeasons.add(season);
        statements.push(db.prepare(`INSERT INTO seasons(title_id,season_number,name)
          SELECT id,?,? FROM titles WHERE source_category=? AND source_id=?
          ON CONFLICT(title_id,season_number) DO NOTHING`).bind(season, `Season ${season}`, category, sourceId));
      }
      if (season && season > 0 && ep) {
        statements.push(db.prepare(`INSERT INTO episodes(season_id,episode_number,title,synopsis)
          SELECT id,?,?,'' FROM seasons WHERE title_id=(SELECT id FROM titles WHERE source_category=? AND source_id=?) AND season_number=?
          ON CONFLICT(season_id,episode_number) DO NOTHING`).bind(ep, `Episode ${ep}`, category, sourceId, season));
      }
      const quality = String(link.quality || link.label || "Unknown").slice(0, 100);
      const language = String(link.audio || "Unknown").slice(0, 100);
      const format = (quality.match(/(WEB-DL|WEBRip|BluRay|BDRip|HDRip|HEVC|x265|x264|4K)/i) || ["Unknown"])[0];
      const sourceLabel = String(link.server || "Source").slice(0, 100);
      statements.push(db.prepare(`INSERT INTO media_links(title_id,episode_id,quality,language,format,source_label,url)
        SELECT t.id,
          CASE WHEN ? IS NOT NULL AND ? IS NOT NULL THEN
            (SELECT e.id FROM episodes e JOIN seasons s ON s.id=e.season_id
             WHERE s.title_id=t.id AND s.season_number=? AND e.episode_number=? LIMIT 1)
          ELSE NULL END,
          ?,?,?,?,?
        FROM titles t WHERE t.source_category=? AND t.source_id=?`).bind(season && ep ? 1 : null, season && ep ? 1 : null, season, ep, quality, language, format, sourceLabel, url.toString(), category, sourceId));
      linksImported++;
    }
    imported++;
  }
  for (let i = 0; i < statements.length; i += 80) {
    await db.batch(statements.slice(i, i + 80));
  }
  await db.prepare("INSERT INTO catalog_sync_state(category,chunk,imported_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(category,chunk) DO UPDATE SET imported_at=CURRENT_TIMESTAMP").bind(category, chunk).run();
  return { category, chunk, imported, linksImported };
}
__name(importChunk, "importChunk");

// worker/unified-api.ts
var response = /* @__PURE__ */ __name((data, status = 200) => new Response(JSON.stringify(data), { status, headers: {
  "content-type": "application/json; charset=utf-8",
  "cache-control": status === 200 ? "public, max-age=30, s-maxage=60" : "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,OPTIONS",
  "access-control-allow-headers": "content-type"
} }), "response");
var safeInt = /* @__PURE__ */ __name((value, fallback, min, max) => {
  const n = Number(value);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}, "safeInt");
async function unifiedApi(req, db) {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,OPTIONS", "access-control-allow-headers": "content-type" } });
  if (req.method !== "GET") return response({ error: "Use GET for the public catalog API." }, 405);
  const id = url.searchParams.get("id");
  if (id) {
    const numericId = Number(id);
    if (!Number.isInteger(numericId) || numericId < 1) return response({ error: "A positive numeric id is required." }, 400);
    const title = await db.prepare("SELECT id,slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,tmdb_id,rating FROM titles WHERE id=?").bind(numericId).first();
    if (!title) return response({ error: "Title not found." }, 404);
    const [links, seasons, episodes] = await Promise.all([
      db.prepare("SELECT id,quality,language,format,source_label,url FROM media_links WHERE title_id=? AND episode_id IS NULL ORDER BY quality").bind(numericId).all(),
      db.prepare("SELECT id,season_number,name FROM seasons WHERE title_id=? ORDER BY season_number").bind(numericId).all(),
      db.prepare("SELECT e.id,e.season_id,e.episode_number,e.title,e.synopsis FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE s.title_id=? ORDER BY s.season_number,e.episode_number").bind(numericId).all()
    ]);
    return response({ ok: true, kind: "detail", result: { ...title, links: links.results, seasons: seasons.results, episodes: episodes.results } });
  }
  if (url.searchParams.has("url")) return response({ error: "Direct URL resolution is not available. Use a catalog title id to retrieve authorized link records." }, 400);
  const query = (url.searchParams.get("q") || url.searchParams.get("query") || "").trim().slice(0, 100);
  const source = (url.searchParams.get("source") || "all").toLowerCase();
  const category = url.searchParams.get("category") || "";
  const type = url.searchParams.get("type") || "";
  if (!["all", "hollywood", "bollywood"].includes(source)) return response({ error: "source must be all, hollywood, or bollywood." }, 400);
  if (type && !["movie", "series"].includes(type)) return response({ error: "type must be movie or series." }, 400);
  const page = safeInt(url.searchParams.get("page"), 1, 1, 1e6);
  const limit = safeInt(url.searchParams.get("limit"), 20, 1, 50);
  const sourceCategory = source === "all" ? category : source === "hollywood" ? "Hollywood" : "Bollywood";
  const where = "(?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='' OR category=?) AND (?='' OR content_type=?)";
  const binds = [query, query, query, sourceCategory, sourceCategory, type, type];
  const totalRow = await db.prepare("SELECT COUNT(*) AS total FROM titles WHERE " + where).bind(...binds).first();
  const rows = await db.prepare("SELECT id,slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,tmdb_id,rating FROM titles WHERE " + where + " ORDER BY COALESCE(release_year,0) DESC,title COLLATE NOCASE LIMIT ? OFFSET ?").bind(...binds, limit, (page - 1) * limit).all();
  const total = Number(totalRow?.total || 0);
  const categories = await db.prepare("SELECT category,COUNT(*) AS count FROM titles GROUP BY category ORDER BY category").all();
  return response({ ok: true, kind: "search", source, query, page, limit, total, totalPages: Math.ceil(total / limit), hasMore: page * limit < total, categories: categories.results, results: rows.results });
}
__name(unifiedApi, "unifiedApi");

// worker/index.ts
var json = /* @__PURE__ */ __name((data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }), "json");
var slug = /* @__PURE__ */ __name((s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80), "slug");
var stringArray = /* @__PURE__ */ __name((raw) => {
  try {
    const value = JSON.parse(String(raw || "[]"));
    return Array.isArray(value) ? value.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}, "stringArray");
async function validateInitData(raw, token) {
  if (!raw || !token) return null;
  const p = new URLSearchParams(raw), hash = p.get("hash");
  if (!hash) return null;
  p.delete("hash");
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => k + "=" + v).join("\n"), enc = new TextEncoder();
  const k0 = await crypto.subtle.importKey("raw", enc.encode(token), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", k0, enc.encode("WebAppData"));
  const k1 = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k1, enc.encode(check)));
  const expected = [...sig].map((x) => x.toString(16).padStart(2, "0")).join("");
  if (expected !== hash) return null;
  const authDate = Number(p.get("auth_date") || 0);
  if (!authDate || Date.now() / 1e3 - authDate > 86400 || authDate > Date.now() / 1e3 + 60) return null;
  try {
    const u = JSON.parse(p.get("user") || "{}");
    return Number.isInteger(u.id) ? { userId: u.id } : null;
  } catch {
    return null;
  }
}
__name(validateInitData, "validateInitData");
async function tg(env, method, body) {
  if (!env.BOT_TOKEN) throw new Error("Bot is not configured");
  const r = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!r.ok || !d.ok) throw new Error(d.description || "Telegram API error");
  return d;
}
__name(tg, "tg");
async function admin(req, env) {
  const u = await validateInitData(req.headers.get("x-telegram-init-data") || "", env.BOT_TOKEN || "");
  if (!u) return "invalid_session";
  return env.ADMIN_IDS?.split(",").map((x) => x.trim()).includes(String(u.userId)) ? "ok" : "not_admin";
}
__name(admin, "admin");
async function api(req, env) {
  const u = new URL(req.url), p = u.pathname;
  if (req.method === "OPTIONS") return new Response(null, { headers: { "access-control-allow-origin": "*", "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type,x-telegram-init-data" } });
  if (p === "/api/nexdrive/solve" && req.method === "GET") {
    const raw = u.searchParams.get("url") || "";
    if (raw.length > 2048) return json({ success: false, error: "Nexdrive URL is too long." }, 400);
    let target;
    try {
      target = new URL(raw);
    } catch {
      return json({ success: false, error: "A valid Nexdrive URL is required." }, 400);
    }
    if (target.protocol !== "https:" || !/^nexdrive\.(beer|fit|click)$/i.test(target.hostname) || target.username || target.password) return json({ success: false, error: "Only supported HTTPS Nexdrive links are accepted." }, 400);
    try {
      const upstream = new URL("https://pirated69.vercel.app/api/nexdrive/solve");
      upstream.searchParams.set("url", target.toString());
      upstream.searchParams.set("deep", "true");
      const response2 = await fetch(upstream.toString(), { headers: { "accept": "application/json" }, signal: AbortSignal.timeout(25e3) });
      const payload = await response2.json();
      if (!response2.ok) return json({ success: false, error: payload.error || "Pirate69 resolver returned HTTP " + response2.status }, 502);
      if (payload.success !== true) return json({ success: false, error: payload.error || "Pirate69 could not resolve this Nexdrive link." }, 502);
      return json(payload);
    } catch (error) {
      return json({ success: false, error: error instanceof Error ? error.message : "Pirate69 resolver is temporarily unavailable." }, 502);
    }
  }
  if (p === "/api/nexdrive/solve" && req.method === "POST") {
    let body;
    try {
      body = await req.json();
    } catch {
      return json({ success: false, error: "A JSON request body is required." }, 400);
    }
    if (typeof body.url !== "string" || body.url.length > 2048) return json({ success: false, error: "url string in request body is required." }, 400);
    let target;
    try {
      target = new URL(body.url);
    } catch {
      return json({ success: false, error: "A valid Nexdrive URL is required." }, 400);
    }
    if (target.protocol !== "https:" || !/^nexdrive\.(beer|fit|click)$/i.test(target.hostname) || target.username || target.password) return json({ success: false, error: "Only supported HTTPS Nexdrive links are accepted." }, 400);
    try {
      const upstream = new URL("https://pirated69.vercel.app/api/nexdrive/solve");
      upstream.searchParams.set("url", target.toString());
      upstream.searchParams.set("deep", body.deep === false ? "false" : "true");
      const response2 = await fetch(upstream.toString(), { headers: { "accept": "application/json" }, signal: AbortSignal.timeout(25e3) });
      const payload = await response2.json();
      if (!response2.ok || payload.success !== true) return json({ success: false, error: payload.error || "Pirate69 resolver request failed." }, 502);
      return json(payload);
    } catch (error) {
      return json({ success: false, error: error instanceof Error ? error.message : "Resolver unavailable." }, 502);
    }
  }
  if (p === "/api/nexdrive" && req.method === "GET") return json({ status: "online", name: "Tgmovie Nexdrive Solver API", version: "1.0.0", description: "Resolve supported Nexdrive links through the Pirate69 resolver service.", cors: "Enabled", endpoints: { solve_get: "/api/nexdrive/solve?url={nexdrive_url}&deep=true", solve_post: "/api/nexdrive/solve" }, docs: "/api/docs" });
  if (p === "/api/resolve-link" && req.method === "GET") {
    const raw = (u.searchParams.get("url") || "").trim();
    if (!raw) return json({ error: "URL is required." }, 400);
    let target;
    try {
      target = new URL(raw);
    } catch {
      return json({ error: "A valid HTTPS URL is required." }, 400);
    }
    if (target.protocol !== "https:") return json({ error: "Only HTTPS links are accepted." }, 400);
    if (!/^nexdrive\.(beer|fit|click)$/i.test(target.hostname)) return json({ resolvedUrl: target.toString() });
    const upstream = new URL("https://pirated69.vercel.app/api/nexdrive/solve");
    upstream.searchParams.set("url", target.toString());
    upstream.searchParams.set("deep", "true");
    try {
      const response2 = await fetch(upstream.toString(), { headers: { "accept": "application/json" }, signal: AbortSignal.timeout(25e3) });
      const data = await response2.json();
      if (!response2.ok || data.success !== true) return json({ error: data.error || "Unable to resolve link." }, 502);
      const mirrors = Array.isArray(data.mirrors) ? data.mirrors : [];
      if (mirrors.length === 1) {
        const m = mirrors[0];
        return json({ resolvedUrl: m.directDownloadUrl || m.url, directDownloadUrl: m.directDownloadUrl, mirrors });
      }
      if (mirrors.length > 1) return json({ resolvedUrls: mirrors.map((m) => ({ name: m.name || m.server || "Mirror", url: m.directDownloadUrl || m.url, originalMirrorUrl: m.url, directDownloadUrl: m.directDownloadUrl, server: m.server, episode: m.episode, episodeName: m.episodeName })), isSeries: Boolean(data.isSeries), totalEpisodes: data.totalEpisodes, episodes: data.episodes, mirrors });
      return json({ resolvedUrl: target.toString() });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Resolver unavailable.", originalUrl: raw }, 502);
    }
  }
  if (p === "/api/" || p === "/api" || p === "/api/docs") return json({ name: "Tgmovie Universal Media API", version: "1.0.0", description: "Search the imported Hollywood and Bollywood catalogues, inspect titles, and resolve supported Nexdrive links.", cors: "Enabled", endpoints: { search: { path: "/api/search", method: "GET", parameters: ["q", "source=all|hollywood|bollywood", "page", "random"] }, details: { path: "/api/details?url=tgmovie://{source}/{id}", method: "GET" }, unified: { path: "/api/unified", aliases: ["/api/v1/unified", "/api/v1/media", "/api/v1/search", "/api/v1"], method: "GET", parameters: ["q", "source", "category", "type", "page", "limit", "id"] }, nexdrive: { path: "/api/nexdrive/solve", methods: ["GET", "POST"], parameters: ["url", "deep"] }, resolveLink: { path: "/api/resolve-link?url={https_url}", method: "GET" }, health: { path: "/api/health", method: "GET" }, jsonSearch: { path: "/api/json/search?q={query}&source=hollywood", method: "GET" }, jsonMovie: { path: "/api/json/movie/{id}?source=hollywood", method: "GET" } } });
  if (p === "/api/json/search" && req.method === "GET") {
    const q = (u.searchParams.get("q") || "").trim().slice(0, 100), source = (u.searchParams.get("source") || "all").toLowerCase();
    const category = source === "vegamovies" ? "hollywood" : source === "rogmovies" ? "bollywood" : source;
    if (!["hollywood", "bollywood"].includes(category)) return json({ error: "This Tgmovie build supports Hollywood and Bollywood sources only." }, 400);
    const rows = await env.DB.prepare("SELECT source_id AS id,title,poster_url AS poster,release_year AS year,content_type AS mediaType,rating,quality,imdb_id AS imdbId FROM titles WHERE source_category=? AND (?='' OR title LIKE '%'||?||'%' OR source_id LIKE '%'||?||'%') ORDER BY created_at DESC LIMIT 200").bind(category, q, q, q).all();
    return json({ results: (rows.results || []).map((x) => ({ ...x, thumbnail: x.poster || "" })), total: (rows.results || []).length });
  }
  const jsonMovie = p.startsWith("/api/json/movie/") ? p.slice("/api/json/movie/".length) : "";
  if (jsonMovie && req.method === "GET") {
    const source = (u.searchParams.get("source") || "hollywood").toLowerCase(), category = source === "vegamovies" ? "hollywood" : source === "rogmovies" ? "bollywood" : source;
    if (!["hollywood", "bollywood"].includes(category)) return json({ error: "This Tgmovie build supports Hollywood and Bollywood sources only." }, 400);
    let sourceId = "";
    try {
      sourceId = decodeURIComponent(jsonMovie);
    } catch {
      return json({ error: "Invalid movie id." }, 400);
    }
    const title = await env.DB.prepare("SELECT id,source_id,title,poster_url,release_year,content_type,synopsis,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality FROM titles WHERE source_category=? AND source_id=?").bind(category, sourceId).first();
    if (!title) return json({ error: "Movie not found in imported catalogue." }, 404);
    const links = await env.DB.prepare("SELECT quality AS label,url,quality,language AS audio,source_label AS server,episode_id FROM media_links WHERE title_id=? ORDER BY quality").bind(title.id).all();
    return json({ ...title, imdbId: title.imdb_id, downloadLinks: links.results || [], screenshots: stringArray(title.screenshots_json), genres: stringArray(title.genres_json) });
  }
  if (p === "/api/github/info" && req.method === "GET") {
    const rows = await env.DB.prepare("SELECT source_category,COUNT(*) AS total FROM titles GROUP BY source_category").all();
    const counts = { hollywood: 0, bollywood: 0, total: 0 };
    for (const row of rows.results || []) {
      if (row.source_category === "hollywood") counts.hollywood = Number(row.total);
      if (row.source_category === "bollywood") counts.bollywood = Number(row.total);
    }
    counts.total = counts.hollywood + counts.bollywood;
    const sync = await env.DB.prepare("SELECT MAX(imported_at) AS lastSynced FROM catalog_sync_state").first();
    return json({ repo: "7xmovies/database", url: "https://github.com/7xmovies/database", branch: "main", rawUrl: "https://raw.githubusercontent.com/7xmovies/database/main", counts, lastSynced: sync?.lastSynced || null });
  }
  if (p === "/api/health") return json({ ok: true, service: "tgmovie" });
  if (["/api/unified", "/api/v1/unified", "/api/v1/media", "/api/v1/search", "/api/v1"].includes(p)) return unifiedApi(req, env.DB);
  if (p === "/api/search" && req.method === "GET") {
    const q = (u.searchParams.get("q") || "").trim().slice(0, 100), source = (u.searchParams.get("source") || "all").toLowerCase(), category = (u.searchParams.get("category") || "").trim().slice(0, 60);
    if (!["all", "hollywood", "bollywood"].includes(source)) return json({ error: "source must be all, hollywood, or bollywood." }, 400);
    const page = Math.max(1, Math.min(1e4, Number(u.searchParams.get("page") || 1) || 1)), limit = 24, random = u.searchParams.get("random") === "true";
    const where = "(?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='all' OR source_category=?) AND (?='' OR EXISTS (SELECT 1 FROM json_each(titles.genres_json) AS genre WHERE lower(genre.value)=lower(?)))";
    const binds = [q, q, q, source, source, category, category];
    const totalRow = await env.DB.prepare("SELECT COUNT(*) AS total FROM titles WHERE " + where).bind(...binds).first();
    const order = random ? "RANDOM()" : "COALESCE(release_year,0) DESC,title COLLATE NOCASE";
    const rows = await env.DB.prepare("SELECT source_id,source_category,title,poster_url,release_year,content_type,rating,quality,imdb_id FROM titles WHERE " + where + " ORDER BY " + order + " LIMIT ? OFFSET ?").bind(...binds, limit, (page - 1) * limit).all();
    const total = Number(totalRow?.total || 0);
    const results = (rows.results || []).filter((x) => x.source_id && x.source_category).map((x) => ({ id: String(x.source_id), title: x.title, thumbnail: x.poster_url || "", link: "tgmovie://" + x.source_category + "/" + encodeURIComponent(String(x.source_id)), source: x.source_category, category: x.source_category, rating: x.rating, year: x.release_year ? String(x.release_year) : "", mediaType: x.content_type, isSeries: x.content_type === "series", quality: x.quality, imdbId: x.imdb_id }));
    return json({ results, page, total, hasMore: page * limit < total });
  }
  if (p === "/api/details" && req.method === "GET") {
    const raw = u.searchParams.get("url") || "";
    if (!raw.startsWith("tgmovie://")) return json({ error: "Invalid Tgmovie title reference." }, 400);
    const parts = raw.slice(10).split("/"), source = parts.shift() || "";
    if (source !== "hollywood" && source !== "bollywood") return json({ error: "Invalid catalogue source." }, 400);
    let sourceId = "";
    try {
      sourceId = decodeURIComponent(parts.join("/"));
    } catch {
      return json({ error: "Invalid title reference." }, 400);
    }
    const title = await env.DB.prepare("SELECT id,source_id,source_category,title,synopsis,poster_url,release_year,content_type,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality FROM titles WHERE source_category=? AND source_id=?").bind(source, sourceId).first();
    if (!title) return json({ error: "Title not found. Try syncing the catalogue from the Telegram bot." }, 404);
    const links = await env.DB.prepare("SELECT l.id,l.quality,l.language,l.format,l.source_label,l.url,e.episode_number,s.season_number FROM media_links l LEFT JOIN episodes e ON e.id=l.episode_id LEFT JOIN seasons s ON s.id=e.season_id WHERE l.title_id=? ORDER BY COALESCE(s.season_number,0),COALESCE(e.episode_number,0),l.quality").bind(title.id).all();
    const downloadLinks = (links.results || []).map((x) => ({ id: x.id, label: x.season_number ? "Season " + x.season_number + " \xB7 Episode " + x.episode_number : x.quality, quality: x.quality, url: x.url, audio: x.language, server: x.source_label, season: x.season_number, episode: x.episode_number }));
    return json({ details: { id: title.source_id, title: title.title, thumbnail: title.poster_url || "", screenshots: stringArray(title.screenshots_json), genres: stringArray(title.genres_json), description: title.synopsis || "", overview: title.synopsis || "", rating: title.rating, year: title.release_year ? String(title.release_year) : "", quality: title.quality, imdbId: title.imdb_id, isSeries: title.content_type === "series", tmdbId: title.tmdb_id, downloadLinks } });
  }
  if (p === "/api/titles" && req.method === "GET") {
    const q = (u.searchParams.get("q") || "").trim().slice(0, 100), type = u.searchParams.get("type") || "", cat = u.searchParams.get("category") || "", page = Math.max(1, Number(u.searchParams.get("page") || 1));
    const rows = await env.DB.prepare("SELECT id,slug,title,synopsis,poster_url,release_year,content_type,category,language,rating FROM titles WHERE (?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='' OR content_type=?) AND (?='' OR category=?) ORDER BY created_at DESC LIMIT 24 OFFSET ?").bind(q, q, q, type, type, cat, cat, (page - 1) * 24).all();
    const cats = await env.DB.prepare("SELECT DISTINCT category FROM titles WHERE category IS NOT NULL AND category<>'' ORDER BY category").all();
    return json({ items: rows.results, categories: cats.results, page, limit: 24 });
  }
  const titleMatch = p.match(/^\/api\/titles\/(\d+)$/);
  if (titleMatch && req.method === "GET") {
    const id = Number(titleMatch[1]), title = await env.DB.prepare("SELECT * FROM titles WHERE id=?").bind(id).first();
    if (!title) return json({ error: "Title not found" }, 404);
    const links = await env.DB.prepare("SELECT id,title_id,episode_id,quality,language,format,source_label,url FROM media_links WHERE title_id=? AND episode_id IS NULL ORDER BY quality").bind(id).all();
    const seasons = await env.DB.prepare("SELECT id,title_id,season_number,name FROM seasons WHERE title_id=? ORDER BY season_number").bind(id).all();
    const episodes = await env.DB.prepare("SELECT e.id,e.season_id,e.episode_number,e.title,e.synopsis FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE s.title_id=? ORDER BY s.season_number,e.episode_number").bind(id).all();
    return json({ title, links: links.results, seasons: seasons.results, episodes: episodes.results });
  }
  const epMatch = p.match(/^\/api\/episodes\/(\d+)\/links$/);
  if (epMatch && req.method === "GET") {
    const r = await env.DB.prepare("SELECT id,quality,language,format,source_label,url FROM media_links WHERE episode_id=? ORDER BY quality").bind(Number(epMatch[1])).all();
    return json({ links: r.results });
  }
  if (p.startsWith("/api/admin/") && req.method === "POST") {
    const access = await admin(req, env);
    if (access === "invalid_session") return json({ error: "Telegram session could not be verified. Close the Mini App and reopen it using the bot /start button." }, 401);
    if (access === "not_admin") return json({ error: "This Telegram account is not listed as a Tgmovie admin." }, 403);
    const b = await req.json();
    if (p === "/api/admin/import-plan") {
      try {
        return json({ ok: true, categories: await getImportPlan(env.DB) });
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : "Unable to read catalog indexes" }, 502);
      }
    }
    if (p === "/api/admin/import-chunk") {
      const category = b.category, chunk = Number(b.chunk);
      if (!["hollywood", "bollywood"].includes(category) || !Number.isInteger(chunk) || chunk < 1) return json({ error: "Valid category and positive chunk number required" }, 400);
      try {
        return json({ ok: true, ...await importChunk(env.DB, category, chunk) });
      } catch (e) {
        return json({ error: e instanceof Error ? e.message : "Catalog import failed" }, 502);
      }
    }
    if (p === "/api/admin/title") {
      if (!b.title || !["movie", "series"].includes(b.content_type)) return json({ error: "Title and valid content_type are required" }, 400);
      const s = slug(String(b.slug || b.title));
      if (!s) return json({ error: "Invalid slug" }, 400);
      const r = await env.DB.prepare("INSERT INTO titles(slug,title,synopsis,poster_url,release_year,content_type,category,language) VALUES(?,?,?,?,?,?,?,?)").bind(s, String(b.title), String(b.synopsis || ""), b.poster_url || null, Number(b.release_year) || null, b.content_type, String(b.category || "Other"), String(b.language || "Unknown")).run();
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    }
    if (p === "/api/admin/season") {
      const tid = Number(b.title_id), n = Number(b.season_number);
      if (!tid || !Number.isInteger(n) || n < 1) return json({ error: "Valid title_id and season_number required" }, 400);
      const exists = await env.DB.prepare("SELECT id FROM titles WHERE id=? AND content_type='series'").bind(tid).first();
      if (!exists) return json({ error: "Series not found" }, 404);
      const r = await env.DB.prepare("INSERT INTO seasons(title_id,season_number,name) VALUES(?,?,?)").bind(tid, n, String(b.name || "")).run();
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    }
    if (p === "/api/admin/episode") {
      const sid = Number(b.season_id), n = Number(b.episode_number);
      if (!sid || !Number.isInteger(n) || n < 1) return json({ error: "Valid season_id and episode_number required" }, 400);
      const r = await env.DB.prepare("INSERT INTO episodes(season_id,episode_number,title,synopsis) VALUES(?,?,?,?)").bind(sid, n, String(b.title || ""), String(b.synopsis || "")).run();
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    }
    if (p === "/api/admin/link") {
      const tid = Number(b.title_id) || null, eid = Number(b.episode_id) || null;
      if (!tid && !eid || tid && eid) return json({ error: "Provide exactly one of title_id or episode_id" }, 400);
      try {
        const x = new URL(String(b.url));
        if (x.protocol !== "https:") throw new Error();
      } catch {
        return json({ error: "A valid HTTPS link is required" }, 400);
      }
      let parentTitleId = tid;
      if (eid) {
        const parent = await env.DB.prepare("SELECT s.title_id FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE e.id=?").bind(eid).first();
        if (!parent) return json({ error: "Episode not found" }, 404);
        parentTitleId = parent.title_id;
      }
      const r = await env.DB.prepare("INSERT INTO media_links(title_id,episode_id,quality,language,format,source_label,url) VALUES(?,?,?,?,?,?,?)").bind(parentTitleId, eid, String(b.quality || "720p"), String(b.language || "Unknown"), String(b.format || "Unknown"), String(b.source_label || "Source"), String(b.url)).run();
      return json({ ok: true, id: r.meta.last_row_id }, 201);
    }
  }
  if (p === "/api/send-links" && req.method === "POST") {
    const user = await validateInitData(req.headers.get("x-telegram-init-data") || "", env.BOT_TOKEN || "");
    if (!user) return json({ error: "Invalid Telegram session" }, 401);
    const b = await req.json();
    const ids = [...new Set((b.linkIds || []).map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, 10);
    if (!ids.length) return json({ error: "Select at least one link" }, 400);
    const marks = ids.map(() => "?").join(",");
    const rows = await env.DB.prepare("SELECT l.quality,l.language,l.format,l.source_label,l.url,COALESCE(t.title,e.title,'Episode') title,e.episode_number,s.season_number FROM media_links l LEFT JOIN titles t ON t.id=l.title_id LEFT JOIN episodes e ON e.id=l.episode_id LEFT JOIN seasons s ON s.id=e.season_id WHERE l.id IN (" + marks + ")").bind(...ids).all();
    if (!rows.results.length) return json({ error: "No matching links found" }, 404);
    const message = rows.results.map((x) => "\u{1F3AC} " + x.title + (x.season_number ? "\nSeason " + x.season_number + " \xB7 Episode " + x.episode_number : "") + "\n" + x.quality + " \xB7 " + x.language + " \xB7 " + x.format + "\n" + x.source_label + "\n" + x.url).join("\n\n");
    await tg(env, "sendMessage", { chat_id: user.userId, text: message, disable_web_page_preview: true });
    return json({ ok: true, sent: rows.results.length });
  }
  return json({ error: "Not found" }, 404);
}
__name(api, "api");
async function runBotCatalogSync(env, chatId) {
  try {
    const plan = await getImportPlan(env.DB);
    const jobs = ["hollywood", "bollywood"].flatMap((category) => plan[category].map((chunk) => ({ category, chunk })));
    if (!jobs.length) {
      await tg(env, "sendMessage", { chat_id: chatId, text: "\u2705 Tgmovie catalog is already up to date." });
      return;
    }
    await tg(env, "sendMessage", { chat_id: chatId, text: "\u{1F504} Catalog sync started. " + jobs.length + " chunks queued. I'll send the result when it finishes." });
    let titles = 0, links = 0, done = 0, failed = 0;
    for (const job of jobs) {
      try {
        const result = await importChunk(env.DB, job.category, job.chunk);
        titles += result.imported;
        links += result.linksImported;
        done++;
      } catch (error) {
        failed++;
        await tg(env, "sendMessage", { chat_id: chatId, text: "\u26A0\uFE0F Failed " + job.category + " chunk " + job.chunk + ": " + (error instanceof Error ? error.message : "Unknown error") });
      }
    }
    await tg(env, "sendMessage", { chat_id: chatId, text: "\u{1F3C1} Catalog sync finished.\nChunks: " + done + "/" + jobs.length + " successful\nTitles processed: " + titles + "\nLinks imported: " + links + "\nFailed chunks: " + failed });
  } catch (error) {
    await tg(env, "sendMessage", { chat_id: chatId, text: "\u274C Catalog sync could not start: " + (error instanceof Error ? error.message : "Unknown error") });
  }
}
__name(runBotCatalogSync, "runBotCatalogSync");
var index_default = { async fetch(req, env, ctx) {
  const u = new URL(req.url);
  try {
    if (u.pathname === "/telegram/setup" && req.method === "GET") {
      if (!env.BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) return json({ ok: false, error: "Bot configuration is incomplete" }, 503);
      const webhookUrl = new URL("/telegram/webhook", env.APP_URL || u.origin).toString();
      const info = await tg(env, "getWebhookInfo", {});
      const current = info.result || {};
      if (current.url !== webhookUrl) await tg(env, "setWebhook", { url: webhookUrl, secret_token: env.TELEGRAM_WEBHOOK_SECRET, allowed_updates: ["message"], drop_pending_updates: false });
      const verified = await tg(env, "getWebhookInfo", {});
      const state = verified.result || {};
      return json({ ok: state.url === webhookUrl, configured: state.url === webhookUrl, pending_update_count: Number(state.pending_update_count || 0), last_error_date: state.last_error_date || null, last_error_message: state.last_error_message || null });
    }
    if (u.pathname.startsWith("/api/")) return await api(req, env);
    if (u.pathname === "/telegram/webhook" && req.method === "POST") {
      if (!env.TELEGRAM_WEBHOOK_SECRET || req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) return new Response("Unauthorized", { status: 401 });
      const update = await req.json(), m = update.message;
      if (m?.text?.startsWith("/start")) await tg(env, "sendMessage", { chat_id: m.chat.id, text: "Welcome to Tgmovie. Browse your catalog below.", reply_markup: { inline_keyboard: [[{ text: "Open catalog", web_app: { url: env.APP_URL || u.origin } }]] } });
      else if (m?.text?.split(/\s+/)[0].split("@")[0] === "/sync") {
        const senderId = String(m.from?.id || "");
        const admins = (env.ADMIN_IDS || "").split(",").map((x) => x.trim()).filter(Boolean);
        if (!admins.includes(senderId)) await tg(env, "sendMessage", { chat_id: m.chat.id, text: "\u26D4 You are not authorized to sync the catalog." });
        else {
          await tg(env, "sendMessage", { chat_id: m.chat.id, text: "\u2705 Admin verified. Preparing catalog sync\u2026" });
          ctx.waitUntil(runBotCatalogSync(env, m.chat.id));
        }
      } else if (m?.text?.startsWith("/search")) await tg(env, "sendMessage", { chat_id: m.chat.id, text: "Open Tgmovie and search the catalog." });
      return json({ ok: true });
    }
    return env.ASSETS.fetch(req);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Internal error" }, 500);
  }
} };
export {
  index_default as default
};
//# sourceMappingURL=index.js.map
