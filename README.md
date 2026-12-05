# phone-errands-agent

An AI assistant that makes phone calls for you, in Hebrew. You tell it who to call, what you need, and what it may say. It calls, has the conversation (including phone menus and hold), and gives you a transcript and a recording. If the other side insists on talking to you, it can hand the call over to your phone.

```sh
node call.mjs place +972XXXXXXXXX \
  "לברר מתי מגיע הטכנאי ולתאם חלון זמן" \
  "מספר הזמנה 12345. מתאים לי ראשון או שני אחרי 14:00." --wait
```

It runs on the [ElevenLabs Agents Platform](https://elevenlabs.io/docs/eleven-agents/overview), and places calls through a SIP trunk number you import into ElevenLabs. The repo is a small CLI with no dependencies: it defines the agent in code, places calls, and fetches results.

## Demo

[![The assistant on a call about two parking tickets, with English subtitles](docs/demo.png)](docs/demo.mp4)

[Watch the call](docs/demo.mp4): the assistant phones about two parking tickets (1:53, Hebrew audio, English subtitles). The owner's last name and the ticket numbers are bleeped. The call was recorded with an earlier opening line; by default the assistant now also says it is an AI.

## What it does

- **Calls on your behalf.** It opens by saying it is your AI assistant, then pursues one objective, one question at a time. If asked, it confirms it is an AI.
- **Says only what you allow.** It uses only the facts you put in the call's context. It never gives out ID numbers, addresses or payment details unless they are there. It never agrees to payments, fines or deadlines.
- **Gets things in writing.** It asks for a reference number, the name of the person it spoke with and any deadlines, and repeats important details back to confirm them.
- **Handles phone systems.** It presses keys in phone menus and waits on hold. On voicemail it hangs up, or leaves a short message you configure.
- **Hands the call to you** (optional). If the other side insists on the account holder, or needs something only you can confirm, it tells them it is transferring the call, dials your phone and leaves the call. This is a cold transfer: you pick up already talking to them. The assistant is gone by then, so the transcript and recording most likely stop at the handoff.
- **Saves the result.** `--wait` prints the outcome and transcript, and saves an MP3 and a text transcript locally.
- **Calls at decent hours.** It refuses to call outside Israeli business hours (Sun–Thu 09:00–20:00, Fri until 15:00, never on Shabbat) unless you pass `--force`.

## Requirements

- Node.js 22 or newer. No `npm install` needed.
- An [ElevenLabs](https://elevenlabs.io) account with Agents Platform access and an API key.
- A phone number from a SIP provider, imported into ElevenLabs as a **SIP trunk** number (ElevenLabs dashboard → Phone Numbers). Developed with [Zadarma](https://zadarma.com) in Israel.
- Optional: `ffmpeg`, used only if ElevenLabs returns call audio in a format other than MP3.

## Setup

```sh
cp .env.example .env        # fill it in; every variable is explained there
node call.mjs numbers       # find ELEVENLABS_PHONE_NUMBER_ID
node call.mjs setup --dry-run   # review the agent definition; sends nothing
node call.mjs setup         # creates the agent; put the printed id in .env as ELEVENLABS_AGENT_ID
npm run doctor              # checks key, voice, models, number and agent; places no call
```

Then call your own phone:

```sh
node call.mjs place +972XXXXXXXXX "בדיקת מערכת: לשאול מה שלומי ולהיפרד" "" --wait
```

`setup` only creates agents. After changing `.env` (owner, voice, models, voicemail message), run `node call.mjs setup --update` to overwrite the agent in `ELEVENLABS_AGENT_ID`. Either way, it reads the agent back and warns about any setting ElevenLabs did not store.

## Usage

```
node call.mjs setup [--dry-run] [--update]
node call.mjs place <+E.164 number> "<objective>" ["<context>"] [--wait] [--ring=60] [--force]
node call.mjs status <conversation_id>      print a call's status and transcript
node call.mjs wait <conversation_id>        wait for a call to end, then save and print it
node call.mjs recording <conversation_id>   save a call's audio and transcript to RECORDINGS_DIR
node call.mjs list                          recent calls made by the agent
node call.mjs numbers                       phone numbers in your ElevenLabs account (read-only)
```

- **objective:** what the call should achieve, in Hebrew. Example: "לבטל את המנוי ולקבל מספר אסמכתא".
- **context:** everything the assistant may use and say: names, order numbers, preferences. It will not give out anything that isn't here. Write explicit limits here too, for example "אסור להזכיר את הכתובת".

### Driving it from another agent or script

- `place` prints only the conversation id to stdout. Progress goes to stderr.
- `place --wait`, `wait` and `status` print a JSON summary, then the transcript. The summary holds:
  - `status`
  - `dialResult`: `answered`, `voicemail`, `busy`, `no_answer` or `failed`
  - `durationSeconds`, `terminationReason` and ElevenLabs' `summary`
  - `recording` and `transcriptFile`
- Exit codes: `1` configuration or API error, `2` bad arguments, `3` outside the calling window, `4` agent or phone number not set.

Have a human approve each call to a real third party before it is placed. Don't let an agent pass `--force` on its own.

## How it works

- **`lib/agent-config.mjs`** defines the agent: the system prompt, first message, voice, speech recognition, turn-taking, and the built-in tools:
  - `end_call`
  - `voicemail_detection`
  - `play_keypad_touch_tone`
  - `transfer_to_number`, when `OWNER_PHONE` is set

  This is the file to edit to change how the assistant behaves.
- **`call.mjs setup`** sends that definition to ElevenLabs. Each `place` starts a call with `{{objective}}` and `{{context}}` as per-call variables, through the SIP trunk outbound-call API.
- **`lib/elevenlabs.mjs`** is a thin `fetch` wrapper around the handful of API endpoints used.
- **ElevenLabs runs the conversation.** Your machine only starts calls and fetches results, so there is no server to keep running.

## Privacy and data flow

- **ElevenLabs:** the call audio, the transcript, and the objective and context you pass. ElevenLabs keeps conversations according to your agent's privacy and retention settings; review them in the dashboard.
- **Your machine:** `recordings/` (MP3s and transcripts). It is gitignored. Treat it as sensitive and delete what you don't need.

## Responsible use

This is a tool for your own one-off errands: calling a business, a clinic or a municipality on your behalf.

- **You are responsible for following the law where you and the callee are.** Automated and AI-voice calls are regulated in many places. In the US, for example, the FCC treats AI voices as "artificial voices" under the TCPA. Marketing, sales and bulk calling are restricted almost everywhere. Don't use this for them.
- **Recording consent differs by jurisdiction.** Some places let one party record a call; others (California, for example) require everyone's consent.
- **Disclosure.** By default the assistant says in its first sentence that it is an AI assistant (`DISCLOSE_AI=1`). It always answers honestly when asked.
- **Approve calls yourself,** especially when another agent drives the CLI.

## Adapting it

Out of the box it speaks Hebrew and follows Israeli phone conventions. It is meant to be forked and edited:

- **Language:** in `lib/agent-config.mjs`, change `language` and the first message, and adjust the prompt. Pick a voice that speaks the language well.
- **Country:** `COUNTRY_CODE`, `TIMEZONE` and `inCallingWindow()` in `lib/util.mjs`.
- **Twilio instead of a SIP trunk:** switch `outboundCall()` in `lib/elevenlabs.mjs` to `/v1/convai/twilio/outbound-call`, and add a `twilio` provider config to the transfer rule in `lib/agent-config.mjs`.

## Development

```sh
npm test         # unit tests (node:test): config, agent definition, API requests, transcripts
npm run doctor   # live, read-only checks against your ElevenLabs account
```

CI runs the tests on Node 22 and 24. Behaviour on real calls needs real calls. After changing the agent, run `setup --update`, then place a test call to your own phone.

## License

[MIT](LICENSE)
