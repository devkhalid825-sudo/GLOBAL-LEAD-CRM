import React, { useState, useEffect, useMemo } from 'react';
import { apiFetch } from '../api/client.js';
import {
  FileText,
  Plus,
  Sparkles,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Mail,
  Wand2,
  Eye,
  Send,
  BadgeCheck,
  Wallet,
} from 'lucide-react';
import { Card, Button, Input, Select, Textarea, Modal } from '../components/ui/index.js';

interface ProposalItem {
  item: string;
  qty: number;
  rate: number;
}

interface Proposal {
  id: string;
  leadId: string;
  token: string;
  title: string;
  currency: string;
  items: ProposalItem[];
  totalAmount: number;
  status: string;
  notes?: string;
  viewedAt?: string | null;
  createdAt: string;
}

const statusStyle: Record<string, string> = {
  draft: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/30',
  sent: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
  viewed: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
  accepted: 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30',
  rejected: 'bg-red-500/10 text-red-400 border-red-500/30',
};

export const ProposalsPage: React.FC = () => {
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [loading, setLoading] = useState(true);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);

  // Auto generate
  const [autoCount, setAutoCount] = useState(5);
  const [autoSend, setAutoSend] = useState(true);
  const [autoAI, setAutoAI] = useState(false);
  const [autoRunning, setAutoRunning] = useState(false);

  // New Proposal Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [availableLeads, setAvailableLeads] = useState<any[]>([]);
  const [leadId, setLeadId] = useState('');
  const [title, setTitle] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [items, setItems] = useState<ProposalItem[]>([{ item: 'Digital Strategy & Acquisition Setup', qty: 1, rate: 500 }]);
  const [notes, setNotes] = useState('');
  const [emailNow, setEmailNow] = useState(true);
  const [generatingAI, setGeneratingAI] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const loadProposals = async () => {
    setLoading(true);
    try {
      // apiFetch already unwraps { success, data }
      const res = await apiFetch<any>('/proposals');
      setProposals(Array.isArray(res) ? res : res?.data || []);
    } catch (err) {
      console.error('Failed to load proposals:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadLeads = async () => {
    try {
      const res = await apiFetch<any>('/leads?limit=200');
      const list = res?.items || (Array.isArray(res?.data) ? res.data : Array.isArray(res) ? res : []);
      setAvailableLeads(list);
      if (list.length > 0 && !leadId) setLeadId(list[0].id);
    } catch (err) {
      console.error('Failed to load leads for proposals:', err);
    }
  };

  useEffect(() => {
    loadProposals();
    loadLeads();
  }, []);

  const leadName = (id: string) => availableLeads.find((l) => l.id === id)?.name || `${id.slice(0, 8)}…`;
  const selectedLead = availableLeads.find((l) => l.id === leadId);
  const selectedLeadEmail: string | undefined = Array.isArray(selectedLead?.emails) ? selectedLead.emails[0] : undefined;

  const stats = useMemo(() => {
    const won = proposals.filter((p) => p.status === 'accepted');
    return {
      total: proposals.length,
      sent: proposals.filter((p) => p.status !== 'draft').length,
      accepted: won.length,
      value: won.reduce((s, p) => s + p.totalAmount, 0),
    };
  }, [proposals]);

  const handleCopyLink = (token: string) => {
    navigator.clipboard.writeText(`${window.location.origin}/p/${token}`);
    setCopiedToken(token);
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleSendEmail = async (p: Proposal) => {
    setSendingId(p.id);
    try {
      const r = await apiFetch<any>(`/proposals/${p.id}/send-email`, { method: 'POST', body: JSON.stringify({}) });
      setNotice(
        r?.delivered
          ? `Proposal emailed to ${r.to}.`
          : `Proposal saved for ${r?.to}, but no mail provider is configured (add a Resend/Brevo key to send real email).`
      );
      loadProposals();
    } catch (err: any) {
      setNotice(`Could not email proposal: ${err.message}`);
    } finally {
      setSendingId(null);
    }
  };

  const handleAutoGenerate = async () => {
    setAutoRunning(true);
    setNotice(null);
    try {
      const r = await apiFetch<any>('/proposals/auto-generate-batch', {
        method: 'POST',
        body: JSON.stringify({ count: autoCount, autoSend, useAI: autoAI }),
      });
      const skipped = (r?.results || []).filter((x: any) => x.sent === false).length;
      setNotice(
        `Created ${r?.created ?? 0} proposal(s)` +
          (autoSend ? `, emailed ${r?.emailed ?? 0}${skipped ? ` (${skipped} not emailed — no email or no mail provider)` : ''}` : '') +
          '.' +
          (r?.created === 0 ? ' No suitable leads without a proposal were found.' : '')
      );
      loadProposals();
    } catch (err: any) {
      setNotice(`Auto-generate failed: ${err.message}`);
    } finally {
      setAutoRunning(false);
    }
  };

  const handleItemChange = (index: number, field: keyof ProposalItem, val: any) => {
    const next = [...items];
    next[index] = { ...next[index], [field]: val };
    setItems(next);
  };

  const total = items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.rate) || 0), 0);

  const handleAIGenerate = async () => {
    if (!leadId) return setErrorMessage('Select a client first');
    setGeneratingAI(true);
    setErrorMessage('');
    try {
      const d = await apiFetch<any>('/proposals/ai-generate', { method: 'POST', body: JSON.stringify({ leadId }) });
      if (d) {
        if (d.title) setTitle(d.title);
        if (Array.isArray(d.items) && d.items.length > 0) setItems(d.items);
        if (d.notes) setNotes(d.notes);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Draft generation failed');
    } finally {
      setGeneratingAI(false);
    }
  };

  const handleCreateProposal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadId || !title || items.length === 0) return setErrorMessage('Please fill out all required fields');
    setSubmitting(true);
    setErrorMessage('');
    try {
      const body: any = { leadId, title, currency, items, notes };
      const wantEmail = emailNow && !!selectedLeadEmail;
      const res = await fetchCreate(body, wantEmail);
      setIsModalOpen(false);
      setTitle('');
      setNotes('');
      setItems([{ item: 'Digital Strategy & Acquisition Setup', qty: 1, rate: 500 }]);
      if (wantEmail) {
        setNotice(
          res?.email?.delivered
            ? `Proposal published and emailed to ${res.email.to}.`
            : res?.email?.error
            ? `Proposal published, email failed: ${res.email.error}`
            : 'Proposal published (no mail provider configured, so it was not emailed).'
        );
      } else {
        setNotice('Proposal published.');
      }
      loadProposals();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to create proposal');
    } finally {
      setSubmitting(false);
    }
  };

  // Create, then email through the dedicated endpoint (apiFetch unwraps `data`, so we send in a second call)
  const fetchCreate = async (body: any, wantEmail: boolean) => {
    const raw = await apiFetch<any>('/proposals', { method: 'POST', body: JSON.stringify(body) });
    if (wantEmail && raw?.id) {
      const email = await apiFetch<any>(`/proposals/${raw.id}/send-email`, { method: 'POST', body: JSON.stringify({}) }).catch(
        (e: any) => ({ error: e.message })
      );
      return { ...raw, email };
    }
    return raw;
  };

  const StatTile: React.FC<{ icon: React.ReactNode; label: string; value: string | number }> = ({ icon, label, value }) => (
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
            Commercial Proposals.
          </h1>
          <p className="text-sm text-tx-muted mt-2">
            Generate proposals automatically, email them with a private client link, and track views and approvals.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Button variant="ghost" size="sm" onClick={loadProposals} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button variant="primary" size="sm" onClick={() => setIsModalOpen(true)}>
            <Plus className="w-4 h-4 mr-1.5" />
            <span>New Proposal</span>
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatTile icon={<FileText className="w-5 h-5" />} label="Total proposals" value={stats.total} />
        <StatTile icon={<Send className="w-5 h-5" />} label="Sent to clients" value={stats.sent} />
        <StatTile icon={<BadgeCheck className="w-5 h-5" />} label="Accepted" value={stats.accepted} />
        <StatTile icon={<Wallet className="w-5 h-5" />} label="Won value" value={stats.value.toLocaleString()} />
      </div>

      {/* Auto generator */}
      <div className="card-luxury p-5 flex flex-col lg:flex-row lg:items-center gap-4 justify-between">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-500 flex-shrink-0">
            <Wand2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-serif font-semibold text-tx">Auto-generate proposals</h2>
            <p className="text-xs text-tx-muted mt-0.5 max-w-xl">
              Picks random leads that don't have a proposal yet, builds a varied service package for each, and can email it with the client link automatically.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-4 flex-wrap">
          <label className="flex items-center gap-2 text-xs text-tx-muted">
            Leads
            <input
              type="number"
              min={1}
              max={20}
              value={autoCount}
              onChange={(e) => setAutoCount(Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 1)))}
              className="input-luxury text-xs w-16 text-center font-mono"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-tx cursor-pointer">
            <input type="checkbox" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} />
            <Mail className="w-3.5 h-3.5" /> Email automatically
          </label>
          <label className="flex items-center gap-1.5 text-xs text-tx cursor-pointer" title="Uses your Gemini key (counts towards quota)">
            <input type="checkbox" checked={autoAI} onChange={(e) => setAutoAI(e.target.checked)} />
            <Sparkles className="w-3.5 h-3.5" /> Use AI
          </label>
          <Button variant="primary" size="sm" onClick={handleAutoGenerate} loading={autoRunning}>
            <Wand2 className="w-3.5 h-3.5 mr-1.5" />
            <span>Generate now</span>
          </Button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 flex items-center justify-between text-xs text-tx">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-tx-subtle hover:text-tx">
            ✕
          </button>
        </div>
      )}

      {/* Proposals Table */}
      <Card className="p-0 overflow-hidden">
        {loading ? (
          <div className="p-12 text-center text-tx-muted text-xs">
            <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
            Loading proposals…
          </div>
        ) : proposals.length === 0 ? (
          <div className="p-12 text-center text-tx-muted text-xs">
            <FileText className="w-10 h-10 text-tx-subtle mx-auto mb-3" />
            No proposals yet. Use "Generate now" above or click "New Proposal".
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-tx border-collapse">
              <thead>
                <tr className="border-b border-border text-tx-subtle text-[11px] bg-surface-2">
                  <th className="py-3 px-4 font-medium">Proposal</th>
                  <th className="py-3 px-4 font-medium">Client</th>
                  <th className="py-3 px-4 font-medium text-right">Amount</th>
                  <th className="py-3 px-4 font-medium text-center">Status</th>
                  <th className="py-3 px-4 font-medium text-center">Actions</th>
                  <th className="py-3 px-4 font-medium text-right">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {proposals.map((p) => (
                  <tr key={p.id} className="hover:bg-row-hover transition">
                    <td className="py-3.5 px-4">
                      <div className="font-serif text-sm font-semibold text-tx">{p.title}</div>
                      {p.notes && <p className="text-[11px] text-tx-muted truncate max-w-xs mt-0.5">{p.notes}</p>}
                    </td>
                    <td className="py-3.5 px-4 font-medium">{leadName(p.leadId)}</td>
                    <td className="py-3.5 px-4 text-right font-bold font-mono">
                      {p.currency} {p.totalAmount.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 text-center">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2.5 py-1 rounded-full border ${
                          statusStyle[p.viewedAt && p.status === 'sent' ? 'viewed' : p.status] || 'border-border'
                        }`}
                      >
                        {p.viewedAt && p.status === 'sent' ? (
                          <>
                            <Eye className="w-3 h-3" /> viewed
                          </>
                        ) : (
                          p.status
                        )}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-center gap-1">
                        <Button variant="ghost" size="sm" onClick={() => handleSendEmail(p)} loading={sendingId === p.id} title="Email to client">
                          <Mail className="w-3.5 h-3.5 mr-1" />
                          <span>Email</span>
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => handleCopyLink(p.token)} title="Copy client link">
                          {copiedToken === p.token ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        </Button>
                        <a href={`/p/${p.token}`} target="_blank" rel="noopener noreferrer" className="p-1.5 text-tx-muted hover:text-tx" title="Open client portal">
                          <ExternalLink className="w-4 h-4" />
                        </a>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right text-tx-subtle font-mono">{new Date(p.createdAt).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* New Proposal Modal */}
      <Modal isOpen={isModalOpen} onClose={() => setIsModalOpen(false)} title="Build Commercial Proposal" maxWidth="max-w-2xl">
        {errorMessage && <div className="p-3 mb-4 text-xs rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">{errorMessage}</div>}

        <form onSubmit={handleCreateProposal} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-tx-muted mb-1.5">Target business client *</label>
              <select
                value={leadId}
                onChange={(e) => setLeadId(e.target.value)}
                className="input-luxury text-xs cursor-pointer font-medium"
                required
              >
                {availableLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} — {l.city || 'Local'}, {l.country || 'Global'}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end">
              <Button type="button" variant="ghost" size="sm" onClick={handleAIGenerate} loading={generatingAI} className="w-full">
                <Sparkles className="w-3.5 h-3.5 mr-1.5" />
                <span>Draft with AI</span>
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Input
                label="Proposal title *"
                placeholder="e.g. Digital Marketing & Client Acquisition Scope"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
            <Select label="Currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="USD">USD ($)</option>
              <option value="PKR">PKR (Rs)</option>
              <option value="AED">AED</option>
              <option value="GBP">GBP (£)</option>
              <option value="SAR">SAR</option>
            </Select>
          </div>

          {/* Items */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <label className="block text-xs font-medium text-tx-muted uppercase">Pricing &amp; deliverables</label>
              <Button type="button" variant="ghost" size="sm" onClick={() => setItems([...items, { item: '', qty: 1, rate: 100 }])}>
                <Plus className="w-3.5 h-3.5 mr-1" />
                <span>Add row</span>
              </Button>
            </div>
            <div className="grid grid-cols-[1fr_64px_96px_32px] gap-2 text-[10px] uppercase text-tx-subtle px-1">
              <span>Service</span>
              <span className="text-center">Qty</span>
              <span className="text-center">Rate</span>
              <span />
            </div>
            {items.map((row, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_64px_96px_32px] gap-2 items-center">
                <input
                  type="text"
                  placeholder="Service description"
                  value={row.item}
                  onChange={(e) => handleItemChange(idx, 'item', e.target.value)}
                  className="input-luxury text-xs min-w-0"
                  required
                />
                <input
                  type="number"
                  min={1}
                  value={row.qty}
                  onChange={(e) => handleItemChange(idx, 'qty', parseInt(e.target.value, 10) || 1)}
                  className="input-luxury text-xs text-center font-mono min-w-0"
                  required
                />
                <input
                  type="number"
                  min={0}
                  value={row.rate}
                  onChange={(e) => handleItemChange(idx, 'rate', parseFloat(e.target.value) || 0)}
                  className="input-luxury text-xs text-center font-mono min-w-0"
                  required
                />
                {items.length > 1 ? (
                  <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="p-1.5 text-tx-subtle hover:text-red-500">
                    <Trash2 className="w-4 h-4" />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
            <div className="flex justify-end pt-2 text-sm font-bold text-tx font-mono">
              Total: {currency} {total.toLocaleString()}
            </div>
          </div>

          <Textarea
            rows={3}
            label="Scope & terms summary"
            placeholder="Summary of deliverables, payment milestones, and guarantee…"
            value={notes}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setNotes(e.target.value)}
          />

          <label className={`flex items-center gap-2 text-xs p-3 rounded-xl border border-border bg-surface-2 ${selectedLeadEmail ? 'cursor-pointer text-tx' : 'text-tx-subtle'}`}>
            <input type="checkbox" checked={emailNow && !!selectedLeadEmail} disabled={!selectedLeadEmail} onChange={(e) => setEmailNow(e.target.checked)} />
            <Mail className="w-3.5 h-3.5" />
            {selectedLeadEmail ? (
              <span>
                Email this proposal automatically to <strong className="font-mono">{selectedLeadEmail}</strong>
              </span>
            ) : (
              <span>This client has no email on file — the proposal link can still be copied or sent on WhatsApp.</span>
            )}
          </label>

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="ghost" size="sm" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" loading={submitting}>
              {emailNow && selectedLeadEmail ? 'Publish & email' : 'Publish proposal'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
