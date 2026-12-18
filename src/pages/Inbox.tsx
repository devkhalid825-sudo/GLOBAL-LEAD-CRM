import React, { useState, useEffect } from 'react';
import { apiFetchEnvelope as apiFetch } from '../api/client.js';
import {
  Inbox,
  Send,
  Mail,
  Search,
  RefreshCw,
  Plus,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  XCircle,
  Clock,
  ShieldAlert,
  MailCheck,
} from 'lucide-react';
import {
  Card,
  Button,
  Input,
  Select,
  Textarea,
  Modal,
  Pill,
} from '../components/ui/index.js';

interface EmailMessage {
  id: string;
  leadId?: string;
  direction: string;
  from: string;
  to: string;
  subject: string;
  bodyText?: string;
  bodyHtml?: string;
  status: string;
  error?: string | null;
  messageId?: string | null;
  createdAt: string;
}

interface EmailTemplate {
  id: string;
  name: string;
  subject: string;
  bodyHtml: string;
  bodyText?: string;
  category: string;
}

// What each status means, in plain words, so the user always knows where the email is.
const STATUS_INFO: Record<string, { label: string; tone: string; icon: any; hint: string }> = {
  delivered: { label: 'Delivered', tone: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30', icon: MailCheck, hint: 'Recipient\'s mail server accepted it. It reached their mailbox (inbox or spam folder — see below).' },
  sent: { label: 'Sent', tone: 'bg-sky-500/15 text-sky-400 border-sky-500/30', icon: Send, hint: 'Our mail provider accepted it and is delivering it. Press "Check delivery" in a minute for the final result.' },
  delayed: { label: 'Delayed', tone: 'bg-amber-500/15 text-amber-400 border-amber-500/30', icon: Clock, hint: 'Recipient server has not accepted it yet. The provider keeps retrying.' },
  bounced: { label: 'Bounced', tone: 'bg-red-500/15 text-red-400 border-red-500/30', icon: XCircle, hint: 'Rejected by the recipient server. The address is probably wrong or blocks you.' },
  spam: { label: 'Marked spam', tone: 'bg-orange-500/15 text-orange-400 border-orange-500/30', icon: ShieldAlert, hint: 'Delivered, but the recipient reported it as spam.' },
  failed: { label: 'Failed', tone: 'bg-red-500/15 text-red-400 border-red-500/30', icon: XCircle, hint: 'The mail provider refused it. It never left the CRM. See the reason below.' },
  mock_sent: { label: 'Not sent', tone: 'bg-red-500/15 text-red-400 border-red-500/30', icon: AlertCircle, hint: 'No real send happened. It was only saved in the CRM (no provider configured, or older record).' },
};
const statusInfo = (s: string) =>
  STATUS_INFO[s] || { label: s, tone: 'bg-surface-2 text-tx-muted border-border', icon: Mail, hint: '' };

const StatusBadge: React.FC<{ status: string; size?: 'sm' | 'md' }> = ({ status, size = 'sm' }) => {
  const info = statusInfo(status);
  const Icon = info.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border font-semibold ${info.tone} ${
        size === 'md' ? 'px-2.5 py-1 text-[11px]' : 'px-2 py-0.5 text-[10px]'
      }`}
    >
      <Icon className={size === 'md' ? 'w-3.5 h-3.5' : 'w-3 h-3'} />
      {info.label}
    </span>
  );
};

const STEPS = ['Saved in CRM', 'Accepted by provider', 'Delivered to recipient'];
const stepsReached = (status: string) =>
  status === 'delivered' || status === 'spam' ? 3 : status === 'sent' || status === 'delayed' || status === 'bounced' ? 2 : status === 'failed' ? 1 : 1;

export const InboxPage: React.FC = () => {
  const [emails, setEmails] = useState<EmailMessage[]>([]);
  const [templates, setTemplates] = useState<EmailTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedEmail, setSelectedEmail] = useState<EmailMessage | null>(null);
  const [checking, setChecking] = useState(false);

  // Bulk email state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkAudience, setBulkAudience] = useState('not_emailed');
  const [bulkLimit, setBulkLimit] = useState(50);
  const [bulkSubject, setBulkSubject] = useState('Quick idea for {{name}}');
  const [bulkBody, setBulkBody] = useState(
    'Hi {{name}} team,\n\nI came across your business in {{city}} and had a quick idea that could help you get more customers online.\n\nWould you be open to a short call this week?\n\nBest regards'
  );
  const [bulkPreview, setBulkPreview] = useState<{ count: number; sample: { name: string; email: string }[]; providerConfigured: boolean } | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState('');

  const loadBulkPreview = async (aud = bulkAudience, lim = bulkLimit) => {
    try {
      const r = await apiFetch<any>('/emails/bulk/preview', {
        method: 'POST',
        body: JSON.stringify({ audience: aud, limit: lim }),
      });
      if (r.success) setBulkPreview(r.data);
    } catch (e: any) {
      setBulkMsg(e.message || 'Could not load audience');
    }
  };

  const openBulk = () => {
    setBulkMsg('');
    setBulkOpen(true);
    loadBulkPreview();
  };

  const sendBulk = async () => {
    setBulkBusy(true);
    setBulkMsg('');
    try {
      const r = await apiFetch<any>('/emails/bulk/send', {
        method: 'POST',
        body: JSON.stringify({ audience: bulkAudience, limit: bulkLimit, subject: bulkSubject, bodyText: bulkBody }),
      });
      if (r.success) {
        setBulkMsg(`Started: ${r.data.queued} emails are being sent one by one in the background. Press Refresh in a minute to see them.`);
      } else {
        setBulkMsg(r.error || 'Failed to start');
      }
    } catch (e: any) {
      setBulkMsg(e.message || 'Failed to start');
    } finally {
      setBulkBusy(false);
    }
  };

  // Compose Modal State
  const [isComposeOpen, setIsComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [sending, setSending] = useState(false);
  const [composeError, setComposeError] = useState('');
  const [composeSuccess, setComposeSuccess] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const [emailsRes, templatesRes] = await Promise.all([
        apiFetch<{ success: boolean; data: EmailMessage[] }>('/emails'),
        apiFetch<{ success: boolean; data: EmailTemplate[] }>('/emails/templates'),
      ]);

      if (emailsRes.success) setEmails(emailsRes.data);
      if (templatesRes.success) setTemplates(templatesRes.data);
    } catch (err) {
      console.error('Failed to load email inbox:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Ask the mail provider for the real delivery status and update list + detail
  const checkDelivery = async (msg: EmailMessage, silent = false) => {
    if (!silent) setChecking(true);
    try {
      const r = await apiFetch<{ success: boolean; data: EmailMessage }>(`/emails/${msg.id}/refresh-status`, { method: 'POST' });
      if (r.success) {
        setEmails((prev) => prev.map((e) => (e.id === r.data.id ? { ...e, ...r.data } : e)));
        setSelectedEmail((cur) => (cur && cur.id === r.data.id ? { ...cur, ...r.data } : cur));
      }
    } catch {
      /* ignore, keep last known status */
    } finally {
      if (!silent) setChecking(false);
    }
  };

  const openEmail = (msg: EmailMessage) => {
    setSelectedEmail(msg);
    if (msg.direction === 'outbound' && msg.status !== 'failed' && msg.status !== 'mock_sent') checkDelivery(msg, true);
  };

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;

    const tpl = templates.find((t) => t.id === templateId);
    if (tpl) {
      setComposeSubject(tpl.subject);
      setComposeBody(tpl.bodyText || tpl.bodyHtml.replace(/<[^>]+>/g, ''));
    }
  };

  const handleSendEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!composeTo || !composeSubject) {
      setComposeError('Recipient email and subject are required');
      return;
    }

    setSending(true);
    setComposeError('');
    setComposeSuccess('');

    try {
      const res = await apiFetch<{ success: boolean; data: EmailMessage }>('/emails/send', {
        method: 'POST',
        body: JSON.stringify({
          to: composeTo,
          subject: composeSubject,
          bodyText: composeBody,
          bodyHtml: `<p>${composeBody.replace(/\n/g, '<br/>')}</p>`,
          templateId: selectedTemplateId || undefined,
        }),
      });

      if (res.success) {
        const d: any = res.data;
        if (d.status === 'failed' || d.status === 'mock_sent') {
          setComposeError(`NOT SENT — ${d.error || d.deliveryNotice || 'the mail provider refused it'}`);
          loadData();
          return;
        }
        setComposeSuccess(`${d.deliveryNotice || 'Accepted by mail provider.'} Open it in the list and press "Check delivery" to see if it reached the inbox.`);
        setTimeout(() => {
          setIsComposeOpen(false);
          setComposeTo('');
          setComposeSubject('');
          setComposeBody('');
          setSelectedTemplateId('');
          setComposeSuccess('');
          loadData();
        }, 3500);
      }
    } catch (err: any) {
      setComposeError(err.message || 'Failed to dispatch email');
    } finally {
      setSending(false);
    }
  };

  const filteredEmails = emails.filter(
    (m) =>
      m.subject.toLowerCase().includes(search.toLowerCase()) ||
      m.to.toLowerCase().includes(search.toLowerCase()) ||
      m.from.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 pb-6 border-b border-border">
        <div>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-tx leading-tight">
            Unified Outreach Inbox.
          </h1>
          <p className="text-sm text-tx-muted mt-2 font-sans">
            Outbound commercial emails, responses, and automated lead follow-up logs.
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <Button
            variant="ghost"
            size="sm"
            onClick={loadData}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>
          <Button variant="ghost" size="sm" onClick={openBulk}>
            <Send className="w-3.5 h-3.5 mr-1.5" />
            <span>Email all leads</span>
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setIsComposeOpen(true)}
          >
            <Plus className="w-4 h-4 mr-1.5" />
            <span>Compose Email</span>
          </Button>
        </div>
      </div>

      {/* Main Inbox Card */}
      <Card className="p-0 overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
        {/* Email List Sidebar */}
        <div
          className={`lg:col-span-5 border-r border-border flex flex-col bg-surface-1 ${
            selectedEmail ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Search bar */}
          <div className="p-4 border-b border-border">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-3 text-tx-subtle" />
              <input
                type="text"
                placeholder="Search subject or recipient..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="input-luxury pl-9 text-xs"
              />
            </div>
          </div>

          {/* List items */}
          <div className="flex-1 overflow-y-auto divide-y divide-border">
            {loading ? (
              <div className="p-8 text-center text-tx-muted text-xs">
                <RefreshCw className="w-5 h-5 animate-spin mx-auto text-tx mb-2" />
                Loading messages...
              </div>
            ) : filteredEmails.length === 0 ? (
              <div className="p-8 text-center text-tx-muted text-xs">
                No email messages found. Click Compose Email to initiate outreach.
              </div>
            ) : (
              filteredEmails.map((msg) => {
                const isSelected = selectedEmail?.id === msg.id;
                return (
                  <div
                    key={msg.id}
                    onClick={() => openEmail(msg)}
                    className={`p-4 cursor-pointer transition ${
                      isSelected ? 'bg-surface-2' : 'hover:bg-row-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1">
                      <span className="font-semibold text-tx truncate max-w-[180px]">
                        {msg.to}
                      </span>
                      <span className="text-tx-subtle font-mono text-[11px]">
                        {new Date(msg.createdAt).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    </div>
                    <div className="text-xs font-serif font-semibold text-tx truncate">
                      {msg.subject}
                    </div>
                    <div className="flex items-center justify-between mt-2">
                      <span className="text-xs text-tx-muted truncate max-w-[220px]">
                        {msg.bodyText || 'No plain text preview'}
                      </span>
                      <StatusBadge status={msg.status} />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Email Detail Preview */}
        <div
          className={`lg:col-span-7 flex flex-col bg-canvas ${
            selectedEmail ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {selectedEmail ? (
            <div className="p-4 sm:p-6 flex-1 flex flex-col">
              <div className="border-b border-border pb-4 mb-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setSelectedEmail(null)}
                      className="lg:hidden p-1.5 -ml-1 text-tx-muted hover:text-tx rounded-lg hover:bg-surface-2 transition"
                      title="Back to inbox list"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <h2 className="font-serif text-base sm:text-xl font-bold text-tx leading-tight">
                      {selectedEmail.subject}
                    </h2>
                  </div>
                  <StatusBadge status={selectedEmail.status} size="md" />
                </div>
                <div className="mt-3 text-xs text-tx-muted space-y-1 font-mono">
                  <div>
                    <strong className="text-tx font-sans">From:</strong> {selectedEmail.from}
                  </div>
                  <div>
                    <strong className="text-tx font-sans">To:</strong> {selectedEmail.to}
                  </div>
                  <div>
                    <strong className="text-tx font-sans">Sent Date:</strong>{' '}
                    {new Date(selectedEmail.createdAt).toLocaleString()}
                  </div>
                </div>
              </div>

              {/* Delivery tracker */}
              {selectedEmail.direction === 'outbound' && (() => {
                const info = statusInfo(selectedEmail.status);
                const reached = stepsReached(selectedEmail.status);
                const bad = ['failed', 'mock_sent', 'bounced'].includes(selectedEmail.status);
                const canCheck = !['failed', 'mock_sent'].includes(selectedEmail.status);
                return (
                  <div className="mb-4 rounded-xl border border-border bg-surface-1 p-4 text-xs">
                    <div className="flex items-center justify-between gap-3 mb-3">
                      <span className="font-semibold text-tx">Delivery status</span>
                      {canCheck && (
                        <Button variant="ghost" size="sm" onClick={() => checkDelivery(selectedEmail)} disabled={checking}>
                          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${checking ? 'animate-spin' : ''}`} />
                          <span>Check delivery</span>
                        </Button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mb-3">
                      {STEPS.map((label, i) => {
                        const done = i < reached;
                        const isLast = i === STEPS.length - 1;
                        const failedHere = bad && i === reached; // the step where it stopped
                        return (
                          <React.Fragment key={label}>
                            <div className="flex items-center gap-1.5">
                              <span className={`w-2.5 h-2.5 rounded-full ${done ? (bad && isLast ? 'bg-red-400' : 'bg-emerald-400') : failedHere ? 'bg-red-400' : 'bg-border'}`} />
                              <span className={done ? 'text-tx' : 'text-tx-subtle'}>{label}</span>
                            </div>
                            {!isLast && <div className={`flex-1 h-px ${i + 1 < reached ? 'bg-emerald-400' : 'bg-border'}`} />}
                          </React.Fragment>
                        );
                      })}
                    </div>
                    <p className="text-tx-muted">{info.hint}</p>
                    {selectedEmail.error && (
                      <p className="mt-2 text-red-400 font-mono break-words">Reason: {selectedEmail.error}</p>
                    )}
                    {selectedEmail.status === 'delivered' && (
                      <p className="mt-2 text-tx-muted">
                        Tip: "Delivered" does not guarantee the inbox — if the recipient cannot see it, ask them to check the Spam/Promotions folder.
                      </p>
                    )}
                  </div>
                );
              })()}

              {/* Message Body */}
              <div className="flex-1 bg-surface-1 border border-border rounded-xl p-5 text-xs text-tx leading-relaxed overflow-y-auto">
                {selectedEmail.bodyHtml ? (
                  <div
                    dangerouslySetInnerHTML={{ __html: selectedEmail.bodyHtml }}
                    className="prose prose-sm max-w-none text-tx"
                  />
                ) : (
                  <pre className="font-sans whitespace-pre-wrap">{selectedEmail.bodyText}</pre>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-tx-subtle">
              <Mail className="w-12 h-12 text-tx-subtle mb-3" />
              <p className="text-xs">Select an email message from the list to preview content.</p>
            </div>
          )}
        </div>
      </Card>

      {/* Bulk email modal */}
      <Modal isOpen={bulkOpen} onClose={() => setBulkOpen(false)} title="Email leads in bulk">
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Who to email"
              value={bulkAudience}
              onChange={(e) => {
                setBulkAudience(e.target.value);
                loadBulkPreview(e.target.value, bulkLimit);
              }}
            >
              <option value="not_emailed">Leads not emailed yet</option>
              <option value="status_new">New leads only</option>
              <option value="all">All leads with an email</option>
            </Select>
            <Select
              label="Max emails this run"
              value={String(bulkLimit)}
              onChange={(e) => {
                setBulkLimit(Number(e.target.value));
                loadBulkPreview(bulkAudience, Number(e.target.value));
              }}
            >
              {[25, 50, 100, 200].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </Select>
          </div>

          {bulkPreview && (
            <Card className="p-3 text-xs space-y-1">
              <div className="font-semibold text-tx">{bulkPreview.count} leads will receive this email</div>
              {bulkPreview.sample.map((x) => (
                <div key={x.email} className="text-tx-muted truncate">{x.name} — {x.email}</div>
              ))}
              {!bulkPreview.providerConfigured && (
                <div className="flex items-start gap-1.5 text-tx pt-1">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                  <span>No email provider is configured on the server (Resend / Brevo key). Emails will only be logged as "mock_sent" and NOT really delivered.</span>
                </div>
              )}
            </Card>
          )}

          <Input label="Subject" value={bulkSubject} onChange={(e) => setBulkSubject(e.target.value)} />
          <Textarea
            rows={8}
            label="Message (English) — use {{name}}, {{city}}, {{category}}, {{website}}"
            value={bulkBody}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setBulkBody(e.target.value)}
          />

          {bulkMsg && <p className="text-xs text-tx">{bulkMsg}</p>}

          <div className="pt-2 flex justify-end gap-3 border-t border-border">
            <Button type="button" variant="ghost" size="sm" onClick={() => setBulkOpen(false)}>Close</Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={bulkBusy}
              disabled={!bulkPreview || bulkPreview.count === 0 || !bulkSubject.trim() || !bulkBody.trim()}
              onClick={sendBulk}
            >
              <Send className="w-3.5 h-3.5 mr-1.5" />
              <span>Send to {bulkPreview?.count ?? 0} leads</span>
            </Button>
          </div>
        </div>
      </Modal>

      {/* Compose Email Modal */}
      <Modal
        isOpen={isComposeOpen}
        onClose={() => setIsComposeOpen(false)}
        title="Compose Outreach Email"
      >
        {composeError && (
          <Card className="p-3 mb-4 text-xs text-tx flex items-center gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{composeError}</span>
          </Card>
        )}

        {composeSuccess && (
          <Card className="p-3 mb-4 text-xs text-tx flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>{composeSuccess}</span>
          </Card>
        )}

        <form onSubmit={handleSendEmail} className="space-y-4">
          <Select
            label="Load Template (Optional)"
            value={selectedTemplateId}
            onChange={(e) => handleTemplateChange(e.target.value)}
          >
            <option value="">-- Choose pre-built template --</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.category})
              </option>
            ))}
          </Select>

          <Input
            type="email"
            label="Recipient Email *"
            placeholder="e.g. client@example.com"
            value={composeTo}
            onChange={(e) => setComposeTo(e.target.value)}
            className="font-mono text-xs"
            required
          />

          <Input
            label="Subject Line *"
            placeholder="e.g. Quick question regarding your online growth"
            value={composeSubject}
            onChange={(e) => setComposeSubject(e.target.value)}
            required
          />

          <Textarea
            rows={6}
            label="Message Body"
            placeholder="Write your email body or select a template above..."
            value={composeBody}
            onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setComposeBody(e.target.value)}
            required
          />

          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setIsComposeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              loading={sending}
            >
              Send Message
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
