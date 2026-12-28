import { useEffect, useMemo, useState } from "react";
type LinkItem={id:number;quality:string;language:string;format:string;source_label:string;url:string};
type Title={id:number;slug:string;title:string;synopsis:string;poster_url:string|null;release_year:number|null;content_type:"movie"|"series";category:string;language:string};
type Season={id:number;season_number:number;name:string|null}; type Episode={id:number;season_id:number;episode_number:number;title:string|null;synopsis:string};
type Detail={title:Title;links:LinkItem[];seasons:Season[];episodes:Episode[]};
declare global{interface Window{Telegram?:{WebApp?:{ready():void;expand():void;initData:string}}}}
const api=async(path:string,init?:RequestInit)=>{const r=await fetch(path,{...init,headers:{"content-type":"application/json","x-telegram-init-data":window.Telegram?.WebApp?.initData||"",...(init?.headers||{})}});const d:any=await r.json();if(!r.ok)throw new Error(d.error||"Request failed");return d;};
export default function App(){
 const [query,setQuery]=useState(""),[type,setType]=useState(""),[category,setCategory]=useState(""),[items,setItems]=useState<Title[]>([]),[categories,setCategories]=useState<string[]>([]),[detail,setDetail]=useState<Detail|null>(null),[episodeLinks,setEpisodeLinks]=useState<Record<number,LinkItem[]>>({}),[selected,setSelected]=useState<number[]>([]),[error,setError]=useState(""),[busy,setBusy]=useState(false),[page,setPage]=useState(1),[syncing,setSyncing]=useState(false),[syncStatus,setSyncStatus]=useState("");
 useEffect(()=>{window.Telegram?.WebApp?.ready();window.Telegram?.WebApp?.expand();},[]);
 useEffect(()=>{const t=setTimeout(()=>{api("/api/titles?q="+encodeURIComponent(query)+"&type="+type+"&category="+encodeURIComponent(category)+"&page="+page).then(d=>{setItems(d.items);setCategories((d.categories||[]).map((x:any)=>x.category).filter(Boolean));setError("")}).catch((e:any)=>setError(e.message));},200);return()=>clearTimeout(t)},[query,type,category,page]);
 const groups=useMemo(()=>detail?.seasons.map(s=>({...s,episodes:detail.episodes.filter(e=>e.season_id===s.id)}))||[],[detail]);
 async function openTitle(item:Title){setBusy(true);setError("");setSelected([]);setEpisodeLinks({});try{setDetail(await api("/api/titles/"+item.id))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function loadEpisode(id:number){try{const d=await api("/api/episodes/"+id+"/links");setEpisodeLinks(p=>({...p,[id]:d.links}))}catch(e){setError((e as Error).message)}}
 function toggle(id:number){setSelected(p=>p.includes(id)?p.filter(x=>x!==id):[...p,id])}
 async function send(){setBusy(true);try{await api("/api/send-links",{method:"POST",body:JSON.stringify({linkIds:selected})});setSelected([]);alert("Selected links sent to your Telegram chat.")}catch(e){setError((e as Error).message)}finally{setBusy(false)}}
 async function syncCatalog(){
  setSyncing(true);setSyncStatus("Reading catalog indexes…");setError("");
  try{
   const plan=await api("/api/admin/import-plan",{method:"POST",body:"{}"});
   const jobs=Object.entries(plan.categories||{}).flatMap(([category,chunks])=>(chunks as number[]).map(chunk=>({category,chunk})));
   if(!jobs.length){setSyncStatus("No catalog chunks found.");return;}
   let done=0;
   for(const job of jobs){
    const result=await api("/api/admin/import-chunk",{method:"POST",body:JSON.stringify(job)});
    done++;
    setSyncStatus("Imported "+done+"/"+jobs.length+" chunks · "+job.category+" #"+job.chunk+" · "+result.imported+" titles / "+result.linksImported+" links");
   }
   const refreshed=await api("/api/titles?q="+encodeURIComponent(query)+"&type="+type+"&category="+encodeURIComponent(category)+"&page="+page);
   setItems(refreshed.items);setCategories((refreshed.categories||[]).map((x:any)=>x.category).filter(Boolean));
   setSyncStatus("Sync complete · "+jobs.length+" chunks imported.");
  }catch(e){setError((e as Error).message);setSyncStatus("Catalog sync stopped.");}
  finally{setSyncing(false);}
 }
 const linkRow=(l:LinkItem)=><label className="link" key={l.id}><input type="checkbox" checked={selected.includes(l.id)} onChange={()=>toggle(l.id)}/><span><b>{l.quality}</b><small>{l.language} · {l.format} · {l.source_label}</small></span><a href={l.url} target="_blank" rel="noreferrer">Open ↗</a></label>;
 return <main className="shell"><header className="top"><div className="brand"><span className="logo">▶</span><div><b>Tgmovie</b><small>Your media library</small></div></div><span className="pill">TELEGRAM MINI APP</span></header>
 <section className="admin-sync"><b>Admin · Catalog setup</b><small>Empty catalog? Start the import here.</small><button className="outline" disabled={syncing} onClick={syncCatalog}>{syncing?"Syncing catalog…":"Sync 7xmovies catalog"}</button>{syncStatus&&<small>{syncStatus}</small>}</section>
 {detail?<section className="detail"><button className="back" onClick={()=>setDetail(null)}>← Back to catalog</button><div className="hero">{detail.title.poster_url&&<img src={detail.title.poster_url} alt=""/>}<div><span className="eyebrow">{detail.title.content_type} {detail.title.release_year||""}</span><h1>{detail.title.title}</h1><p>{detail.title.synopsis||"No description available."}</p></div></div>
 {detail.title.content_type==="series"&&<section className="section"><h2>Seasons & episodes</h2>{groups.map(s=><div className="season" key={s.id}><h3>Season {s.season_number}{s.name?" — "+s.name:""}</h3>{s.episodes.map(ep=><div className="episode" key={ep.id}><div><b>Episode {ep.episode_number}</b><small>{ep.title||ep.synopsis||"Episode"}</small></div><button className="outline" onClick={()=>loadEpisode(ep.id)}>View links</button>{episodeLinks[ep.id]&&<div className="links">{episodeLinks[ep.id].map(linkRow)}</div>}</div>)}</div>)}</section>}
 {detail.links.length>0&&<section className="section"><h2>Title links</h2><div className="links">{detail.links.map(linkRow)}</div></section>}
 {detail.title.content_type==="series"&&!groups.length&&<p className="empty">No seasons have been added yet.</p>}{selected.length>0&&<button className="send" disabled={busy} onClick={send}>Send {selected.length} selected link(s) to Telegram</button>}</section>:
 <><section className="intro"><span className="eyebrow">DISCOVER YOUR NEXT WATCH</span><h1>Find your<br/><em>next favourite.</em></h1><p>Browse movies and series by category, season, episode and quality.</p></section><div className="search"><span>⌕</span><input value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="Search movies and series…"/></div>
 <div className="filters"><button className={!type?"active":""} onClick={()=>setType("")}>All</button><button className={type==="movie"?"active":""} onClick={()=>setType("movie")}>Movies</button><button className={type==="series"?"active":""} onClick={()=>setType("series")}>Series</button><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All categories</option>{categories.map(c=><option key={c}>{c}</option>)}</select></div>
 <div className="catalog-head"><h2>Catalog</h2><span>{items.length} results</span></div>{error&&<p className="error">{error}</p>}{busy&&<p className="muted">Loading…</p>}<div className="grid">{items.map(item=><button className="card" key={item.id} onClick={()=>openTitle(item)}><div className="poster">{item.poster_url?<img src={item.poster_url} alt=""/>:<span>▶</span>}<small>{item.content_type}</small></div><div className="card-info"><b>{item.title}</b><small>{item.release_year||"Year unknown"} · {item.category||"Uncategorized"}</small></div></button>)}</div>{!items.length&&!busy&&<div className="empty">No titles found. Add catalog entries using the admin API.</div>}<div className="pagination"><button disabled={page===1} onClick={()=>setPage(p=>p-1)}>Previous</button><span>Page {page}</span><button disabled={items.length<24} onClick={()=>setPage(p=>p+1)}>Next</button></div></>}
 {error&&detail&&<p className="error">{error}</p>}<footer>Only media and links you are authorized to distribute.</footer></main>;
}