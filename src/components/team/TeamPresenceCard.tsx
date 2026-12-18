import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Eye, MessageCircle, Mail, Phone, CheckSquare, Search, Clock, LogIn, Settings2, Radio, WifiOff, Timer, ChevronRight } from 'lucide-react';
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

const ROLE_STYLE: Record<string, string> = {
  admin: 'bg-violet-500/15 text-violet-400 border-violet-500/30',
  manager: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  sales: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  viewer: 'bg-zinc-500/15 text-tx-muted border-border',
};

const RoleBadge: React.FC<{ role: string }> = ({ role }) => (
  <span className={`inline-block uppercase tracking-wide text-[9px] font-bold px-1.5 py-0.5 rounded border ${ROLE_STYLE[role] || ROLE_STYLE.viewer}`}>
    {role}
  </span>
);

const Avatar: React.FC<{ m: Pick<Member, 'id' | 'name' | 'isOnline'>; size?: number }> = ({ m, size = 36 }) => (
  <div className="relative flex-shrink-0">
    <div
      className={`rounded-full flex items-center justify-center font-bold text-white ${m.isOnline ? 'ring-2 ring-emerald-500/60 ring-offset-2 ring-offset-surface-1' : ''}`}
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
      <div className="space-y-1">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 font-semibold text-[11px]">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Online
        </span>
        <div className="text-[11px] text-tx-muted whitespace-nowrap">for {fmtDuration(secs)}</div>
        {pageLabel(m.currentPath) && <div className="text-[10px] text-tx-subtle whitespace-nowrap">on {pageLabel(m.currentPath)}</div>}
      </div>
    );
  }
  return (
    <div className="space-y-1" title={m.lastSeenAt ? new Date(m.lastSeenAt).toLocaleString() : undefined}>
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface-2 border border-border text-tx-muted font-semibold text-[11px]">
        <span className="w-1.5 h-1.5 rounded-full bg-zinc-500" />
        Offline
      </span>
      <div className="text-[11px] text-tx-muted whitespace-nowrap">{m.lastSeenAt ? `Last seen ${fmtAgo(m.lastSeenAt, now)}` : 'Never seen'}</div>
      {m.lastSeenAt && <div className="text-[10px] text-tx-subtle whitespace-nowrap">{fmtWhen(m.lastSeenAt)}</div>}
    </div>
  );
};

const StatChip: React.FC<{ icon: React.ReactNode; value: number; label: string }> = ({ icon, value, label }) => (
  <span
    title={`${label}: ${value}`}
    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono ${
      value > 0 ? 'bg-surface-2 border-border text-tx font-semibold' : 'border-transparent text-tx-subtle opacity-50'
    }`}
  >
    {icon}
    {value}
  </span>
);

export const TeamPresenceCard: React.FC<{ className?: string }> = ({ className = '' }) => {
  const [members, setMembers] = useState<Member[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [role, setRole] = useState<'all' | 'sales' | 'manager' | 'admin' | 'viewer'>('all');
  const [status, setStatus] = useState<'all' | 'online' | 'offline'>('all');
  const [q, setQ] = useState('');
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
      .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || b.todaySeconds - a.todaySeconds);
  }, [members, role, status, q]);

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
      <div className="p-4 sm:p-5 pb-4 border-b border-border space-y-4">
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

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 sm:p-3.5 flex items-center gap-3">
            <div className="hidden sm:flex w-9 h-9 rounded-lg bg-emerald-500/15 items-center justify-center flex-shrink-0">
              <Radio className="w-4 h-4 text-emerald-500" />
            </div>
            <div>
              <div className="text-2xl font-bold text-emerald-500 leading-none">{summary?.activeNow ?? online}</div>
              <div className="text-[11px] text-tx-muted mt-1">Online now</div>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3 sm:p-3.5 flex items-center gap-3">
            <div className="hidden sm:flex w-9 h-9 rounded-lg bg-surface-1 border border-border items-center justify-center flex-shrink-0">
              <WifiOff className="w-4 h-4 text-tx-muted" />
            </div>
            <div>
              <div className="text-2xl font-bold text-tx leading-none">{summary ? summary.totalStaff - summary.activeNow : members.length - online}</div>
              <div className="text-[11px] text-tx-muted mt-1">Offline</div>
            </div>
          </div>
          <div className="rounded-xl border border-border bg-surface-2 p-3 sm:p-3.5 flex items-center gap-3">
            <div className="hidden sm:flex w-9 h-9 rounded-lg bg-surface-1 border border-border items-center justify-center flex-shrink-0">
              <Timer className="w-4 h-4 text-tx-muted" />
            </div>
            <div>
              <div className="text-2xl font-bold text-tx leading-none">{fmtDuration(teamToday)}</div>
              <div className="text-[11px] text-tx-muted mt-1">Team time today</div>
            </div>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <Pillbtn on={role === 'all'} onClick={() => setRole('all')}>All ({members.length})</Pillbtn>
            <Pillbtn on={role === 'sales'} onClick={() => setRole('sales')}>Sales ({count('sales')})</Pillbtn>
            <Pillbtn on={role === 'manager'} onClick={() => setRole('manager')}>Managers ({count('manager')})</Pillbtn>
            <Pillbtn on={role === 'admin'} onClick={() => setRole('admin')}>Admins ({count('admin')})</Pillbtn>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            <div className="relative flex-1 sm:flex-none min-w-[120px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-tx-subtle" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search"
                className="w-full sm:w-28 pl-8 pr-2 py-1.5 text-xs rounded-full bg-surface-2 border border-border focus:outline-none text-tx"
              />
            </div>
          </div>
        </div>
      </div>

      {/* rows */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-xs text-tx border-collapse min-w-[900px]">
          <thead>
            <tr className="text-tx-subtle text-[10px] uppercase tracking-wider border-b border-border bg-surface-2/50 whitespace-nowrap">
              <th className="py-3 px-4 font-semibold">Member</th>
              <th className="py-3 px-3 font-semibold">Status</th>
              <th className="py-3 px-3 font-semibold w-52">Online today</th>
              <th className="py-3 px-3 font-semibold">Last 7 days</th>
              <th className="py-3 px-3 font-semibold">Activity today</th>
              <th className="py-3 px-4" />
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
                const barColor = m.isOnline ? 'bg-emerald-500' : pct >= 50 ? 'bg-sky-500' : 'bg-zinc-500';
                return (
                  <tr key={m.id} className="group hover:bg-row-hover transition cursor-pointer align-middle" onClick={() => openDetail(m)}>
                    <td className="py-4 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar m={m} size={40} />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-tx text-[13px] truncate max-w-[140px]">{m.name}</span>
                            <RoleBadge role={m.role} />
                          </div>
                          <div className="text-[11px] text-tx-subtle truncate max-w-[200px] mt-0.5">{m.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-4 px-3"><StatusBlock m={m} now={now} /></td>
                    <td className="py-4 px-3">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono font-bold text-tx text-sm">{fmtDuration(today)}</span>
                        <span className="text-[10px] text-tx-subtle whitespace-nowrap">{pct}% of 8h</span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-2 border border-border mt-1.5 overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${barColor}`} style={{ width: `${Math.max(pct, today > 0 ? 3 : 0)}%` }} />
                      </div>
                      <div className="text-[10px] text-tx-subtle mt-1.5 whitespace-nowrap">
                        {m.sessionsToday > 0
                          ? `${m.sessionsToday} session${m.sessionsToday > 1 ? 's' : ''} · since ${m.firstSeenToday ? new Date(m.firstSeenToday).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}`
                          : 'Not seen today'}
                      </div>
                    </td>
                    <td className="py-4 px-3 whitespace-nowrap">
                      <div className="font-mono font-bold text-tx text-sm">{fmtDuration(m.weekSeconds)}</div>
                      <div className="text-[10px] text-tx-subtle mt-0.5">total online</div>
                    </td>
                    <td className="py-4 px-3">
                      <div className="flex flex-wrap items-center gap-1">
                        <StatChip icon={<Eye className="w-3 h-3" />} value={m.leadsClicked} label="Leads opened" />
                        <StatChip icon={<MessageCircle className="w-3 h-3" />} value={m.whatsappSent} label="WhatsApp sent" />
                        <StatChip icon={<Mail className="w-3 h-3" />} value={m.emailsSent} label="Emails sent" />
                        <StatChip icon={<Phone className="w-3 h-3" />} value={m.callsMade} label="Calls made" />
                        <StatChip icon={<CheckSquare className="w-3 h-3" />} value={m.tasksCompleted} label="Tasks done" />
                      </div>
                    </td>
                    <td className="py-4 px-4 text-right">
                      <Button variant="ghost" size="sm" className="text-[11px] border border-border group-hover:border-tx/40" onClick={(e: React.MouseEvent) => { e.stopPropagation(); openDetail(m); }}>
                        <span>Details</span>
                        <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                      </Button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* phones & tablets: one card per member */}
      <div className="lg:hidden p-3 sm:p-4 grid gap-3 sm:grid-cols-2">
        {loading ? (
          <div className="col-span-full py-10 text-center text-xs text-tx-muted">Loading team…</div>
        ) : shown.length === 0 ? (
          <div className="col-span-full py-10 text-center text-xs text-tx-muted">No team members match.</div>
        ) : (
          shown.map((m) => {
            const today = m.todaySeconds;
            const pct = Math.min(100, Math.round((today / DAY_TARGET) * 100));
            const barColor = m.isOnline ? 'bg-emerald-500' : pct >= 50 ? 'bg-sky-500' : 'bg-zinc-500';
            return (
              <div
                key={m.id}
                onClick={() => openDetail(m)}
                className="rounded-2xl border border-border bg-surface-2/40 p-4 space-y-3 cursor-pointer active:bg-row-hover hover:bg-row-hover transition"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar m={m} size={42} />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-tx text-sm truncate max-w-[140px]">{m.name}</span>
                        <RoleBadge role={m.role} />
                      </div>
                      <div className="text-[11px] text-tx-subtle truncate max-w-[200px] mt-0.5">{m.email}</div>
                    </div>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <StatusBlock m={m} now={now} />
                  </div>
                </div>

                <div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[10px] uppercase tracking-wider text-tx-subtle font-semibold">Online today</span>
                    <span className="text-[10px] text-tx-subtle">{pct}% of 8h</span>
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="font-mono font-bold text-tx text-sm">{fmtDuration(today)}</span>
                    <div className="h-2 flex-1 rounded-full bg-surface-2 border border-border overflow-hidden">
                      <div className={`h-full rounded-full ${barColor}`} style={{ width: `${Math.max(pct, today > 0 ? 3 : 0)}%` }} />
                    </div>
                  </div>
                  <div className="text-[10px] text-tx-subtle mt-1.5">
                    {m.sessionsToday > 0
                      ? `${m.sessionsToday} session${m.sessionsToday > 1 ? 's' : ''} · since ${m.firstSeenToday ? new Date(m.firstSeenToday).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}`
                      : 'Not seen today'}
                    {' · '}Last 7 days: <span className="font-mono font-semibold text-tx-muted">{fmtDuration(m.weekSeconds)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <StatChip icon={<Eye className="w-3 h-3" />} value={m.leadsClicked} label="Leads opened" />
                  <StatChip icon={<MessageCircle className="w-3 h-3" />} value={m.whatsappSent} label="WhatsApp sent" />
                  <StatChip icon={<Mail className="w-3 h-3" />} value={m.emailsSent} label="Emails sent" />
                  <StatChip icon={<Phone className="w-3 h-3" />} value={m.callsMade} label="Calls made" />
                  <StatChip icon={<CheckSquare className="w-3 h-3" />} value={m.tasksCompleted} label="Tasks done" />
                </div>

                <Button variant="ghost" size="sm" className="w-full border border-border text-[11px]" onClick={(e: React.MouseEvent) => { e.stopPropagation(); openDetail(m); }}>
                  <span>View details</span>
                  <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                </Button>
              </div>
            );
          })
        )}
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
                  <div className="mt-1"><RoleBadge role={selected.role} /></div>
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
