import { useEffect, useMemo, useState } from "react";

type LinkItem = { id:number; quality:string; language:string; format:string; source_label:string; url:string };
type Title = { id:number; slug:string; title:string; synopsis:string; poster_url:string|null; release_year:number|null; content_type:"movie"|"series"; category:string; language:string; rating?:number|null };
type Season = { id:number; season_number:number; name:string|null };
type Episode = { id:number; season_id:number; episode_number:number; title:string|null; synopsis:string };
type Detail = { title:Title; links:LinkItem[]; seasons:Season[]; episodes:Episode[] };
declare global { interface Window { Telegram?: { WebApp?: { ready():void; expand():void; initData:string } } } }

const api = async (path:string, init?:RequestInit) => {
  const response = await fetch(path, { ...init, headers: { "content-type":"application/json", "x-telegram-init-data":window.Telegram?.WebApp?.initData||"", ...(init?.headers||{}) } });
  const data:any = await response.json();
  if (!response.ok) throw new Error(data.error || "Request failed");
  return data;
};
const readList = (key:string):number[] => { try { return JSON.parse(localStorage.getItem(key)||"[]"); } catch { return []; } };

export default function App() {
  const [query,setQuery] = useState("");
  const [type,setType] = useState("");
  const [category,setCategory] = useState("");
  const [items,setItems] = useState<Title[]>([]);
  const [savedItems,setSavedItems] = useState<Title[]>([]);
  const [categories,setCategories] = useState<string[]>([]);
  const [detail,setDetail] = useState<Detail|null>(null);
  const [episodeLinks,setEpisodeLinks] = useState<Record<number,LinkItem[]>>({});
  const [selected,setSelected] = useState<number[]>([]);
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const [page,setPage] = useState(1);
  const [tab,setTab] = useState<"discover"|"saved">("discover");
  const [watchlist,setWatchlist] = useState<number[]>(()=>readList("tgmovie-watchlist"));
  const [recent,setRecent] = useState<number[]>(()=>readList("tgmovie-recent"));
  const [theme,setTheme] = useState<"dark"|"light">(()=>localStorage.getItem("tgmovie-theme")==="light"?"light":"dark");
  const [sort,setSort] = useState("newest");

  useEffect(()=>{ window.Telegram?.WebApp?.ready(); window.Telegram?.WebApp?.expand(); },[]);
  useEffect(()=>{ localStorage.setItem("tgmovie-watchlist",JSON.stringify(watchlist)); },[watchlist]);
  useEffect(()=>{ if(tab!=="saved")return; let active=true; Promise.all(watchlist.map(id=>api("/api/titles/"+id).then(data=>data.title as Title).catch(()=>null))).then(rows=>{if(active)setSavedItems(rows.filter(Boolean) as Title[])}); return ()=>{active=false}; },[tab,watchlist]);
  useEffect(()=>{ localStorage.setItem("tgmovie-recent",JSON.stringify(recent)); },[recent]);
  useEffect(()=>{ localStorage.setItem("tgmovie-theme",theme); document.documentElement.dataset.theme=theme; },[theme]);
  useEffect(()=>{
    const timer=setTimeout(()=>{
      setBusy(true);
      api("/api/titles?q="+encodeURIComponent(query)+"&type="+type+"&category="+encodeURIComponent(category)+"&page="+page)
        .then(data=>{setItems(data.items||[]);setCategories((data.categories||[]).map((x:any)=>x.category).filter(Boolean));setError("");})
        .catch((e:Error)=>setError(e.message))
        .finally(()=>setBusy(false));
    },220);
    return ()=>clearTimeout(timer);
  },[query,type,category,page]);

  const visibleItems=useMemo(()=>{
    let list=tab==="saved"?savedItems:items;
    return [...list].sort((a,b)=>sort==="oldest"?(a.release_year||0)-(b.release_year||0):sort==="title"?a.title.localeCompare(b.title):(b.release_year||0)-(a.release_year||0));
  },[items,savedItems,tab,sort]);
  const groups=useMemo(()=>detail?.seasons.map(season=>({...season,episodes:detail.episodes.filter(ep=>ep.season_id===season.id)}))||[],[detail]);

  async function openTitle(item:Title) {
    setBusy(true);setError("");setSelected([]);setEpisodeLinks({});
    try { setDetail(await api("/api/titles/"+item.id));setRecent(old=>[item.id,...old.filter(id=>id!==item.id)].slice(0,20)); }
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  async function loadEpisode(id:number) {
    try { const data=await api("/api/episodes/"+id+"/links");setEpisodeLinks(old=>({...old,[id]:data.links||[]})); }
    catch(e){setError((e as Error).message);}
  }
  function toggleWatchlist(id:number) { setWatchlist(old=>old.includes(id)?old.filter(x=>x!==id):[id,...old]); }
  function toggleLink(id:number) { setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]); }
  async function sendLinks() {
    setBusy(true);
    try { await api("/api/send-links",{method:"POST",body:JSON.stringify({linkIds:selected})});setSelected([]);alert("Selected links sent to your Telegram chat."); }
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  function randomTitle() {
    if(!items.length)return;
    const item=items[Math.floor(Math.random()*items.length)];
    void openTitle(item);
  }
  const linkRow=(link:LinkItem)=><label className="link-row" key={link.id}>
    <input type="checkbox" checked={selected.includes(link.id)} onChange={()=>toggleLink(link.id)}/>
    <span className="link-meta"><b>{link.quality}</b><small>{link.language} · {link.format} · {link.source_label}</small></span>
    <a href={link.url} target="_blank" rel="noreferrer">Open ↗</a>
  </label>;

  return <main className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={()=>{setDetail(null);setTab("discover");}}><span className="brand-mark">▶</span><span><b>Tgmovie</b><small>Your media library</small></span></button>
      <div className="top-actions"><span className="telegram-tag">TELEGRAM MINI APP</span><button className="icon-button" aria-label="Toggle theme" onClick={()=>setTheme(theme==="dark"?"light":"dark")}>{theme==="dark"?"☀":"☾"}</button></div>
    </header>

    {detail ? <section className="detail-page">
      <button className="back-button" onClick={()=>setDetail(null)}>← Back to discover</button>
      <div className="detail-hero">
        <div className="detail-poster">{detail.title.poster_url?<img src={detail.title.poster_url} alt={detail.title.title}/>:<span>▶</span>}</div>
        <div className="detail-copy">
          <div className="eyebrow">{detail.title.content_type} · {detail.title.release_year||"Year unknown"} · {detail.title.category}</div>
          <h1>{detail.title.title}</h1>
          <p>{detail.title.synopsis||"No description available."}</p>
          <button className={watchlist.includes(detail.title.id)?"saved-button":"primary-button"} onClick={()=>toggleWatchlist(detail.title.id)}>{watchlist.includes(detail.title.id)?"✓ Saved to watchlist":"+ Add to watchlist"}</button>
        </div>
      </div>
      {detail.title.content_type==="series"&&<section className="content-section"><div className="section-heading"><h2>Seasons & episodes</h2><span>{detail.episodes.length} episodes</span></div>
        {groups.map(season=><div className="season-card" key={season.id}><h3>Season {season.season_number}{season.name?" · "+season.name:""}</h3>
          {season.episodes.map(ep=><div className="episode-row" key={ep.id}><div><b>Episode {ep.episode_number}</b><small>{ep.title||ep.synopsis||"Episode"}</small></div><button className="subtle-button" onClick={()=>loadEpisode(ep.id)}>{episodeLinks[ep.id]?"Refresh links":"View links"}</button>{episodeLinks[ep.id]&&<div className="link-list">{episodeLinks[ep.id].map(linkRow)}</div>}</div>)}
        </div>)}
        {!groups.length&&<p className="empty-state">No seasons have been added yet.</p>}
      </section>}
      {detail.links.length>0&&<section className="content-section"><div className="section-heading"><h2>Available links</h2><span>{detail.links.length} options</span></div><div className="link-list">{detail.links.map(linkRow)}</div></section>}
      {selected.length>0&&<button className="send-button" disabled={busy} onClick={sendLinks}>Send {selected.length} selected link(s) to Telegram</button>}
    </section> : <>
      <section className="hero-banner"><div className="eyebrow">YOUR PERSONAL MEDIA CATALOG</div><h1>Find your next<br/><em>favourite.</em></h1><p>Explore movies and series, save titles, and find the right version.</p>
        <div className="hero-actions"><button className="primary-button" onClick={randomTitle}>✦ Surprise me</button><span>Browse your collection</span></div>
      </section>
      <div className="search-bar"><span>⌕</span><input value={query} onChange={e=>{setQuery(e.target.value);setPage(1);}} placeholder="Search titles…"/>{query&&<button onClick={()=>setQuery("")}>×</button>}</div>
      <nav className="catalog-tabs"><button className={tab==="discover"?"selected":""} onClick={()=>setTab("discover")}>Discover</button><button className={tab==="saved"?"selected":""} onClick={()=>setTab("saved")}>♡ Watchlist <span>{watchlist.length}</span></button></nav>
      <div className="filter-bar">
        <div className="type-filters"><button className={!type?"selected":""} onClick={()=>{setType("");setPage(1);}}>All</button><button className={type==="movie"?"selected":""} onClick={()=>{setType("movie");setPage(1);}}>Movies</button><button className={type==="series"?"selected":""} onClick={()=>{setType("series");setPage(1);}}>Series</button></div>
        <select value={category} onChange={e=>{setCategory(e.target.value);setPage(1);}}><option value="">All sources</option>{categories.map(c=><option key={c} value={c}>{c}</option>)}</select>
      </div>
      <div className="catalog-heading"><div><div className="eyebrow">{tab==="saved"?"YOUR COLLECTION":"EXPLORE"}</div><h2>{tab==="saved"?"Watchlist":"Popular in your catalog"}</h2></div><select className="sort-select" value={sort} onChange={e=>setSort(e.target.value)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option></select></div>
      {error&&<p className="error-state">{error}</p>}
      {busy&&<p className="loading-state">Loading catalogue…</p>}
      <div className="movie-grid">{visibleItems.map(item=><article className="movie-card" key={item.id}>
        <button className="poster-button" onClick={()=>openTitle(item)}><div className="movie-poster">{item.poster_url?<img src={item.poster_url} alt={item.title} loading="lazy"/>:<span>▶</span>}<span className="type-chip">{item.content_type}</span></div></button>
        <button className="save-toggle" aria-label="Toggle watchlist" onClick={()=>toggleWatchlist(item.id)}>{watchlist.includes(item.id)?"♥":"♡"}</button>
        <button className="movie-info" onClick={()=>openTitle(item)}><b>{item.title}</b><small>{item.release_year||"Year unknown"} · {item.category||"Uncategorized"}</small></button>
      </article>)}</div>
      {!visibleItems.length&&!busy&&<div className="empty-state">{tab==="saved"?"Your watchlist is empty. Save titles with the heart button.":"No titles found. Try another search or category."}</div>}
      {tab==="discover"&&<div className="pagination"><button disabled={page===1||busy} onClick={()=>setPage(p=>p-1)}>← Previous</button><span>Page {page}</span><button disabled={items.length<24||busy} onClick={()=>setPage(p=>p+1)}>Next →</button></div>}
      {recent.length>0&&<p className="recent-note">Recently opened: {recent.length} {recent.length===1?"title":"titles"} saved on this device</p>}
    </>}
    {error&&detail&&<p className="error-state">{error}</p>}
    <footer className="app-footer">Tgmovie · Only media and links you are authorized to distribute.</footer>
  </main>;
}
