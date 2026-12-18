import React, { useState, useEffect, useMemo } from 'react';
import { api, apiFetch } from '../api/client.js';
import {
  Calendar,
  Video,
  Plus,
  RefreshCw,
  Clock,
  CheckCircle2,
  XCircle,
  Sparkles,
  Phone,
  MessageCircle,
  Building,
  Copy,
  Users,
  Zap,
  Trash2,
  Link2,
  CalendarClock,
  Mail,
  Share2,
} from 'lucide-react';
import { Card, Button, Input, Modal } from '../components/ui/index.js';
import { CallRoom } from '../components/call/CallRoom.js';
import { saveCallDraft } from '../lib/callDraft.js';
import { newRoomCode, roomCodeFromUrl, roomUrl } from '../lib/socketBase.js';

interface MeetingLead {
  id: string;
  name: string;
  city?: string;
  country?: string;
  website?: string;
  phoneNorm?: string;
  phones?: string[];
  emails?: string[];
}

interface Meeting {
  id: string;
  leadId: string;
  title: string;
  startTime: string;
  endTime?: string;
  meetLink?: string;
  status: string;
  notes?: string;
  lead?: MeetingLead | null;
}

type Tab = 'upcoming' | 'past' | 'all';

const statusStyle: Record<string, string> = {
  scheduled: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30',
  completed: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  cancelled: 'bg-red-500/10 text-red-400 border-red-500/30',
  no_show: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
};

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const diff = d.getTime() - Date.now();
  const mins = Math.round(diff / 60000);
  if (Math.abs(mins) < 1) return 'Now';
  if (mins > 0 && mins < 60) return `in ${mins} min`;
  if (mins < 0 && mins > -60) return `${-mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs > 0 && hrs < 24) return `in ${hrs} h`;
  if (hrs < 0 && hrs > -24) return `${-hrs} h ago`;
  return d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

export const MeetingsPage: React.FC = () => {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [availableLeads, setAvailableLeads] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [seeding, setSeeding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('upcoming');

  // Live call overlay
  const [activeRoom, setActiveRoom] = useState<{ code: string; title: string } | null>(null);

  // Share-link dialog shown right after a meeting link is created
  const [share, setShare] = useState<{ link: string; title: string; time?: string; invite?: string } | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [shareCopied, setShareCopied] = useState(false);

  // Schedule modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [meetingTargetType, setMeetingTargetType] = useState<'crm' | 'team'>('crm');
  const [customParticipantName, setCustomParticipantName] = useState('');
  const [selectedLeadId, setSelectedLeadId] = useState('');
  const [title, setTitle] = useState('Discovery & Growth Strategy Session');
  const [startTime, setStartTime] = useState('');
  const [notes, setNotes] = useState('');
  const [roomLink, setRoomLink] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadMeetings = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<any>('/meetings');
      setMeetings(Array.isArray(res) ? res : res?.data || []);
    } catch (err) {
      console.error('Failed to load meetings:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadLeads = async () => {
    try {
      const res = await api.get<any>('/leads?limit=100');
      const list = res?.items || (Array.isArray(res?.data) ? res.data : []);
      setAvailableLeads(list);
      if (list.length > 0 && !selectedLeadId) setSelectedLeadId(list[0].id);
    } catch (err) {
      console.error('Failed to load leads:', err);
    }
  };

  useEffect(() => {
    loadMeetings();
    loadLeads();
  }, []);

  const now = Date.now();
  const stats = useMemo(() => {
    const today = new Date().toDateString();
    return {
      upcoming: meetings.filter((m) => m.status === 'scheduled' && new Date(m.startTime).getTime() >= now - 3600000).length,
      today: meetings.filter((m) => new Date(m.startTime).toDateString() === today && m.status !== 'cancelled').length,
      completed: meetings.filter((m) => m.status === 'completed').length,
    };
  }, [meetings, now]);

  const visible = useMemo(() => {
    const t = Date.now() - 3600000; // a meeting stays "upcoming" for 1h after start
    let list = meetings;
    if (tab === 'upcoming') list = meetings.filter((m) => m.status === 'scheduled' && new Date(m.startTime).getTime() >= t);
    if (tab === 'past') list = meetings.filter((m) => m.status !== 'scheduled' || new Date(m.startTime).getTime() < t);
    return [...list].sort((a, b) =>
      tab === 'upcoming'
        ? new Date(a.startTime).getTime() - new Date(b.startTime).getTime()
        : new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
    );
  }, [meetings, tab]);

  const openScheduleModal = () => {
    setRoomLink(roomUrl(newRoomCode()));
    setInviteEmail('');
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(14, 0, 0, 0);
    const offset = tomorrow.getTimezoneOffset() * 60000;
    setStartTime(new Date(tomorrow.getTime() - offset).toISOString().slice(0, 16));
    setError('');
    setIsModalOpen(true);
  };

  const joinRoom = (link: string, meetingTitle: string) => {
    setActiveRoom({ code: roomCodeFromUrl(link), title: meetingTitle });
  };

  const handleStartInstant = async () => {
    const link = roomUrl(newRoomCode());
    try {
      await apiFetch('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          leadId: 'team',
          title: 'Instant Meeting',
          startTime: new Date().toISOString(),
          meetLink: link,
          notes: 'Instant room started from the Meetings page',
        }),
      });
      loadMeetings();
    } catch {
      /* the room still works without a saved record */
    }
    setShare({ link, title: 'Instant Meeting' });
  };

  const copyShareLink = (link: string) => {
    navigator.clipboard?.writeText(link).catch(() => {});
    setShareCopied(true);
    setTimeout(() => setShareCopied(false), 2000);
  };

  const inviteText = (m: Meeting) =>
    `Meeting: ${m.title}\nTime: ${new Date(m.startTime).toLocaleString()}\nJoin (no install needed): ${m.meetLink || ''}`;

  const handleCopyInvite = (m: Meeting) => {
    navigator.clipboard?.writeText(inviteText(m)).catch(() => {});
    setCopiedId(m.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const describeInvite = (inv: any): string | undefined => {
    if (!inv) return undefined;
    return inv.delivered
      ? `Invite email sent to ${inv.to}.`
      : `Invite email to ${inv.to} was NOT delivered${inv.notice ? ` (${inv.notice})` : ''}. Share the link manually.`;
  };

  const handleEmailInvite = async (m: Meeting) => {
    const suggested = m.lead?.emails?.[0] || '';
    const email = window.prompt('Send the meeting invite to which email?', suggested);
    if (!email) return;
    try {
      const res = await apiFetch<any>(`/meetings/${m.id}/invite`, { method: 'POST', body: JSON.stringify({ email }) });
      setNotice(describeInvite(res?.data ?? res) || 'Invite processed.');
    } catch (err: any) {
      setNotice(`Invite failed: ${err.message}`);
    }
  };

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!startTime) return setError('Please select a meeting time.');
    if (meetingTargetType === 'crm' && !selectedLeadId) return setError('Please select a business client.');
    setScheduling(true);
    setError('');
    try {
      const person = customParticipantName.trim();
      const finalLink = roomLink || roomUrl(newRoomCode());
      const res = await apiFetch<any>('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          leadId: meetingTargetType === 'team' ? 'team' : selectedLeadId,
          title: meetingTargetType === 'team' && person ? `${person} — ${title}` : title,
          startTime: new Date(startTime).toISOString(),
          notes: meetingTargetType === 'team' && person ? `Meeting with: ${person}\n${notes}` : notes,
          meetLink: finalLink,
          inviteEmail: inviteEmail.trim() || undefined,
          guestName: person || undefined,
        }),
      });
      if (res?.success !== false) {
        setIsModalOpen(false);
        const inv = res?.invite ?? res?.data?.invite;
        setShare({ link: finalLink, title, time: new Date(startTime).toLocaleString(), invite: describeInvite(inv) });
        loadMeetings();
      }
    } catch (err: any) {
      setError(err.message || 'Failed to schedule meeting');
    } finally {
      setScheduling(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      const res = await api.post<any>('/leads/seed-test-data', {});
      setNotice(`Added sample meetings for ${res.meetingsCount} clients.`);
      loadMeetings();
    } catch (err: any) {
      setNotice(`Failed to add samples: ${err.message}`);
    } finally {
      setSeeding(false);
    }
  };

  const handleStatusChange = async (id: string, status: string) => {
    try {
      await apiFetch(`/meetings/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMeetings((prev) => prev.map((m) => (m.id === id ? { ...m, status } : m)));
    } catch (err) {
      console.error(err);
    }
  };

  const handleDelete = async (id: string) => {
    if (!window.confirm('Remove this meeting?')) return;
    try {
      await apiFetch(`/meetings/${id}`, { method: 'DELETE' });
      setMeetings((prev) => prev.filter((m) => m.id !== id));
    } catch (err: any) {
      alert(err.message || 'Failed to delete meeting');
    }
  };

  const StatTile: React.FC<{ icon: React.ReactNode; label: string; value: number }> = ({ icon, label, value }) => (
    <div className="card-luxury p-4 flex items-center gap-3">
      <div className="w-10 h-10 rounded-xl bg-surface-2 border border-border flex items-center justify-center text-tx">{icon}</div>
      <div>
        <div className="text-2xl font-bold text-tx leading-none">{value}</div>
        <div className="text-[11px] text-tx-muted mt-1">{label}</div>
      </div>
    </div>
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-tx leading-tight">
            Meetings &amp; Video Calls.
          </h1>
          <p className="text-sm text-tx-muted mt-2">
            Video rooms hosted on your own CRM server — HD calls, screen sharing, and one-click invite links for clients.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Button variant="ghost" size="sm" onClick={loadMeetings} disabled={loading} className="p-2.5" title="Refresh">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="ghost" size="sm" onClick={handleStartInstant} className="border border-border">
            <Zap className="w-3.5 h-3.5 mr-1.5" />
            <span>Start Instant Meeting</span>
          </Button>
          <Button variant="primary" size="sm" onClick={openScheduleModal}>
            <Plus className="w-4 h-4 mr-1.5" />
            <span>Schedule Call</span>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatTile icon={<CalendarClock className="w-5 h-5" />} label="Upcoming meetings" value={stats.upcoming} />
        <StatTile icon={<Calendar className="w-5 h-5" />} label="Scheduled today" value={stats.today} />
        <StatTile icon={<CheckCircle2 className="w-5 h-5" />} label="Completed" value={stats.completed} />
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center justify-between text-xs text-tx">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
            {notice}
          </span>
          <button onClick={() => setNotice(null)} className="text-tx-subtle hover:text-tx">
            ✕
          </button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 bg-surface-2 border border-border rounded-xl w-fit">
        {(['upcoming', 'past', 'all'] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
              tab === t ? 'bg-tx text-canvas' : 'text-tx-muted hover:text-tx'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* List */}
      {loading ? (
        <Card className="p-16 text-center text-tx-muted text-xs">Loading meetings…</Card>
      ) : visible.length === 0 ? (
        <Card className="p-14 text-center text-tx-muted text-xs space-y-4">
          <Video className="w-10 h-10 text-tx-subtle mx-auto" />
          <p>{tab === 'upcoming' ? 'No upcoming meetings.' : 'Nothing here yet.'} Start a room or schedule one with a client.</p>
          <div className="flex justify-center gap-2">
            <Button variant="primary" size="sm" onClick={handleStartInstant}>
              <Zap className="w-3.5 h-3.5 mr-1.5" />
              <span>Start instant meeting</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={handleSeed} loading={seeding}>
              <Sparkles className="w-3.5 h-3.5 mr-1.5" />
              <span>Add sample meetings</span>
            </Button>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {visible.map((m) => {
            const lead = m.lead;
            const phone = lead?.phoneNorm || lead?.phones?.[0];
            const cleanPhone = phone ? phone.replace(/[^\d]/g, '') : null;
            const waLink = cleanPhone ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(inviteText(m))}` : null;
            const live = m.status === 'scheduled';
            return (
              <div key={m.id} className="card-luxury p-5 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-serif font-semibold text-tx text-base truncate">{m.title}</h3>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs text-tx-muted">
                      <span className="flex items-center gap-1 text-tx font-medium">
                        <Building className="w-3.5 h-3.5" />
                        {lead?.name || 'Team meeting'}
                      </span>
                      {lead?.city && <span>📍 {lead.city}{lead.country ? `, ${lead.country}` : ''}</span>}
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold uppercase px-2.5 py-1 rounded-full border ${statusStyle[m.status] || 'border-border text-tx-muted'}`}>
                    {m.status.replace('_', ' ')}
                  </span>
                </div>

                <div className="flex items-center gap-4 text-xs">
                  <span className="flex items-center gap-1.5 font-mono text-tx">
                    <Clock className="w-3.5 h-3.5" />
                    {new Date(m.startTime).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                  <span className="text-emerald-500 font-semibold">{timeLabel(m.startTime)}</span>
                </div>

                {m.meetLink && (
                  <div className="flex items-center gap-2 text-[11px] font-mono text-tx-muted bg-surface-2 border border-border rounded-xl px-3 py-2">
                    <Link2 className="w-3.5 h-3.5 flex-shrink-0" />
                    <span className="truncate flex-1">{m.meetLink}</span>
                  </div>
                )}

                {m.notes && (
                  <p className="text-xs text-tx-muted bg-surface-2 p-2.5 rounded-xl border border-border whitespace-pre-line">{m.notes}</p>
                )}

                <div className="flex items-center gap-2 flex-wrap pt-1">
                  {m.meetLink && live && (
                    <Button variant="primary" size="sm" onClick={() => joinRoom(m.meetLink!, m.title)}>
                      <Video className="w-3.5 h-3.5 mr-1.5" />
                      <span>Join call</span>
                    </Button>
                  )}
                  {m.meetLink && (
                    <>
                      <Button variant="ghost" size="sm" onClick={() => handleCopyInvite(m)} className="border border-border">
                        {copiedId === m.id ? <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-500" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                        <span>{copiedId === m.id ? 'Copied' : 'Copy link'}</span>
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleEmailInvite(m)} className="border border-border">
                        <Mail className="w-3.5 h-3.5 mr-1" />
                        <span>Email invite</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setShare({ link: m.meetLink!, title: m.title, time: new Date(m.startTime).toLocaleString() })}
                        className="border border-border"
                      >
                        <Share2 className="w-3.5 h-3.5 mr-1" />
                        <span>Share</span>
                      </Button>
                    </>
                  )}
                  {waLink && (
                    <a href={waLink} target="_blank" rel="noopener noreferrer">
                      <Button variant="ghost" size="sm" className="border border-border">
                        <MessageCircle className="w-3.5 h-3.5 mr-1" />
                        <span>WhatsApp invite</span>
                      </Button>
                    </a>
                  )}
                  {phone && (
                    <a href={`tel:${phone}`} className="text-[11px] font-mono text-tx-muted hover:text-tx flex items-center gap-1 px-1">
                      <Phone className="w-3 h-3" />
                      {phone}
                    </a>
                  )}
                  <div className="ml-auto flex items-center gap-1">
                    {live && (
                      <>
                        <Button variant="ghost" size="sm" onClick={() => handleStatusChange(m.id, 'completed')} title="Mark completed">
                          <CheckCircle2 className="w-4 h-4" />
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleStatusChange(m.id, 'cancelled')} title="Cancel">
                          <XCircle className="w-4 h-4" />
                        </Button>
                      </>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => handleDelete(m.id)} className="text-tx-subtle hover:text-red-500" title="Delete">
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Schedule Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Schedule Meeting">
        {error && <div className="p-3 mb-4 text-xs rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">{error}</div>}

        <form onSubmit={handleSchedule} className="space-y-4">
          <div className="grid grid-cols-2 gap-2">
            {([
              ['crm', 'CRM Client', Building],
              ['team', 'Team / Other', Users],
            ] as const).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMeetingTargetType(key)}
                className={`text-xs py-2 px-3 rounded-btn border flex items-center justify-center gap-1.5 transition ${
                  meetingTargetType === key
                    ? 'bg-tx text-canvas font-semibold border-tx'
                    : 'bg-surface-2 border-border text-tx-muted hover:text-tx'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          {meetingTargetType === 'crm' ? (
            <div>
              <label className="block text-xs font-medium text-tx-muted mb-1.5">Business client *</label>
              <select
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="input-luxury text-xs cursor-pointer font-medium"
                required
              >
                {availableLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} — {l.city}, {l.country}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <Input
              label="Participant name *"
              placeholder="e.g. Ali (Developer) or Client name"
              value={customParticipantName}
              onChange={(e) => setCustomParticipantName(e.target.value)}
              required
            />
          )}

          <Input label="Topic" value={title} onChange={(e) => setTitle(e.target.value)} required />
          <Input
            type="datetime-local"
            label="Date & time *"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="font-mono text-xs"
            required
          />

          <Input
            type="email"
            label="Send invite to (email)"
            placeholder={
              meetingTargetType === 'crm'
                ? availableLeads.find((l) => l.id === selectedLeadId)?.emails?.[0] || 'client@example.com'
                : 'participant@example.com'
            }
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
          />
          <p className="text-[11px] text-tx-subtle -mt-2">
            The link and time are emailed automatically. For CRM clients, leave empty to use the lead's saved email.
          </p>

          <div>
            <label className="block text-xs font-medium text-tx-muted mb-1.5">Room link (hosted on this CRM)</label>
            <div className="flex gap-2">
              <input readOnly value={roomLink} className="input-luxury text-xs font-mono flex-1" />
              <Button type="button" variant="ghost" size="sm" onClick={() => navigator.clipboard?.writeText(roomLink)} title="Copy">
                <Copy className="w-3.5 h-3.5" />
              </Button>
            </div>
            <p className="text-[11px] text-tx-subtle mt-1">Anyone with this link can join from the browser — no account or app needed.</p>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={scheduling}>
              Confirm meeting
            </Button>
          </div>
        </form>
      </Modal>

      {/* Share link dialog */}
      <Modal isOpen={!!share} onClose={() => setShare(null)} title="Meeting link ready">
        {share && (
          <div className="space-y-4">
            <div className="text-xs text-tx-muted">
              <span className="font-semibold text-tx">{share.title}</span>
              {share.time ? ` · ${share.time}` : ''}
            </div>
            {share.invite && (
              <div className="p-3 rounded-xl border border-border bg-surface-2 text-xs text-tx">{share.invite}</div>
            )}
            <div>
              <label className="block text-xs font-medium text-tx-muted mb-1.5">Share this link — anyone can join from the browser</label>
              <div className="flex gap-2">
                <input readOnly value={share.link} onFocus={(e) => e.currentTarget.select()} className="input-luxury text-xs font-mono flex-1" />
                <Button variant="primary" size="sm" onClick={() => copyShareLink(share.link)}>
                  {shareCopied ? <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> : <Copy className="w-3.5 h-3.5 mr-1" />}
                  <span>{shareCopied ? 'Copied' : 'Copy'}</span>
                </Button>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`${share.title}${share.time ? ` (${share.time})` : ''}\nJoin: ${share.link}`)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button variant="ghost" size="sm" className="w-full border border-border">
                  <MessageCircle className="w-3.5 h-3.5 mr-1.5" />
                  <span>Send on WhatsApp</span>
                </Button>
              </a>
              <a
                href={`mailto:?subject=${encodeURIComponent(share.title)}&body=${encodeURIComponent(`Join the meeting here: ${share.link}`)}`}
              >
                <Button variant="ghost" size="sm" className="w-full border border-border">
                  <Mail className="w-3.5 h-3.5 mr-1.5" />
                  <span>Send by email</span>
                </Button>
              </a>
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-border">
              <Button variant="ghost" size="sm" onClick={() => setShare(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  joinRoom(share.link, share.title);
                  setShare(null);
                }}
              >
                <Video className="w-3.5 h-3.5 mr-1.5" />
                <span>Join now</span>
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {activeRoom && (
        <div className="fixed inset-0 z-[100]">
          <CallRoom roomId={activeRoom.code} title={activeRoom.title} onEnd={(s) => saveCallDraft(s, activeRoom.title).then(loadMeetings)} onLeave={() => setActiveRoom(null)} />
        </div>
      )}
    </div>
  );
};
