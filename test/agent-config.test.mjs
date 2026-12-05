import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentConfig, checkStoredAgent } from '../lib/agent-config.mjs';

const base = { voiceId: 'voice1', llm: 'some-llm', ttsModel: 'some-tts', callCapSeconds: 600, discloseAi: true, voicemailMessage: '' };
const him = { name: 'יואב כהן', shortName: 'יואב', gender: 'male', phone: '' };
const her = { name: 'נועה לוי', shortName: 'נועה', gender: 'female', phone: '+972527654321' };
const agentOf = (c) => c.conversation_config.agent;

test('first message: owner name, gendered form, AI disclosure', () => {
  assert.match(agentOf(buildAgentConfig({ ...base, owner: him })).first_message, /של יואב כהן.*בינה מלאכותית.*בשמו/);
  assert.match(agentOf(buildAgentConfig({ ...base, owner: her })).first_message, /בשמה/);
  assert.doesNotMatch(agentOf(buildAgentConfig({ ...base, discloseAi: false, owner: him })).first_message, /בינה מלאכותית/);
});

test('prompt: per-call variables, owner name and grammatical gender', () => {
  const p = agentOf(buildAgentConfig({ ...base, owner: her })).prompt.prompt;
  assert.match(p, /\{\{objective\}\}/);
  assert.match(p, /\{\{context\}\}/);
  assert.match(p, /assistant of נועה לוי, calling on her behalf/);
  assert.match(p, /feminine Hebrew forms/);
  assert.match(agentOf(buildAgentConfig({ ...base, owner: him })).prompt.prompt, /his behalf.*masculine Hebrew forms/s);
  assert.deepEqual(agentOf(buildAgentConfig({ ...base, owner: him })).dynamic_variables.dynamic_variable_placeholders, { objective: '', context: '' });
});

test('transfer tool only with OWNER_PHONE, as a cold SIP conference transfer', () => {
  const without = buildAgentConfig({ ...base, owner: him });
  assert.equal(agentOf(without).prompt.built_in_tools.transfer_to_number, null, 'sent as null so an update removes it');
  assert.doesNotMatch(agentOf(without).prompt.prompt, /transfer_to_number/);

  const withPhone = buildAgentConfig({ ...base, owner: her });
  const t = agentOf(withPhone).prompt.built_in_tools.transfer_to_number;
  assert.equal(t.params.system_tool_type, 'transfer_to_number');
  assert.deepEqual(t.params.transfers, []);
  const [rule] = t.params.transfer_rules;
  assert.equal(rule.provider_configs[0].type, 'sip_trunk');
  assert.deepEqual(rule.provider_configs[0].config, { type: 'sip_cold_conference_transfer', transfer_destination: { type: 'phone', destination: '+972527654321' } });
  assert.match(agentOf(withPhone).prompt.prompt, /transfer_to_number/);
});

test('voicemail: hang up by default, optional message', () => {
  const vm = (c) => agentOf(c).prompt.built_in_tools.voicemail_detection.params;
  assert.equal(vm(buildAgentConfig({ ...base, owner: him })).voicemail_message, null);
  assert.equal(vm(buildAgentConfig({ ...base, voicemailMessage: 'הודעה', owner: him })).voicemail_message, 'הודעה');
});

test('every tool is a system tool named after its key', () => {
  const tools = agentOf(buildAgentConfig({ ...base, owner: her })).prompt.built_in_tools;
  assert.deepEqual(Object.keys(tools).sort(), ['end_call', 'play_keypad_touch_tone', 'transfer_to_number', 'voicemail_detection']);
  for (const [k, t] of Object.entries(tools)) {
    if (!t) continue;
    assert.equal(t.type, 'system');
    assert.equal(t.name, k);
    assert.equal(t.params.system_tool_type, k);
    assert.ok(t.description);
  }
});

test('checkStoredAgent flags dropped tools and changed fields', () => {
  const sent = buildAgentConfig({ ...base, owner: her });
  assert.deepEqual(checkStoredAgent(sent, structuredClone(sent)), []);
  const stored = structuredClone(sent);
  delete agentOf(stored).prompt.built_in_tools.play_keypad_touch_tone;
  agentOf(stored).prompt.built_in_tools.transfer_to_number.params.transfer_rules = [];
  stored.conversation_config.tts.voice_id = 'other';
  const problems = checkStoredAgent(sent, stored);
  assert.ok(problems.some((p) => p.includes('play_keypad_touch_tone')));
  assert.ok(problems.some((p) => p.includes('transfer rules')));
  assert.ok(problems.some((p) => p.startsWith('voice is other')));

  // OWNER_PHONE removed, but the stored agent still has the old transfer tool
  const noTransfer = buildAgentConfig({ ...base, owner: him });
  const stale = structuredClone(noTransfer);
  agentOf(stale).prompt.built_in_tools.transfer_to_number = agentOf(sent).prompt.built_in_tools.transfer_to_number;
  assert.ok(checkStoredAgent(noTransfer, stale).some((p) => p.includes('transfer_to_number should be off')));
});
