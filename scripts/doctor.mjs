#!/usr/bin/env node
// Checks the setup without placing a call. Makes only read-only ElevenLabs API requests.
//   npm run doctor
import { execFileSync } from 'node:child_process';
import { loadEnv, readSettings, setupProblems, callProblems } from '../lib/config.mjs';
import { buildAgentConfig, checkStoredAgent } from '../lib/agent-config.mjs';
import { elevenlabs } from '../lib/elevenlabs.mjs';

loadEnv();
let failed = 0;
const warnings = [];
async function check(name, fn) {
  try {
    const detail = await Promise.race([fn(), new Promise((_, rej) => setTimeout(() => rej(new Error('timed out after 30s')), 30_000))]);
    console.log(`ok    ${name}${detail ? ` (${detail})` : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
  for (const w of warnings.splice(0)) console.log(`warn    ${w}`);
}

/** True if `id` appears anywhere in an API listing (their exact shapes aren't documented). */
const mentions = (json, id) => JSON.stringify(json).includes(JSON.stringify(id));

let s;
await check('configuration', async () => {
  s = readSettings();
  const problems = [...setupProblems(s), ...callProblems(s).filter((p) => !p.includes('ELEVENLABS_API_KEY'))];
  if (problems.length) throw new Error(`\n        ${problems.join('\n        ')}`);
  return `owner ${s.owner.phone ? 'can' : 'cannot'} be brought into calls, voicemail ${s.voicemailMessage ? 'leaves a message' : 'hangs up'}`;
});
if (!s?.apiKey) {
  console.log('\nSet ELEVENLABS_API_KEY to run the remaining checks.');
  process.exit(1);
}
const api = elevenlabs({ apiKey: s.apiKey, apiBase: s.apiBase });

await check('API key', async () => { await api.listPhoneNumbers(); });

await check(`voice ${s.voiceId || '(not set)'}`, async () => {
  if (!s.voiceId) throw new Error('ELEVENLABS_VOICE_ID is not set');
  const v = await api.getVoice(s.voiceId);
  return v.name;
});

await check(`TTS model ${s.ttsModel}`, async () => {
  const models = await api.listModels();
  const model = (Array.isArray(models) ? models : []).find((m) => m.model_id === s.ttsModel);
  if (!model) throw new Error('not in your account\'s model list; set ELEVENLABS_TTS_MODEL');
  if (model.languages && !model.languages.some((l) => l.language_id === 'he')) warnings.push(`${s.ttsModel} does not list Hebrew among its languages`);
});

await check(`LLM ${s.llm}`, async () => {
  if (!mentions(await api.listLlms(), s.llm)) throw new Error('not in the Agents Platform LLM list; set ELEVENLABS_LLM');
});

await check('phone number', async () => {
  if (!s.phoneNumberId) throw new Error('ELEVENLABS_PHONE_NUMBER_ID is not set (`node call.mjs numbers` lists them)');
  const res = await api.listPhoneNumbers();
  const n = (Array.isArray(res) ? res : res.phone_numbers ?? []).find((x) => x.phone_number_id === s.phoneNumberId);
  if (!n) throw new Error(`${s.phoneNumberId} not found in your account`);
  if (n.provider && n.provider !== 'sip_trunk') warnings.push(`provider is ${n.provider}; call.mjs places calls through the SIP trunk endpoint (see lib/elevenlabs.mjs)`);
  return `${n.phone_number}${n.label ? `, ${n.label}` : ''}`;
});

await check('agent', async () => {
  if (!s.agentId) throw new Error('ELEVENLABS_AGENT_ID is not set (run `node call.mjs setup`)');
  const stored = await api.getAgent(s.agentId);
  for (const m of checkStoredAgent(buildAgentConfig(s), stored)) warnings.push(`${m}; run \`node call.mjs setup --update\` to apply your .env`);
  return stored.name;
});

await check('ffmpeg (optional)', async () => {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); }
  catch { warnings.push('not found: recordings that ElevenLabs returns in a format other than MP3 are saved as-is'); }
});

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll good. Place a test call to your own phone: node call.mjs place +972... "בדיקת מערכת" "" --wait');
process.exit(failed ? 1 : 0);
