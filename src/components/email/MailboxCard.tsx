import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Trash2 } from 'lucide-react';
import { api } from '../../api/client.js';
import { Card, Button } from '../ui/index.js';

interface Account {
  id: string;
  email: string;
  provider: string;
  senderName: string;
  isDefault: boolean;
}

/** Connect your own Gmail (App Password) or any SMTP mailbox; emails you send from the CRM go out through it. */
export const MailboxCard: React.FC = () => {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [provider, setProvider] = useState<'gmail' | 'smtp'>('gmail');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [pass, setPass] = useState('');
  const [host, setHost] = useState('');
  const [port, setPort] = useState('587');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r: any = await api.get('/emails/accounts');
      setAccounts(Array.isArray(r) ? r : r?.data || []);
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async () => {
    if (!email.trim() || !pass.trim() || (provider === 'smtp' && !host.trim())) {
      setNotice('❌ Fill in all fields');
      return;
    }
    setBusy(true);
    setNotice('Checking the mailbox login…');
    try {
      await api.post('/emails/accounts', {
        provider,
        email: email.trim(),
        senderName: name.trim() || email.trim(),
        isDefault: true,
        credentials: provider === 'gmail' ? { appPassword: pass } : { host: host.trim(), port: Number(port) || 587, user: email.trim(), pass },
      });
      setNotice('✅ Connected. Emails from the CRM now go out through this mailbox.');
      setPass('');
      load();
    } catch (e: any) {
      setNotice('❌ ' + (e.message || 'Could not connect'));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await api.delete(`/emails/accounts/${id}`).catch(() => {});
    load();
  };

  const input = 'w-full px-3 py-2 text-xs bg-surface-1 border border-border rounded-btn focus:outline-none focus:ring-1 focus:ring-tx';
  return (
    <Card className="p-6 space-y-4">
      <div className="flex items-center gap-3 pb-3 border-b border-border">
        <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-500 border border-red-500/30 flex items-center justify-center">
          <Mail className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-serif text-base font-bold text-tx">Your mailbox (Gmail / SMTP)</h3>
          <p className="text-xs text-tx-muted">Send CRM emails from your own address</p>
        </div>
      </div>

      {accounts.length > 0 && (
        <ul className="space-y-1.5">
          {accounts.map((a) => (
            <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-surface-2 border border-border text-xs">
              <span className="truncate text-tx">
                {a.email} <span className="text-tx-subtle">· {a.provider}{a.isDefault ? ' · default' : ''}</span>
              </span>
              <button onClick={() => remove(a.id)} className="text-tx-subtle hover:text-red-500" title="Remove">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex gap-2">
        {(['gmail', 'smtp'] as const).map((p) => (
          <button
            key={p}
            onClick={() => setProvider(p)}
            className={`px-3 py-1 rounded-full text-[11px] font-semibold border ${provider === p ? 'bg-tx text-canvas border-tx' : 'bg-surface-2 text-tx-muted border-border'}`}
          >
            {p === 'gmail' ? 'Gmail' : 'Other SMTP'}
          </button>
        ))}
      </div>
      <div className="space-y-2">
        <input className={input} placeholder="Email address (you@gmail.com)" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className={input} placeholder="Sender name (e.g. Khalid | LeadScope)" value={name} onChange={(e) => setName(e.target.value)} />
        {provider === 'smtp' && (
          <div className="flex gap-2">
            <input className={input} placeholder="SMTP host" value={host} onChange={(e) => setHost(e.target.value)} />
            <input className={`${input} w-24`} placeholder="Port" value={port} onChange={(e) => setPort(e.target.value)} />
          </div>
        )}
        <input
          type="password"
          className={input}
          placeholder={provider === 'gmail' ? '16-character Google App Password' : 'SMTP password'}
          value={pass}
          onChange={(e) => setPass(e.target.value)}
        />
        {provider === 'gmail' && (
          <p className="text-[11px] text-tx-subtle">Google Account → Security → turn on 2-Step Verification → App passwords. Your normal Gmail password will not work.</p>
        )}
      </div>
      {notice && <div className="p-2.5 bg-surface-2 rounded-lg text-xs text-tx">{notice}</div>}
      <Button variant="primary" size="sm" onClick={save} loading={busy} className="w-full justify-center">
        Verify &amp; connect mailbox
      </Button>
    </Card>
  );
};
