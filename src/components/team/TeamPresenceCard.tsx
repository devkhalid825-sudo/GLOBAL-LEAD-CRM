import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Eye, MessageCircle, Phone, CheckSquare, Search, Clock, LogIn, Settings2, Mail, Trophy, Flame } from 'lucide-react';
import { api } from '../../api/client.js';
import { Card, Button, Modal } from '../ui/index.js';
import { fmtAgo, fmtDuration, fmtWhen } from '../../lib/duration.js';

interface Member {
  id: string;
  name: string;
  email: string;
  role: string;
  active: boolean;
  isOnline: boolean;
  lastSeenAt: string | null;
  lastLoginAt: string | null;
  onlineSince: string | null;
  onlineForSeconds: number;
  offlineForSeconds: number | null;
  todaySeconds: number;
  weekSeconds: number;
  sessionsToday: number;
  firstSeenToday: string | null;
  currentPath: string | null;
  leadsClicked: number;
  whatsappSent: number;
  emailsSent: number;
  callsMade: number;
  tasksCompleted: number;
}

interface Summary {
  totalStaff: number;
  salesReps: number;
  managers: number;
  admins: number;
  activeNow: number;
  offlineNow?: number;
  totalScreenTimeHours: number;
}

const DAY_TARGET = 8 * 3600;
const actionsOf = (m: Pick<Member, 'leadsClicked' | 'whatsappSent' | 'emailsSent' | 'callsMade' | 'tasksCompleted'>) =>
  m.leadsClicked + m.whatsappSent + m.emailsSent + m.callsMade + m.tasksCompleted;
type SortKey = 'smart' | 'actions' | 'time' | 'name';
const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};

const pageLabel = (p: string | null) => {
  if (!p) return null;
  const seg = p.split('/').filter(Boolean)[0] || 'dashboard';
  const map: Record<string, string> = {
    finder: 'Lead Finder',
    leads: 'Leads',
    chat: 'Team Chat',
    meetings: 'Meetings',
    proposals: 'Proposals',
    inbox: 'Inbox',
    'whatsapp-web': 'WhatsApp',
    dashboard: 'Dashboard',
    followups: 'Follow-ups',
    reports: 'Reports',
    console: 'Admin console',
  };
  return map[seg] || seg;
};

const Avatar: React.FC<{ m: Pick<Member, 'id' | 'name' | 'isOnline'>; size?: number }> = ({ m, size = 36 }) => (
  <div className="relative flex-shrink-0">
    <div
      className="rounded-full flex items-center justify-center font-bold text-white"
      style={{ width: size, height: size, background: `hsl(${hue(m.id)} 55% 38%)`, fontSize: size * 0.4 }}
    >
      {m.name.charAt(0).toUpperCase()}
    </div>
    <span
      className={`absolute -bottom-0.5 -right-0.5 rounded-full border-2 border-surface-1 ${m.isOnline ? 'bg-emerald-500' : 'bg-zinc-500'}`}
      style={{ width: size * 0.34, height: size * 0.34 }}
    />
  </div>
);

const StatusBlock: React.FC<{ m: Member; now: number }> = ({ m, now }) => {
  if (m.isOnline) {
    const secs = m.onlineSince ? Math.round((now - new Date(m.onlineSince).getTime()) / 1000) : m.onlineForSeconds;
    return (
      <div>
        <div className="flex items-center gap-1.5 text-emerald-500 font-semibold text-xs">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Online
        </div>
        <div className="text-[10px] text-tx-muted mt-0.5">for {fmtDuration(secs)}</div>
        {pageLabel(m.currentPath) && <div className="text-[10px] text-tx-subtle">on {pageLabel(m.currentPath)}</div>}
      </div>
    );
  }
  return (
    <div title={m.lastSeenAt ? new Date(m.lastSeenAt).toLocaleString() : undefined}>
      <div className="flex items-center gap-1.5 text-tx-muted font-semibold text-xs">
        <span className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
        Offline
      </div>
      <div className="text-[10px] text-tx-muted mt-0.5">{m.lastSeenAt ? `seen ${fmtAgo(m.lastSeenAt, now)}` : 'never seen'}</div>
      {m.lastSeenAt && <div className="text-[10px] text-tx-subtle">{fmtWhen(m.lastSeenAt)}</div>}
    </div>
  );
};

export const TeamPresenceCard: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [members, setMembers] = useState<Member[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [role, setRole] = useState<'all' | 'sales' | 'manager' | 'admin' | 'viewer'>('all');
  const [status, setStatus] = useState<'all' | 'online' | 'offline'>('all');
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('smart');
  const [selected, setSelected] = useState<Member | null>(null);
  const [history, setHistory] = useState<any | null>(null);
  const [activities, setActivities] = useState<any[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const load = useCallback(async () => {
    try {
      const d: any = await api.get('/users/team-performance');
      const data = d?.summary ? d : d?.data;
      if (data?.summary) {
        setSummary(data.summary);
        setMembers(data.members || []);
      }
    } catch (err) {
      console.error('team presence', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const poll = setInterval(load, 30000);
    const tick = setInterval(() => setNow(Date.now()), 15000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [load]);

  const openDetail = async (m: Member) => {
    setSelected(m);
    setHistory(null);
    setActivities([]);
    setLoadingDetail(true);
    try {
      const [h, a]: any[] = await Promise.all([api.get(`/users/presence/${m.id}?days=7`), api.get(`/users/activities/${m.id}`)]);
      setHistory(h?.daily ? h : h?.data || null);
      setActivities(Array.isArray(a) ? a : a?.data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingDetail(false);
    }
  };

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return members
      .filter((m) => role === 'all' || m.role === role)
      .filter((m) => status === 'all' || (status === 'online' ? m.isOnline : !m.isOnline))
      .filter((m) => !term || m.name.toLowerCase().includes(term) || m.email.toLowerCase().includes(term))
      .sort((a, b) => {
        if (sort === 'actions') return actionsOf(b) - actionsOf(a);
        if (sort === 'time') return b.todaySeconds - a.todaySeconds;
        if (sort === 'name') return a.name.localeCompare(b.name);
        return Number(b.isOnline) - Number(a.isOnline) || b.todaySeconds - a.todaySeconds;
      });
  }, [members, role, status, q, sort]);

  const leaders = useMemo(
    () => [...members].filter((m) => actionsOf(m) > 0).sort((a, b) => actionsOf(b) - actionsOf(a)).slice(0, 3),
    [members]
  );
  const teamActions = members.reduce((n, m) => n + actionsOf(m), 0);

  const count = (r: string) => members.filter((m) => m.role === r).length;
  const teamToday = members.reduce((s, m) => s + m.todaySeconds, 0);
  const online = members.filter((m) => m.isOnline).length;

  const Pillbtn: React.FC<{ on: boolean; onClick: () => void; children: React.ReactNode }> = ({ on, onClick, children }) => (
    <button
      onClick={onClick}
      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold whitespace-nowrap transition border ${
        on ? 'bg-tx text-canvas border-tx' : 'bg-surface-2 text-tx-muted border-border hover:text-tx'
      }`}
    >
      {children}
    </button>
  );

  const maxDay = Math.max(3600, ...(history?.daily || []).map((d: any) => d.seconds));

  return (
    <Card className={`p-0 overflow-hidden ${className}`}>
      {/* header */}
      <div className="p-5 pb-4 border-b border-border space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-tx" />
              <h2 className="font-serif text-lg font-bold text-tx">Team presence &amp; activity</h2>
            </div>
            <p className="text-xs text-tx-muted mt-0.5">Who is online, for how long, when they were last seen — updated live every 30s.</p>
          </div>
          <Link to="/console/users" className="text-[11px] text-tx-muted hover:text-tx flex items-center gap-1 whitespace-nowrap">
            <Settings2 className="w-3.5 h-3.5" /> Manage roles
          </Link>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
            <div className="text-2xl font-bold text-emerald-500 leading-none">{summary?.activeNow ?? online}</div>
            <div className="text-[11px] text-tx-muted mt-1">Online now</div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <div className="text-2xl font-bold text-tx leading-none">{summary ? summary.totalStaff - summary.activeNow : members.length - online}</div>
            <div className="text-[11px] text-tx-muted mt-1">Offline</div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3">
            <div className="text-2xl font-bold text-tx leading-none">{fmtDuration(teamToday)}</div>
            <div className="text-[11px] text-tx-muted mt-1">Team time today</div>
          </div>
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
            <div className="text-2xl font-bold text-indigo-400 leading-none">{teamActions}</div>
            <div className="text-[11px] text-tx-muted mt-1">Actions today</div>
          </div>
        </div>

        {leaders.length > 0 && (
          <div className="rounded-xl border border-amber-500/25 bg-gradient-to-r from-amber-500/10 to-transparent p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-amber-500 mb-2">
              <Trophy className="w-3.5 h-3.5" /> Top performers today
            </div>
            <div className="flex flex-wrap gap-2">
              {leaders.map((m, i) => (
                <button
                  key={m.id}
                  onClick={() => openDetail(m)}
                  className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full bg-surface-1 border border-border hover:border-amber-500/50 transition"
                >
                  <span className="text-sm">{['🥇', '🥈', '🥉'][i]}</span>
                  <Avatar m={m} size={24} />
                  <span className="text-xs font-semibold text-tx">{m.name.split(' ')[0]}</span>
                  <span className="flex items-center gap-0.5 text-[11px] font-mono text-amber-500">
                    <Flame className="w-3 h-3" />
                    {actionsOf(m)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Pillbtn on={role === 'all'} onClick={() => setRole('all')}>All ({members.length})</Pillbtn>
            <Pillbtn on={role === 'sales'} onClick={() => setRole('sales')}>Sales ({count('sales')})</Pillbtn>
            <Pillbtn on={role === 'manager'} onClick={() => setRole('manager')}>Managers ({count('manager')})</Pillbtn>
            <Pillbtn on={role === 'admin'} onClick={() => setRole('admin')}>Admins ({count('admin')})</Pillbtn>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex items-center p-0.5 bg-surface-2 border border-border rounded-full">
              {(['all', 'online', 'offline'] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => setStatus(s)}
                  className={`px-3 py-1 rounded-full text-[11px] font-semibold capitalize ${status === s ? 'bg-tx text-canvas' : 'text-tx-muted'}`}
                >
                  {s}
                </button>
              ))}
            </div>
            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}
              className="text-[11px] font-semibold py-1.5 pl-2.5 pr-6 rounded-full bg-surface-2 border border-border text-tx-muted focus:outline-none"
              title="Sort members"
            >
              <option value="smart">Online first</option>
              <option value="actions">Most actions</option>
              <option value="time">Most time today</option>
              <option value="name">Name A–Z</option>
            </select>
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-tx-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search"
                className="w-28 pl-8 pr-2 py-1.5 text-xs rounded-full bg-surface-2 border border-border focus:outline-none text-tx"
              />
            </div>
          </div>
        </div>
      </div>

      {/* rows */}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs text-tx border-collapse min-w-[640px]">
          <thead>
            <tr className="text-tx-subtle text-[11px] border-b border-border bg-surface-2/50">
              <th className="py-2.5 px-4 font-medium">Member</th>
              <th className="py-2.5 px-3 font-medium">Status</th>
              <th className="py-2.5 px-3 font-medium w-44">Online today</th>
              <th className="py-2.5 px-3 font-medium">7 days</th>
              <th className="py-2.5 px-3 font-medium">Activity today</th>
              <th className="py-2.5 px-4" />
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr><td colSpan={6} className="py-10 text-center text-tx-muted">Loading team…</td></tr>
            ) : shown.length === 0 ? (
              <tr><td colSpan={6} className="py-10 text-center text-tx-muted">No team members match.</td></tr>
            ) : (
              shown.map((m) => {
                const live = m.isOnline && m.onlineSince ? Math.round((now - new Date(m.onlineSince).getTime()) / 1000) : 0;
                const today = m.todaySeconds;
                const pct = Math.min(100, Math.round((today / DAY_TARGET) * 100));
                return (
                  <tr key={m.id} className="hover:bg-row-hover transition cursor-pointer" onClick={() => openDetail(m)}>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar m={m} />
                        <div className="min-w-0">
                          <div className="font-semibold text-tx text-[13px] truncate max-w-[150px]">{m.name}</div>
                          <span className="inline-block uppercase text-[9px] font-bold px-1.5 py-0.5 rounded bg-surface-2 border border-border text-tx-muted">{m.role}</span>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3"><StatusBlock m={m} now={now} /></td>
                    <td className="py-3 px-3">
                      <div className="flex items-baseline justify-between">
                        <span className="font-mono font-bold text-tx">{fmtDuration(today)}</span>
                        <span className="text-[10px] text-tx-subtle">{pct}% of 8h</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-surface-2 border border-border mt-1.5 overflow-hidden">
                        <div className={`h-full rounded-full ${m.isOnline ? 'bg-emerald-500' : 'bg-zinc-500'}`} style={{ width: `${pct}%` }} />
                      </div>
                      <div className="text-[10px] text-tx-subtle mt-1">
                        {m.sessionsToday > 0 ? `${m.sessionsToday} session${m.sessionsToday > 1 ? 's' : ''} · from ${m.firstSeenToday ? new Date(m.firstSeenToday).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}` : 'Not seen today'}
                        {live > 0 && m.isOnline ? '' : ''}
                      </div>
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-tx-muted">{fmtDuration(m.weekSeconds)}</td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-2.5 text-[11px] font-mono text-tx-muted">
                        <span title="Leads opened" className="flex items-center gap-1"><Eye className="w-3 h-3" />{m.leadsClicked}</span>
                        <span title="WhatsApp sent" className="flex items-center gap-1"><MessageCircle className="w-3 h-3" />{m.whatsappSent}</span>
                        <span title="Emails sent" className="flex items-center gap-1"><Mail className="w-3 h-3" />{m.emailsSent}</span>
                        <span title="Calls" className="flex items-center gap-1"><Phone className="w-3 h-3" />{m.callsMade}</span>
                        <span title="Tasks done" className="flex items-center gap-1"><CheckSquare className="w-3 h-3" />{m.tasksCompleted}</span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <Button variant="ghost" size="sm" className="text-[11px]" onClick={(e: React.MouseEvent) => { e.stopPropagation(); openDetail(m); }}>
                        Details
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* detail modal */}
      {selected && (
        <Modal isOpen onClose={() => setSelected(null)} title={selected.name} maxWidth="max-w-2xl">
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 p-3 bg-surface-2 border border-border rounded-xl">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar m={selected} size={44} />
                <div className="min-w-0">
                  <div className="text-xs text-tx-muted font-mono truncate">{selected.email}</div>
                  <span className="inline-block uppercase text-[9px] font-bold px-1.5 py-0.5 rounded bg-surface-1 border border-border text-tx-muted mt-1">{selected.role}</span>
                </div>
              </div>
              <StatusBlock m={selected} now={now} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                ['Today', fmtDuration(selected.todaySeconds)],
                ['Last 7 days', fmtDuration(selected.weekSeconds)],
                ['Sessions today', String(selected.sessionsToday)],
                ['Last login', selected.lastLoginAt ? fmtWhen(selected.lastLoginAt) : '—'],
              ].map(([k, v]) => (
                <div key={k} className="p-3 rounded-xl border border-border bg-surface-2">
                  <div className="text-sm font-bold text-tx font-mono">{v}</div>
                  <div className="text-[10px] text-tx-muted mt-0.5">{k}</div>
                </div>
              ))}
            </div>

            {loadingDetail ? (
              <div className="py-10 text-center text-xs text-tx-muted">Loading history…</div>
            ) : (
              <>
                <div>
                  <div className="text-[11px] uppercase tracking-wide font-semibold text-tx-muted mb-2">Online time — last 7 days</div>
                  <div className="flex items-end gap-2 h-28">
                    {(history?.daily || []).map((d: any) => {
                      const h = Math.max(3, Math.round((d.seconds / maxDay) * 100));
                      const isToday = new Date(d.date).toDateString() === new Date().toDateString();
                      return (
                        <div key={d.date} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${new Date(d.date).toDateString()}\n${fmtDuration(d.seconds)} · ${d.sessions} sessions`}>
                          <span className="text-[9px] font-mono text-tx-muted">{d.seconds ? fmtDuration(d.seconds) : ''}</span>
                          <div className="w-full flex-1 flex items-end">
                            <div className={`w-full rounded-t ${isToday ? 'bg-emerald-500' : 'bg-indigo-500/70'}`} style={{ height: `${d.seconds ? h : 3}%`, opacity: d.seconds ? 1 : 0.25 }} />
                          </div>
                          <span className="text-[10px] text-tx-subtle">{new Date(d.date).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wide font-semibold text-tx-muted mb-2">Sessions (online → offline)</div>
                  {(history?.sessions || []).length === 0 ? (
                    <p className="text-xs text-tx-muted p-3 bg-surface-2 rounded-xl border border-border">No sessions recorded yet. Time is tracked while the CRM tab is open and active.</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-1.5">
                      {history.sessions.map((s: any) => (
                        <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-surface-2 border border-border text-xs">
                          <span className="flex items-center gap-2 text-tx min-w-0">
                            <LogIn className="w-3.5 h-3.5 text-tx-subtle flex-shrink-0" />
                            <span className="truncate">{fmtWhen(s.startedAt)} → {s.live ? <strong className="text-emerald-500">now</strong> : new Date(s.endedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                          </span>
                          <span className="font-mono font-semibold text-tx flex items-center gap-1 flex-shrink-0">
                            <Clock className="w-3 h-3 text-tx-subtle" />
                            {fmtDuration(s.seconds)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <div className="text-[11px] uppercase tracking-wide font-semibold text-tx-muted mb-2">Recent actions</div>
                  {activities.length === 0 ? (
                    <p className="text-xs text-tx-muted p-3 bg-surface-2 rounded-xl border border-border">No actions recorded yet.</p>
                  ) : (
                    <div className="max-h-40 overflow-y-auto space-y-1.5">
                      {activities.slice(0, 15).map((log: any) => (
                        <div key={log.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-lg bg-surface-2 border border-border text-xs">
                          <span className="truncate text-tx">{log.title}</span>
                          <span className="font-mono text-[10px] text-tx-subtle flex-shrink-0">{fmtWhen(log.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            <div className="flex items-center justify-between pt-3 border-t border-border">
              <div className="flex items-center gap-4">
                <Link to={`/portal?userId=${selected.id}`} className="text-xs font-semibold text-emerald-500 hover:underline flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5" /> View {selected.name.split(' ')[0]}'s portal
                </Link>
                <Link to="/console/users" className="text-xs text-tx-muted hover:text-tx flex items-center gap-1.5">
                  <Settings2 className="w-3.5 h-3.5" /> Change role / account
                </Link>
              </div>
              <Button variant="primary" size="sm" onClick={() => setSelected(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}
    </Card>
  );
};
