# Phone Scribe

Live AI translation for conversations, in these parts:

- **`index.html`**: the in-person translator for iPhone (Safari), served by GitHub Pages at https://panman93.github.io/phone-scribe/. One Start/Stop button. With a free Gemini key saved in the browser (Natural conversation), `assets/flow.js` keeps the mic open and Gemini Live Translate works out who is speaking. Without a key, the phone's own speech recognition listens for each language in turn.
- **`call.html`**: the free translated call. You share a link, the other person opens it, and the two browsers connect directly (PeerJS). The caller picks both languages, and either person can change them during the call. Each side recognises its own speech, translates it with MyMemory, and the other side reads it aloud. No accounts or costs.
- **`assets/`**: the shared look of both pages (`site.css`), the translator (`translate.js`, which sends long text to MyMemory in pieces), the voice picker (`voice.js`, which skips the robotic voices some phones list and can use Google Chirp 3 HD voices with a key saved in the browser), the icon, and the Instrument Sans font (SIL Open Font License).
- **`server/`**: the call server. It rings your phone, then the other person's, through Twilio, and translates the call live both ways. Its page ("Call someone") is served by the server itself.

## How a translated call works

1. On the "Call someone" page you enter both phone numbers and languages.
2. The server rings you first. When you answer, it rings the other person.
3. Each phone line runs Twilio ConversationRelay: Twilio turns each person's speech into text and speaks any text the server sends back.
4. The server translates each finished sentence (Claude if `ANTHROPIC_API_KEY` is set, otherwise the free MyMemory service) and sends it to the other line.
5. The other person hears a short notice that an AI is translating before the conversation starts.

## Setup (free trial)

1. **Twilio**: sign up for a free trial at twilio.com, get a trial phone number, and add the other person's number under Phone Numbers > Verified Caller IDs (trial accounts can only call verified numbers). Note your Account SID and Auth Token.
2. **Render**: sign in to render.com with GitHub, choose New > Blueprint, and pick this repository. Fill in:
   - `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_NUMBER` (your Twilio number, like `+15551234567`)
   - `APP_PASSCODE`: any passcode; the call page asks for it so strangers can't place calls on your account
   - optional `ANTHROPIC_API_KEY` for better translations, or `MYMEMORY_EMAIL` to raise the free translator's daily limit
3. Open the Render URL (like `https://phone-scribe.onrender.com`) and place a call.

Trial limits: Twilio plays a short trial notice and asks the person to press a key before the call connects. A free Render server sleeps after 15 minutes idle and takes about a minute to wake.

## Develop

```
cd server
npm install
npm test
```
