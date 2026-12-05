#!/usr/bin/env node
// CLI: create the ElevenLabs agent, place calls, read results. Run with no arguments for usage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadEnv, readSettings, setupProblems, callProblems } from './lib/config.mjs';
import { buildAgentConfig, checkStoredAgent } from './lib/agent-config.mjs';
import { elevenlabs, ApiError } from './lib/elevenlabs.mjs';
import { FINAL_STATUSES, summarize, transcriptLines, audioExtension } from './lib/conversation.mjs';
import { parseArgs, intOption, isE164, inCallingWindow, localDate, localTime } from './lib/util.mjs';

const USAGE = `usage:
  node call.mjs setup [--dry-run] [--update]
      create the ElevenLabs agent from your .env (--dry-run prints it; --update overwrites ELEVENLABS_AGENT_ID)
  node call.mjs place <+E.164 number> "<objective>" ["<context>"] [options]
      --wait          block until the call ends, then save and print the recording and transcript
      --ring=60       seconds to let the phone ring (10-120)
      --force         call outside the calling window (Sun-Thu 09-20, Fri 09-15, Israel time)
  node call.mjs status <conversation_id>      print a call's status and transcript
  node call.mjs wait <conversation_id>        wait for a call to end, then save and print it
  node call.mjs recording <conversation_id>   save a call's audio and transcript to RECORDINGS_DIR
  node call.mjs list                          recent calls made by the agent
  node call.mjs numbers                       phone numbers in your ElevenLabs account (read-only)`;

const POLL_MS = 3000;
const WAIT_LIMIT_MS = 30 * 60_000;
const run = promisify(execFile);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(msg, code = 1) {
  console.error(msg);
  process.exit(code);
}

const cmd = process.argv[2];
const { flags, args } = parseArgs(process.argv.slice(3));
loadEnv();
let settings;
try { settings = readSettings(); } catch (e) { fail(e.message); }

function api() {
  if (!settings.apiKey) fail('missing ELEVENLABS_API_KEY');
  return elevenlabs({ apiKey: settings.apiKey, apiBase: settings.apiBase });
}

async function setup() {
  const dryRun = Boolean(flags['dry-run']);
  const problems = setupProblems(settings, { needApiKey: !dryRun });
  if (problems.length) fail(problems.join('\n'));
  const config = buildAgentConfig(settings);
  if (dryRun) { console.log(JSON.stringify(config, null, 2)); return; }

  const client = api();
  let agentId = settings.agentId;
  if (agentId && !flags.update) {
    fail(`ELEVENLABS_AGENT_ID is already set (${agentId}).\nPass --update to replace that agent's configuration with this one, or remove it from .env to create a new agent.`, 2);
  }
  if (agentId) {
    await client.updateAgent(agentId, config);
    console.error(`updated agent ${agentId}`);
  } else {
    ({ agent_id: agentId } = await client.createAgent(config));
    console.error(`created agent ${agentId}`);
  }
  const mismatches = checkStoredAgent(config, await client.getAgent(agentId));
  for (const m of mismatches) console.error(`warning: ${m}`);
  if (!settings.agentId) {
    console.error(`\nadd this line to .env:\nELEVENLABS_AGENT_ID=${agentId}`);
    // The agent exists now: don't fail, or a rerun would create a second one.
    if (mismatches.length) console.error('The agent was created. Do not run setup again; add the id above, then fix and run `node call.mjs setup --update`.');
  }
  console.log(agentId);
  if (mismatches.length && settings.agentId) process.exit(1);
}

async function place() {
  if (!settings.apiKey) fail('missing ELEVENLABS_API_KEY');
  const problems = callProblems(settings);
  if (problems.length) fail(problems.join('\n'), 4);
  const [to, objective, context = ''] = args;
  if (!isE164(to) || !objective) fail(USAGE, 2);
  let ringSeconds;
  try { ringSeconds = intOption('--ring', flags.ring, 60, { min: 10, max: 120 }); } catch (e) { fail(e.message, 2); }
  if (!inCallingWindow() && !flags.force) {
    fail('outside the calling window (Sun–Thu 09:00–20:00, Fri until 15:00, never on Shabbat; Israel time). Use --force only if the person you are calling for has said it is ok.', 3);
  }
  const res = await api().outboundCall({ agentId: settings.agentId, phoneNumberId: settings.phoneNumberId, to, objective, context, ringSeconds });
  if (!res.success || !res.conversation_id) fail(`call not placed: ${res.message ?? JSON.stringify(res)}`);
  console.log(res.conversation_id);
  if (flags.wait) await waitFor(res.conversation_id);
}

async function waitFor(id) {
  if (!id) fail(USAGE, 2);
  const client = api();
  const since = Date.now();
  let last = '';
  for (;;) {
    let conv = null;
    try {
      conv = await client.getConversation(id);
    } catch (e) {
      // A just-placed call can take a moment to appear.
      if (!(e instanceof ApiError && e.status === 404 && Date.now() - since < 60_000)) throw e;
    }
    if (conv && conv.status !== last) { console.error(`[${localTime()}] ${conv.status}`); last = conv.status; }
    if (conv && FINAL_STATUSES.has(conv.status)) return report(conv, await save(client, conv));
    if (Date.now() - since > WAIT_LIMIT_MS) fail(`gave up waiting after 30 minutes; check later with: node call.mjs status ${id}`);
    await sleep(POLL_MS);
  }
}

function report(conv, extra = {}) {
  console.log(JSON.stringify(summarize(conv, extra), null, 2));
  for (const line of transcriptLines(conv)) console.log(line);
}

/** Save <date>_<id>.txt (always) and <date>_<id>.mp3 (when the call has audio) to RECORDINGS_DIR. */
async function save(client, conv) {
  const dir = settings.recordingsDir;
  fs.mkdirSync(dir, { recursive: true });
  const s = summarize(conv);
  const base = path.join(dir, `${localDate(s.startedAt ? Date.parse(s.startedAt) : Date.now())}_${conv.conversation_id}`);
  const vars = conv.conversation_initiation_client_data?.dynamic_variables ?? {};
  const header = [
    `Conversation ${conv.conversation_id}`,
    `To: ${s.to ?? ''}`,
    `Started: ${s.startedAt ? localTime(Date.parse(s.startedAt)) : ''}`,
    `Result: ${s.dialResult ?? ''}  Duration: ${s.durationSeconds}s  End: ${s.terminationReason ?? ''}`,
    `Objective: ${vars.objective ?? ''}`,
    `Context: ${vars.context ?? ''}`,
    '',
  ];
  const transcriptFile = `${base}.txt`;
  fs.writeFileSync(transcriptFile, [...header, ...transcriptLines(conv)].join('\n') + '\n');

  if (conv.has_audio === false) return { transcriptFile, recording: null };
  try {
    const res = await client.getConversationAudio(conv.conversation_id);
    const buf = Buffer.from(await res.arrayBuffer());
    const ext = audioExtension(res.headers.get('content-type'), buf);
    if (ext === 'mp3') {
      fs.writeFileSync(`${base}.mp3`, buf);
      return { transcriptFile, recording: `${base}.mp3` };
    }
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'call-audio-')), `audio.${ext}`);
    fs.writeFileSync(tmp, buf);
    try {
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmp, '-vn', '-codec:a', 'libmp3lame', '-q:a', '2', `${base}.mp3`], { timeout: 120_000 });
      return { transcriptFile, recording: `${base}.mp3` };
    } catch {
      fs.copyFileSync(tmp, `${base}.${ext}`); // no ffmpeg: keep the original format
      return { transcriptFile, recording: `${base}.${ext}` };
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  } catch (e) {
    return { transcriptFile, recording: null, recordingError: e.message };
  }
}

async function status(id) {
  if (!id) fail(USAGE, 2);
  report(await api().getConversation(id));
}

async function recording(id) {
  if (!id) fail(USAGE, 2);
  const client = api();
  const saved = await save(client, await client.getConversation(id));
  if (saved.recordingError) console.error(`audio not saved: ${saved.recordingError}`);
  console.log(saved.recording ?? saved.transcriptFile);
}

async function list() {
  if (!settings.agentId) fail('missing ELEVENLABS_AGENT_ID', 4);
  const { conversations = [] } = await api().listConversations({ agentId: settings.agentId });
  for (const c of conversations) {
    console.log([c.conversation_id, c.status, c.start_time_unix_secs ? localTime(c.start_time_unix_secs * 1000) : '', `${c.call_duration_secs ?? 0}s`, c.termination_reason ?? ''].join('\t'));
  }
}

async function numbers() {
  const res = await api().listPhoneNumbers();
  for (const n of Array.isArray(res) ? res : res.phone_numbers ?? []) {
    console.log(JSON.stringify({ id: n.phone_number_id, number: n.phone_number, label: n.label, provider: n.provider, agent: n.assigned_agent?.agent_name ?? null }));
  }
}

const commands = { setup, place, status: () => status(args[0]), wait: () => waitFor(args[0]), recording: () => recording(args[0]), list, numbers };
if (!commands[cmd]) fail(USAGE, 2);
try {
  await commands[cmd]();
} catch (e) {
  if (e instanceof ApiError) fail(e.message);
  if (e?.message === 'fetch failed') fail(`could not reach ${settings.apiBase}: ${e.cause?.code ?? e.cause?.message ?? 'network error'}`);
  fail(e?.stack ?? String(e));
}
