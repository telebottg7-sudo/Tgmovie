import React, { useMemo, useState } from 'react';
import { Download, ExternalLink, Loader2, ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import type { DownloadLink } from '../types';

type Mirror = { name?: string; url: string; directDownloadUrl?: string; server?: string; episode?: number; episodeName?: string };
type ResolveResponse = { success?: boolean; error?: string; mirrors?: Mirror[]; episodes?: Array<{ episodeName?: string; episodeNumber?: number; mirrors?: Mirror[] }> };

function providerLabel(link: DownloadLink) {
  const text = (link.server || link.label || '').toLowerCase();
  if (text.includes('g-direct') || text.includes('fastdl')) return 'G-Direct · Instant';
  if (text.includes('filepress') || text.includes('filebee')) return 'Filepress · G-Drive';
  if (text.includes('v-cloud') || text.includes('hubcloud')) return 'V-Cloud · Fast';
  if (text.includes('v-drive') || text.includes('vegadrive')) return 'V-Drive';
  if (text.includes('pixeldrain')) return 'PixelDrain';
  if (text.includes('mega')) return 'MEGA';
  return link.server || 'External mirror';
}

export function ResolvableLink({ link }: { link: DownloadLink }) {
  const [busy, setBusy] = useState(false);
  const [mirrors, setMirrors] = useState<Mirror[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const label = providerLabel(link);
  const isNexdrive = useMemo(() => {
    try { const u = new URL(link.url); return u.protocol === 'https:' && /^nexdrive\\.(beer|fit|click)$/i.test(u.hostname); }
    catch { return false; }
  }, [link.url]);

  const open = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
  const resolve = async () => {
    if (mirrors) { setExpanded(v => !v); return; }
    if (!isNexdrive) { open(link.url); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/nexdrive/solve?url=' + encodeURIComponent(link.url));
      const data = await response.json() as ResolveResponse;
      if (!response.ok || data.success !== true) throw new Error(data.error || 'Resolver unavailable');
      const found = (data.mirrors || []).filter(m => m && typeof m.url === 'string');
      if (found.length > 1) { setMirrors(found); setExpanded(true); }
      else if (found.length === 1) open(found[0].directDownloadUrl || found[0].url);
      else throw new Error('No mirrors were returned');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to resolve link');
      open(link.url);
    } finally { setBusy(false); }
  };

  return <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 overflow-hidden">
    <button type="button" onClick={resolve} disabled={busy} className="w-full flex items-center justify-between gap-3 p-3 text-left hover:border-indigo-500 disabled:opacity-60">
      <span className="min-w-0">
        <b className="block text-sm text-slate-900 dark:text-slate-100 truncate">{link.label || 'Open download link'}</b>
        <small className="mt-1 block text-xs text-slate-500">{link.quality || 'Standard'} · {link.audio || 'Audio unspecified'} · {label}{link.size ? ' · ' + link.size : ''}</small>
        {(link.season || link.episode) && <small className="mt-1 block text-xs text-indigo-500">Season {link.season || '—'}{link.episode ? ' · Episode ' + link.episode : ''}</small>}
      </span>
      <span className="flex shrink-0 items-center gap-2 text-indigo-500 text-sm font-semibold">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : mirrors ? (expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />) : isNexdrive ? <Download className="h-4 w-4" /> : <ExternalLink className="h-4 w-4" />}
        {busy ? 'Resolving' : mirrors ? 'Mirrors' : isNexdrive ? 'Resolve' : 'Open'}
      </span>
    </button>
    {expanded && mirrors && <div className="grid gap-2 border-t border-slate-200 dark:border-slate-700 p-3 sm:grid-cols-2">
      {mirrors.map((mirror, index) => <a key={index} href={mirror.directDownloadUrl || mirror.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs hover:border-indigo-500">
        <span className="min-w-0 truncate text-slate-700 dark:text-slate-200">{mirror.name || mirror.server || 'Mirror ' + (index + 1)}{mirror.episodeName ? ' · ' + mirror.episodeName : ''}</span>
        <Download className="h-4 w-4 shrink-0 text-indigo-500" />
      </a>)}
    </div>}
  </div>;
}
