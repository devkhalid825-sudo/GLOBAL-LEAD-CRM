import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { Phone, PhoneOff, Video } from 'lucide-react';
import { getAccessToken } from '../../api/client.js';
import { getSocketBase } from '../../lib/socketBase.js';
import { saveCallDraft } from '../../lib/callDraft.js';
import { CallRoom } from './CallRoom.js';

interface Incoming {
  roomCode: string;
  mode: 'voice' | 'video';
  title: string;
  fromId: string;
  fromName: string;
}

/** Global listener: rings on any page when a teammate calls, Accept joins the room. */
export const IncomingCall: React.FC = () => {
  const socketRef = useRef<Socket | null>(null);
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const [active, setActive] = useState<{ code: string; title: string; mode: 'voice' | 'video' } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const ringRef = useRef<{ ctx: AudioContext; timer: number } | null>(null);

  const stopRing = useCallback(() => {
    if (ringRef.current) {
      clearInterval(ringRef.current.timer);
      ringRef.current.ctx.close().catch(() => {});
      ringRef.current = null;
    }
  }, []);

  const startRing = useCallback(() => {
    stopRing();
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const beep = () => {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.15, ctx.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.6);
        o.connect(g).connect(ctx.destination);
        o.start();
        o.stop(ctx.currentTime + 0.6);
      };
      beep();
      ringRef.current = { ctx, timer: window.setInterval(beep, 1800) };
    } catch {
      /* browser blocked audio before any interaction; the visual prompt still shows */
    }
  }, [stopRing]);

  useEffect(() => {
    const token = getAccessToken();
    if (!token) return;
    const socket = io(`${getSocketBase()}/chat`, { auth: { token }, transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    socket.on('incoming_call', (c: Incoming) => {
      setIncoming(c);
      startRing();
    });
    socket.on('call_response', (r: { accepted: boolean; byName: string }) => {
      setToast(r.accepted ? `${r.byName} accepted your call` : `${r.byName} declined your call`);
      setTimeout(() => setToast(null), 5000);
    });
    return () => {
      stopRing();
      socket.disconnect();
    };
  }, [startRing, stopRing]);

  // stop ringing after 45s (missed call)
  useEffect(() => {
    if (!incoming) return;
    const t = setTimeout(() => {
      setIncoming(null);
      stopRing();
    }, 45000);
    return () => clearTimeout(t);
  }, [incoming, stopRing]);

  const answer = (accepted: boolean) => {
    if (!incoming) return;
    socketRef.current?.emit('call_response', { toUserId: incoming.fromId, roomCode: incoming.roomCode, accepted });
    stopRing();
    if (accepted) setActive({ code: incoming.roomCode, title: incoming.title, mode: incoming.mode });
    setIncoming(null);
  };

  return (
    <>
      {toast && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full bg-zinc-900 text-white text-sm border border-white/15 shadow-xl">
          {toast}
        </div>
      )}
      {incoming && (
        <div className="fixed bottom-6 right-6 z-[110] w-80 rounded-2xl bg-zinc-900 text-white border border-emerald-500/40 shadow-2xl p-4 animate-pulse">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center">
              {incoming.mode === 'voice' ? <Phone className="w-5 h-5 text-emerald-400" /> : <Video className="w-5 h-5 text-emerald-400" />}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{incoming.fromName}</div>
              <div className="text-[11px] text-white/60 truncate">Incoming {incoming.mode} call</div>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <button onClick={() => answer(false)} className="flex-1 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-sm font-semibold flex items-center justify-center gap-1.5">
              <PhoneOff className="w-4 h-4" /> Decline
            </button>
            <button onClick={() => answer(true)} className="flex-1 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-semibold flex items-center justify-center gap-1.5">
              <Phone className="w-4 h-4" /> Accept
            </button>
          </div>
        </div>
      )}
      {active && (
        <div className="fixed inset-0 z-[100]">
          <CallRoom
            roomId={active.code}
            title={active.title}
            voiceOnly={active.mode === 'voice'}
            onEnd={(s) => saveCallDraft(s, active.title.replace(/^[^\w#]+/, ''))}
            onLeave={() => setActive(null)}
          />
        </div>
      )}
    </>
  );
};
