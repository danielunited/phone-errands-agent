import { test } from 'node:test';
import assert from 'node:assert/strict';
import { elevenlabs, ApiError } from '../lib/elevenlabs.mjs';
import { summarize, transcriptLines, audioExtension } from '../lib/conversation.mjs';

function fakeFetch(response) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, ...init, body: init.body && JSON.parse(init.body) });
    return new Response(JSON.stringify(response.body ?? {}), { status: response.status ?? 200 });
  };
  return { impl, calls };
}

test('outboundCall sends the SIP trunk request with per-call variables', async () => {
  const f = fakeFetch({ body: { success: true, conversation_id: 'conv_1' } });
  const api = elevenlabs({ apiKey: 'KEY', fetchImpl: f.impl });
  const res = await api.outboundCall({ agentId: 'agent_1', phoneNumberId: 'phnum_1', to: '+972501234567', objective: 'O', context: 'C', ringSeconds: 45 });
  assert.equal(res.conversation_id, 'conv_1');
  const [c] = f.calls;
  assert.equal(c.url, 'https://api.elevenlabs.io/v1/convai/sip-trunk/outbound-call');
  assert.equal(c.method, 'POST');
  assert.equal(c.headers['xi-api-key'], 'KEY');
  assert.deepEqual(c.body, {
    agent_id: 'agent_1',
    agent_phone_number_id: 'phnum_1',
    to_number: '+972501234567',
    conversation_initiation_client_data: { dynamic_variables: { objective: 'O', context: 'C' } },
    telephony_call_config: { ringing_timeout_secs: 45 },
  });
});

test('API errors carry the status and the detail message', async () => {
  const f = fakeFetch({ status: 422, body: { detail: 'to_number is invalid' } });
  const api = elevenlabs({ apiKey: 'KEY', fetchImpl: f.impl });
  await assert.rejects(api.getConversation('x'), (e) => e instanceof ApiError && e.status === 422 && /to_number is invalid/.test(e.message));
});

test('listConversations filters by agent', async () => {
  const f = fakeFetch({ body: { conversations: [] } });
  await elevenlabs({ apiKey: 'K', apiBase: 'https://api.eu.residency.elevenlabs.io', fetchImpl: f.impl }).listConversations({ agentId: 'agent_1' });
  assert.equal(f.calls[0].url, 'https://api.eu.residency.elevenlabs.io/v1/convai/conversations?agent_id=agent_1&page_size=30');
});

const conv = {
  conversation_id: 'conv_1',
  status: 'done',
  metadata: { start_time_unix_secs: 1765000000, call_duration_secs: 75, termination_reason: 'end_call tool', phone_call: { type: 'sip_trunking', call_result: 'answered', external_number: '+972501234567' } },
  analysis: { transcript_summary: 'Summary.' },
  transcript: [
    { role: 'agent', message: 'שלום', time_in_call_secs: 0 },
    { role: 'user', message: 'כן?', time_in_call_secs: 3 },
    { role: 'agent', message: null, time_in_call_secs: 70, tool_calls: [{ tool_name: 'end_call' }] },
  ],
};

test('summarize and transcriptLines', () => {
  const s = summarize(conv, { recording: 'x.mp3' });
  assert.equal(s.dialResult, 'answered');
  assert.equal(s.durationSeconds, 75);
  assert.equal(s.to, '+972501234567');
  assert.equal(s.recording, 'x.mp3');
  assert.deepEqual(transcriptLines(conv), ['[00:00] עוזרת: שלום', '[00:03] צד שני: כן?', '[01:10] *** end_call']);
  assert.equal(summarize({ conversation_id: 'c', status: 'failed' }).dialResult, null);
});

test('audioExtension', () => {
  const id3 = Buffer.from('ID3....');
  const frame = Buffer.from([0xff, 0xfb, 0x90, 0x00]);
  assert.equal(audioExtension('audio/mpeg', Buffer.alloc(4)), 'mp3');
  assert.equal(audioExtension('', id3), 'mp3');
  assert.equal(audioExtension('application/octet-stream', frame), 'mp3');
  assert.equal(audioExtension('audio/wav', frame), 'wav');
  assert.equal(audioExtension('audio/ogg', Buffer.alloc(4)), 'ogg');
  assert.equal(audioExtension('', Buffer.alloc(4)), 'bin');
});

test('API errors use the nested detail.message when there is one', async () => {
  const f = fakeFetch({ status: 401, body: { detail: { type: 'authentication_error', message: 'Invalid API key' } } });
  await assert.rejects(elevenlabs({ apiKey: 'x', fetchImpl: f.impl }).listPhoneNumbers(), /HTTP 401: Invalid API key$/);
});
