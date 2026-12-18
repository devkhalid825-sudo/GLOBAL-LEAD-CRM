import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client.js';
import { RefreshCw, ExternalLink, UserPlus, Sparkles, X, Trash2, Plus, Copy, CheckCircle2, Radar } from 'lucide-react';
import { Card, Button, Input } from '../components/ui/index.js';

interface SocialPost {
  id: string;
  platform: 'reddit' | 'twitter';
  author: string;
  title?: string | null;
  body: string;
  url: string;
  community?: string | null;
  postedAt: string;
  query?: string | null;
  score?: number | null;
  scoreReason?: string | null;
  status: string;
  leadId?: string | null;
}

interface Watch {
  id: string;
  platform: 'reddit' | 'twitter';
  query: string;
  community?: string | null;
  active: boolean;
  lastRunAt?: string | null;
  lastError?: string | null;
}

type Tab = 'all' | 'reddit' | 'twitter';

const unwrap = <T,>(res: any): T => (res && typeof res === 'object' && 'data' in res && res.success !== undefined ? res.data : res);

const scoreStyle = (s?: number | null) =>
  s == null
    ? 'border-border text-tx-muted'
    : s >= 70
    ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30'
    : s >= 40
    ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
    : 'bg-zinc-500/10 text-tx-muted border-border';

const ago = (iso: string) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} h ago`;
  return `${Math.round(mins / 1440)} d ago`;
};

export const SocialLeadsPage: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('all');
  const [minScore, setMinScore] = useState(40);
  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [watches, setWatches] = useState<Watch[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [newPlatform, setNewPlatform] = useState<'reddit' | 'twitter'>('reddit');
  const [newQuery, setNewQuery] = useState('');
  const [newCommunity, setNewCommunity] = useState('');

  const [draft, setDraft] = useState<{ id: string; text: string; loading: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (tab !== 'all') qs.set('platform', tab);
      if (minScore) qs.set('minScore', String(minScore));
      const [l, w] = await Promise.all([apiFetch<any>(`/social/leads?${qs}`), apiFetch<any>('/social/watches')]);
      const data = unwrap<{ items: SocialPost[]; counts: Record<string, number> }>(l);
      setPosts(data?.items || []);
      setCounts(data?.counts || {});
      setWatches(unwrap<Watch[]>(w) || []);
    } catch (err: any) {
      setNotice(`Could not load: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, [tab, minScore]);

  useEffect(() => {
    load();
  }, [load]);

  const scan = async () => {
    setScanning(true);
    setNotice(null);
    try {
      const res = unwrap<{ newPosts: number; errors: string[]; skipped: boolean }>(
        await apiFetch<any>('/social/scan', { method: 'POST', body: JSON.stringify({}) })
      );
      const errs = res?.errors?.length ? ` Problems: ${res.errors.join(' | ')}` : '';
      setNotice(`Scan finished: ${res?.newPosts ?? 0} new post(s).${errs}`);
      await load();
    } catch (err: any) {
      setNotice(`Scan failed: ${err.message}`);
    } finally {
      setScanning(false);
    }
  };

  const addWatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuery.trim()) return;
    try {
      await apiFetch('/social/watches', {
        method: 'POST',
        body: JSON.stringify({ platform: newPlatform, query: newQuery.trim(), community: newCommunity.trim() || undefined }),
      });
      setNewQuery('');
      setNewCommunity('');
      load();
    } catch (err: any) {
      setNotice(`Could not add: ${err.message}`);
    }
  };

  const toggleWatch = async (w: Watch) => {
    await apiFetch(`/social/watches/${w.id}`, { method: 'PATCH', body: JSON.stringify({ active: !w.active }) }).catch(() => {});
    load();
  };

  const removeWatch = async (w: Watch) => {
    if (!window.confirm(`Stop watching "${w.query}"?`)) return;
    await apiFetch(`/social/watches/${w.id}`, { method: 'DELETE' }).catch(() => {});
    load();
  };

  const setStatus = async (p: SocialPost, status: string) => {
    await apiFetch(`/social/leads/${p.id}`, { method: 'PATCH', body: JSON.stringify({ status }) }).catch(() => {});
    setPosts((prev) => (status === 'dismissed' ? prev.filter((x) => x.id !== p.id) : prev.map((x) => (x.id === p.id ? { ...x, status } : x))));
  };

  const convert = async (p: SocialPost) => {
    try {
      const res = unwrap<{ leadId: string }>(await apiFetch<any>(`/social/leads/${p.id}/convert`, { method: 'POST', body: JSON.stringify({}) }));
      setPosts((prev) => prev.map((x) => (x.id === p.id ? { ...x, leadId: res.leadId, status: 'saved' } : x)));
      setNotice('Added to your CRM leads.');
    } catch (err: any) {
      setNotice(`Could not create lead: ${err.message}`);
    }
  };

  const makeDraft = async (p: SocialPost) => {
    setDraft({ id: p.id, text: '', loading: true });
    try {
      const res = unwrap<{ draft: string }>(await apiFetch<any>(`/social/leads/${p.id}/draft`, { method: 'POST', body: JSON.stringify({}) }));
      setDraft({ id: p.id, text: res.draft, loading: false });
    } catch (err: any) {
      setDraft({ id: p.id, text: `Could not draft: ${err.message}`, loading: false });
    }
  };

  const total = (counts.reddit || 0) + (counts.twitter || 0);
  const tabs: Array<[Tab, string, number]> = [
    ['all', 'All', total],
    ['reddit', 'Reddit', counts.reddit || 0],
    ['twitter', 'Twitter / X', counts.twitter || 0],
  ];

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-tx">Social Leads.</h1>
          <p className="text-sm text-tx-muted mt-2">
            People on Reddit and Twitter/X who are asking for help or a service — collected here, scored by AI. No need to open each platform.
          </p>
        </div>
        <Button variant="primary" size="sm" onClick={scan} loading={scanning}>
          <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
          <span>Scan now</span>
        </Button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border border-border bg-surface-2 flex items-start justify-between gap-3 text-xs text-tx">
          <span className="whitespace-pre-line">{notice}</span>
          <button onClick={() => setNotice(null)} className="text-tx-subtle hover:text-tx">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Watches */}
      <Card className="p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-tx">
          <Radar className="w-4 h-4" /> What to watch
        </div>
        <form onSubmit={addWatch} className="grid grid-cols-1 md:grid-cols-[140px_1fr_200px_auto] gap-2 items-end">
          <div>
            <label className="block text-xs font-medium text-tx-muted mb-1.5">Platform</label>
            <select value={newPlatform} onChange={(e) => setNewPlatform(e.target.value as any)} className="input-luxury text-xs">
              <option value="reddit">Reddit</option>
              <option value="twitter">Twitter / X</option>
            </select>
          </div>
          <Input label="Keywords" placeholder='e.g. "need a web developer"' value={newQuery} onChange={(e) => setNewQuery(e.target.value)} />
          <Input
            label="Subreddit (optional)"
            placeholder="forhire"
            value={newCommunity}
            onChange={(e) => setNewCommunity(e.target.value)}
            disabled={newPlatform !== 'reddit'}
          />
          <Button type="submit" variant="primary" size="sm" disabled={!newQuery.trim()}>
            <Plus className="w-4 h-4 mr-1" />
            <span>Add</span>
          </Button>
        </form>
        <div className="flex flex-wrap gap-1.5 items-center text-[11px] text-tx-subtle">
          <span>Quick add:</span>
          {['need a website', 'looking for a web developer', 'need a mobile app developer', 'looking for a CRM', 'need a freelancer', 'looking for an SEO expert'].map((k) => (
            <button key={k} type="button" onClick={() => setNewQuery(k)} className="px-2 py-1 rounded-full border border-border hover:text-tx">
              {k}
            </button>
          ))}
        </div>
        {watches.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {watches.map((w) => (
              <div
                key={w.id}
                title={w.lastError || (w.lastRunAt ? `Last scan ${ago(w.lastRunAt)}` : 'Not scanned yet')}
                className={`flex items-center gap-2 text-[11px] px-3 py-1.5 rounded-full border ${
                  w.lastError ? 'border-red-500/40 text-red-400' : 'border-border text-tx'
                } ${w.active ? '' : 'opacity-50'}`}
              >
                <span className="font-semibold uppercase">{w.platform === 'reddit' ? 'Reddit' : 'X'}</span>
                <span>
                  {w.community ? `r/${w.community}: ` : ''}
                  {w.query}
                </span>
                <button onClick={() => toggleWatch(w)} className="underline text-tx-muted">
                  {w.active ? 'pause' : 'resume'}
                </button>
                <button onClick={() => removeWatch(w)} className="text-tx-subtle hover:text-red-500" aria-label="Remove">
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="text-[11px] text-tx-subtle">Scans run automatically every 15 minutes. Red chip = last scan had an error (hover to read it).</p>
      </Card>

      {/* Tabs + filter */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-1 p-1 bg-surface-2 border border-border rounded-xl w-fit">
          {tabs.map(([key, label, n]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-4 py-1.5 rounded-lg text-xs font-semibold transition ${tab === key ? 'bg-tx text-canvas' : 'text-tx-muted hover:text-tx'}`}
            >
              {label} <span className="opacity-60">({n})</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-xs text-tx-muted">
          Min score
          <select value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} className="input-luxury text-xs w-24">
            <option value={0}>Any (show everything)</option>
            <option value={40}>40+ (likely clients)</option>
            <option value={70}>70+ (hot)</option>
          </select>
        </label>
      </div>

      {/* Posts */}
      {loading ? (
        <Card className="p-16 text-center text-tx-muted text-xs">Loading…</Card>
      ) : posts.length === 0 ? (
        <Card className="p-14 text-center text-tx-muted text-xs">
          Nothing here yet. Add keywords above (e.g. “need a website”, “looking for a CRM”) and press <b>Scan now</b>.
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {posts.map((p) => (
            <div key={p.id} className="card-luxury p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 text-xs text-tx-muted">
                  <span className="font-bold uppercase text-tx">{p.platform === 'reddit' ? 'Reddit' : 'Twitter/X'}</span>
                  {' · '}
                  <span className="text-tx font-medium">{p.platform === 'reddit' ? `u/${p.author}` : `@${p.author}`}</span>
                  {p.community && <span> · r/{p.community}</span>}
                  {' · '}
                  {ago(p.postedAt)}
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap ${scoreStyle(p.score)}`}>
                  {p.score != null ? `${p.score}/100` : 'unscored'}
                </span>
              </div>

              {p.title && <h3 className="font-serif font-semibold text-tx text-sm">{p.title}</h3>}
              <p className="text-xs text-tx-muted whitespace-pre-line line-clamp-5">{p.body || '(no text)'}</p>
              {p.scoreReason && <p className="text-[11px] text-tx-subtle italic">AI: {p.scoreReason}</p>}
              <a
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-[11px] font-mono text-emerald-500 hover:underline truncate"
                title="Original post (reference)"
              >
                🔗 {p.url}
              </a>

              {draft?.id === p.id && (
                <div className="p-3 rounded-xl border border-border bg-surface-2 space-y-2">
                  {draft.loading ? (
                    <div className="text-xs text-tx-muted">Writing a reply…</div>
                  ) : (
                    <>
                      <textarea
                        value={draft.text}
                        onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                        rows={4}
                        className="input-luxury text-xs w-full"
                      />
                      <div className="flex gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="border border-border"
                          onClick={() => {
                            navigator.clipboard?.writeText(draft.text).catch(() => {});
                            setCopied(true);
                            setTimeout(() => setCopied(false), 2000);
                          }}
                        >
                          {copied ? <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                          <span>{copied ? 'Copied' : 'Copy'}</span>
                        </Button>
                        <a href={p.url} target="_blank" rel="noopener noreferrer">
                          <Button variant="primary" size="sm">
                            <ExternalLink className="w-3.5 h-3.5 mr-1" />
                            <span>Open post to reply</span>
                          </Button>
                        </a>
                        <Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
                          Close
                        </Button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="flex items-center gap-2 flex-wrap pt-1">
                {p.leadId ? (
                  <Button variant="ghost" size="sm" className="border border-border" onClick={() => navigate(`/leads/${p.leadId}`)}>
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-500" />
                    <span>Open CRM lead</span>
                  </Button>
                ) : (
                  <Button variant="primary" size="sm" onClick={() => convert(p)}>
                    <UserPlus className="w-3.5 h-3.5 mr-1.5" />
                    <span>Create lead</span>
                  </Button>
                )}
                <Button variant="ghost" size="sm" className="border border-border" onClick={() => makeDraft(p)}>
                  <Sparkles className="w-3.5 h-3.5 mr-1" />
                  <span>Draft reply</span>
                </Button>
                <a href={p.url} target="_blank" rel="noopener noreferrer">
                  <Button variant="ghost" size="sm" className="border border-border">
                    <ExternalLink className="w-3.5 h-3.5 mr-1" />
                    <span>Open post</span>
                  </Button>
                </a>
                <div className="ml-auto flex items-center gap-1">
                  {p.status !== 'contacted' && (
                    <Button variant="ghost" size="sm" onClick={() => setStatus(p, 'contacted')} title="Mark as contacted">
                      <CheckCircle2 className="w-4 h-4" />
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setStatus(p, 'dismissed')} title="Not relevant" className="text-tx-subtle hover:text-red-500">
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              </div>
              {p.status === 'contacted' && <div className="text-[10px] uppercase font-bold text-blue-400">Contacted</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
