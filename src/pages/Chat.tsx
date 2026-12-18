import React, { useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Hash,
  Plus,
  ChevronLeft,
  Mic,
  Trash2,
  Pencil,
  Smile,
  Reply,
  Pin,
  PinOff,
  Users,
  Search,
  X,
  Paperclip,
  FileText,
  Image as ImageIcon,
  Phone,
  Video,
  Download,
  PhoneCall,
  AlertCircle,
  SendHorizontal,
  MessageSquare,
  CornerUpRight,
  Square,
} from 'lucide-react';
import { api, getAccessToken } from '../api/client.js';
import { useAuth } from '../auth/AuthProvider.js';
import { Button, Input, Modal } from '../components/ui/index.js';
import { VoiceNotePlayer } from '../components/timeline/VoiceNoteRecorder.js';
import { PhoneDialerModal } from '../components/leads/PhoneDialerModal.js';
import { CallRoom } from '../components/call/CallRoom.js';
import { saveCallDraft } from '../lib/callDraft.js';
import { getSocketBase, newRoomCode, roomCodeFromUrl, roomUrl as buildRoomUrl } from '../lib/socketBase.js';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '🚀', '🎉', '👏', '💯', '🤝', '📞', '💬', '💼', '⚡', '🏢', '🎯', '✨', '🙏', '🙌', '😍', '🤩'];
const REACTION_EMOJIS = ['👍', '❤️', '😂', '🔥', '🚀', '🎉', '👀', '✅'];

/* ---------- helpers ---------- */

const hueFor = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};
const nameColor = (id: string) => `hsl(${hueFor(id)} 70% 68%)`;
const avatarBg = (id: string) => `hsl(${hueFor(id)} 55% 38%)`;

const Avatar: React.FC<{ id: string; name: string; size?: number }> = ({ id, name, size = 40 }) => (
  <div
    className="rounded-full flex items-center justify-center font-bold text-white flex-shrink-0 select-none"
    style={{ width: size, height: size, background: avatarBg(id || name), fontSize: size * 0.4 }}
  >
    {(name || '?').charAt(0).toUpperCase()}
  </div>
);

/** Tiny safe markdown: ```code```, `code`, **bold**, *italic*, links and @mentions. */
function renderRich(text: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const regex = /(```[\s\S]+?```|`[^`\n]+`|\*\*[^*\n]+\*\*|\*[^*\n]+\*|https?:\/\/[^\s<]+|@[\w.-]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let key = 0;
  while ((m = regex.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('```')) {
      out.push(
        <pre key={key++} className="my-1 p-2.5 rounded-lg bg-black/40 border border-border text-[12px] font-mono overflow-x-auto whitespace-pre-wrap">
          {t.slice(3, -3).replace(/^\n/, '')}
        </pre>
      );
    } else if (t.startsWith('`')) {
      out.push(
        <code key={key++} className="px-1 py-0.5 rounded bg-black/40 border border-border text-[12px] font-mono">
          {t.slice(1, -1)}
        </code>
      );
    } else if (t.startsWith('**')) {
      out.push(<strong key={key++}>{t.slice(2, -2)}</strong>);
    } else if (t.startsWith('*')) {
      out.push(<em key={key++}>{t.slice(1, -1)}</em>);
    } else if (t.startsWith('http')) {
      out.push(
        <a key={key++} href={t} target="_blank" rel="noopener noreferrer" className="text-blue-400 hover:underline break-all">
          {t}
        </a>
      );
    } else {
      out.push(
        <span key={key++} className="px-1 rounded bg-indigo-500/20 text-indigo-300 font-medium">
          {t}
        </span>
      );
    }
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

interface ParsedBody {
  voice?: { audio: string; duration?: number };
  doc?: { name: string; size?: string; data: string };
  img?: { name?: string; data: string; caption?: string };
  meet?: { title?: string; link: string; startedBy?: string; callMode?: 'voice' | 'video' };
}

function parseBody(body: any): ParsedBody {
  const r: ParsedBody = {};
  if (typeof body !== 'string') return r;
  if (body.startsWith('{')) {
    try {
      const p = JSON.parse(body);
      if (p.type === 'voice') r.voice = p;
      if (p.type === 'document') r.doc = p;
      if (p.type === 'image') r.img = p;
      if (p.type === 'meet_invite') r.meet = p;
    } catch {
      /* plain text that starts with { */
    }
  } else if (body.startsWith('data:audio')) {
    r.voice = { audio: body, duration: 15 };
  }
  return r;
}

const isSpecial = (p: ParsedBody) => !!(p.voice || p.doc || p.img || p.meet);

/** Short text used in reply previews / pinned list */
function previewText(m: any): string {
  const p = parseBody(m.body);
  if (p.voice) return '🎤 Voice message';
  if (p.doc) return `📄 ${p.doc.name}`;
  if (p.img) return '🖼️ Photo';
  if (p.meet) return `📞 ${p.meet.title || 'Call'}`;
  return String(m.body || '').slice(0, 120);
}

const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};

const timeOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/* ---------- page ---------- */

export const ChatPage: React.FC = () => {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConv, setActiveConv] = useState<any | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [newMsg, setNewMsg] = useState('');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');

  // right panel + message search
  const [showRight, setShowRight] = useState(true);
  const [rightTab, setRightTab] = useState<'members' | 'pinned'>('members');
  const [msgSearch, setMsgSearch] = useState('');
  const [showMsgSearch, setShowMsgSearch] = useState(false);

  // presence & typing
  const [onlineUsers, setOnlineUsers] = useState<Record<string, string>>({});
  const [typing, setTyping] = useState<Record<string, string>>({});
  const typingTimers = useRef<Record<string, any>>({});
  const myTypingTimer = useRef<any>(null);

  // composer / message actions
  const [replyTo, setReplyTo] = useState<any | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editMsgText, setEditMsgText] = useState('');
  const [reactPickerFor, setReactPickerFor] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachmentMenu, setShowAttachmentMenu] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);

  const docInputRef = useRef<HTMLInputElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const activeIdRef = useRef<string | null>(null);

  // calls & dialer
  const [showPhoneDialer, setShowPhoneDialer] = useState(false);
  const [activeCall, setActiveCall] = useState<{ mode: 'voice' | 'video'; roomCode: string; title: string } | null>(null);

  // thread modals
  const [showEditThreadModal, setShowEditThreadModal] = useState(false);
  const [editThreadName, setEditThreadName] = useState('');
  const [savingThreadName, setSavingThreadName] = useState(false);
  const [showDeleteThreadModal, setShowDeleteThreadModal] = useState(false);
  const [deletingThread, setDeletingThread] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);
  const [channelName, setChannelName] = useState('');
  const [creatingChannel, setCreatingChannel] = useState(false);

  // voice note
  const [isRecording, setIsRecording] = useState(false);
  const [recordingDuration, setRecordingDuration] = useState(0);
  const durationRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);

  const isAdmin = user?.role === 'admin';

  /* ---- data ---- */
  const fetchConversations = async () => {
    try {
      const res: any = await api.get('/conversations');
      const list = Array.isArray(res) ? res : res?.data || [];
      setConversations(list);
      setActiveConv((curr: any) => curr || list[0] || null);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchMessages = async (convId: string) => {
    try {
      const res: any = await api.get(`/conversations/${convId}/messages`);
      setMessages(Array.isArray(res) ? res : res?.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    activeIdRef.current = activeConv?.id || null;
  }, [activeConv]);

  useEffect(() => {
    fetchConversations();

    const chatSocket = io(`${getSocketBase()}/chat`, {
      auth: { token: getAccessToken() },
      transports: ['websocket', 'polling'],
    });

    chatSocket.on('connect', () => setIsConnected(true));
    chatSocket.on('disconnect', () => setIsConnected(false));

    chatSocket.on('new_message', (msg: any) => {
      if (msg.conversationId !== activeIdRef.current) return;
      setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      setTyping((t) => {
        const next = { ...t };
        delete next[msg.senderId];
        return next;
      });
    });
    chatSocket.on('message_updated', (updated: any) => {
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
    });
    chatSocket.on('message_deleted', (data: { messageId: string }) => {
      setMessages((prev) => prev.filter((m) => m.id !== data.messageId));
    });
    chatSocket.on('conversation_deleted', (data: { conversationId: string }) => {
      setConversations((prev) => prev.filter((c) => c.id !== data.conversationId));
      setActiveConv((curr: any) => (curr?.id === data.conversationId ? null : curr));
    });

    chatSocket.on('presence_list', (list: Array<{ userId: string; name: string }>) => {
      setOnlineUsers(Object.fromEntries(list.map((u) => [u.userId, u.name])));
    });
    chatSocket.on('presence', (p: { userId: string; name?: string; status: string }) => {
      setOnlineUsers((prev) => {
        const next = { ...prev };
        if (p.status === 'online') next[p.userId] = p.name || next[p.userId] || 'Member';
        else delete next[p.userId];
        return next;
      });
    });
    chatSocket.on('typing', (d: { userId: string; userName: string; isTyping: boolean }) => {
      clearTimeout(typingTimers.current[d.userId]);
      if (d.isTyping) {
        setTyping((t) => ({ ...t, [d.userId]: d.userName }));
        typingTimers.current[d.userId] = setTimeout(() => {
          setTyping((t) => {
            const next = { ...t };
            delete next[d.userId];
            return next;
          });
        }, 4000);
      } else {
        setTyping((t) => {
          const next = { ...t };
          delete next[d.userId];
          return next;
        });
      }
    });

    setSocket(chatSocket);
    return () => {
      chatSocket.disconnect();
    };
  }, []);

  useEffect(() => {
    if (activeConv) {
      setReplyTo(null);
      setEditingMsgId(null);
      setTyping({});
      fetchMessages(activeConv.id);
      socket?.emit('join_conversation', activeConv.id);
    } else {
      setMessages([]);
    }
  }, [activeConv?.id, socket]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, activeConv?.id]);

  /* ---- sending ---- */
  const emitTyping = (isTyping: boolean) => {
    if (activeConv) socket?.emit('typing', { conversationId: activeConv.id, isTyping });
  };

  const onComposerChange = (v: string) => {
    setNewMsg(v);
    emitTyping(true);
    clearTimeout(myTypingTimer.current);
    myTypingTimer.current = setTimeout(() => emitTyping(false), 2000);
    const el = composerRef.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = Math.min(el.scrollHeight, 160) + 'px';
    }
  };

  const sendText = async () => {
    const bodyText = newMsg.trim();
    if (!bodyText || !activeConv) return;
    setNewMsg('');
    setShowEmojiPicker(false);
    setShowAttachmentMenu(false);
    emitTyping(false);
    if (composerRef.current) composerRef.current.style.height = 'auto';
    const reply = replyTo;
    setReplyTo(null);
    try {
      await api.post(`/conversations/${activeConv.id}/messages`, { body: bodyText, replyToId: reply?.id });
    } catch (err: any) {
      alert(err.message);
      setNewMsg(bodyText);
    }
  };

  const postRaw = async (payload: any) => {
    if (!activeConv) return;
    await api.post(`/conversations/${activeConv.id}/messages`, { body: JSON.stringify(payload) });
  };

  const handleFileAttachment = (e: React.ChangeEvent<HTMLInputElement>, fileKind: 'document' | 'image') => {
    const file = e.target.files?.[0];
    if (!file || !activeConv) return;
    setShowAttachmentMenu(false);
    const sizeStr = file.size > 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(file.size / 1024)} KB`;
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onloadend = async () => {
      try {
        await postRaw({ type: fileKind, name: file.name, size: sizeStr, mimeType: file.type, data: reader.result as string });
      } catch (err: any) {
        alert(`File share failed: ${err.message}`);
      }
    };
    e.target.value = '';
  };

  /* ---- voice note ---- */
  const startVoiceRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const rec = new MediaRecorder(stream);
      mediaRecorderRef.current = rec;
      rec.ondataavailable = (ev) => ev.data.size > 0 && audioChunksRef.current.push(ev.data);
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        if (blob.size > 0 && activeConv) {
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = () => postRaw({ type: 'voice', audio: reader.result as string, duration: durationRef.current || 5 }).catch(console.error);
        }
      };
      rec.start();
      setIsRecording(true);
      durationRef.current = 0;
      setRecordingDuration(0);
      timerRef.current = setInterval(() => {
        durationRef.current += 1;
        setRecordingDuration(durationRef.current);
      }, 1000);
    } catch (err: any) {
      alert('Microphone access denied: ' + err.message);
    }
  };
  const stopVoiceRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
    }
  };
  const cancelVoiceRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      audioChunksRef.current = [];
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      clearInterval(timerRef.current);
    }
  };
  const formatSec = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  /* ---- calls ---- */
  const startCall = async (mode: 'voice' | 'video') => {
    if (!activeConv) return;
    setShowAttachmentMenu(false);
    const roomCode = newRoomCode();
    const link = buildRoomUrl(roomCode);
    const title = mode === 'voice' ? `📞 Voice call in #${activeConv.name || 'thread'}` : `📹 Video meeting in #${activeConv.name || 'thread'}`;
    setActiveCall({ mode, roomCode, title });
    socket?.emit('call_invite', { conversationId: activeConv.id, roomCode, mode, title });
    try {
      await postRaw({ type: 'meet_invite', callMode: mode, title, link, roomCode, startedBy: user?.name || 'CRM Team', startedAt: new Date().toISOString() });
    } catch {
      /* call still works */
    }
  };
  const joinCall = (url: string, title?: string, mode?: 'voice' | 'video') =>
    setActiveCall({ mode: mode || 'video', roomCode: roomCodeFromUrl(url), title: title || 'Live CRM Session' });

  /* ---- message actions ---- */
  const canModify = (m: any) => m.senderId === user?.id || isAdmin;

  const saveEdit = async (msgId: string) => {
    const text = editMsgText.trim();
    if (!text || !activeConv) return;
    try {
      const res: any = await api.patch(`/conversations/${activeConv.id}/messages/${msgId}`, { body: text });
      const updated = res?.data || res;
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
      setEditingMsgId(null);
    } catch (err: any) {
      alert(`Edit failed: ${err.message}`);
    }
  };

  const deleteMessage = async (msgId: string) => {
    if (!activeConv || !window.confirm('Delete this message?')) return;
    try {
      await api.delete(`/conversations/${activeConv.id}/messages/${msgId}`);
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err: any) {
      alert(`Delete failed: ${err.message}`);
    }
  };

  const toggleReaction = async (msgId: string, emoji: string) => {
    if (!activeConv) return;
    setReactPickerFor(null);
    try {
      const res: any = await api.post(`/conversations/${activeConv.id}/messages/${msgId}/reactions`, { emoji });
      const updated = res?.data || res;
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    } catch (err: any) {
      alert(`Reaction failed (has the backend been updated?): ${err.message}`);
    }
  };

  const togglePin = async (msgId: string) => {
    if (!activeConv) return;
    try {
      const res: any = await api.post(`/conversations/${activeConv.id}/messages/${msgId}/pin`, {});
      const updated = res?.data || res;
      setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    } catch (err: any) {
      alert(`Pin failed: ${err.message}`);
    }
  };

  const jumpTo = (id: string) => {
    document.getElementById(`msg-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightId(id);
    setTimeout(() => setHighlightId(null), 1800);
  };

  /* ---- threads ---- */
  const saveThreadName = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConv || !editThreadName.trim()) return;
    setSavingThreadName(true);
    try {
      const res: any = await api.patch(`/conversations/${activeConv.id}`, { name: editThreadName.trim() });
      const updated = res?.data || res;
      setActiveConv(updated);
      setConversations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setShowEditThreadModal(false);
    } catch (err: any) {
      alert(`Rename failed: ${err.message}`);
    } finally {
      setSavingThreadName(false);
    }
  };

  const deleteThread = async () => {
    if (!activeConv) return;
    setDeletingThread(true);
    try {
      await api.delete(`/conversations/${activeConv.id}`);
      const remaining = conversations.filter((c) => c.id !== activeConv.id);
      setConversations(remaining);
      setActiveConv(remaining[0] || null);
      setMessages([]);
      setShowDeleteThreadModal(false);
    } catch (err: any) {
      alert(`Delete failed: ${err.message}`);
    } finally {
      setDeletingThread(false);
    }
  };

  const createChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelName.trim()) return;
    setCreatingChannel(true);
    try {
      const res: any = await api.post('/conversations', { type: 'channel', name: channelName.trim().toLowerCase().replace(/\s+/g, '-') });
      const conv = res?.data || res;
      setShowNewModal(false);
      setChannelName('');
      setConversations((prev) => [conv, ...prev]);
      setActiveConv(conv);
      setMobileShowChat(true);
    } catch (err: any) {
      alert(err.message);
    } finally {
      setCreatingChannel(false);
    }
  };

  /* ---- derived ---- */
  const filteredConvs = conversations.filter((c) => !channelSearch || (c.name || '').toLowerCase().includes(channelSearch.toLowerCase()));
  const dms = filteredConvs.filter((c) => c.type === 'direct');
  const channels = filteredConvs.filter((c) => c.type !== 'direct');

  const visibleMessages = useMemo(() => {
    if (!msgSearch.trim()) return messages;
    const q = msgSearch.toLowerCase();
    return messages.filter((m) => previewText(m).toLowerCase().includes(q) || (m.senderName || '').toLowerCase().includes(q));
  }, [messages, msgSearch]);

  const pinned = messages.filter((m) => m.pinned);
  const typingNames = Object.entries(typing)
    .filter(([id]) => id !== user?.id)
    .map(([, n]) => n);
  const onlineList = Object.entries(onlineUsers);

  const ConvButton: React.FC<{ conv: any }> = ({ conv }) => {
    const sel = activeConv?.id === conv.id;
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={() => {
          setActiveConv(conv);
          setMobileShowChat(true);
        }}
        className={`group w-full text-left px-2.5 py-1.5 rounded-md text-[13px] flex items-center gap-2 transition cursor-pointer ${
          sel ? 'bg-white/10 text-tx font-semibold' : 'text-tx-muted hover:bg-white/5 hover:text-tx'
        }`}
      >
        {conv.type === 'direct' ? (
          <span className="w-5 h-5 rounded-full text-[10px] font-bold text-white flex items-center justify-center" style={{ background: avatarBg(conv.id) }}>
            {(conv.name || '?').charAt(0).toUpperCase()}
          </span>
        ) : (
          <Hash className="w-4 h-4 text-tx-subtle flex-shrink-0" />
        )}
        <span className="truncate flex-1">{conv.name || 'untitled'}</span>
        <span className="hidden group-hover:flex items-center gap-0.5 flex-shrink-0">
          {conv.type !== 'direct' && (
            <button
              type="button"
              title="Rename channel"
              onClick={(e) => {
                e.stopPropagation();
                setActiveConv(conv);
                setEditThreadName(conv.name || '');
                setShowEditThreadModal(true);
              }}
              className="p-1 text-tx-subtle hover:text-tx rounded"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            title="Delete"
            onClick={(e) => {
              e.stopPropagation();
              setActiveConv(conv);
              setShowDeleteThreadModal(true);
            }}
            className="p-1 text-tx-subtle hover:text-red-400 rounded"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </span>
      </div>
    );
  };

  /* ---- render ---- */
  return (
    <div className="flex h-[calc(100vh-8rem)] overflow-hidden rounded-card border border-border bg-canvas relative">
      <input type="file" ref={docInputRef} onChange={(e) => handleFileAttachment(e, 'document')} className="hidden" accept=".pdf,.doc,.docx,.xls,.xlsx,.txt,.csv,.zip" />
      <input type="file" ref={imgInputRef} onChange={(e) => handleFileAttachment(e, 'image')} className="hidden" accept="image/*" />

      {/* ============ Channel sidebar ============ */}
      <aside className={`w-full md:w-60 bg-surface-1 border-r border-border flex flex-col flex-shrink-0 ${mobileShowChat ? 'hidden md:flex' : 'flex'}`}>
        <div className="h-12 px-3 border-b border-border flex items-center justify-between">
          <h2 className="font-serif text-sm font-bold text-tx">Outreach Hub</h2>
          <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500' : 'bg-red-500'}`} title={isConnected ? 'Live' : 'Reconnecting…'} />
        </div>

        <div className="p-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-tx-subtle" />
            <input
              value={channelSearch}
              onChange={(e) => setChannelSearch(e.target.value)}
              placeholder="Find a channel"
              className="w-full pl-8 pr-2 py-1.5 text-xs rounded-md bg-black/30 border border-border focus:outline-none focus:border-tx-subtle text-tx"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-2 space-y-4">
          <div>
            <div className="flex items-center justify-between px-1 mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wide text-tx-subtle">Text channels</span>
              <button onClick={() => setShowNewModal(true)} className="p-0.5 text-tx-subtle hover:text-tx" title="Create channel">
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-0.5">
              {channels.length === 0 ? <p className="text-xs text-tx-subtle px-2 py-2">No channels yet.</p> : channels.map((c) => <ConvButton key={c.id} conv={c} />)}
            </div>
          </div>

          {dms.length > 0 && (
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wide text-tx-subtle px-1 block mb-1">Direct messages</span>
              <div className="space-y-0.5">
                {dms.map((c) => (
                  <ConvButton key={c.id} conv={c} />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* user panel */}
        <div className="p-2.5 border-t border-border bg-black/20 flex items-center gap-2.5">
          <div className="relative">
            <Avatar id={user?.id || 'me'} name={user?.name || 'Me'} size={32} />
            <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-500 border-2 border-surface-1" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-tx truncate">{user?.name || 'You'}</div>
            <div className="text-[10px] text-tx-subtle capitalize">{user?.role || 'member'}</div>
          </div>
        </div>
      </aside>

      {/* ============ Main column ============ */}
      <section className={`flex-1 flex flex-col min-w-0 ${mobileShowChat ? 'flex' : 'hidden md:flex'}`}>
        {/* header */}
        <header className="h-12 px-3 sm:px-4 border-b border-border flex items-center justify-between bg-canvas flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button onClick={() => setMobileShowChat(false)} className="md:hidden p-1.5 -ml-1 text-tx-muted hover:text-tx rounded" title="Back">
              <ChevronLeft className="w-5 h-5" />
            </button>
            <Hash className="w-5 h-5 text-tx-subtle flex-shrink-0" />
            <span className="font-bold text-tx text-sm truncate">{activeConv?.name || 'Select a channel'}</span>
            {activeConv && (
              <button
                onClick={() => {
                  setEditThreadName(activeConv.name || '');
                  setShowEditThreadModal(true);
                }}
                className="p-1 text-tx-subtle hover:text-tx rounded"
                title="Rename channel"
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5">
            {showMsgSearch && (
              <input
                autoFocus
                value={msgSearch}
                onChange={(e) => setMsgSearch(e.target.value)}
                placeholder="Search messages"
                className="w-40 sm:w-52 px-2.5 py-1 text-xs rounded-md bg-black/30 border border-border focus:outline-none text-tx mr-1"
              />
            )}
            <HeaderBtn title="Voice call" onClick={() => startCall('voice')} disabled={!activeConv}>
              <Phone className="w-[18px] h-[18px]" />
            </HeaderBtn>
            <HeaderBtn title="Video meeting" onClick={() => startCall('video')} disabled={!activeConv}>
              <Video className="w-[18px] h-[18px]" />
            </HeaderBtn>
            <HeaderBtn title="Phone dialer" onClick={() => setShowPhoneDialer(true)}>
              <PhoneCall className="w-[18px] h-[18px]" />
            </HeaderBtn>
            <HeaderBtn
              title="Pinned messages"
              active={showRight && rightTab === 'pinned'}
              onClick={() => {
                setRightTab('pinned');
                setShowRight(true);
              }}
            >
              <Pin className="w-[18px] h-[18px]" />
            </HeaderBtn>
            <HeaderBtn
              title="Members"
              active={showRight && rightTab === 'members'}
              onClick={() => {
                if (showRight && rightTab === 'members') setShowRight(false);
                else {
                  setRightTab('members');
                  setShowRight(true);
                }
              }}
            >
              <Users className="w-[18px] h-[18px]" />
            </HeaderBtn>
            <HeaderBtn
              title="Search"
              active={showMsgSearch}
              onClick={() => {
                setShowMsgSearch((s) => !s);
                setMsgSearch('');
              }}
            >
              <Search className="w-[18px] h-[18px]" />
            </HeaderBtn>
            {activeConv && (
              <HeaderBtn title="Delete channel" danger onClick={() => setShowDeleteThreadModal(true)}>
                <Trash2 className="w-[18px] h-[18px]" />
              </HeaderBtn>
            )}
          </div>
        </header>

        <div className="flex flex-1 min-h-0">
          {/* messages */}
          <div className="flex-1 flex flex-col min-w-0 relative">
            <div className="flex-1 overflow-y-auto" onClick={() => setReactPickerFor(null)}>
              {!activeConv ? (
                <div className="h-full flex items-center justify-center text-xs text-tx-subtle">Pick or create a channel to start chatting.</div>
              ) : visibleMessages.length === 0 ? (
                <div className="px-6 py-12">
                  <div className="w-16 h-16 rounded-full bg-surface-2 flex items-center justify-center mb-3">
                    <Hash className="w-8 h-8 text-tx-muted" />
                  </div>
                  <h3 className="text-2xl font-bold text-tx">{msgSearch ? 'No matches' : `Welcome to #${activeConv.name || 'channel'}!`}</h3>
                  <p className="text-sm text-tx-muted mt-1">{msgSearch ? 'Try a different search.' : 'This is the start of the channel. Send a message, share a file or start a call.'}</p>
                </div>
              ) : (
                <div className="py-4">
                  {visibleMessages.map((m, i) => {
                    const prev = visibleMessages[i - 1];
                    const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(m.createdAt).toDateString();
                    const parsed = parseBody(m.body);
                    const grouped =
                      !!prev &&
                      !newDay &&
                      prev.senderId === m.senderId &&
                      !m.replyToId &&
                      new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() < 7 * 60000;
                    const isEditing = editingMsgId === m.id;
                    const reactions: Record<string, string[]> = m.reactions || {};
                    const replied = m.replyToId ? messages.find((x) => x.id === m.replyToId) : null;
                    const mentionsMe = typeof m.body === 'string' && user?.name && m.body.toLowerCase().includes(`@${user.name.split(' ')[0].toLowerCase()}`);

                    return (
                      <React.Fragment key={m.id}>
                        {newDay && (
                          <div className="flex items-center gap-3 px-4 my-3">
                            <div className="flex-1 h-px bg-border" />
                            <span className="text-[11px] font-semibold text-tx-subtle">{dayLabel(m.createdAt)}</span>
                            <div className="flex-1 h-px bg-border" />
                          </div>
                        )}

                        <div
                          id={`msg-${m.id}`}
                          className={`group relative flex gap-3 px-4 hover:bg-white/[0.03] transition-colors ${grouped ? 'py-0.5' : 'pt-2 pb-0.5 mt-1'} ${
                            highlightId === m.id ? 'bg-amber-400/10' : mentionsMe ? 'bg-indigo-500/10 border-l-2 border-indigo-400' : ''
                          } ${m.pinned ? 'border-l-2 border-amber-400/60' : ''}`}
                        >
                          {/* left gutter */}
                          <div className="w-10 flex-shrink-0 pt-0.5">
                            {grouped ? (
                              <span className="hidden group-hover:block text-[10px] text-tx-subtle text-right mt-1.5 font-mono">{timeOf(m.createdAt)}</span>
                            ) : (
                              <Avatar id={m.senderId} name={m.senderName} />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            {/* reply quote */}
                            {m.replyToId && (
                              <button
                                type="button"
                                onClick={() => replied && jumpTo(replied.id)}
                                className="flex items-center gap-1.5 text-[11px] text-tx-muted hover:text-tx mb-0.5 max-w-full"
                              >
                                <CornerUpRight className="w-3 h-3 flex-shrink-0 -scale-x-100" />
                                {replied ? (
                                  <>
                                    <span className="font-semibold" style={{ color: nameColor(replied.senderId) }}>
                                      @{replied.senderName}
                                    </span>
                                    <span className="truncate opacity-80">{previewText(replied)}</span>
                                  </>
                                ) : (
                                  <span className="italic opacity-70">Original message was deleted</span>
                                )}
                              </button>
                            )}

                            {!grouped && (
                              <div className="flex items-baseline gap-2 leading-none mb-1">
                                <span className="font-semibold text-sm" style={{ color: nameColor(m.senderId) }}>
                                  {m.senderName}
                                </span>
                                <span className="text-[11px] text-tx-subtle">{timeOf(m.createdAt)}</span>
                                {m.pinned && <Pin className="w-3 h-3 text-amber-400" />}
                              </div>
                            )}

                            {/* content */}
                            {isEditing ? (
                              <div className="space-y-1.5">
                                <textarea
                                  autoFocus
                                  value={editMsgText}
                                  onChange={(e) => setEditMsgText(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' && !e.shiftKey) {
                                      e.preventDefault();
                                      saveEdit(m.id);
                                    }
                                    if (e.key === 'Escape') setEditingMsgId(null);
                                  }}
                                  rows={Math.min(6, Math.max(1, editMsgText.split('\n').length))}
                                  className="w-full px-3 py-2 text-sm rounded-lg bg-black/40 border border-border focus:outline-none focus:border-indigo-400 text-tx resize-none"
                                />
                                <div className="text-[11px] text-tx-subtle">
                                  escape to{' '}
                                  <button className="text-blue-400 hover:underline" onClick={() => setEditingMsgId(null)}>
                                    cancel
                                  </button>{' '}
                                  • enter to{' '}
                                  <button className="text-blue-400 hover:underline" onClick={() => saveEdit(m.id)}>
                                    save
                                  </button>
                                </div>
                              </div>
                            ) : parsed.meet ? (
                              <div className="mt-1 p-3.5 bg-surface-2 border border-border rounded-xl space-y-2.5 max-w-sm">
                                <div className="flex items-center gap-2.5 text-sm font-semibold text-tx">
                                  <div className={`w-8 h-8 rounded-full ${parsed.meet.callMode === 'voice' ? 'bg-emerald-600' : 'bg-blue-600'} text-white flex items-center justify-center`}>
                                    {parsed.meet.callMode === 'voice' ? <Phone className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                                  </div>
                                  <span className="truncate">{parsed.meet.title || 'Live session'}</span>
                                </div>
                                <p className="text-xs text-tx-muted">
                                  Started by <strong>{parsed.meet.startedBy || 'a teammate'}</strong>
                                </p>
                                <Button
                                  type="button"
                                  variant="primary"
                                  size="sm"
                                  onClick={() => joinCall(parsed.meet!.link, parsed.meet!.title, parsed.meet!.callMode)}
                                  className="w-full justify-center text-xs"
                                >
                                  Join call
                                </Button>
                              </div>
                            ) : parsed.doc ? (
                              <div className="mt-1 p-3 bg-surface-2 border border-border rounded-xl flex items-center gap-3 max-w-sm">
                                <div className="w-10 h-10 rounded-lg bg-surface-1 border border-border flex items-center justify-center flex-shrink-0">
                                  <FileText className="w-5 h-5 text-tx" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-medium text-blue-400 truncate">{parsed.doc.name}</p>
                                  <p className="text-[11px] text-tx-muted font-mono">{parsed.doc.size || 'Document'}</p>
                                </div>
                                <a href={parsed.doc.data} download={parsed.doc.name} className="p-2 text-tx-muted hover:text-tx" title="Download">
                                  <Download className="w-4 h-4" />
                                </a>
                              </div>
                            ) : parsed.img ? (
                              <div className="mt-1">
                                <img
                                  src={parsed.img.data}
                                  alt={parsed.img.name || 'Shared image'}
                                  className="rounded-xl max-h-72 max-w-full object-cover border border-border cursor-pointer"
                                  onClick={() => window.open(parsed.img!.data, '_blank')}
                                />
                                {parsed.img.caption && <p className="text-sm text-tx mt-1">{parsed.img.caption}</p>}
                              </div>
                            ) : parsed.voice ? (
                              <div className="mt-1 max-w-sm">
                                <VoiceNotePlayer audioData={parsed.voice.audio} durationSec={parsed.voice.duration || 10} />
                              </div>
                            ) : (
                              <p className="text-[14px] leading-relaxed text-tx whitespace-pre-wrap break-words">
                                {renderRich(String(m.body ?? ''))}
                                {m.editedAt && <span className="text-[10px] text-tx-subtle ml-1.5">(edited)</span>}
                              </p>
                            )}

                            {/* reactions */}
                            {Object.keys(reactions).length > 0 && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                {Object.entries(reactions).map(([emoji, ids]) => {
                                  const mine = ids.includes(user?.id || '');
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => toggleReaction(m.id, emoji)}
                                      className={`flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition ${
                                        mine ? 'bg-indigo-500/20 border-indigo-400/60 text-tx' : 'bg-surface-2 border-border text-tx-muted hover:border-tx-subtle'
                                      }`}
                                    >
                                      <span>{emoji}</span>
                                      <span className="font-semibold">{ids.length}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>

                          {/* hover toolbar */}
                          {!isEditing && (
                            <div className="absolute -top-3.5 right-4 hidden group-hover:flex items-center bg-surface-1 border border-border rounded-md shadow-lg z-10">
                              <ToolBtn title="Add reaction" onClick={() => setReactPickerFor(reactPickerFor === m.id ? null : m.id)}>
                                <Smile className="w-4 h-4" />
                              </ToolBtn>
                              <ToolBtn title="Reply" onClick={() => { setReplyTo(m); composerRef.current?.focus(); }}>
                                <Reply className="w-4 h-4" />
                              </ToolBtn>
                              {!isSpecial(parsed) && canModify(m) && (
                                <ToolBtn title="Edit" onClick={() => { setEditingMsgId(m.id); setEditMsgText(m.body); }}>
                                  <Pencil className="w-4 h-4" />
                                </ToolBtn>
                              )}
                              <ToolBtn title={m.pinned ? 'Unpin' : 'Pin'} onClick={() => togglePin(m.id)}>
                                {m.pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                              </ToolBtn>
                              {canModify(m) && (
                                <ToolBtn title="Delete" danger onClick={() => deleteMessage(m.id)}>
                                  <Trash2 className="w-4 h-4" />
                                </ToolBtn>
                              )}
                            </div>
                          )}

                          {reactPickerFor === m.id && (
                            <div onClick={(e) => e.stopPropagation()} className="absolute -top-14 right-4 z-20 flex gap-1 p-1.5 bg-surface-1 border border-border rounded-xl shadow-xl">
                              {REACTION_EMOJIS.map((e) => (
                                <button key={e} type="button" onClick={() => toggleReaction(m.id, e)} className="text-lg p-1 rounded hover:bg-white/10 hover:scale-110 transition">
                                  {e}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                  <div ref={messagesEndRef} />
                </div>
              )}
            </div>

            {/* attachment + emoji popovers */}
            {showAttachmentMenu && (
              <div className="absolute bottom-20 left-4 p-1.5 bg-surface-1 border border-border rounded-xl shadow-xl z-30 min-w-[210px]">
                <MenuItem icon={<FileText className="w-4 h-4" />} onClick={() => docInputRef.current?.click()}>Upload a document</MenuItem>
                <MenuItem icon={<ImageIcon className="w-4 h-4" />} onClick={() => imgInputRef.current?.click()}>Upload a photo</MenuItem>
                <MenuItem icon={<Video className="w-4 h-4" />} onClick={() => startCall('video')}>Start video meeting</MenuItem>
                <MenuItem icon={<PhoneCall className="w-4 h-4" />} onClick={() => { setShowAttachmentMenu(false); setShowPhoneDialer(true); }}>Open phone dialer</MenuItem>
              </div>
            )}
            {showEmojiPicker && (
              <div className="absolute bottom-20 left-14 p-2 bg-surface-1 border border-border rounded-xl shadow-xl flex flex-wrap gap-1 max-w-xs z-30">
                {QUICK_EMOJIS.map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => {
                      setNewMsg((p) => p + e);
                      setShowEmojiPicker(false);
                      composerRef.current?.focus();
                    }}
                    className="text-lg p-1.5 rounded hover:bg-white/10"
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}

            {/* composer */}
            <div className="px-4 pb-4 pt-1 flex-shrink-0">
              <div className="h-5 text-[11px] text-tx-muted px-1 flex items-center">
                {typingNames.length > 0 && (
                  <span className="flex items-center gap-1.5">
                    <span className="flex gap-0.5">
                      <i className="w-1 h-1 rounded-full bg-tx-muted animate-bounce" />
                      <i className="w-1 h-1 rounded-full bg-tx-muted animate-bounce [animation-delay:120ms]" />
                      <i className="w-1 h-1 rounded-full bg-tx-muted animate-bounce [animation-delay:240ms]" />
                    </span>
                    <strong>{typingNames.slice(0, 2).join(', ')}</strong> {typingNames.length === 1 ? 'is' : 'are'} typing…
                  </span>
                )}
              </div>

              {isRecording ? (
                <div className="flex items-center justify-between bg-surface-2 border border-border px-4 py-3 rounded-xl">
                  <div className="flex items-center gap-2.5 text-sm text-tx">
                    <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-ping" />
                    <span className="font-semibold">Recording voice message</span>
                    <span className="font-mono text-xs text-tx-muted">{formatSec(recordingDuration)}</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={cancelVoiceRecording} className="p-2 text-tx-subtle hover:text-red-400" title="Discard">
                      <Trash2 className="w-4 h-4" />
                    </button>
                    <button type="button" onClick={stopVoiceRecording} className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5">
                      <Square className="w-3 h-3 fill-current" /> Send
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-surface-2 border border-border rounded-xl overflow-hidden focus-within:border-tx-subtle transition">
                  {replyTo && (
                    <div className="flex items-center justify-between px-3 py-1.5 bg-black/20 border-b border-border text-xs text-tx-muted">
                      <span className="truncate">
                        Replying to <strong style={{ color: nameColor(replyTo.senderId) }}>{replyTo.senderName}</strong> — <span className="opacity-80">{previewText(replyTo)}</span>
                      </span>
                      <button type="button" onClick={() => setReplyTo(null)} className="p-1 hover:text-tx" title="Cancel reply">
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <div className="flex items-end gap-1 px-2 py-1.5">
                    <button
                      type="button"
                      disabled={!activeConv}
                      onClick={() => { setShowAttachmentMenu((p) => !p); setShowEmojiPicker(false); }}
                      className="p-2 rounded-lg text-tx-muted hover:text-tx hover:bg-white/10 disabled:opacity-40"
                      title="Attach"
                    >
                      <Paperclip className="w-[18px] h-[18px]" />
                    </button>
                    <textarea
                      ref={composerRef}
                      rows={1}
                      disabled={!activeConv}
                      value={newMsg}
                      onChange={(e) => onComposerChange(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          sendText();
                        }
                        if (e.key === 'Escape') setReplyTo(null);
                      }}
                      placeholder={activeConv ? `Message #${activeConv.name || 'channel'}  (Shift+Enter for new line)` : 'Select a channel'}
                      className="flex-1 bg-transparent resize-none text-sm text-tx placeholder:text-tx-subtle py-2 px-1 focus:outline-none max-h-40"
                    />
                    <button
                      type="button"
                      disabled={!activeConv}
                      onClick={() => { setShowEmojiPicker((p) => !p); setShowAttachmentMenu(false); }}
                      className="p-2 rounded-lg text-tx-muted hover:text-tx hover:bg-white/10 disabled:opacity-40"
                      title="Emoji"
                    >
                      <Smile className="w-[18px] h-[18px]" />
                    </button>
                    {newMsg.trim() ? (
                      <button type="button" onClick={sendText} className="p-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white" title="Send">
                        <SendHorizontal className="w-[18px] h-[18px]" />
                      </button>
                    ) : (
                      <button type="button" disabled={!activeConv} onClick={startVoiceRecording} className="p-2 rounded-lg text-tx-muted hover:text-tx hover:bg-white/10 disabled:opacity-40" title="Record voice message">
                        <Mic className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* ============ Right panel ============ */}
          {showRight && (
            <aside className="hidden lg:flex w-60 border-l border-border bg-surface-1 flex-col flex-shrink-0">
              <div className="flex border-b border-border text-xs font-semibold">
                {(['members', 'pinned'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setRightTab(t)}
                    className={`flex-1 py-3 capitalize border-b-2 -mb-px transition ${rightTab === t ? 'border-indigo-400 text-tx' : 'border-transparent text-tx-muted hover:text-tx'}`}
                  >
                    {t === 'pinned' ? `Pinned (${pinned.length})` : `Online — ${onlineList.length}`}
                  </button>
                ))}
              </div>
              <div className="flex-1 overflow-y-auto p-2">
                {rightTab === 'members' ? (
                  onlineList.length === 0 ? (
                    <p className="text-xs text-tx-subtle p-3">No one else is online.</p>
                  ) : (
                    onlineList.map(([id, name]) => (
                      <div key={id} className="flex items-center gap-2.5 px-2 py-1.5 rounded-md hover:bg-white/5">
                        <div className="relative">
                          <Avatar id={id} name={name} size={30} />
                          <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 border-2 border-surface-1" />
                        </div>
                        <span className="text-sm text-tx truncate" style={{ color: nameColor(id) }}>
                          {name}
                          {id === user?.id && <span className="text-tx-subtle text-[10px] ml-1">(you)</span>}
                        </span>
                      </div>
                    ))
                  )
                ) : pinned.length === 0 ? (
                  <p className="text-xs text-tx-subtle p-3">No pinned messages. Hover a message and click the pin.</p>
                ) : (
                  pinned.map((m) => (
                    <button key={m.id} onClick={() => jumpTo(m.id)} className="w-full text-left p-2.5 mb-1.5 rounded-lg bg-surface-2 border border-border hover:border-tx-subtle">
                      <div className="text-xs font-semibold" style={{ color: nameColor(m.senderId) }}>{m.senderName}</div>
                      <div className="text-xs text-tx-muted line-clamp-3 break-words">{previewText(m)}</div>
                    </button>
                  ))
                )}
              </div>
            </aside>
          )}
        </div>
      </section>

      {/* ============ Modals ============ */}
      <Modal isOpen={showDeleteThreadModal} onClose={() => setShowDeleteThreadModal(false)} title="Delete channel">
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-3 bg-surface-2 rounded-xl border border-border">
            <AlertCircle className="w-5 h-5 text-red-500 flex-shrink-0 mt-0.5" />
            <p className="text-xs text-tx-muted leading-relaxed">
              This permanently deletes <strong className="text-tx">#{activeConv?.name || 'this channel'}</strong> and every message, file and voice note in it.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-border">
            <Button variant="ghost" onClick={() => setShowDeleteThreadModal(false)} size="sm">Cancel</Button>
            <Button variant="primary" onClick={deleteThread} loading={deletingThread} size="sm" className="bg-red-600 hover:bg-red-700 text-white">
              <Trash2 className="w-3.5 h-3.5 mr-1" />
              <span>Delete channel</span>
            </Button>
          </div>
        </div>
      </Modal>

      <PhoneDialerModal isOpen={showPhoneDialer} onClose={() => setShowPhoneDialer(false)} recipientName={activeConv?.name || 'Prospect'} phoneNumber="" />

      <Modal isOpen={showNewModal} onClose={() => setShowNewModal(false)} title="Create channel">
        <form onSubmit={createChannel} className="space-y-4">
          <Input label="Channel name" required placeholder="e.g. dubai-clinics-outreach" value={channelName} onChange={(e) => setChannelName(e.target.value)} />
          <div className="flex justify-end gap-3 pt-3 border-t border-border">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowNewModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" loading={creatingChannel}>Create channel</Button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={showEditThreadModal} onClose={() => setShowEditThreadModal(false)} title="Rename channel">
        <form onSubmit={saveThreadName} className="space-y-4">
          <Input label="Channel name *" required value={editThreadName} onChange={(e) => setEditThreadName(e.target.value)} />
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowEditThreadModal(false)}>Cancel</Button>
            <Button type="submit" variant="primary" size="sm" loading={savingThreadName}>Save</Button>
          </div>
        </form>
      </Modal>

      {activeCall && (
        <div className="fixed inset-0 z-[100] bg-black">
          <CallRoom roomId={activeCall.roomCode} title={activeCall.title} voiceOnly={activeCall.mode === 'voice'} onEnd={(s) => saveCallDraft(s, activeCall.title.replace(/^[^\w#]+/, ''))} onLeave={() => setActiveCall(null)} />
        </div>
      )}
    </div>
  );
};

/* ---------- small presentational pieces ---------- */

const HeaderBtn: React.FC<{ title: string; onClick: () => void; active?: boolean; danger?: boolean; disabled?: boolean; children: React.ReactNode }> = ({
  title,
  onClick,
  active,
  danger,
  disabled,
  children,
}) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    className={`p-2 rounded-md transition disabled:opacity-40 ${
      active ? 'text-tx bg-white/10' : danger ? 'text-tx-muted hover:text-red-400 hover:bg-white/5' : 'text-tx-muted hover:text-tx hover:bg-white/5'
    }`}
  >
    {children}
  </button>
);

const ToolBtn: React.FC<{ title: string; onClick: () => void; danger?: boolean; children: React.ReactNode }> = ({ title, onClick, danger, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    onClick={onClick}
    className={`p-1.5 text-tx-muted transition ${danger ? 'hover:text-red-400 hover:bg-red-500/10' : 'hover:text-tx hover:bg-white/10'}`}
  >
    {children}
  </button>
);

const MenuItem: React.FC<{ icon: React.ReactNode; onClick: () => void; children: React.ReactNode }> = ({ icon, onClick, children }) => (
  <button type="button" onClick={onClick} className="w-full text-left px-3 py-2 text-xs text-tx hover:bg-white/10 rounded-lg flex items-center gap-2.5 transition">
    {icon}
    <span>{children}</span>
  </button>
);
