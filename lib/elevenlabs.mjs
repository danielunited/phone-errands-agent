// A small client for the ElevenLabs Agents Platform API (plain fetch, no SDK).
// Calls go out through a SIP trunk number imported into ElevenLabs. For a Twilio number, switch
// outboundCall() to POST /v1/convai/twilio/outbound-call (same body).

export class ApiError extends Error {
  constructor(method, path, status, body) {
    let detail = body;
    try {
      const j = JSON.parse(body);
      detail = typeof j.detail === 'string' ? j.detail : j.detail?.message ?? JSON.stringify(j.detail ?? j);
    } catch {}
    super(`${method} ${path} failed: HTTP ${status}${detail ? `: ${String(detail).slice(0, 300)}` : ''}`);
    this.status = status;
  }
}

export function elevenlabs({ apiKey, apiBase = 'https://api.elevenlabs.io', fetchImpl = fetch }) {
  async function request(method, path, body) {
    const res = await fetchImpl(apiBase + path, {
      method,
      headers: { 'xi-api-key': apiKey, ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new ApiError(method, path, res.status, await res.text());
    return res;
  }
  const json = async (method, path, body) => (await request(method, path, body)).json();
  const q = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();

  return {
    createAgent: (config) => json('POST', '/v1/convai/agents/create', config),
    updateAgent: (agentId, config) => json('PATCH', `/v1/convai/agents/${encodeURIComponent(agentId)}`, config),
    getAgent: (agentId) => json('GET', `/v1/convai/agents/${encodeURIComponent(agentId)}`),
    listPhoneNumbers: () => json('GET', '/v1/convai/phone-numbers'),
    getVoice: (voiceId) => json('GET', `/v1/voices/${encodeURIComponent(voiceId)}`),
    listModels: () => json('GET', '/v1/models'),
    listLlms: () => json('GET', '/v1/convai/llm/list'),

    /** Place a call. Resolves to { success, message, conversation_id, sip_call_id }. */
    outboundCall: ({ agentId, phoneNumberId, to, objective, context, ringSeconds }) =>
      json('POST', '/v1/convai/sip-trunk/outbound-call', {
        agent_id: agentId,
        agent_phone_number_id: phoneNumberId,
        to_number: to,
        conversation_initiation_client_data: { dynamic_variables: { objective, context } },
        telephony_call_config: { ringing_timeout_secs: ringSeconds },
      }),

    getConversation: (id) => json('GET', `/v1/convai/conversations/${encodeURIComponent(id)}`),
    listConversations: ({ agentId, pageSize = 30 } = {}) => json('GET', `/v1/convai/conversations?${q({ agent_id: agentId, page_size: pageSize })}`),
    /** Raw response: the audio's content type isn't documented, so callers inspect it. */
    getConversationAudio: (id) => request('GET', `/v1/convai/conversations/${encodeURIComponent(id)}/audio`),
  };
}
