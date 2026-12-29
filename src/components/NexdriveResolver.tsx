import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Download, ExternalLink, Loader2, Search } from 'lucide-react';

type Mirror = {
  name: string;
  server: string;
  url: string;
  episode?: number;
  episodeName?: string;
  directDownloadUrl?: string;
};
type Episode = { episodeName: string; episodeNumber: number; mirrors: Mirror[] };
type ResolverResult = {
  success: boolean;
  inputUrl: string;
  title?: string;
  isSeries?: boolean;
  totalMirrors?: number;
  totalEpisodes?: number;
  episodes?: Episode[];
  mirrors?: Mirror[];
  error?: string;
};

export function NexdriveResolver() {
  const [input, setInput] = useState('');
  const [result, setResult] = useState<ResolverResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [openEpisodes, setOpenEpisodes] = useState<number[]>([]);

  const solve = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setResult(null);
    setOpenEpisodes([]);
    let parsed: URL;
    try {
      parsed = new URL(input.trim());
      if (parsed.protocol !== 'https:' || !/^nexdrive\.(beer|fit|click)$/i.test(parsed.hostname)) {
        throw new Error('Enter a valid HTTPS Nexdrive link.');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enter a valid Nexdrive link.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/nexdrive/solve?url=' + encodeURIComponent(parsed.toString()));
      const data = await response.json() as ResolverResult;
      if (!response.ok || !data.success) throw new Error(data.error || 'Nexdrive resolver failed.');
      setResult(data);
      if (data.episodes?.length) setOpenEpisodes([data.episodes[0].episodeNumber]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to resolve this link right now.');
    } finally {
      setLoading(false);
    }
  };

  const renderMirror = (mirror: Mirror, index: number) => (
    <div key={mirror.url + index} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3">
      <div className="min-w-0">
        <p className="font-semibold text-sm text-slate-900 dark:text-slate-100">{mirror.name || mirror.server || 'Download mirror'}</p>
        <p className="text-xs text-slate-500 mt-1">{mirror.server || 'External server'}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {mirror.directDownloadUrl && (
          <a href={mirror.directDownloadUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 py-2 text-xs font-semibold text-white">
            <Download className="w-3.5 h-3.5" /> Direct
          </a>
        )}
        <a href={mirror.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 px-3 py-2 text-xs font-semibold text-white">
          <ExternalLink className="w-3.5 h-3.5" /> Open mirror
        </a>
      </div>
    </div>
  );

  return (
    <section className="rounded-2xl border border-indigo-200 dark:border-indigo-500/30 bg-white dark:bg-slate-900/60 p-4 sm:p-5 space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Nexdrive Resolver</h2>
        <p className="text-sm text-slate-500 mt-1">Resolve a Nexdrive link and browse its available episode mirrors.</p>
      </div>
      <form onSubmit={solve} className="flex flex-col sm:flex-row gap-2">
        <input value={input} onChange={e => setInput(e.target.value)} type="url" placeholder="https://nexdrive.beer/..." className="min-w-0 flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-3 text-sm outline-none focus:border-indigo-500" required />
        <button type="submit" disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 px-5 py-3 text-sm font-semibold text-white">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          {loading ? 'Resolving…' : 'Resolve'}
        </button>
      </form>
      {error && <p role="alert" className="rounded-lg bg-red-500/10 border border-red-500/20 p-3 text-sm text-red-500">{error}</p>}
      {result && (
        <div className="space-y-4">
          <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/40 p-3">
            <h3 className="font-semibold text-slate-900 dark:text-white">{result.title || 'Resolved links'}</h3>
            <p className="text-xs text-slate-500 mt-1">{result.totalEpisodes || result.episodes?.length || 0} episodes · {result.totalMirrors || result.mirrors?.length || 0} mirrors</p>
          </div>
          {result.episodes?.length ? result.episodes.map(episode => {
            const open = openEpisodes.includes(episode.episodeNumber);
            return (
              <div key={episode.episodeNumber} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                <button type="button" onClick={() => setOpenEpisodes(current => open ? current.filter(n => n !== episode.episodeNumber) : [...current, episode.episodeNumber])} className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
                  <span className="font-semibold text-sm">{episode.episodeName || 'Episode ' + episode.episodeNumber}<span className="ml-2 text-xs font-normal text-slate-500">{episode.mirrors.length} mirrors</span></span>
                  {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </button>
                {open && <div className="grid gap-2 border-t border-slate-200 dark:border-slate-700 p-3">{episode.mirrors.map(renderMirror)}</div>}
              </div>
            );
          }) : (result.mirrors || []).map(renderMirror)}
        </div>
      )}
    </section>
  );
}
