// Configuration: .env loading, settings, and validation. See .env.example for every variable.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { intOption, isE164, normalizePhone } from './util.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Parse KEY=VALUE lines from .env into process.env; values already in the environment win. */
export function loadEnv() {
  const f = path.join(ROOT, '.env');
  if (!fs.existsSync(f)) return;
  for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i < 1) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

/** Settings derived from the environment. Pure apart from reading `env`. */
export function readSettings(env = process.env) {
  const name = (env.OWNER_NAME ?? '').trim();
  const gender = (env.OWNER_GENDER ?? '').trim().toLowerCase();
  return {
    apiKey: env.ELEVENLABS_API_KEY?.trim() || '',
    apiBase: (env.ELEVENLABS_API_BASE?.trim() || 'https://api.elevenlabs.io').replace(/\/+$/, ''),
    agentId: env.ELEVENLABS_AGENT_ID?.trim() || '',
    phoneNumberId: env.ELEVENLABS_PHONE_NUMBER_ID?.trim() || '',
    voiceId: env.ELEVENLABS_VOICE_ID?.trim() || '',
    llm: env.ELEVENLABS_LLM?.trim() || 'gemini-3.5-flash',
    ttsModel: env.ELEVENLABS_TTS_MODEL?.trim() || 'eleven_v4_turbo',
    callCapSeconds: intOption('CALL_CAP_SECONDS', env.CALL_CAP_SECONDS, 600, { min: 60, max: 3600 }),
    discloseAi: env.DISCLOSE_AI !== '0',
    voicemailMessage: env.VOICEMAIL_MESSAGE?.trim() || '',
    recordingsDir: env.RECORDINGS_DIR?.trim() || path.join(ROOT, 'recordings'),
    owner: {
      name,
      shortName: env.OWNER_SHORT_NAME?.trim() || name.split(/\s+/)[0],
      gender: { m: 'male', f: 'female' }[gender] ?? gender,
      phone: normalizePhone(env.OWNER_PHONE),
    },
  };
}

/** What `setup` needs to build and push the agent. Returns human-readable problems (empty = ok). */
export function setupProblems(s, { needApiKey = true } = {}) {
  const p = [];
  if (needApiKey && !s.apiKey) p.push('missing ELEVENLABS_API_KEY');
  if (!s.voiceId) p.push('missing ELEVENLABS_VOICE_ID (pick a voice that sounds good in Hebrew in the ElevenLabs Voice Library)');
  if (!s.owner.name) p.push('missing OWNER_NAME (your name in Hebrew, as the assistant should say it)');
  if (!['male', 'female'].includes(s.owner.gender)) p.push('OWNER_GENDER must be "male" or "female" (Hebrew grammar for how the assistant refers to you)');
  if (s.owner.phone && !isE164(s.owner.phone)) p.push(`OWNER_PHONE is not a valid phone number: ${s.owner.phone}`);
  return p;
}

/** What placing a call needs. */
export function callProblems(s) {
  const p = [];
  if (!s.apiKey) p.push('missing ELEVENLABS_API_KEY');
  if (!s.agentId) p.push('missing ELEVENLABS_AGENT_ID (run `node call.mjs setup` to create the agent)');
  if (!s.phoneNumberId) p.push('missing ELEVENLABS_PHONE_NUMBER_ID (`node call.mjs numbers` lists your numbers)');
  return p;
}
