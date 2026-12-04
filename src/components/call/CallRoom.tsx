import React, { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  MonitorUp,
  PhoneOff,
  X,
  RefreshCw,
  Copy,
  Check,
  Users,
  ShieldCheck,
  AlertCircle,
} from 'lucide-react';
import { getAccessToken } from '../../api/client.js';
import { getSocketBase, roomUrl } from '../../lib/socketBase.js';

interface CallRoomProps {
  roomId: string;
  title?: string;
  /** Start with camera off (voice call) */
  voiceOnly?: boolean;
  /** Name shown to others when not signed in */
  guestName?: string;
  onLeave: () => void;
}

interface RemotePeer {
  id: string;
  name: string;
  stream: MediaStream | null;
  state: string;
}

const VideoTile: React.FC<{
  stream: MediaStream | null;
  name: string;
  muted?: boolean;
  mirror?: boolean;
  videoOff?: boolean;
  status?: string;
}> = ({ stream, name, muted, mirror, videoOff, status }) => {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return (
    <div className="relative bg-zinc-900 rounded-2xl overflow-hidden border border-white/10 aspect-video min-h-[140px]">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={muted}
        className={`w-full h-full object-cover ${mirror ? '-scale-x-100' : ''} ${videoOff ? 'opacity-0' : ''}`}
      />
      {(videoOff || !stream) && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="w-16 h-16 rounded-full bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 flex items-center justify-center text-xl font-bold">
            {initials || '?'}
          </div>
        </div>
      )}
      <div className="absolute left-3 bottom-3 flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur text-[11px] text-white">
        <span>{name}</span>
        {status && status !== 'connected' && <span className="text-amber-300">{status}</span>}
      </div>
    </div>
  );
};

export const CallRoom: React.FC<CallRoomProps> = ({ roomId, title, voiceOnly, guestName, onLeave }) => {
  const socketRef = useRef<Socket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const iceRef = useRef<RTCIceServer[]>([{ urls: 'stun:stun.l.google.com:19302' }]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [peers, setPeers] = useState<RemotePeer[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(!voiceOnly);
  const [hasCamera, setHasCamera] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);

  const upsertPeer = useCallback((id: string, patch: Partial<RemotePeer>) => {
    setPeers((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      if (i === -1) return [...prev, { id, name: 'Guest', stream: null, state: 'connecting', ...patch }];
      const next = [...prev];
      next[i] = { ...next[i], ...patch };
      return next;
    });
  }, []);

  const removePeer = useCallback((id: string) => {
    pcsRef.current.get(id)?.close();
    pcsRef.current.delete(id);
    setPeers((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const createPeer = useCallback(
    (id: string, name: string) => {
      const existing = pcsRef.current.get(id);
      if (existing) return existing;
      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      pcsRef.current.set(id, pc);
      upsertPeer(id, { name });

      localRef.current?.getTracks().forEach((t) => pc.addTrack(t, localRef.current!));
      // make sure a video sender exists so screen-share can replaceTrack later
      if (!localRef.current?.getVideoTracks().length) pc.addTransceiver('video', { direction: 'sendrecv' });

      pc.onicecandidate = (e) => {
        if (e.candidate) socketRef.current?.emit('signal', { to: id, data: { candidate: e.candidate } });
      };
      pc.ontrack = (e) => {
        upsertPeer(id, { stream: e.streams[0] || new MediaStream([e.track]) });
      };
      pc.onconnectionstatechange = () => {
        upsertPeer(id, { state: pc.connectionState });
        if (pc.connectionState === 'failed') pc.restartIce?.();
      };
      return pc;
    },
    [upsertPeer]
  );

  // ---- join room ----
  useEffect(() => {
    let cancelled = false;
    setError(null);

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera/microphone are not available. Open the CRM over HTTPS (or localhost).');
        return;
      }
      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          setHasCamera(false);
          setCamOn(false);
        } catch {
          setError('Microphone permission is required to join the call.');
          return;
        }
      }
      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      if (voiceOnly) stream.getVideoTracks().forEach((t) => (t.enabled = false));
      localRef.current = stream;
      cameraTrackRef.current = stream.getVideoTracks()[0] || null;
      setLocalStream(stream);

      const socket = io(`${getSocketBase()}/calls`, {
        auth: { token: getAccessToken(), guestName: guestName || '' },
        transports: ['websocket', 'polling'],
      });
      socketRef.current = socket;

      socket.on('connect_error', (err) =>
        setError(
          /namespace/i.test(err.message)
            ? 'Video calls are not enabled on the server yet. Update the backend (git pull, npm run build, restart) and try again.'
            : `Cannot reach call server: ${err.message}`
        )
      );

      socket.on('connect', () => {
        socket.emit('join', { roomId }, async (res: any) => {
          if (cancelled) return;
          if (!res?.ok) {
            setError(res?.error || 'Could not join room');
            return;
          }
          if (Array.isArray(res.iceServers)) iceRef.current = res.iceServers;
          setJoined(true);
          // we are the newcomer: send offers to everyone already inside
          for (const p of res.peers as Array<{ socketId: string; name: string }>) {
            const pc = createPeer(p.socketId, p.name);
            try {
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              socket.emit('signal', { to: p.socketId, data: { sdp: pc.localDescription } });
            } catch {}
          }
        });
      });

      socket.on('peer-joined', (p: { socketId: string; name: string }) => {
        createPeer(p.socketId, p.name); // wait for their offer
      });

      socket.on('signal', async ({ from, data }: { from: string; data: any }) => {
        const pc = createPeer(from, 'Guest');
        try {
          if (data.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            if (data.sdp.type === 'offer') {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              socket.emit('signal', { to: from, data: { sdp: pc.localDescription } });
            }
          } else if (data.candidate) {
            await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
          }
        } catch {}
      });

      socket.on('peer-left', ({ socketId }: { socketId: string }) => removePeer(socketId));
    })();

    return () => {
      cancelled = true;
      socketRef.current?.emit('leave');
      socketRef.current?.disconnect();
      socketRef.current = null;
      pcsRef.current.forEach((pc) => pc.close());
      pcsRef.current.clear();
      localRef.current?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, attempt]);

  useEffect(() => {
    if (!joined) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [joined]);

  const toggleMic = () => {
    const next = !micOn;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = () => {
    if (!hasCamera) return;
    const next = !camOn;
    localRef.current?.getVideoTracks().forEach((t) => (t.enabled = next));
    setCamOn(next);
  };

  const replaceVideo = async (track: MediaStreamTrack | null) => {
    for (const pc of pcsRef.current.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === 'video') ||
        pc.getTransceivers().find((t) => t.receiver.track.kind === 'video')?.sender;
      await sender?.replaceTrack(track).catch(() => {});
    }
  };

  const toggleShare = async () => {
    if (sharing) {
      await replaceVideo(cameraTrackRef.current);
      setSharing(false);
      return;
    }
    try {
      const display = await (navigator.mediaDevices as any).getDisplayMedia({ video: true });
      const track: MediaStreamTrack = display.getVideoTracks()[0];
      track.onended = () => {
        replaceVideo(cameraTrackRef.current);
        setSharing(false);
      };
      await replaceVideo(track);
      setSharing(true);
    } catch {
      /* user cancelled */
    }
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(roomUrl(roomId)).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const mmss = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const total = peers.length + 1;
  const cols = total <= 1 ? 'grid-cols-1' : total <= 4 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-2 lg:grid-cols-3';

  const CtrlBtn: React.FC<{ on?: boolean; danger?: boolean; disabled?: boolean; onClick: () => void; label: string; children: React.ReactNode }> = ({
    on = true,
    danger,
    disabled,
    onClick,
    label,
    children,
  }) => (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`w-12 h-12 rounded-full flex items-center justify-center transition disabled:opacity-40 ${
        danger
          ? 'bg-red-600 hover:bg-red-700 text-white w-14'
          : on
          ? 'bg-white/10 hover:bg-white/20 text-white'
          : 'bg-white text-black hover:bg-zinc-200'
      }`}
    >
      {children}
    </button>
  );

  return (
    <div className="flex flex-col h-full w-full bg-black text-white">
      {/* header */}
      <div className="flex items-center justify-between px-5 py-3 border-b border-white/10">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-2.5 h-2.5 rounded-full ${joined ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
          <div className="min-w-0">
            <div className="text-sm font-semibold truncate">{title || 'CRM Call'}</div>
            <div className="text-[11px] text-white/50 font-mono flex items-center gap-2">
              <ShieldCheck className="w-3 h-3" />
              <span>Room {roomId} · peer-to-peer encrypted</span>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-4 text-xs text-white/70">
          <button
            type="button"
            onClick={copyLink}
            className="hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 font-mono text-[11px] max-w-[260px]"
            title="Copy invite link"
          >
            {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
            <span className="truncate">{roomUrl(roomId)}</span>
          </button>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`Join my meeting: ${roomUrl(roomId)}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-full bg-emerald-600/80 hover:bg-emerald-600 text-white text-[11px] font-semibold"
          >
            Share on WhatsApp
          </a>
          <span className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5" />
            {total}
          </span>
          <span className="font-mono">{mmss}</span>
          <button
            type="button"
            onClick={onLeave}
            className="w-8 h-8 rounded-full bg-white/10 hover:bg-red-600 text-white flex items-center justify-center transition"
            title="Close and leave call"
            aria-label="Close and leave call"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="m-4 p-3 rounded-xl border border-red-500/40 bg-red-500/10 text-xs text-red-300 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setAttempt((a) => a + 1)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-semibold flex-shrink-0"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {/* grid */}
      <div className={`flex-1 overflow-y-auto p-4 grid ${cols} gap-3 content-center`}>
        <VideoTile stream={localStream} name="You" muted mirror={!sharing} videoOff={!camOn && !sharing} />
        {peers.map((p) => (
          <VideoTile key={p.id} stream={p.stream} name={p.name} status={p.state} />
        ))}
        {peers.length === 0 && joined && (
          <div className="col-span-full text-center text-xs text-white/50 py-4">
            Waiting for others… share the invite link so they can join.
          </div>
        )}
      </div>

      {/* controls */}
      <div className="flex items-center justify-center gap-3 py-4 border-t border-white/10 bg-black/60">
        <CtrlBtn on={micOn} onClick={toggleMic} label={micOn ? 'Mute' : 'Unmute'}>
          {micOn ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
        </CtrlBtn>
        <CtrlBtn on={camOn} onClick={toggleCam} disabled={!hasCamera} label={camOn ? 'Turn camera off' : 'Turn camera on'}>
          {camOn ? <Video className="w-5 h-5" /> : <VideoOff className="w-5 h-5" />}
        </CtrlBtn>
        <CtrlBtn on={!sharing} onClick={toggleShare} label={sharing ? 'Stop sharing' : 'Share screen'}>
          <MonitorUp className="w-5 h-5" />
        </CtrlBtn>
        <CtrlBtn onClick={copyLink} label="Copy invite link">
          {copied ? <Check className="w-5 h-5 text-emerald-400" /> : <Copy className="w-5 h-5" />}
        </CtrlBtn>
        <CtrlBtn danger onClick={onLeave} label="Leave call">
          <PhoneOff className="w-5 h-5" />
        </CtrlBtn>
      </div>
    </div>
  );
};
