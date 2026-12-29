import { getImportPlan, importChunk } from "./catalog-sync";
import { unifiedApi } from "./unified-api";

interface Env {
  DB: D1Database; ASSETS: Fetcher; BOT_TOKEN?: string; TELEGRAM_WEBHOOK_SECRET?: string;
  ADMIN_IDS?: string; APP_URL?: string;
}
type User = { userId:number };
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
const slug=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,80);
const stringArray=(raw:unknown):string[]=>{try{const value=JSON.parse(String(raw||"[]"));return Array.isArray(value)?value.filter((x):x is string=>typeof x==="string"):[];}catch{return [];}};
async function validateInitData(raw:string,token:string):Promise<User|null>{
 if(!raw||!token)return null;const p=new URLSearchParams(raw),hash=p.get("hash");if(!hash)return null;p.delete("hash");
 const check=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+"="+v).join("\n"),enc=new TextEncoder();
 const k0=await crypto.subtle.importKey("raw",enc.encode(token),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const secret=await crypto.subtle.sign("HMAC",k0,enc.encode("WebAppData"));
 const k1=await crypto.subtle.importKey("raw",secret,{name:"HMAC",hash:"SHA-256"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("HMAC",k1,enc.encode(check)));
 const expected=[...sig].map(x=>x.toString(16).padStart(2,"0")).join("");
 if(expected!==hash)return null;const authDate=Number(p.get("auth_date")||0);
 if(!authDate||Date.now()/1000-authDate>86400||authDate>Date.now()/1000+60)return null;
 try{const u=JSON.parse(p.get("user")||"{}");return Number.isInteger(u.id)?{userId:u.id}:null;}catch{return null;}
}
async function tg(env:Env,method:string,body:unknown){if(!env.BOT_TOKEN)throw new Error("Bot is not configured");const r=await fetch("https://api.telegram.org/bot"+env.BOT_TOKEN+"/"+method,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});const d=await r.json() as {ok:boolean;description?:string};if(!r.ok||!d.ok)throw new Error(d.description||"Telegram API error");return d;}
async function admin(req:Request,env:Env):Promise<"invalid_session"|"not_admin"|"ok">{const u=await validateInitData(req.headers.get("x-telegram-init-data")||"",env.BOT_TOKEN||"");if(!u)return "invalid_session";return env.ADMIN_IDS?.split(",").map(x=>x.trim()).includes(String(u.userId))?"ok":"not_admin";}
async function api(req:Request,env:Env):Promise<Response>{
 const u=new URL(req.url),p=u.pathname;
 if(req.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,OPTIONS","access-control-allow-headers":"content-type,x-telegram-init-data"}});
 if(p==="/api/nexdrive/solve"&&req.method==="GET"){
  const raw=u.searchParams.get("url")||"";
  if(raw.length>2048)return json({success:false,error:"Nexdrive URL is too long."},400);
  let target:URL;
  try{target=new URL(raw);}catch{return json({success:false,error:"A valid Nexdrive URL is required."},400);}
  if(target.protocol!=="https:"||!/^nexdrive\.(beer|fit|click)$/i.test(target.hostname)||target.username||target.password)return json({success:false,error:"Only supported HTTPS Nexdrive links are accepted."},400);
  try{
   const upstream=new URL("https://pirated69.vercel.app/api/nexdrive/solve");
   upstream.searchParams.set("url",target.toString());
   upstream.searchParams.set("deep","true");
   const response=await fetch(upstream.toString(),{headers:{"accept":"application/json"},signal:AbortSignal.timeout(25000)});
   const payload=await response.json() as {success?:boolean;error?:string;[key:string]:unknown};
   if(!response.ok)return json({success:false,error:payload.error||"Pirate69 resolver returned HTTP "+response.status},502);
   if(payload.success!==true)return json({success:false,error:payload.error||"Pirate69 could not resolve this Nexdrive link."},502);
   return json(payload);
  }catch(error){return json({success:false,error:error instanceof Error?error.message:"Pirate69 resolver is temporarily unavailable."},502);}
 }

 if(p==="/api/nexdrive/solve"&&req.method==="POST"){
  let body:{url?:unknown;deep?:unknown};
  try{body=await req.json() as {url?:unknown;deep?:unknown};}catch{return json({success:false,error:"A JSON request body is required."},400);}
  if(typeof body.url!=="string"||body.url.length>2048)return json({success:false,error:"url string in request body is required."},400);
  let target:URL;try{target=new URL(body.url);}catch{return json({success:false,error:"A valid Nexdrive URL is required."},400);}
  if(target.protocol!=="https:"||!/^nexdrive\.(beer|fit|click)$/i.test(target.hostname)||target.username||target.password)return json({success:false,error:"Only supported HTTPS Nexdrive links are accepted."},400);
  try{const upstream=new URL("https://pirated69.vercel.app/api/nexdrive/solve");upstream.searchParams.set("url",target.toString());upstream.searchParams.set("deep",body.deep===false?"false":"true");const response=await fetch(upstream.toString(),{headers:{"accept":"application/json"},signal:AbortSignal.timeout(25000)});const payload=await response.json() as {success?:boolean;error?:string;[key:string]:unknown};if(!response.ok||payload.success!==true)return json({success:false,error:payload.error||"Pirate69 resolver request failed."},502);return json(payload);}catch(error){return json({success:false,error:error instanceof Error?error.message:"Resolver unavailable."},502);}
 }
 if(p==="/api/nexdrive"&&req.method==="GET")return json({status:"online",name:"Tgmovie Nexdrive Solver API",version:"1.0.0",description:"Resolve supported Nexdrive links through the Pirate69 resolver service.",cors:"Enabled",endpoints:{solve_get:"/api/nexdrive/solve?url={nexdrive_url}&deep=true",solve_post:"/api/nexdrive/solve"},docs:"/api/docs"});
 if(p==="/api/resolve-link"&&req.method==="GET"){
  const raw=(u.searchParams.get("url")||"").trim();if(!raw)return json({error:"URL is required."},400);
  let target:URL;try{target=new URL(raw);}catch{return json({error:"A valid HTTPS URL is required."},400);}
  if(target.protocol!=="https:")return json({error:"Only HTTPS links are accepted."},400);
  if(!/^nexdrive\.(beer|fit|click)$/i.test(target.hostname))return json({resolvedUrl:target.toString()});
  const upstream=new URL("https://pirated69.vercel.app/api/nexdrive/solve");upstream.searchParams.set("url",target.toString());upstream.searchParams.set("deep","true");
  try{const response=await fetch(upstream.toString(),{headers:{"accept":"application/json"},signal:AbortSignal.timeout(25000)});const data=await response.json() as any;if(!response.ok||data.success!==true)return json({error:data.error||"Unable to resolve link."},502);
   const mirrors=Array.isArray(data.mirrors)?data.mirrors:[];
   if(mirrors.length===1){const m=mirrors[0];return json({resolvedUrl:m.directDownloadUrl||m.url,directDownloadUrl:m.directDownloadUrl,mirrors});}
   if(mirrors.length>1)return json({resolvedUrls:mirrors.map((m:any)=>({name:m.name||m.server||"Mirror",url:m.directDownloadUrl||m.url,originalMirrorUrl:m.url,directDownloadUrl:m.directDownloadUrl,server:m.server,episode:m.episode,episodeName:m.episodeName})),isSeries:Boolean(data.isSeries),totalEpisodes:data.totalEpisodes,episodes:data.episodes,mirrors});
   return json({resolvedUrl:target.toString()});
  }catch(error){return json({error:error instanceof Error?error.message:"Resolver unavailable.",originalUrl:raw},502);}
 }
 if(p==="/api/"||p==="/api"||p==="/api/docs")return json({name:"Tgmovie Universal Media API",version:"1.0.0",description:"Search the imported Hollywood and Bollywood catalogues, inspect titles, and resolve supported Nexdrive links.",cors:"Enabled",endpoints:{search:{path:"/api/search",method:"GET",parameters:["q","source=all|hollywood|bollywood","page","random"]},details:{path:"/api/details?url=tgmovie://{source}/{id}",method:"GET"},unified:{path:"/api/unified",aliases:["/api/v1/unified","/api/v1/media","/api/v1/search","/api/v1"],method:"GET",parameters:["q","source","category","type","page","limit","id"]},nexdrive:{path:"/api/nexdrive/solve",methods:["GET","POST"],parameters:["url","deep"]},resolveLink:{path:"/api/resolve-link?url={https_url}",method:"GET"},health:{path:"/api/health",method:"GET"},jsonSearch:{path:"/api/json/search?q={query}&source=hollywood",method:"GET"},jsonMovie:{path:"/api/json/movie/{id}?source=hollywood",method:"GET"}}});
 if(p==="/api/json/search"&&req.method==="GET"){
  const q=(u.searchParams.get("q")||"").trim().slice(0,100),source=(u.searchParams.get("source")||"all").toLowerCase();
  const category=source==="vegamovies"?"hollywood":source==="rogmovies"?"bollywood":source;
  if(!["hollywood","bollywood"].includes(category))return json({error:"This Tgmovie build supports Hollywood and Bollywood sources only."},400);
  const rows=await env.DB.prepare("SELECT source_id AS id,title,poster_url AS poster,release_year AS year,content_type AS mediaType,rating,quality,imdb_id AS imdbId FROM titles WHERE source_category=? AND (?='' OR title LIKE '%'||?||'%' OR source_id LIKE '%'||?||'%') ORDER BY created_at DESC LIMIT 200").bind(category,q,q,q).all<any>();
  return json({results:(rows.results||[]).map((x:any)=>({...x,thumbnail:x.poster||""})),total:(rows.results||[]).length});
 }
 const jsonMovie=p.startsWith("/api/json/movie/")?p.slice("/api/json/movie/".length):"";
 if(jsonMovie&&req.method==="GET"){
  const source=(u.searchParams.get("source")||"hollywood").toLowerCase(),category=source==="vegamovies"?"hollywood":source==="rogmovies"?"bollywood":source;
  if(!["hollywood","bollywood"].includes(category))return json({error:"This Tgmovie build supports Hollywood and Bollywood sources only."},400);
  let sourceId="";try{sourceId=decodeURIComponent(jsonMovie);}catch{return json({error:"Invalid movie id."},400);}const title=await env.DB.prepare("SELECT id,source_id,title,poster_url,release_year,content_type,synopsis,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality FROM titles WHERE source_category=? AND source_id=?").bind(category,sourceId).first<any>();
  if(!title)return json({error:"Movie not found in imported catalogue."},404);
  const links=await env.DB.prepare("SELECT quality AS label,url,quality,language AS audio,source_label AS server,episode_id FROM media_links WHERE title_id=? ORDER BY quality").bind(title.id).all<any>();
  return json({...title,imdbId:title.imdb_id,downloadLinks:links.results||[],screenshots:stringArray(title.screenshots_json),genres:stringArray(title.genres_json)});
 }
 if(p==="/api/github/info"&&req.method==="GET"){
  const rows=await env.DB.prepare("SELECT source_category,COUNT(*) AS total FROM titles GROUP BY source_category").all<{source_category:string;total:number}>();
  const counts={hollywood:0,bollywood:0,total:0};for(const row of rows.results||[]){if(row.source_category==="hollywood")counts.hollywood=Number(row.total);if(row.source_category==="bollywood")counts.bollywood=Number(row.total);}
  counts.total=counts.hollywood+counts.bollywood;
  const sync=await env.DB.prepare("SELECT MAX(imported_at) AS lastSynced FROM catalog_sync_state").first<{lastSynced:string|null}>();
  return json({repo:"7xmovies/database",url:"https://github.com/7xmovies/database",branch:"main",rawUrl:"https://raw.githubusercontent.com/7xmovies/database/main",counts,lastSynced:sync?.lastSynced||null});
 }
 if(p==="/api/health")return json({ok:true,service:"tgmovie"});
 if(["/api/unified","/api/v1/unified","/api/v1/media","/api/v1/search","/api/v1"].includes(p))return unifiedApi(req,env.DB);
 if(p==="/api/search"&&req.method==="GET"){
  const q=(u.searchParams.get("q")||"").trim().slice(0,100),source=(u.searchParams.get("source")||"all").toLowerCase(),category=(u.searchParams.get("category")||"").trim().slice(0,60);
  if(!["all","hollywood","bollywood"].includes(source))return json({error:"source must be all, hollywood, or bollywood."},400);
  const page=Math.max(1,Math.min(10000,Number(u.searchParams.get("page")||1)||1)),limit=24,random=u.searchParams.get("random")==="true";
  const where="(?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='all' OR source_category=?) AND (?='' OR EXISTS (SELECT 1 FROM json_each(titles.genres_json) AS genre WHERE lower(genre.value)=lower(?)))";
  const binds=[q,q,q,source,source,category,category];
  const totalRow=await env.DB.prepare("SELECT COUNT(*) AS total FROM titles WHERE "+where).bind(...binds).first<{total:number}>();
  const order=random?"RANDOM()":"COALESCE(release_year,0) DESC,title COLLATE NOCASE";
  const rows=await env.DB.prepare("SELECT source_id,source_category,title,poster_url,release_year,content_type,rating,quality,imdb_id FROM titles WHERE "+where+" ORDER BY "+order+" LIMIT ? OFFSET ?").bind(...binds,limit,(page-1)*limit).all<any>();
  const total=Number(totalRow?.total||0);
  const results=(rows.results||[]).filter((x:any)=>x.source_id&&x.source_category).map((x:any)=>({id:String(x.source_id),title:x.title,thumbnail:x.poster_url||"",link:"tgmovie://"+x.source_category+"/"+encodeURIComponent(String(x.source_id)),source:x.source_category,category:x.source_category,rating:x.rating,year:x.release_year?String(x.release_year):"",mediaType:x.content_type,isSeries:x.content_type==="series",quality:x.quality,imdbId:x.imdb_id}));
  return json({results,page,total,hasMore:page*limit<total});
 }
 if(p==="/api/details"&&req.method==="GET"){
  const raw=u.searchParams.get("url")||"";
  if(!raw.startsWith("tgmovie://"))return json({error:"Invalid Tgmovie title reference."},400);
  const parts=raw.slice(10).split("/"),source=parts.shift()||"";
  if(source!=="hollywood"&&source!=="bollywood")return json({error:"Invalid catalogue source."},400);
  let sourceId="";try{sourceId=decodeURIComponent(parts.join("/"));}catch{return json({error:"Invalid title reference."},400);}
  const title=await env.DB.prepare("SELECT id,source_id,source_category,title,synopsis,poster_url,release_year,content_type,tmdb_id,rating,genres_json,screenshots_json,imdb_id,quality FROM titles WHERE source_category=? AND source_id=?").bind(source,sourceId).first<any>();
  if(!title)return json({error:"Title not found. Try syncing the catalogue from the Telegram bot."},404);
  const links=await env.DB.prepare("SELECT l.id,l.quality,l.language,l.format,l.source_label,l.url,e.episode_number,s.season_number FROM media_links l LEFT JOIN episodes e ON e.id=l.episode_id LEFT JOIN seasons s ON s.id=e.season_id WHERE l.title_id=? ORDER BY COALESCE(s.season_number,0),COALESCE(e.episode_number,0),l.quality").bind(title.id).all<any>();
  const downloadLinks=(links.results||[]).map((x:any)=>({id:x.id,label:x.season_number?"Season "+x.season_number+" · Episode "+x.episode_number:x.quality,quality:x.quality,url:x.url,audio:x.language,server:x.source_label,season:x.season_number,episode:x.episode_number}));
  return json({details:{id:title.source_id,title:title.title,thumbnail:title.poster_url||"",screenshots:stringArray(title.screenshots_json),genres:stringArray(title.genres_json),description:title.synopsis||"",overview:title.synopsis||"",rating:title.rating,year:title.release_year?String(title.release_year):"",quality:title.quality,imdbId:title.imdb_id,isSeries:title.content_type==="series",tmdbId:title.tmdb_id,downloadLinks}});
 }

 if(p==="/api/titles"&&req.method==="GET"){
  const q=(u.searchParams.get("q")||"").trim().slice(0,100),type=u.searchParams.get("type")||"",cat=u.searchParams.get("category")||"",page=Math.max(1,Number(u.searchParams.get("page")||1));
  const rows=await env.DB.prepare("SELECT id,slug,title,synopsis,poster_url,release_year,content_type,category,language,rating FROM titles WHERE (?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='' OR content_type=?) AND (?='' OR category=?) ORDER BY created_at DESC LIMIT 24 OFFSET ?").bind(q,q,q,type,type,cat,cat,(page-1)*24).all();
  const cats=await env.DB.prepare("SELECT DISTINCT category FROM titles WHERE category IS NOT NULL AND category<>'' ORDER BY category").all();
  return json({items:rows.results,categories:cats.results,page,limit:24});
 }
 const titleMatch=p.match(/^\/api\/titles\/(\d+)$/);
 if(titleMatch&&req.method==="GET"){
  const id=Number(titleMatch[1]),title=await env.DB.prepare("SELECT * FROM titles WHERE id=?").bind(id).first();
  if(!title)return json({error:"Title not found"},404);
  const links=await env.DB.prepare("SELECT id,title_id,episode_id,quality,language,format,source_label,url FROM media_links WHERE title_id=? AND episode_id IS NULL ORDER BY quality").bind(id).all();
  const seasons=await env.DB.prepare("SELECT id,title_id,season_number,name FROM seasons WHERE title_id=? ORDER BY season_number").bind(id).all();
  const episodes=await env.DB.prepare("SELECT e.id,e.season_id,e.episode_number,e.title,e.synopsis FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE s.title_id=? ORDER BY s.season_number,e.episode_number").bind(id).all();
  return json({title,links:links.results,seasons:seasons.results,episodes:episodes.results});
 }
 const epMatch=p.match(/^\/api\/episodes\/(\d+)\/links$/);
 if(epMatch&&req.method==="GET"){const r=await env.DB.prepare("SELECT id,quality,language,format,source_label,url FROM media_links WHERE episode_id=? ORDER BY quality").bind(Number(epMatch[1])).all();return json({links:r.results});}
 if(p.startsWith("/api/admin/")&&req.method==="POST"){
  const access=await admin(req,env);if(access==="invalid_session")return json({error:"Telegram session could not be verified. Close the Mini App and reopen it using the bot /start button."},401);if(access==="not_admin")return json({error:"This Telegram account is not listed as a Tgmovie admin."},403);
  const b=await req.json() as Record<string,any>;
  if(p==="/api/admin/import-plan"){
   try{return json({ok:true,categories:await getImportPlan(env.DB)});}
   catch(e){return json({error:e instanceof Error?e.message:"Unable to read catalog indexes"},502);}
  }
  if(p==="/api/admin/import-chunk"){
   const category=b.category,chunk=Number(b.chunk);
   if(!["hollywood","bollywood"].includes(category)||!Number.isInteger(chunk)||chunk<1)return json({error:"Valid category and positive chunk number required"},400);
   try{return json({ok:true,...await importChunk(env.DB,category as "hollywood"|"bollywood",chunk)});}
   catch(e){return json({error:e instanceof Error?e.message:"Catalog import failed"},502);}
  }
  if(p==="/api/admin/title"){
   if(!b.title||!["movie","series"].includes(b.content_type))return json({error:"Title and valid content_type are required"},400);
   const s=slug(String(b.slug||b.title));if(!s)return json({error:"Invalid slug"},400);
   const r=await env.DB.prepare("INSERT INTO titles(slug,title,synopsis,poster_url,release_year,content_type,category,language) VALUES(?,?,?,?,?,?,?,?)").bind(s,String(b.title),String(b.synopsis||""),b.poster_url||null,Number(b.release_year)||null,b.content_type,String(b.category||"Other"),String(b.language||"Unknown")).run();
   return json({ok:true,id:r.meta.last_row_id},201);
  }
  if(p==="/api/admin/season"){
   const tid=Number(b.title_id),n=Number(b.season_number);if(!tid||!Number.isInteger(n)||n<1)return json({error:"Valid title_id and season_number required"},400);
   const exists=await env.DB.prepare("SELECT id FROM titles WHERE id=? AND content_type='series'").bind(tid).first();if(!exists)return json({error:"Series not found"},404);
   const r=await env.DB.prepare("INSERT INTO seasons(title_id,season_number,name) VALUES(?,?,?)").bind(tid,n,String(b.name||"")).run();return json({ok:true,id:r.meta.last_row_id},201);
  }
  if(p==="/api/admin/episode"){
   const sid=Number(b.season_id),n=Number(b.episode_number);if(!sid||!Number.isInteger(n)||n<1)return json({error:"Valid season_id and episode_number required"},400);
   const r=await env.DB.prepare("INSERT INTO episodes(season_id,episode_number,title,synopsis) VALUES(?,?,?,?)").bind(sid,n,String(b.title||""),String(b.synopsis||"")).run();return json({ok:true,id:r.meta.last_row_id},201);
  }
  if(p==="/api/admin/link"){
   const tid=Number(b.title_id)||null,eid=Number(b.episode_id)||null;if((!tid&&!eid)||(tid&&eid))return json({error:"Provide exactly one of title_id or episode_id"},400);
   try{const x=new URL(String(b.url));if(x.protocol!=="https:")throw new Error();}catch{return json({error:"A valid HTTPS link is required"},400);}
   let parentTitleId=tid;if(eid){const parent=await env.DB.prepare("SELECT s.title_id FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE e.id=?").bind(eid).first<{title_id:number}>();if(!parent)return json({error:"Episode not found"},404);parentTitleId=parent.title_id;}
   const r=await env.DB.prepare("INSERT INTO media_links(title_id,episode_id,quality,language,format,source_label,url) VALUES(?,?,?,?,?,?,?)").bind(parentTitleId,eid,String(b.quality||"720p"),String(b.language||"Unknown"),String(b.format||"Unknown"),String(b.source_label||"Source"),String(b.url)).run();return json({ok:true,id:r.meta.last_row_id},201);
  }
 }
 if(p==="/api/send-links"&&req.method==="POST"){
  const user=await validateInitData(req.headers.get("x-telegram-init-data")||"",env.BOT_TOKEN||"");if(!user)return json({error:"Invalid Telegram session"},401);
  const b=await req.json() as {linkIds?:number[]};const ids=[...new Set((b.linkIds||[]).map(Number).filter(x=>Number.isInteger(x)&&x>0))].slice(0,10);if(!ids.length)return json({error:"Select at least one link"},400);
  const marks=ids.map(()=>"?").join(",");const rows=await env.DB.prepare("SELECT l.quality,l.language,l.format,l.source_label,l.url,COALESCE(t.title,e.title,'Episode') title,e.episode_number,s.season_number FROM media_links l LEFT JOIN titles t ON t.id=l.title_id LEFT JOIN episodes e ON e.id=l.episode_id LEFT JOIN seasons s ON s.id=e.season_id WHERE l.id IN ("+marks+")").bind(...ids).all<any>();
  if(!rows.results.length)return json({error:"No matching links found"},404);
  const message=rows.results.map((x:any)=>"🎬 "+x.title+(x.season_number?"\nSeason "+x.season_number+" · Episode "+x.episode_number:"")+"\n"+x.quality+" · "+x.language+" · "+x.format+"\n"+x.source_label+"\n"+x.url).join("\n\n");
  await tg(env,"sendMessage",{chat_id:user.userId,text:message,disable_web_page_preview:true});return json({ok:true,sent:rows.results.length});
 }
 return json({error:"Not found"},404);
}
async function runBotCatalogSync(env:Env,chatId:number){
 try{
  const plan=await getImportPlan(env.DB);
  const jobs=(["hollywood","bollywood"] as const).flatMap(category=>plan[category].map(chunk=>({category,chunk})));
  if(!jobs.length){await tg(env,"sendMessage",{chat_id:chatId,text:"✅ Tgmovie catalog is already up to date."});return;}
  await tg(env,"sendMessage",{chat_id:chatId,text:"🔄 Catalog sync started. "+jobs.length+" chunks queued. I'll send the result when it finishes."});
  let titles=0,links=0,done=0,failed=0;
  for(const job of jobs){
   try{const result=await importChunk(env.DB,job.category,job.chunk);titles+=result.imported;links+=result.linksImported;done++;}
   catch(error){failed++;await tg(env,"sendMessage",{chat_id:chatId,text:"⚠️ Failed "+job.category+" chunk "+job.chunk+": "+(error instanceof Error?error.message:"Unknown error")});}
  }
  await tg(env,"sendMessage",{chat_id:chatId,text:"🏁 Catalog sync finished.\nChunks: "+done+"/"+jobs.length+" successful\nTitles processed: "+titles+"\nLinks imported: "+links+"\nFailed chunks: "+failed});
 }catch(error){await tg(env,"sendMessage",{chat_id:chatId,text:"❌ Catalog sync could not start: "+(error instanceof Error?error.message:"Unknown error")});}
}
export default {async fetch(req:Request,env:Env,ctx:ExecutionContext):Promise<Response>{
 const u=new URL(req.url);
 try{
  if(u.pathname==="/telegram/setup"&&req.method==="GET"){
   if(!env.BOT_TOKEN||!env.TELEGRAM_WEBHOOK_SECRET)return json({ok:false,error:"Bot configuration is incomplete"},503);
   const webhookUrl=new URL("/telegram/webhook",env.APP_URL||u.origin).toString();
   const info=await tg(env,"getWebhookInfo",{});const current=(info as any).result||{};
   if(current.url!==webhookUrl)await tg(env,"setWebhook",{url:webhookUrl,secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:["message"],drop_pending_updates:false});
   const verified=await tg(env,"getWebhookInfo",{});const state=(verified as any).result||{};
   return json({ok:state.url===webhookUrl,configured:state.url===webhookUrl,pending_update_count:Number(state.pending_update_count||0),last_error_date:state.last_error_date||null,last_error_message:state.last_error_message||null});
  }
  if(u.pathname.startsWith("/api/"))return await api(req,env);
  if(u.pathname==="/telegram/webhook"&&req.method==="POST"){
   if(!env.TELEGRAM_WEBHOOK_SECRET||req.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET)return new Response("Unauthorized",{status:401});
   const update=await req.json() as any,m=update.message;
   if(m?.text?.startsWith("/start"))await tg(env,"sendMessage",{chat_id:m.chat.id,text:"Welcome to Tgmovie. Browse your catalog below.",reply_markup:{inline_keyboard:[[{text:"Open catalog",web_app:{url:env.APP_URL||u.origin}}]]}});
   else if(m?.text?.split(/\s+/)[0].split("@")[0]==="/sync"){
    const senderId=String(m.from?.id||"");const admins=(env.ADMIN_IDS||"").split(",").map(x=>x.trim()).filter(Boolean);
    if(!admins.includes(senderId))await tg(env,"sendMessage",{chat_id:m.chat.id,text:"⛔ You are not authorized to sync the catalog."});
    else{await tg(env,"sendMessage",{chat_id:m.chat.id,text:"✅ Admin verified. Preparing catalog sync…"});ctx.waitUntil(runBotCatalogSync(env,m.chat.id));}
   }else if(m?.text?.startsWith("/search"))await tg(env,"sendMessage",{chat_id:m.chat.id,text:"Open Tgmovie and search the catalog."});
   return json({ok:true});
  }
  return env.ASSETS.fetch(req);
 }catch(error){return json({error:error instanceof Error?error.message:"Internal error"},500);}
}};
