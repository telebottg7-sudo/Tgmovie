import { useState } from 'react';
import { X, Play, Copy, Check, Code2 } from 'lucide-react';
import { toast } from 'sonner';

export function ApiDocsModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('Batman');
  const [source, setSource] = useState('hollywood');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState('');
  const [status, setStatus] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  if (!isOpen) return null;
  const endpoint = '/api/search?q=' + encodeURIComponent(query) + '&source=' + source + '&page=1';
  const run = async () => {
    setBusy(true); setResult(''); setStatus(null);
    try {
      const response = await fetch(endpoint);
      const body = await response.json();
      setStatus(response.status);
      setResult(JSON.stringify(body, null, 2));
    } catch (error) {
      setResult(error instanceof Error ? error.message : 'Request failed');
    } finally { setBusy(false); }
  };
  const copy = async (value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error('Clipboard access unavailable'); }
  };
  return <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/70 p-3 sm:p-6" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-label="Tgmovie API documentation" className="w-full max-w-3xl max-h-[90vh] overflow-y-auto rounded-2xl border border-slate-700 bg-slate-950 text-slate-100 shadow-2xl">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-slate-950 px-5 py-4">
        <div className="flex items-center gap-3"><Code2 className="h-5 w-5 text-indigo-400"/><div><h2 className="font-bold">Tgmovie API</h2><p className="text-xs text-slate-400">Developer reference and live tester</p></div></div>
        <button onClick={onClose} aria-label="Close API docs" className="rounded-lg p-2 hover:bg-slate-800"><X className="h-5 w-5"/></button>
      </header>
      <div className="space-y-5 p-5">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4"><h3 className="mb-2 font-semibold">Available endpoints</h3>
          <div className="space-y-2 text-sm">
            <p><code className="text-emerald-400">GET /api/search?q=...&source=hollywood&page=1</code><span className="block text-slate-400">Search the synced catalogue. Source: hollywood or bollywood.</span></p>
            <p><code className="text-emerald-400">GET /api/details?url=tgmovie://hollywood/ID</code><span className="block text-slate-400">Fetch title metadata and download links.</span></p>
            <p><code className="text-emerald-400">GET /api/nexdrive/solve?url=HTTPS_URL</code><span className="block text-slate-400">Resolve a supported Nexdrive link into mirrors and direct links when available.</span></p>
            <p><code className="text-emerald-400">POST /api/nexdrive/solve</code><span className="block text-slate-400">Accepts JSON with url and optional deep=false.</span></p>
            <p><code className="text-emerald-400">GET /api/resolve-link?url=HTTPS_URL</code><span className="block text-slate-400">Pirate69-compatible single-link resolver response.</span></p>
            <p><code className="text-emerald-400">GET /api/json/search · /api/json/movie/ID</code><span className="block text-slate-400">Compatibility endpoints for imported Hollywood and Bollywood records.</span></p>
            <p><code className="text-emerald-400">GET /api/unified · /api/v1/*</code><span className="block text-slate-400">Unified catalogue search and title lookup.</span></p>
            <p><code className="text-emerald-400">GET /api/health</code><span className="block text-slate-400">Check Worker health.</span></p>
          </div>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h3 className="mb-3 font-semibold">Live search tester</h3>
          <label className="mb-1 block text-xs text-slate-400">Search query</label><input value={query} onChange={e => setQuery(e.target.value)} className="mb-3 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm outline-none focus:border-indigo-500"/>
          <label className="mb-1 block text-xs text-slate-400">Catalogue</label><select value={source} onChange={e => setSource(e.target.value)} className="mb-3 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"><option value="hollywood">Hollywood</option><option value="bollywood">Bollywood</option><option value="all">All</option></select>
          <div className="flex flex-wrap items-center gap-2"><button onClick={run} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold hover:bg-indigo-500 disabled:opacity-50"><Play className="h-4 w-4"/>{busy ? 'Running…' : 'Run request'}</button><button onClick={() => copy(window.location.origin + endpoint)} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-sm hover:bg-slate-800">{copied ? <Check className="h-4 w-4"/> : <Copy className="h-4 w-4"/>}Copy URL</button><code className="break-all text-xs text-slate-400">{endpoint}</code></div>
          {result && <div className="mt-4"><div className="mb-2 text-xs text-slate-400">HTTP {status ?? '—'} · JSON response</div><pre className="max-h-72 overflow-auto rounded-lg bg-black p-3 text-xs text-emerald-300">{result}</pre></div>}
        </div>
        <p className="text-xs text-slate-500">Responses reflect the catalogue currently imported into Tgmovie D1. The API does not expose the source repository's unsupported catalogues.</p>
      </div>
    </section>
  </div>;
}
