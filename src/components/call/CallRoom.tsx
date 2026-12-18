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
  Volume2,
  FileText,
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
  /** Called once when the user leaves, with what happened in the call (used to save a meeting draft). */
  onEnd?: (summary: CallSummary) => void;
}

export interface CallSummary {
  roomId: string;
  durationSec: number;
  participants: string[];
  notes: string;
}

interface RemotePeer {
  id: string;
  name: string;
  stream: MediaStream | null;
  trackRev: number;
  state: string;
}

const AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

/** Lightweight speaking detector using Web Audio API (never routes to speakers). */
function useIsSpeaking(stream: MediaStream | null, trackRev: number, disabled?: boolean): boolean {
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!stream || disabled) {
      setSpeaking(false);
      return;
    }
    const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');
    if (audioTracks.length === 0) {
      setSpeaking(false);
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    let ctx: AudioContext | null = null;
    let rafId = 0;
    let timerId = 0;
    let active = true;

    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.5;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const sample = () => {
        if (!active) return;
        if (ctx && ctx.state === 'suspended') {
          ctx.resume().catch(() => {});
        }
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setSpeaking(avg > 10);
        timerId = window.setTimeout(() => {
          if (active) rafId = requestAnimationFrame(sample);
        }, 120);
      };
      sample();
    } catch {
      setSpeaking(false);
    }

    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
      ctx?.close().catch(() => {});
      setSpeaking(false);
    };
  }, [stream, trackRev, disabled]);

  return speaking;
}

const VideoTile: React.FC<{
  stream: MediaStream | null;
  trackRev?: number;
  name: string;
  isLocal?: boolean;
  localMicOff?: boolean;
  mirror?: boolean;
  forceVideoOff?: boolean;
  status?: string;
  peerId?: string;
  registerAudioEl?: (id: string, el: HTMLAudioElement | null) => void;
  onAudioBlocked?: () => void;
  onAudioPlaying?: () => void;
}> = ({
  stream,
  trackRev = 0,
  name,
  isLocal,
  localMicOff,
  mirror,
  forceVideoOff,
  status,
  peerId,
  registerAudioEl,
  onAudioBlocked,
  onAudioPlaying,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);

  const audioTrackCount = stream ? stream.getAudioTracks().filter((t) => t.readyState === 'live').length : 0;
  const speaking = useIsSpeaking(stream, trackRev, isLocal && localMicOff);

  // Register remote <audio> element so user-gesture "Enable Audio" button can play() synchronously
  useEffect(() => {
    if (isLocal || !peerId || !registerAudioEl) return;
    registerAudioEl(peerId, audioRef.current);
    return () => registerAudioEl(peerId, null);
  }, [isLocal, peerId, registerAudioEl]);

  // Keep muted <video> attached (always muted so video autoplay is never blocked & no double audio)
  useEffect(() => {
    const vEl = videoRef.current;
    if (!vEl) return;

    if (!stream) {
      if (vEl.srcObject) vEl.srcObject = null;
      setHasLiveVideo(false);
      return;
    }

    if (vEl.srcObject !== stream) {
      vEl.srcObject = stream;
    }
    vEl.play().catch(() => {});

    const checkVideo = () => {
      const liveTrack = stream
        .getVideoTracks()
        .some((t) => t.readyState === 'live' && t.enabled && !t.muted);
      setHasLiveVideo(liveTrack && (isLocal || vEl.videoWidth > 0));
    };

    checkVideo();
    const vTracks = stream.getVideoTracks();
    vTracks.forEach((t) => {
      t.addEventListener('mute', checkVideo);
      t.addEventListener('unmute', checkVideo);
      t.addEventListener('ended', checkVideo);
    });
    vEl.addEventListener('loadedmetadata', checkVideo);
    vEl.addEventListener('playing', checkVideo);
    vEl.addEventListener('resize', checkVideo);

    return () => {
      vTracks.forEach((t) => {
        t.removeEventListener('mute', checkVideo);
        t.removeEventListener('unmute', checkVideo);
        t.removeEventListener('ended', checkVideo);
      });
      vEl.removeEventListener('loadedmetadata', checkVideo);
      vEl.removeEventListener('playing', checkVideo);
      vEl.removeEventListener('resize', checkVideo);
    };
  }, [stream, trackRev, isLocal]);

  // Dedicated unmuted <audio> element for remote peers (prevents hidden video / track-order silence)
  useEffect(() => {
    if (isLocal) return;
    const aEl = audioRef.current;
    if (!aEl) return;

    if (!stream || stream.getAudioTracks().length === 0) {
      if (aEl.srcObject) aEl.srcObject = null;
      return;
    }

    if (aEl.srcObject !== stream) {
      aEl.srcObject = stream;
    }
    aEl.muted = false;
    aEl.volume = 1;

    const tryPlay = () => {
      aEl
        .play()
        .then(() => onAudioPlaying?.())
        .catch((err) => {
          if (err?.name === 'NotAllowedError') {
            onAudioBlocked?.();
          }
        });
    };

    tryPlay();

    const aTracks = stream.getAudioTracks();
    aTracks.forEach((t) => t.addEventListener('unmute', tryPlay));
    return () => {
      aTracks.forEach((t) => t.removeEventListener('unmute', tryPlay));
    };
  }, [stream, trackRev, isLocal, onAudioBlocked, onAudioPlaying]);

  const showAvatar = forceVideoOff || !stream || !hasLiveVideo;
  const initials = name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className={`relative bg-zinc-900 rounded-2xl overflow-hidden border aspect-video min-h-[140px] transition-shadow ${
        speaking ? 'border-emerald-400 ring-2 ring-emerald-500/50' : 'border-white/10'
      }`}
    >
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className={`w-full h-full object-cover ${mirror ? '-scale-x-100' : ''} ${showAvatar ? 'opacity-0' : ''}`}
      />
      {!isLocal && <audio ref={audioRef} autoPlay playsInline className="hidden" />}
      {showAvatar && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div
            className={`w-16 h-16 rounded-full border flex items-center justify-center text-xl font-bold transition-transform ${
              speaking
                ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200 scale-110'
                : 'bg-emerald-600/20 border-emerald-500/40 text-emerald-300'
            }`}
          >
            {initials || '?'}
          </div>
        </div>
      )}
      <div className="absolute left-3 bottom-3 flex items-center gap-2 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur text-[11px] text-white">
        {isLocal && localMicOff ? (
          <MicOff className="w-3 h-3 text-red-400" />
        ) : speaking ? (
          <Volume2 className="w-3 h-3 text-emerald-400 animate-pulse" />
        ) : (
          <Mic className="w-3 h-3 text-white/50" />
        )}
        <span>{name}</span>
        {status && status !== 'connected' && <span className="text-amber-300">{status}</span>}
        {!isLocal && status === 'connected' && audioTrackCount === 0 && (
          <span className="text-amber-300">no mic</span>
        )}
      </div>
    </div>
  );
};

export const CallRoom: React.FC<CallRoomProps> = ({ roomId, title, voiceOnly, guestName, onLeave: onLeaveProp, onEnd }) => {
  const socketRef = useRef<Socket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const signalChainRef = useRef<Map<string, Promise<void>>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const restartTimerRef = useRef<Map<string, number>>(new Map());

  const localRef = useRef<MediaStream | null>(null);
  const cameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const iceRef = useRef<RTCIceServer[]>([
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ]);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [localTrackRev, setLocalTrackRev] = useState(0);
  const [peers, setPeers] = useState<RemotePeer[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(!voiceOnly);
  const [hasCamera, setHasCamera] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [joined, setJoined] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);

  // ---- meeting draft: notes typed in the call + who joined + duration, handed to onEnd on leave ----
  const [notes, setNotes] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const seenNamesRef = useRef<Set<string>>(new Set());
  const secondsRef = useRef(0);
  const notesRef = useRef('');
  const endedRef = useRef(false);
  useEffect(() => {
    notesRef.current = notes;
  }, [notes]);
  useEffect(() => {
    secondsRef.current = seconds;
  }, [seconds]);
  useEffect(() => {
    peers.forEach((p) => p.name && seenNamesRef.current.add(p.name));
  }, [peers]);
  const onLeave = () => {
    if (!endedRef.current) {
      endedRef.current = true;
      onEnd?.({
        roomId,
        durationSec: secondsRef.current,
        participants: Array.from(seenNamesRef.current),
        notes: notesRef.current,
      });
    }
    onLeaveProp();
  };

  const upsertPeer = useCallback((id: string, patch: Partial<RemotePeer>) => {
    setPeers((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      if (i === -1) {
        return [...prev, { id, name: 'Guest', stream: null, trackRev: 0, state: 'connecting', ...patch }];
      }
      const next = [...prev];
      next[i] = { ...next[i], ...patch };
      return next;
    });
  }, []);

  const bumpPeerStream = useCallback((id: string, stream: MediaStream) => {
    setPeers((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      if (i === -1) {
        return [...prev, { id, name: 'Guest', stream, trackRev: 1, state: 'connecting' }];
      }
      const next = [...prev];
      next[i] = { ...next[i], stream, trackRev: next[i].trackRev + 1 };
      return next;
    });
  }, []);

  const removePeer = useCallback((id: string) => {
    const timer = restartTimerRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      restartTimerRef.current.delete(id);
    }
    pcsRef.current.get(id)?.close();
    pcsRef.current.delete(id);
    remoteStreamsRef.current.delete(id);
    pendingIceRef.current.delete(id);
    signalChainRef.current.delete(id);
    audioElsRef.current.delete(id);
    setPeers((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const clearAllPeers = useCallback(() => {
    restartTimerRef.current.forEach((t) => clearTimeout(t));
    restartTimerRef.current.clear();
    pcsRef.current.forEach((pc) => pc.close());
    pcsRef.current.clear();
    remoteStreamsRef.current.clear();
    pendingIceRef.current.clear();
    signalChainRef.current.clear();
    audioElsRef.current.clear();
    setPeers([]);
  }, []);

  const sendOffer = useCallback(async (id: string, pc: RTCPeerConnection, options?: RTCOfferOptions) => {
    try {
      const offer = await pc.createOffer(options);
      await pc.setLocalDescription(offer);
      socketRef.current?.emit('signal', { to: id, data: { sdp: pc.localDescription } });
    } catch (err) {
      console.warn('[CallRoom] Failed to send offer to', id, err);
    }
  }, []);

  const createPeer = useCallback(
    (id: string, name: string, isOfferer: boolean) => {
      const existing = pcsRef.current.get(id);
      if (existing) {
        if (name && name !== 'Guest') upsertPeer(id, { name });
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: iceRef.current });
      pcsRef.current.set(id, pc);
      upsertPeer(id, { name });

      const local = localRef.current;
      if (local) {
        local.getTracks().forEach((t) => pc.addTrack(t, local));
      }

      // Only the offerer pre-creates a video transceiver when sending audio-only,
      // and attaches `streams` so Unified Plan keeps a consistent msid across tracks.
      // The answerer binds to the incoming offer's video transceiver in handleSignal.
      if (isOfferer && !local?.getVideoTracks().length) {
        pc.addTransceiver('video', {
          direction: 'sendrecv',
          streams: local ? [local] : [],
        });
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          socketRef.current?.emit('signal', { to: id, data: { candidate: e.candidate } });
        }
      };

      // Merge every incoming track into ONE persistent MediaStream per peer so a
      // streamless video transceiver NEVER overwrites or drops the remote audio track.
      pc.ontrack = (e) => {
        let ms = remoteStreamsRef.current.get(id);
        if (!ms) {
          ms = new MediaStream();
          remoteStreamsRef.current.set(id, ms);
        }

        const incoming = new Set<MediaStreamTrack>([e.track]);
        e.streams?.[0]?.getTracks().forEach((t) => incoming.add(t));

        incoming.forEach((track) => {
          // Remove ended tracks of the same kind before adding a fresh replacement
          ms!.getTracks().forEach((old) => {
            if (old.kind === track.kind && old.id !== track.id && old.readyState === 'ended') {
              ms!.removeTrack(old);
            }
          });
          if (!ms!.getTracks().some((t) => t.id === track.id)) {
            ms!.addTrack(track);
          }
        });

        bumpPeerStream(id, ms);
      };

      const scheduleIceRestart = () => {
        if (restartTimerRef.current.has(id)) return;
        const selfId = socketRef.current?.id || '';
        // Only one side initiates the ICE restart offer to avoid renegotiation glare
        if (selfId && selfId < id) return;
        const timer = window.setTimeout(() => {
          restartTimerRef.current.delete(id);
          const cur = pcsRef.current.get(id);
          if (!cur) return;
          if (cur.connectionState === 'failed' || cur.iceConnectionState === 'failed') {
            console.warn('[CallRoom] Restarting ICE for peer', id);
            sendOffer(id, cur, { iceRestart: true });
          }
        }, 1200);
        restartTimerRef.current.set(id, timer);
      };

      pc.onconnectionstatechange = () => {
        upsertPeer(id, { state: pc.connectionState });
        if (pc.connectionState === 'connected') {
          const timer = restartTimerRef.current.get(id);
          if (timer) {
            clearTimeout(timer);
            restartTimerRef.current.delete(id);
          }
        } else if (pc.connectionState === 'failed') {
          scheduleIceRestart();
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          scheduleIceRestart();
        }
      };

      return pc;
    },
    [upsertPeer, bumpPeerStream, sendOffer]
  );

  // Unlock audio synchronously inside a user click gesture (works on Chrome, Edge, Safari & mobile)
  const unlockAllAudio = useCallback(() => {
    let anyBlocked = false;
    const plays: Promise<void>[] = [];
    audioElsRef.current.forEach((el) => {
      el.muted = false;
      el.volume = 1;
      const p = el.play().catch((err) => {
        if (err?.name === 'NotAllowedError') anyBlocked = true;
      });
      plays.push(p);
    });
    Promise.all(plays).then(() => {
      if (!anyBlocked) setAudioBlocked(false);
    });
  }, []);

  const registerAudioEl = useCallback((id: string, el: HTMLAudioElement | null) => {
    if (el) audioElsRef.current.set(id, el);
    else audioElsRef.current.delete(id);
  }, []);

  const handleAudioBlocked = useCallback(() => setAudioBlocked(true), []);
  const handleAudioPlaying = useCallback(() => {
    // Only clear banner once no audio element is paused due to policy
    const stillPaused = Array.from(audioElsRef.current.values()).some((el) => el.srcObject && el.paused);
    if (!stillPaused) setAudioBlocked(false);
  }, []);

  // ---- join room ----
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setJoined(false);
    setAudioBlocked(false);

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Camera/microphone are not available. Open the CRM over HTTPS (or localhost).');
        return;
      }

      let stream: MediaStream | null = null;
      if (voiceOnly) {
        // Voice-only calls only request microphone (avoids needless camera errors/prompts)
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: false });
          setCamOn(false);
        } catch {
          setError('Microphone permission is required to join the call.');
          return;
        }
      } else {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: true });
          setHasCamera(true);
          setCamOn(true);
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO_CONSTRAINTS, video: false });
            setHasCamera(false);
            setCamOn(false);
          } catch {
            setError('Microphone permission is required to join the call.');
            return;
          }
        }
      }

      if (cancelled) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localRef.current = stream;
      cameraTrackRef.current = stream.getVideoTracks()[0] || null;
      setLocalStream(stream);
      setLocalTrackRev((r) => r + 1);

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
        // Clear any stale peer connections if Socket.IO reconnected with a new socket.id
        clearAllPeers();

        socket.emit('join', { roomId }, async (res: any) => {
          if (cancelled) return;
          if (!res?.ok) {
            setError(res?.error || 'Could not join room');
            return;
          }
          if (Array.isArray(res.iceServers)) iceRef.current = res.iceServers;
          setJoined(true);
          // We are the newcomer: send offers to everyone already inside
          for (const p of res.peers as Array<{ socketId: string; name: string }>) {
            const pc = createPeer(p.socketId, p.name, true);
            await sendOffer(p.socketId, pc);
          }
        });
      });

      socket.on('peer-joined', (p: { socketId: string; name: string }) => {
        createPeer(p.socketId, p.name, false); // wait for newcomer's offer
      });

      socket.on('signal', ({ from, data }: { from: string; data: any }) => {
        // Serialize signaling events per peer so offers & ICE candidates execute strictly in order
        const prev = signalChainRef.current.get(from) || Promise.resolve();
        const next = prev
          .then(async () => {
            if (cancelled) return;
            const pc = createPeer(from, 'Guest', false);

            if (data?.sdp) {
              const desc = new RTCSessionDescription(data.sdp);
              const selfId = socket.id || '';
              const polite = selfId < from;

              if (desc.type === 'offer' && pc.signalingState !== 'stable') {
                if (!polite) {
                  console.warn('[CallRoom] Ignoring colliding offer from', from);
                  return;
                }
                await pc.setLocalDescription({ type: 'rollback' });
              }

              await pc.setRemoteDescription(desc);

              // Flush any ICE candidates that arrived before setRemoteDescription finished
              const queued = pendingIceRef.current.get(from);
              if (queued?.length) {
                pendingIceRef.current.delete(from);
                for (const cand of queued) {
                  try {
                    await pc.addIceCandidate(new RTCIceCandidate(cand));
                  } catch (err) {
                    console.warn('[CallRoom] Failed to add queued ICE candidate:', err);
                  }
                }
              }

              if (desc.type === 'offer') {
                // Allow the answerer to send video later (camera toggle / screen share) on the same transceiver
                const videoTx = pc.getTransceivers().find((t) => t.receiver.track?.kind === 'video');
                if (videoTx && videoTx.direction === 'recvonly') {
                  videoTx.direction = 'sendrecv';
                }
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);
                socket.emit('signal', { to: from, data: { sdp: pc.localDescription } });
              }
            } else if (data?.candidate) {
              if (pc.remoteDescription && pc.remoteDescription.type) {
                await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
              } else {
                const queue = pendingIceRef.current.get(from) || [];
                queue.push(data.candidate);
                pendingIceRef.current.set(from, queue);
              }
            }
          })
          .catch((err) => {
            console.warn('[CallRoom] Signal error from', from, err);
          });

        signalChainRef.current.set(from, next);
      });

      socket.on('peer-left', ({ socketId }: { socketId: string }) => removePeer(socketId));
    })();

    return () => {
      cancelled = true;
      socketRef.current?.emit('leave');
      socketRef.current?.disconnect();
      socketRef.current = null;
      clearAllPeers();
      localRef.current?.getTracks().forEach((t) => t.stop());
      localRef.current = null;
      cameraTrackRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, attempt]);

  useEffect(() => {
    if (!joined) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [joined]);

  const replaceVideo = useCallback(
    async (track: MediaStreamTrack | null) => {
      for (const [peerId, pc] of pcsRef.current.entries()) {
        const tx = pc
          .getTransceivers()
          .find((t) => t.sender.track?.kind === 'video' || t.receiver.track?.kind === 'video');

        if (tx) {
          await tx.sender.replaceTrack(track).catch((err) => {
            console.warn('[CallRoom] replaceTrack failed for', peerId, err);
          });
          if (track && tx.currentDirection !== 'sendrecv' && tx.currentDirection !== 'sendonly') {
            tx.direction = 'sendrecv';
            await sendOffer(peerId, pc);
          }
        } else if (track && localRef.current) {
          pc.addTrack(track, localRef.current);
          await sendOffer(peerId, pc);
        }
      }
    },
    [sendOffer]
  );

  const toggleMic = () => {
    const next = !micOn;
    localRef.current?.getAudioTracks().forEach((t) => (t.enabled = next));
    setMicOn(next);
  };

  const toggleCam = async () => {
    if (!hasCamera) return;
    // On voiceOnly calls, acquire the webcam on demand the first time the user turns video on
    if (!cameraTrackRef.current || cameraTrackRef.current.readyState === 'ended') {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({ video: true });
        const vTrack = camStream.getVideoTracks()[0];
        if (!vTrack) {
          setHasCamera(false);
          return;
        }
        cameraTrackRef.current = vTrack;
        if (localRef.current) {
          localRef.current.getVideoTracks().forEach((old) => localRef.current!.removeTrack(old));
          localRef.current.addTrack(vTrack);
          setLocalTrackRev((r) => r + 1);
        }
        if (!sharing) await replaceVideo(vTrack);
        setCamOn(true);
      } catch {
        setHasCamera(false);
        setCamOn(false);
      }
      return;
    }

    const next = !camOn;
    cameraTrackRef.current.enabled = next;
    setCamOn(next);
  };

  const toggleShare = async () => {
    if (sharing) {
      await replaceVideo(camOn ? cameraTrackRef.current : null);
      setSharing(false);
      return;
    }
    try {
      const display = await (navigator.mediaDevices as any).getDisplayMedia({ video: true });
      const track: MediaStreamTrack = display.getVideoTracks()[0];
      track.onended = () => {
        replaceVideo(camOn ? cameraTrackRef.current : null);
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

      {audioBlocked && (
        <div className="mx-4 mt-3 p-3 rounded-xl border border-amber-500/40 bg-amber-500/15 text-xs text-amber-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Volume2 className="w-4 h-4 text-amber-300 flex-shrink-0" />
            <span>Your browser blocked remote audio autoplay. Tap the button to hear everyone in this call.</span>
          </div>
          <button
            type="button"
            onClick={unlockAllAudio}
            className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-black font-semibold flex-shrink-0 transition"
          >
            Enable Audio
          </button>
        </div>
      )}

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
        <VideoTile
          stream={localStream}
          trackRev={localTrackRev}
          name="You"
          isLocal
          localMicOff={!micOn}
          mirror={!sharing}
          forceVideoOff={!camOn && !sharing}
        />
        {peers.map((p) => (
          <VideoTile
            key={p.id}
            peerId={p.id}
            stream={p.stream}
            trackRev={p.trackRev}
            name={p.name}
            status={p.state}
            registerAudioEl={registerAudioEl}
            onAudioBlocked={handleAudioBlocked}
            onAudioPlaying={handleAudioPlaying}
          />
        ))}
        {peers.length === 0 && joined && (
          <div className="col-span-full text-center text-xs text-white/50 py-4">
            Waiting for others… share the invite link so they can join.
          </div>
        )}
      </div>

      {showNotes && (
        <div className="px-4 pb-3">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Meeting notes — saved automatically as a draft when you leave…"
            className="w-full h-24 rounded-xl bg-zinc-900 border border-white/15 p-3 text-sm text-white focus:outline-none focus:border-emerald-500"
          />
        </div>
      )}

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
        <CtrlBtn on={!showNotes} onClick={() => setShowNotes((v) => !v)} label="Meeting notes (saved as draft)">
          <FileText className="w-5 h-5" />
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
