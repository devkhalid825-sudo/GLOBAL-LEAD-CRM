/** 3725 -> "1h 2m", 95 -> "1m", 20 -> "<1m" */
export function fmtDuration(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(totalSeconds || 0));
  if (s < 60) return s === 0 ? '0m' : '<1m';
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

/** "3h 10m ago", "just now" */
export function fmtAgo(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return 'never';
  const s = Math.round((nowMs - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  return `${fmtDuration(s)} ago`;
}

/** "Today 5:40 PM" / "Yesterday 9:02 AM" / "12 Nov, 3:35 PM" */
export function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  const t = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today ${t}`;
  if (d.toDateString() === y.toDateString()) return `Yesterday ${t}`;
  return `${d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, ${t}`;
}
