import { useEffect, useState } from "react";

type LinkItem = { id: number; quality: string; language: string; format: string; source_label: string; url: string };
type Title = { id: number; slug: string; title: string; synopsis: string; poster_url: string | null; release_year: number | null; content_type: "movie" | "series"; category: string; language: string; links: LinkItem[] };

declare global { interface Window { Telegram?: { WebApp?: { ready: () => void; expand: () => void; initData: string; colorScheme?: string } } } }

export default function App() {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Title[]>([]);
  const [selected, setSelected] = useState<Title | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load(search = "") {
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/titles?q=${encodeURIComponent(search)}`);
      if (!response.ok) throw new Error("Could not load catalog");
      const data = await response.json() as { items: Title[] };
      setItems(data.items);
    } catch (e) { setError(e instanceof Error ? e.message : "Network error"); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    window.Telegram?.WebApp?.ready();
    window.Telegram?.WebApp?.expand();
    void load();
  }, []);

  async function sendToTelegram(link: LinkItem) {
    try {
      const response = await fetch("/api/send-link", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ initData: window.Telegram?.WebApp?.initData ?? "", linkId: link.id })
      });
      if (!response.ok) throw new Error("Could not send link. Open this app from the Telegram bot.");
      alert("Link sent to your Telegram chat.");
    } catch (e) { alert(e instanceof Error ? e.message : "Unable to send link"); }
  }

  return <main className="shell">
    <header><div className="brand">TG<span>MOVIE</span></div><p>Your catalog, organized.</p></header>
    <form className="search" onSubmit={e => { e.preventDefault(); void load(query); }}>
      <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search movies and series..." />
      <button type="submit">Search</button>
    </form>
    {error && <p className="error">{error}</p>}
    {busy && <p className="muted">Loading catalog…</p>}
    {selected ? <section className="detail">
      <button className="back" onClick={() => setSelected(null)}>← Back to catalog</button>
      <h2>{selected.title}</h2><p className="muted">{selected.release_year ?? "—"} · {selected.content_type} · {selected.category}</p>
      <p>{selected.synopsis || "No description available."}</p>
      <h3>Available links</h3>
      {selected.links.length ? selected.links.map(link => <article className="link" key={link.id}>
        <div><strong>{link.quality}</strong><small>{link.language} · {link.format} · {link.source_label}</small></div>
        <div className="actions"><a href={link.url} target="_blank" rel="noreferrer">Open</a><button onClick={() => void sendToTelegram(link)}>Send to Telegram</button></div>
      </article>) : <p className="muted">No links added yet.</p>}
    </section> : <section className="catalog">
      <div className="section-title"><h2>Explore</h2><span>{items.length} titles</span></div>
      <div className="grid">{items.map(item => <button className="tile" key={item.id} onClick={() => setSelected(item)}>
        {item.poster_url ? <img src={item.poster_url} alt="" loading="lazy" /> : <div className="poster-placeholder">TG</div>}
        <strong>{item.title}</strong><small>{item.release_year ?? "—"} · {item.content_type}</small>
      </button>)}</div>
      {!busy && !items.length && <p className="empty">No titles found. Add authorized catalog entries through the admin API.</p>}
    </section>}
    <footer>Only content you own or are authorized to share.</footer>
  </main>;
}