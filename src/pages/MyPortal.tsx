import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Users, Flame, CheckCircle2, ListChecks, Calendar, Video, Phone, Mail, Target, RefreshCw } from 'lucide-react';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.js';
import { Card } from '../components/ui/index.js';
import { fmtWhen } from '../lib/duration.js';
import { roomCodeFromUrl } from '../lib/socketBase.js';

const STATUS_TONE: Record<string, string> = {
  new: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  won: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  lost: 'bg-red-500/15 text-red-400 border-red-500/30',
  meeting: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
  proposal: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
};
const tone = (s: string) => STATUS_TONE[s] || 'bg-surface-2 text-tx-muted border-border';

/** Personal workspace: everything assigned to ONE member. Admins/managers can preview via ?userId= */
export const MyPortalPage: React.FC = () => {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const previewId = params.get('userId');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r: any = await api.get(`/portal/me${previewId ? `?userId=${previewId}` : ''}`);
      setData(r?.data ?? r);
      setErr('');
    } catch (e: any) {
      setErr(e.message || 'Could not load portal');
    } finally {
      setLoading(false);
    }
  }, [previewId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) return <div className="py-20 text-center text-sm text-tx-muted">Loading your portal…</div>;
  if (err && !data) return <div className="py-20 text-center text-sm text-red-400">{err}</div>;
  if (!data) return null;

  const s = data.stats;
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const kpis = [
    { label: 'Assigned leads', value: s.assigned, icon: Users, c: 'text-tx' },
    { label: 'Untouched (new)', value: s.fresh, icon: Flame, c: 'text-sky-400' },
    { label: 'In progress', value: s.inProgress, icon: Target, c: 'text-amber-400' },
    { label: 'Won', value: s.won, icon: CheckCircle2, c: 'text-emerald-400' },
    { label: 'Open tasks', value: s.openTasks, icon: ListChecks, c: 'text-violet-400' },
  ];
  const winRate = s.won + s.lost > 0 ? Math.round((s.won / (s.won + s.lost)) * 100) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="font-serif text-2xl font-bold text-tx">
            {hello}, {data.user.name.split(' ')[0]} 👋
          </h1>
          <p className="text-sm text-tx-muted mt-1">
            {previewId && previewId !== user?.id ? `Previewing ${data.user.name}'s portal. ` : ''}
            {s.fresh > 0 ? `You have ${s.fresh} new lead${s.fresh > 1 ? 's' : ''} waiting for first contact.` : 'All your assigned leads have been touched. Nice work.'}
            {winRate !== null && ` Win rate ${winRate}%.`} {s.actionsToday} action{s.actionsToday === 1 ? '' : 's'} logged today.
          </p>
        </div>
        <button onClick={load} className="p-2 rounded-lg border border-border text-tx-muted hover:text-tx" title="Refresh">
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {kpis.map((k) => (
          <Card key={k.label} className="p-4">
            <k.icon className={`w-4 h-4 ${k.c}`} />
            <div className={`text-2xl font-bold mt-2 ${k.c}`}>{k.value}</div>
            <div className="text-[11px] text-tx-muted">{k.label}</div>
          </Card>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card className="p-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2">
              <Flame className="w-4 h-4 text-sky-400" />
              <h2 className="font-semibold text-sm text-tx">Start here — new leads to contact</h2>
            </div>
            {data.newLeads.length === 0 ? (
              <p className="p-5 text-xs text-tx-muted">No untouched leads. New assignments will show up here.</p>
            ) : (
              <ul className="divide-y divide-border">
                {data.newLeads.map((l: any) => (
                  <li key={l.id} className="px-5 py-3 flex items-center justify-between gap-3">
                    <Link to={`/leads/${l.id}`} className="min-w-0 hover:underline">
                      <div className="text-sm font-semibold text-tx truncate">{l.name}</div>
                      <div className="text-[11px] text-tx-muted truncate">{[l.categoryName, l.city, l.country].filter(Boolean).join(' · ')}</div>
                    </Link>
                    <div className="flex items-center gap-1.5 flex-shrink-0 text-tx-muted">
                      {l.phoneNorm && <Phone className="w-3.5 h-3.5" />}
                      <Link to={`/leads/${l.id}`} className="px-3 py-1 rounded-full bg-tx text-canvas text-[11px] font-semibold">Open</Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center justify-between">
              <h2 className="font-semibold text-sm text-tx">My leads (recently updated)</h2>
              <Link to="/leads" className="text-[11px] text-tx-muted hover:text-tx">All leads →</Link>
            </div>
            <ul className="divide-y divide-border">
              {data.leads.length === 0 && <li className="p-5 text-xs text-tx-muted">Nothing assigned to you yet. Ask your manager to assign leads.</li>}
              {data.leads.map((l: any) => (
                <li key={l.id} className="px-5 py-2.5 flex items-center justify-between gap-3">
                  <Link to={`/leads/${l.id}`} className="min-w-0 hover:underline">
                    <div className="text-sm text-tx truncate">{l.name}</div>
                    <div className="text-[11px] text-tx-muted truncate">{[l.city, l.country].filter(Boolean).join(', ')} · updated {fmtWhen(l.updatedAt)}</div>
                  </Link>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {Array.isArray(l.emails) && l.emails.length > 0 && <Mail className="w-3.5 h-3.5 text-tx-subtle" />}
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${tone(l.status)}`}>{l.status.replace(/_/g, ' ')}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="p-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2">
              <Calendar className="w-4 h-4 text-violet-400" />
              <h2 className="font-semibold text-sm text-tx">Upcoming meetings</h2>
            </div>
            <ul className="divide-y divide-border">
              {data.meetings.length === 0 && <li className="p-5 text-xs text-tx-muted">No meetings scheduled.</li>}
              {data.meetings.map((m: any) => (
                <li key={m.id} className="px-5 py-3">
                  <div className="text-sm font-semibold text-tx truncate">{m.title}</div>
                  <div className="text-[11px] text-tx-muted">{fmtWhen(m.startTime)}</div>
                  {m.meetLink && (
                    <Link to={`/room/${roomCodeFromUrl(m.meetLink)}`} className="inline-flex items-center gap-1 mt-1.5 text-[11px] font-semibold text-emerald-400">
                      <Video className="w-3 h-3" /> Join room
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          <Card className="p-0 overflow-hidden">
            <div className="px-5 py-3 border-b border-border flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-violet-400" />
              <h2 className="font-semibold text-sm text-tx">Tasks assigned to me</h2>
            </div>
            <ul className="divide-y divide-border">
              {data.tasks.length === 0 && <li className="p-5 text-xs text-tx-muted">No open tasks.</li>}
              {data.tasks.map((t: any) => (
                <li key={t.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm text-tx truncate">{t.title}</span>
                    {t.priority !== 'normal' && (
                      <span className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${t.priority === 'urgent' ? 'bg-red-500/15 text-red-400' : 'bg-amber-500/15 text-amber-400'}`}>{t.priority}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-tx-muted truncate">
                    {t.leadName ? `${t.leadName} · ` : ''}{t.dueDate ? `due ${fmtWhen(t.dueDate)}` : 'no due date'} · from {t.assignedByName}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
};
