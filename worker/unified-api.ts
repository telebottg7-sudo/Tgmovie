type DB = D1Database;
const response = (data:unknown,status=200) => new Response(JSON.stringify(data),{status,headers:{
  "content-type":"application/json; charset=utf-8",
  "cache-control":status===200?"public, max-age=30, s-maxage=60":"no-store",
  "access-control-allow-origin":"*",
  "access-control-allow-methods":"GET,OPTIONS",
  "access-control-allow-headers":"content-type"
}});
const safeInt=(value:string|null,fallback:number,min:number,max:number)=>{const n=Number(value);return Number.isInteger(n)?Math.min(max,Math.max(min,n)):fallback;};

export async function unifiedApi(req:Request,db:DB):Promise<Response>{
  const url=new URL(req.url);
  if(req.method==="OPTIONS")return new Response(null,{headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,OPTIONS","access-control-allow-headers":"content-type"}});
  if(req.method!=="GET")return response({error:"Use GET for the public catalog API."},405);
  const id=url.searchParams.get("id");
  if(id){
    const numericId=Number(id);
    if(!Number.isInteger(numericId)||numericId<1)return response({error:"A positive numeric id is required."},400);
    const title=await db.prepare("SELECT id,slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,tmdb_id,rating FROM titles WHERE id=?").bind(numericId).first<any>();
    if(!title)return response({error:"Title not found."},404);
    const [links,seasons,episodes]=await Promise.all([
      db.prepare("SELECT id,quality,language,format,source_label,url FROM media_links WHERE title_id=? AND episode_id IS NULL ORDER BY quality").bind(numericId).all(),
      db.prepare("SELECT id,season_number,name FROM seasons WHERE title_id=? ORDER BY season_number").bind(numericId).all(),
      db.prepare("SELECT e.id,e.season_id,e.episode_number,e.title,e.synopsis FROM episodes e JOIN seasons s ON s.id=e.season_id WHERE s.title_id=? ORDER BY s.season_number,e.episode_number").bind(numericId).all()
    ]);
    return response({ok:true,kind:"detail",result:{...title,links:links.results,seasons:seasons.results,episodes:episodes.results}});
  }
  if(url.searchParams.has("url"))return response({error:"Direct URL resolution is not available. Use a catalog title id to retrieve authorized link records."},400);
  const query=(url.searchParams.get("q")||url.searchParams.get("query")||"").trim().slice(0,100);
  const source=(url.searchParams.get("source")||"all").toLowerCase();
  const category=url.searchParams.get("category")||"";
  const type=url.searchParams.get("type")||"";
  if(!["all","hollywood","bollywood"].includes(source))return response({error:"source must be all, hollywood, or bollywood."},400);
  if(type&&!["movie","series"].includes(type))return response({error:"type must be movie or series."},400);
  const page=safeInt(url.searchParams.get("page"),1,1,1000000);
  const limit=safeInt(url.searchParams.get("limit"),20,1,50);
  const sourceCategory=source==="all"?"":source==="hollywood"?"Hollywood":"Bollywood";
  const where="(?='' OR title LIKE '%'||?||'%' OR original_title LIKE '%'||?||'%') AND (?='' OR category=?) AND (?='' OR content_type=?) AND (?='' OR category=?)";
  const binds=[query,query,query,sourceCategory,sourceCategory,type,type,category,category];
  const totalRow=await db.prepare("SELECT COUNT(*) AS total FROM titles WHERE "+where).bind(...binds).first<{total:number}>();
  const rows=await db.prepare("SELECT id,slug,title,original_title,synopsis,poster_url,release_year,content_type,category,language,tmdb_id,rating FROM titles WHERE "+where+" ORDER BY COALESCE(release_year,0) DESC,title COLLATE NOCASE LIMIT ? OFFSET ?")
    .bind(...binds,limit,(page-1)*limit).all();
  const total=Number(totalRow?.total||0);
  const categories=await db.prepare("SELECT category,COUNT(*) AS count FROM titles GROUP BY category ORDER BY category").all();
  return response({ok:true,kind:"search",source,query,page,limit,total,totalPages:Math.ceil(total/limit),hasMore:page*limit<total,categories:categories.results,results:rows.results});
}
