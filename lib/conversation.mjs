// Turning an ElevenLabs conversation (GET /v1/convai/conversations/{id}) into status and transcript.
import { fmtClock } from './util.mjs';

/** Conversation states after which nothing changes. ('processing' follows hang-up and can take a while.) */
export const FINAL_STATUSES = new Set(['done', 'failed']);

export const ROLE_LABELS = { agent: 'עוזרת', user: 'צד שני', tool: '***' };

/** The fields worth printing, without the transcript. */
export function summarize(conv, extra = {}) {
  const m = conv.metadata ?? {};
  return {
    conversationId: conv.conversation_id,
    status: conv.status,
    // answered | voicemail | busy | no_answer | failed (SIP trunk calls)
    dialResult: m.phone_call?.call_result ?? null,
    to: m.phone_call?.external_number ?? null,
    startedAt: m.start_time_unix_secs ? new Date(m.start_time_unix_secs * 1000).toISOString() : null,
    durationSeconds: m.call_duration_secs ?? 0,
    terminationReason: m.termination_reason || null,
    error: m.error ?? null,
    summary: conv.analysis?.transcript_summary ?? null,
    ...extra,
  };
}

/** "[mm:ss] label: text" lines; tool calls become "*** tool_name" lines. */
export function transcriptLines(conv) {
  const lines = [];
  for (const t of conv.transcript ?? []) {
    const at = `[${fmtClock((t.time_in_call_secs ?? 0) * 1000)}]`;
    for (const call of t.tool_calls ?? []) lines.push(`${at} ${ROLE_LABELS.tool} ${call.tool_name ?? 'tool'}`);
    if (t.message) lines.push(`${at} ${ROLE_LABELS[t.role] ?? t.role}: ${t.message}`);
  }
  return lines;
}

/** File extension for downloaded call audio, from its content type and first bytes. */
export function audioExtension(contentType, buf) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('wav')) return 'wav';
  if (ct.includes('ogg')) return 'ogg';
  if (ct.includes('mp4') || ct.includes('m4a') || ct.includes('aac')) return 'm4a';
  if (ct.includes('webm')) return 'webm';
  const mp3Bytes = buf.subarray(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0);
  if (ct.includes('mpeg') || ct.includes('mp3') || mp3Bytes) return 'mp3';
  return 'bin';
}
