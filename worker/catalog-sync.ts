type FeedCategory = "hollywood" | "bollywood";
const BASE = "https://raw.githubusercontent.com/7xmovies/database/main";
const indexUrl = (category: FeedCategory) => `${BASE}/${category}-index.json`;
const chunkUrl = (category: FeedCategory, chunk: number) => `${BASE}/${category}/chunk-${chunk}.json`;

export async function getImportPlan(db: D1Database) {
  const categories: Record<FeedCategory, number[]> = { hollywood: [], bollywood: [] };
  const importedRows = await db.prepare("SELECT category,chunk FROM catalog_sync_state").all<{category:string;chunk:number}>();
  const imported = new Set((importedRows.results || []).map((row) => `${row.category}:${row.chunk}`));
  for (const category of ["hollywood", "bollywood"] as FeedCategory[]) {
    const response = await fetch(indexUrl(category), { headers: { "accept": "application/json" } });
    if (!response.ok) throw new Error(`Unable to load ${category} index (${response.status})`);
    const index = await response.json() as Array<{ chunk?: number }>;
    const chunks = [...new Set(index.map((item) => Number(item.chunk)).filter((n) => Number.isInteger(n) && n > 0))].sort((a,b) => a-b);
    const newest = chunks[chunks.length - 1];
    categories[category] = chunks.filter((n) => !imported.has(`${category}:${n}`) || n === newest);
  }
  return categories;
}

function episodeNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value !== "string" || /batch|zip/i.test(value)) return null;
  const match = value.match(/(?:episode|ep|e)[\s._-]*0*(\d+)/i) || value.match(/^\s*(\d+)\s*$/);
  return match ? Number(match[1]) : null;
}

export async function importChunk(db: D1Database, category: FeedCategory, chunk: number) {
  const response = await fetch(chunkUrl(category, chunk), { headers: { "accept": "application/json" } });
  if (!response.ok) throw new Error(`Unable to load ${category} chunk ${chunk} (${response.status})`);
  const payload = await response.json() as Record<string, any>;
  const records = Array.isArray(payload) ? payload : Object.values(payload);
  const statements: D1PreparedStatement[] = [];
  let imported = 0, linksImported = 0;

  for (const raw of records) {
    if (!raw || typeof raw !== "object") continue;
    const record = raw as Record<string, any>;
    const sourceId = String(record.id || "").trim();
    const title = String(record.cleanTitle || record.fullTitle || record.title || "").trim();
    if (!sourceId || !title) continue;
    const isSeries = Boolean(record.isSeries || record.mediaType === "tv" || record.mediaType === "series");
    const year = Number.parseInt(String(record.year || ""), 10);
    const poster = typeof record.poster === "string" && record.poster.startsWith("https://") ? record.poster : null;
    const synopsis = String(record.overview || record.synopsis || record.description || "").slice(0, 5000);
    const categoryName = category === "hollywood" ? "Hollywood" : "Bollywood";
    const links = Array.isArray(record.downloadLinks) ? record.downloadLinks : [];
    const genres = Array.isArray(record.categories) ? record.categories : Array.isArray(record.genres) ? record.genres : [];
    const screenshots = Array.isArray(record.screenshots) ? record.screenshots.filter((x: unknown) => typeof x === "string" && x.startsWith("https://")).slice(0, 20) : [];
    statements.push(db.prepare(\`INSERT INTO titles
      (slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,source_id,source_category,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(source_category,source_id) DO UPDATE SET
      title=excluded.title, original_title=excluded.original_title, synopsis=excluded.synopsis,
      poster_url=excluded.poster_url, release_year=excluded.release_year, content_type=excluded.content_type,
      category=excluded.category, language=excluded.language, tmdb_id=excluded.tmdb_id, rating=excluded.rating,
      genres_json=excluded.genres_json, screenshots_json=excluded.screenshots_json, imdb_id=excluded.imdb_id, quality=excluded.quality\`)
      .bind(\`\${category}-\${sourceId}\`, title, title, synopsis, poster, Number.isFinite(year) ? year : null,
        isSeries ? "series" : "movie", categoryName,
        String(links.find((x: any) => x?.audio)?.audio || "Unknown"),
        sourceId, category, Number(record.tmdbId) || null, Number(record.rating) || null,
        JSON.stringify(genres.filter((x: unknown) => typeof x === "string").slice(0, 40)),
        JSON.stringify(screenshots), typeof record.imdbId === "string" ? record.imdbId : null,
        typeof record.quality === "string" ? record.quality : null));
    statements.push(db.prepare("DELETE FROM media_links WHERE title_id=(SELECT id FROM titles WHERE source_category=? AND source_id=?)").bind(category, sourceId));
    statements.push(db.prepare("DELETE FROM seasons WHERE title_id=(SELECT id FROM titles WHERE source_category=? AND source_id=?)").bind(category, sourceId));

    const createdSeasons = new Set<number>();
    for (const link of links) {
      if (!link || typeof link.url !== "string") continue;
      let url: URL;
      try { url = new URL(link.url); } catch { continue; }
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
        FROM titles t WHERE t.source_category=? AND t.source_id=?`)
        .bind(season && ep ? 1 : null, season && ep ? 1 : null, season, ep, quality, language, format, sourceLabel, url.toString(), category, sourceId));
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
