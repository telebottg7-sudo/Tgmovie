interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  ADMIN_TOKEN?: string;
  ADMIN_IDS?: string;
  APP_URL?: string;
}
type LinkRow = { id: number; quality: string; language: string; format: string; source_label: string; url: string };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

async function validateInitData(initData: string, token: string): Promise<{ userId: number } | null> {
  if (!initData || !token) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash"); if (!hash) return null;
  params.delete("hash");
  const entries = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const check = entries.map(([k,v]) => `${k}=${v}`).join("\n");
  const encoder = new TextEncoder();
  const secretKey = await crypto.subtle.importKey("raw", encoder.encode("WebAppData"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const secret = await crypto.subtle.sign("HMAC", secretKey, encoder.encode(token));
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(check)));
  const expected = [...signature].map(b => b.toString(16).padStart(2,"0")).join("");
  if (expected !== hash) return null;
  try { const user = JSON.parse(params.get("user") ?? "{}") as { id?: number }; return user.id ? { userId: user.id } : null; } catch { return null; }
}

async function telegram(env: Env, method: string, body: unknown) {
  if (!env.BOT_TOKEN) throw new Error("Bot is not configured");
  const response = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify(body) });
  if (!response.ok) throw new Error("Telegram API request failed");
  return response.json();
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders() });
      if (url.pathname === "/api/health") return json({ ok:true, service:"tgmovie" });
      if (url.pathname === "/api/titles" && request.method === "GET") {
        const q = (url.searchParams.get("q") ?? "").trim().slice(0,100);
        const result = q
          ? await env.DB.prepare("SELECT * FROM titles WHERE title LIKE ? OR original_title LIKE ? OR category LIKE ? ORDER BY title LIMIT 60").bind(`%${q}%`,`%${q}%`,`%${q}%`).all()
          : await env.DB.prepare("SELECT * FROM titles ORDER BY created_at DESC LIMIT 60").all();
        const items = await Promise.all((result.results as Record<string, unknown>[]).map(async row => {
          const links = await env.DB.prepare("SELECT id,quality,language,format,source_label,url FROM media_links WHERE title_id=? AND episode_id IS NULL ORDER BY quality").bind(row.id).all();
          return { ...row, links: links.results };
        }));
        return json({ items });
      }
      if (url.pathname === "/api/send-link" && request.method === "POST") {
        const body = await request.json() as { initData?: string; linkId?: number };
        const user = await validateInitData(body.initData ?? "", env.BOT_TOKEN ?? "");
        if (!user) return json({ error:"Invalid Telegram session" },401);
        const link = await env.DB.prepare("SELECT l.*,t.title FROM media_links l JOIN titles t ON t.id=l.title_id WHERE l.id=?").bind(body.linkId ?? 0).first<LinkRow & { title:string }>();
        if (!link) return json({ error:"Link not found" },404);
        await telegram(env,"sendMessage",{ chat_id:user.userId, text:`🎬 ${link.title}\nQuality: ${link.quality}\nLanguage: ${link.language}\nFormat: ${link.format}\nSource: ${link.source_label}\n\n${link.url}`, disable_web_page_preview:true });
        return json({ ok:true });
      }
      if (url.pathname === "/api/admin/title" && request.method === "POST") {
        if (!env.ADMIN_TOKEN || request.headers.get("authorization") !== `Bearer ${env.ADMIN_TOKEN}`) return json({error:"Unauthorized"},401);
        const body = await request.json() as {slug:string;title:string;synopsis?:string;poster_url?:string;release_year?:number;content_type:"movie"|"series";category?:string;language?:string;links?:Array<{quality:string;language?:string;format?:string;source_label?:string;url:string}>};
        if (!body.slug || !body.title || !["movie","series"].includes(body.content_type)) return json({error:"slug, title and valid content_type are required"},400);
        const inserted = await env.DB.prepare("INSERT INTO titles(slug,title,synopsis,poster_url,release_year,content_type,category,language) VALUES(?,?,?,?,?,?,?,?)").bind(body.slug,body.title,body.synopsis ?? "",body.poster_url ?? null,body.release_year ?? null,body.content_type,body.category ?? "Other",body.language ?? "Unknown").run();
        const id = inserted.meta.last_row_id;
        for (const link of body.links ?? []) {
          if (!/^https:\/\//i.test(link.url) || !link.quality) continue;
          await env.DB.prepare("INSERT INTO media_links(title_id,quality,language,format,source_label,url) VALUES(?,?,?,?,?,?)").bind(id,link.quality,link.language ?? "Unknown",link.format ?? "Unknown",link.source_label ?? "Source",link.url).run();
        }
        return json({ok:true,id},201);
      }
      return json({error:"Not found"},404);
    }
    if (url.pathname === "/telegram/webhook" && request.method === "POST") {
      if (!env.TELEGRAM_WEBHOOK_SECRET || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) return new Response("Unauthorized",{status:401});
      const update = await request.json() as {message?:{chat:{id:number};text?:string}};
      const message = update.message;
      if (message?.text?.startsWith("/start")) {
        await telegram(env,"sendMessage",{chat_id:message.chat.id,text:"Welcome to Tgmovie. Browse the catalog using the button below.",reply_markup:{keyboard:[[{text:"Open Tgmovie",web_app:{url:env.APP_URL ?? url.origin}}]],resize_keyboard:true}});
      } else if (message?.text?.startsWith("/search")) {
        await telegram(env,"sendMessage",{chat_id:message.chat.id,text:"Open Tgmovie and use the search bar to find a title."});
      }
      return json({ok:true});
    }
    return env.ASSETS.fetch(request);
  }
};
function corsHeaders() { return { "access-control-allow-origin":"*", "access-control-allow-methods":"GET,POST,OPTIONS", "access-control-allow-headers":"content-type,authorization" }; }
