import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSettings, setupProblems, callProblems } from '../lib/config.mjs';

const OWNER = { OWNER_NAME: 'נועה לוי', OWNER_GENDER: 'female', OWNER_PHONE: '052-765-4321' };
const READY = { ...OWNER, ELEVENLABS_API_KEY: 'k', ELEVENLABS_VOICE_ID: 'v', ELEVENLABS_AGENT_ID: 'agent_1', ELEVENLABS_PHONE_NUMBER_ID: 'phnum_1' };

test('readSettings: defaults', () => {
  const s = readSettings({});
  assert.equal(s.apiBase, 'https://api.elevenlabs.io');
  assert.equal(s.callCapSeconds, 600);
  assert.equal(s.discloseAi, true);
  assert.equal(s.voicemailMessage, '');
  assert.equal(s.owner.phone, '');
  assert.ok(s.llm);
  assert.ok(s.ttsModel);
});

test('readSettings: owner fields and overrides', () => {
  const s = readSettings({ ...OWNER, ELEVENLABS_API_BASE: 'https://api.eu.residency.elevenlabs.io/', DISCLOSE_AI: '0', CALL_CAP_SECONDS: '300' });
  assert.equal(s.owner.shortName, 'נועה');
  assert.equal(s.owner.phone, '+972527654321');
  assert.equal(s.apiBase, 'https://api.eu.residency.elevenlabs.io');
  assert.equal(s.discloseAi, false);
  assert.equal(s.callCapSeconds, 300);
  assert.equal(readSettings({ ...OWNER, OWNER_GENDER: 'M' }).owner.gender, 'male');
  assert.throws(() => readSettings({ CALL_CAP_SECONDS: '10' }), /CALL_CAP_SECONDS/);
});

test('setupProblems', () => {
  assert.deepEqual(setupProblems(readSettings(READY)), []);
  const p = setupProblems(readSettings({}));
  assert.ok(p.includes('missing ELEVENLABS_API_KEY'));
  assert.ok(p.some((x) => x.startsWith('missing ELEVENLABS_VOICE_ID')));
  assert.ok(p.some((x) => x.startsWith('missing OWNER_NAME')));
  assert.ok(p.some((x) => x.startsWith('OWNER_GENDER')));
  assert.ok(!setupProblems(readSettings({}), { needApiKey: false }).includes('missing ELEVENLABS_API_KEY'));
  assert.ok(setupProblems(readSettings({ ...READY, OWNER_PHONE: '123' })).some((x) => x.startsWith('OWNER_PHONE')));
});

test('callProblems', () => {
  assert.deepEqual(callProblems(readSettings(READY)), []);
  const p = callProblems(readSettings({ ELEVENLABS_API_KEY: 'k' }));
  assert.ok(p.some((x) => x.startsWith('missing ELEVENLABS_AGENT_ID')));
  assert.ok(p.some((x) => x.startsWith('missing ELEVENLABS_PHONE_NUMBER_ID')));
});
