import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Video } from 'lucide-react';
import { CallRoom } from '../components/call/CallRoom.js';
import { getAccessToken } from '../api/client.js';

/** Public join page for /room/:code. Signed-in team members join directly; clients enter a name. */
export const CallRoomPage: React.FC = () => {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const signedIn = !!getAccessToken();
  const [name, setName] = useState('');
  const [started, setStarted] = useState(signedIn);

  const leave = () => navigate(signedIn ? '/meetings' : '/login', { replace: true });

  if (started) {
    return (
      <div className="fixed inset-0 z-[100]">
        <CallRoom roomId={code} guestName={name} title="CRM Video Meeting" onLeave={leave} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center p-6">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) setStarted(true);
        }}
        className="w-full max-w-sm bg-zinc-900 border border-white/10 rounded-2xl p-6 space-y-4"
      >
        <div className="w-12 h-12 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center">
          <Video className="w-6 h-6 text-emerald-400" />
        </div>
        <div>
          <h1 className="text-xl font-bold">Join video meeting</h1>
          <p className="text-xs text-white/50 mt-1">Room {code}</p>
        </div>
        <input
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Your name"
          className="w-full px-3 py-2.5 rounded-xl bg-black border border-white/15 text-sm focus:outline-none focus:border-emerald-500"
        />
        <button
          type="submit"
          disabled={!name.trim()}
          className="w-full py-2.5 rounded-xl bg-white text-black text-sm font-semibold disabled:opacity-40"
        >
          Join now
        </button>
        <p className="text-[11px] text-white/40 text-center">Your browser will ask for camera and microphone access.</p>
      </form>
    </div>
  );
};
