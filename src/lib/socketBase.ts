/** Base URL for socket.io connections (same rules as the REST client). */
export function getSocketBase(): string {
  const rawBase = import.meta.env.VITE_API_URL ? String(import.meta.env.VITE_API_URL).trim().replace(/\/$/, '') : '';
  let base = rawBase.endsWith('/api') ? rawBase.slice(0, -4) : rawBase;
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && base.startsWith('http://')) {
    base = base.replace(/^http:\/\//, 'https://');
  }
  return base;
}

/** Build the shareable in-CRM room URL for a room code. */
export function roomUrl(code: string): string {
  return `${window.location.origin}/room/${code}`;
}

/** Extract a room code from a /room/<code> URL (or return a sanitised fallback for old links). */
export function roomCodeFromUrl(url: string): string {
  const m = url.match(/\/room\/([A-Za-z0-9_-]{6,64})/);
  if (m) return m[1];
  const tail = url.replace(/^https?:\/\/[^/]+\//, '').replace(/[^A-Za-z0-9_-]/g, '-');
  return `legacy-${tail}`.slice(0, 64).padEnd(8, '0');
}

export function newRoomCode(): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  const pick = (n: number) => Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
  return `${pick(4)}-${pick(4)}-${pick(4)}`;
}
