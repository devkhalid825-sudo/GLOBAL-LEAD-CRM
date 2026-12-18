import { apiFetch } from '../api/client.js';
import type { CallSummary } from '../components/call/CallRoom.js';

/**
 * Saves a draft of a finished call as a meeting record: who joined, how long, and the notes
 * typed during the call. If a scheduled meeting uses this room link it is updated (and marked
 * completed); otherwise a new "team" meeting is created so every call leaves a trace.
 */
export async function saveCallDraft(summary: CallSummary, title: string): Promise<void> {
  if (summary.durationSec < 10 && !summary.notes.trim()) return; // ignore accidental opens
  const mins = Math.max(1, Math.round(summary.durationSec / 60));
  const draft =
    `DRAFT — auto-saved ${new Date().toLocaleString()}\n` +
    `Duration: ${mins} min\n` +
    `Participants: ${['You', ...summary.participants].join(', ')}\n` +
    (summary.notes.trim() ? `\nNotes:\n${summary.notes.trim()}\n` : '\n(No notes were typed during the call.)\n');
  try {
    const res: any = await apiFetch<any>('/meetings');
    const list: any[] = Array.isArray(res) ? res : res?.data || [];
    const existing = list.find((m) => m.meetLink && m.meetLink.includes(`/room/${summary.roomId}`));
    if (existing) {
      const merged = existing.notes ? `${existing.notes}\n\n${draft}` : draft;
      await apiFetch(`/meetings/${existing.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'completed', notes: merged }) });
    } else {
      await apiFetch('/meetings', {
        method: 'POST',
        body: JSON.stringify({
          leadId: 'team',
          title,
          startTime: new Date(Date.now() - summary.durationSec * 1000).toISOString(),
          endTime: new Date().toISOString(),
          meetLink: `${window.location.origin}/room/${summary.roomId}`,
          notes: draft,
        }),
      });
    }
  } catch {
    /* draft is best-effort; never block leaving a call */
  }
}
