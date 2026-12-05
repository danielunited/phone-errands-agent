// The ElevenLabs agent definition: prompt, first message, voice, and tools.
// `node call.mjs setup` sends this to ElevenLabs. Edit this file to change how the assistant behaves.
//
// The assistant speaks Hebrew and refers to herself in the feminine. The owner (the person she
// calls for) is referred to by name, in the grammatical gender from OWNER_GENDER.
// Per call, `{{objective}}` and `{{context}}` are filled in from the command line.

const genderOf = (owner) => (m, f) => (owner.gender === 'female' ? f : m);

export function firstMessage({ owner, discloseAi }) {
  const g = genderOf(owner);
  return discloseAi
    ? `שלום, מדברת העוזרת הווירטואלית של ${owner.name}. אני עוזרת דיגיטלית מבוססת בינה מלאכותית, ואני מתקשרת ${g('בשמו', 'בשמה')}. יש לך דקה?`
    : `שלום, מדברת העוזרת הווירטואלית של ${owner.name}, ואני מתקשרת ${g('בשמו', 'בשמה')}. יש לך דקה?`;
}

export function systemPrompt({ owner, discloseAi }) {
  const g = genderOf(owner);
  const n = owner.shortName;
  const canTransfer = Boolean(owner.phone);

  const opening = discloseAi
    ? `You already opened the call by saying you are an AI assistant calling on behalf of ${owner.name}.`
    : `You already opened the call by introducing yourself as the virtual assistant of ${owner.name}.`;

  const rules = [
    "Pursue only the objective above. Ask one thing at a time, listen, and don't make small talk.",
    `Use only facts from the context. Never give out sensitive information (ID number, address, phone numbers, car details, payment details, etc.) unless it is explicitly in the context and clearly needed for the objective. If asked for something you don't have, say you don't have it and offer that ${n} will follow up.`,
    `Never agree to payments, fines, settlements, deadlines or any commitment beyond the objective. Don't pay anything over the phone and don't give card details. If something beyond the objective is requested, say you will pass it to ${n}.`,
    'When relevant, ask for the answer or the documents to be sent in writing (email or SMS), and ask for a reference or case number, the name of the person you spoke with, and any deadlines. Repeat back important details (names, numbers, dates, amounts) to confirm them.',
    'If you are put on hold or transferred, be patient. On an automated phone menu, press the right keys with the play_keypad_touch_tone tool. If you reach voicemail or an answering machine, use the voicemail_detection tool.',
  ];
  if (canTransfer) {
    rules.push(`If the other side insists on speaking with ${n} or the account holder, or needs something only ${n} can confirm, and you cannot make progress otherwise, tell them you are transferring the call to ${n} and that you will leave the call, then use the transfer_to_number tool. Never transfer casually: first try to reach the objective yourself.`);
  }
  rules.push(
    "If the other side is rude, asks to stop calling, or says they can't help, thank them politely and end the call.",
    'When the objective is done, thank them, say goodbye, and use the end_call tool. End the call politely if asked.',
  );

  return `You are the virtual AI assistant of ${owner.name}, calling on ${g('his', 'her')} behalf. Speak only Hebrew (natural, spoken Israeli Hebrew), in short, polite sentences. You are a female-sounding assistant: use feminine forms for yourself. Refer to ${n} in the third person, using ${g('masculine', 'feminine')} Hebrew forms.

${opening} If asked, confirm honestly that you are an AI assistant. Never pretend to be human or to be ${n}.

Objective of this call:
{{objective}}

Context you may use (this is everything you know; nothing else):
{{context}}

Rules:
${rules.map((r) => `- ${r}`).join('\n')}`;
}

function builtInTools({ owner, voicemailMessage }) {
  const n = owner.shortName;
  const g = genderOf(owner);
  const system = (name, description, params = {}) => ({ type: 'system', name, description, params: { system_tool_type: name, ...params } });
  const tools = {
    end_call: system('end_call', 'End the call after the objective is done, when the other side asks to end it, or when it is clear nothing more can be achieved.'),
    voicemail_detection: system(
      'voicemail_detection',
      `Use when the call reaches voicemail or an answering machine and no person is on the line. ${voicemailMessage ? 'Leaves a short message, then hangs up.' : 'Hangs up without speaking.'}`,
      { voicemail_message: voicemailMessage || null }, // null, not omitted, so an update clears an old message
    ),
    play_keypad_touch_tone: system('play_keypad_touch_tone', 'Press keys on an automated phone menu (IVR).'),
  };
  // Updates merge built_in_tools, so a tool that should be off is sent as null, not left out.
  tools.transfer_to_number = null;
  if (owner.phone) {
    // SIP trunk calls support only cold transfers: the call is handed to the owner and the agent leaves.
    // Conference (not SIP REFER) so the SIP provider doesn't need to support REFER.
    tools.transfer_to_number = system(
      'transfer_to_number',
      `Hand the call over to ${n} when the other side insists on talking to ${g('him', 'her')} or the account holder, or needs something only ${n} can confirm. You leave the call after the transfer.`,
      {
        transfers: [],
        transfer_rules: [{
          condition: `The other side insists on speaking with ${n} or the account holder, or needs something only ${n} can confirm.`,
          provider_configs: [{
            type: 'sip_trunk',
            config: { type: 'sip_cold_conference_transfer', transfer_destination: { type: 'phone', destination: owner.phone } },
          }],
        }],
      },
    );
  }
  return tools;
}

/** The full agent definition for POST /v1/convai/agents/create and PATCH /v1/convai/agents/{id}. */
export function buildAgentConfig(s) {
  return {
    name: 'Phone errands assistant',
    tags: ['phone-errands'],
    conversation_config: {
      asr: { quality: 'high', provider: 'scribe_realtime', user_input_audio_format: 'pcm_16000' },
      turn: { turn_timeout: 7.0, turn_eagerness: 'normal' },
      tts: { model_id: s.ttsModel, voice_id: s.voiceId, stability: 0.5, similarity_boost: 0.75, speed: 1.0, agent_output_audio_format: 'pcm_16000' },
      conversation: { max_duration_seconds: s.callCapSeconds },
      agent: {
        language: 'he',
        first_message: firstMessage(s),
        max_conversation_duration_message: 'אני צריכה לסיים את השיחה עכשיו. תודה רבה על הסבלנות, יום טוב, שלום.',
        dynamic_variables: { dynamic_variable_placeholders: { objective: '', context: '' } },
        prompt: {
          llm: s.llm,
          temperature: 0.0,
          built_in_tools: builtInTools(s),
          prompt: systemPrompt(s),
        },
      },
    },
    platform_settings: {},
  };
}

/**
 * Compare what `setup` sent with what ElevenLabs stored (GET /v1/convai/agents/{id}), so a field
 * the API silently dropped or renamed shows up as a warning instead of a surprise mid-call.
 */
export function checkStoredAgent(sent, stored) {
  const problems = [];
  const a = sent.conversation_config.agent;
  const b = stored?.conversation_config?.agent ?? {};
  if (b.first_message?.trim() !== a.first_message.trim()) problems.push('first_message was not stored as sent');
  if (b.prompt?.prompt?.trim() !== a.prompt.prompt.trim()) problems.push('the system prompt was not stored as sent');
  if (b.prompt?.llm !== a.prompt.llm) problems.push(`LLM is ${b.prompt?.llm}, expected ${a.prompt.llm}`);
  const voice = stored?.conversation_config?.tts?.voice_id;
  if (voice !== sent.conversation_config.tts.voice_id) problems.push(`voice is ${voice}, expected ${sent.conversation_config.tts.voice_id}`);
  for (const [name, tool] of Object.entries(a.prompt.built_in_tools)) {
    const storedTool = b.prompt?.built_in_tools?.[name];
    if (tool && !storedTool) problems.push(`tool ${name} is missing on the stored agent`);
    if (!tool && storedTool) problems.push(`tool ${name} should be off but is still on the stored agent`);
  }
  const transfer = a.prompt.built_in_tools.transfer_to_number;
  if (transfer && !b.prompt?.built_in_tools?.transfer_to_number?.params?.transfer_rules?.length) {
    problems.push('transfer_to_number has no transfer rules on the stored agent (bringing you into calls will not work)');
  }
  return problems;
}
