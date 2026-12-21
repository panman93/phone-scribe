// Phone Scribe call server.
//
// The web page asks this server to place a call. The server rings "you" (leg A) first through Twilio;
// once you answer it rings the other person (leg B). Each leg runs Twilio ConversationRelay, which turns
// that person's speech into text and speaks any text we send back. The server translates each finished
// phrase from one leg and sends it to the other, so each person hears the other in their own language.

import http from "node:http";
import { readFile } from "node:fs/promises";
import { randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocketServer } from "ws";
import { LANGUAGES, isLanguage, languageName } from "./languages.js";
import { translate } from "./translate.js";

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_URL = (process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || "").replace(/\/$/, "");
const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_NUMBER, APP_PASSCODE } = process.env;
const TWILIO_API = process.env.TWILIO_API_BASE || "https://api.twilio.com"; // overridable for tests
const TTS_PROVIDER = process.env.TTS_PROVIDER || "Google";
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;

const sessions = new Map();
const other = (leg) => (leg === "A" ? "B" : "A");
const E164 = /^\+[1-9]\d{7,14}$/;

// ---------- helpers ----------

const xml = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);

function send(res, status, body, type = "application/json") {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store" });
  res.end(type === "application/json" ? JSON.stringify(body) : body);
}

async function readBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100_000) throw new Error("body too large");
  }
  const type = req.headers["content-type"] || "";
  if (type.includes("application/json")) return raw ? JSON.parse(raw) : {};
  return Object.fromEntries(new URLSearchParams(raw));
}

function passcodeOk(given) {
  if (!APP_PASSCODE) return false;
  const a = Buffer.from(String(given || "")), b = Buffer.from(APP_PASSCODE);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function twilio(path, params) {
  const res = await fetch(`${TWILIO_API}/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/${path}`, {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64"),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.message || `Twilio error ${res.status}`);
  return data;
}

function dial(session, leg) {
  const to = leg === "A" ? session.yourNumber : session.theirNumber;
  return twilio("Calls.json", {
    To: to,
    From: TWILIO_NUMBER,
    Url: `${PUBLIC_URL}/twiml/${leg}/${session.id}`,
    StatusCallback: `${PUBLIC_URL}/status/${leg}/${session.id}`,
    StatusCallbackEvent: "initiated ringing answered completed",
  }).then((call) => { session.legs[leg].callSid = call.sid; });
}

function log(session, entry) {
  session.log.push({ at: Date.now(), ...entry });
  if (session.log.length > 500) session.log.shift();
}

function speakTo(session, leg, text) {
  const ws = session.legs[leg].ws;
  if (ws && ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify({ type: "text", token: text, last: true, lang: session.legs[leg].lang }));
    return true;
  }
  return false;
}

function endSession(session, reason) {
  if (session.state === "ended") return;
  session.state = "ended";
  log(session, { kind: "info", text: reason });
  for (const leg of ["A", "B"]) {
    const { ws, callSid } = session.legs[leg];
    if (ws && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: "end" }));
    if (callSid) twilio(`Calls/${callSid}.json`, { Status: "completed" }).catch(() => {});
  }
}

// ---------- what each person hears first ----------

const GREETING_A = "Connecting your translated call now. Please wait while I ring the other person.";
const GREETING_B = "Hello. This call is being translated live by an AI interpreter. Please speak normally and pause after each sentence so the translation can play.";

// ---------- HTTP ----------

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const parts = url.pathname.split("/").filter(Boolean);

    if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
      return send(res, 200, await readFile(new URL("./public/index.html", import.meta.url)), "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true });
    if (req.method === "GET" && url.pathname === "/api/languages") return send(res, 200, LANGUAGES);
    if (req.method === "GET" && url.pathname === "/api/config") {
      return send(res, 200, {
        ready: Boolean(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && TWILIO_NUMBER && APP_PASSCODE && PUBLIC_URL),
        translator: process.env.ANTHROPIC_API_KEY ? "Claude" : "MyMemory (free)",
      });
    }

    // Start a call: { passcode, yourNumber, theirNumber, yourLang, theirLang }
    if (req.method === "POST" && url.pathname === "/api/call") {
      const b = await readBody(req);
      if (!passcodeOk(b.passcode)) return send(res, 401, { error: "Wrong passcode." });
      if (!E164.test(b.yourNumber || "") || !E164.test(b.theirNumber || "")) {
        return send(res, 400, { error: "Enter both numbers with country code, like +15551234567." });
      }
      if (!isLanguage(b.yourLang) || !isLanguage(b.theirLang)) return send(res, 400, { error: "Pick both languages." });
      const session = {
        id: randomUUID(), created: Date.now(), state: "calling-you", log: [], history: [],
        yourNumber: b.yourNumber, theirNumber: b.theirNumber,
        legs: { A: { lang: b.yourLang, ws: null, callSid: null, queue: Promise.resolve() },
                B: { lang: b.theirLang, ws: null, callSid: null, queue: Promise.resolve() } },
      };
      const [gA, gB] = await Promise.all([
        translate(GREETING_A, "en-US", b.yourLang).catch(() => GREETING_A),
        translate(GREETING_B, "en-US", b.theirLang).catch(() => GREETING_B),
      ]);
      session.legs.A.greeting = gA;
      session.legs.B.greeting = gB;
      sessions.set(session.id, session);
      log(session, { kind: "info", text: `Calling you on ${b.yourNumber}…` });
      await dial(session, "A");
      return send(res, 200, { id: session.id });
    }

    if (req.method === "GET" && parts[0] === "api" && parts[1] === "session" && parts[2]) {
      const s = sessions.get(parts[2]);
      if (!s) return send(res, 404, { error: "No such call." });
      const since = Number(url.searchParams.get("since") || 0);
      return send(res, 200, { state: s.state, log: s.log.filter((e) => e.at > since) });
    }

    if (req.method === "POST" && parts[0] === "api" && parts[1] === "hangup" && parts[2]) {
      const s = sessions.get(parts[2]);
      if (s) endSession(s, "You ended the call.");
      return send(res, 200, { ok: true });
    }

    // Twilio asks what to do when a leg answers: run ConversationRelay in that person's language.
    if (parts[0] === "twiml" && parts.length === 3) {
      const [, leg, id] = parts;
      const s = sessions.get(id);
      if (!s || !["A", "B"].includes(leg)) return send(res, 200, "<Response><Hangup/></Response>", "text/xml");
      const L = s.legs[leg];
      const twiml =
        `<?xml version="1.0" encoding="UTF-8"?><Response><Connect>` +
        `<ConversationRelay url="${xml(PUBLIC_URL.replace(/^http/, "ws"))}/relay/${leg}/${id}" ` +
        `language="${xml(L.lang)}" ttsProvider="${xml(TTS_PROVIDER)}" ` +
        `welcomeGreeting="${xml(L.greeting)}" welcomeGreetingInterruptible="none" interruptible="none"/>` +
        `</Connect></Response>`;
      return send(res, 200, twiml, "text/xml");
    }

    // Call progress from Twilio.
    if (req.method === "POST" && parts[0] === "status" && parts.length === 3) {
      const [, leg, id] = parts;
      const s = sessions.get(id);
      const b = await readBody(req);
      if (s) onCallStatus(s, leg, b.CallStatus);
      return send(res, 204, "", "text/plain");
    }

    send(res, 404, { error: "Not found" });
  } catch (err) {
    console.error(err);
    send(res, 500, { error: err.message });
  }
});

function onCallStatus(s, leg, status) {
  const who = leg === "A" ? "You" : "They";
  if (status === "ringing") log(s, { kind: "info", text: leg === "A" ? "Your phone is ringing…" : "Their phone is ringing…" });
  if (status === "in-progress") log(s, { kind: "info", text: `${who} answered.` });
  if (["busy", "no-answer", "failed", "canceled"].includes(status)) {
    const why = { busy: "was busy", "no-answer": "didn't answer", failed: "couldn't be reached", canceled: "was cancelled" }[status];
    if (leg === "B") {
      translate(`The other person ${why}. Goodbye.`, "en-US", s.legs.A.lang)
        .catch(() => `The other person ${why}.`)
        .then((t) => { speakTo(s, "A", t); setTimeout(() => endSession(s, `The other person ${why}.`), 6000); });
    } else {
      endSession(s, `Your phone ${why}.`);
    }
  }
  if (status === "completed") endSession(s, leg === "A" ? "You hung up." : "They hung up.");
}

// ---------- ConversationRelay websockets ----------

const wss = new WebSocketServer({ noServer: true });

server.on("upgrade", (req, socket, head) => {
  const parts = new URL(req.url, "http://x").pathname.split("/").filter(Boolean);
  const s = parts[0] === "relay" && sessions.get(parts[2]);
  if (!s || !["A", "B"].includes(parts[1])) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => onRelay(ws, s, parts[1]));
});

function onRelay(ws, s, leg) {
  const L = s.legs[leg];
  L.ws = ws;
  ws.on("message", (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === "setup") {
      if (leg === "A") {
        s.state = "calling-them";
        log(s, { kind: "info", text: `Calling ${s.theirNumber}…` });
        dial(s, "B").catch((e) => {
          log(s, { kind: "error", text: `Couldn't call them: ${e.message}` });
          speakTo(s, "A", "Sorry, the call to the other person failed.");
        });
      } else {
        s.state = "live";
        log(s, { kind: "info", text: "Connected. Start talking." });
      }
    }
    if (msg.type === "prompt" && msg.last !== false && msg.voicePrompt?.trim()) {
      const text = msg.voicePrompt.trim();
      // Translate one phrase at a time per speaker, so replies keep their order.
      L.queue = L.queue.then(() => relayPhrase(s, leg, text)).catch((e) => log(s, { kind: "error", text: e.message }));
    }
    if (msg.type === "error") log(s, { kind: "error", text: `Phone line error: ${msg.description}` });
  });
  ws.on("close", () => {
    L.ws = null;
    if (s.state !== "ended") endSession(s, leg === "A" ? "You hung up." : "They hung up.");
  });
}

async function relayPhrase(s, leg, text) {
  const to = other(leg);
  const from = s.legs[leg].lang, toLang = s.legs[to].lang;
  const started = Date.now();
  const out = await translate(text, from, toLang, { history: s.history });
  s.history.push(`${leg === "A" ? "Caller" : "Other person"}: ${text}`);
  if (s.history.length > 12) s.history.shift();
  const delivered = speakTo(s, to, out);
  log(s, {
    kind: "turn", speaker: leg, original: text, translation: out,
    from: languageName(from), to: languageName(toLang), ms: Date.now() - started,
    note: delivered ? undefined : "The other person isn't connected yet, so they didn't hear this.",
  });
}

// Forget old calls.
setInterval(() => {
  for (const [id, s] of sessions) if (Date.now() - s.created > SESSION_TTL_MS) sessions.delete(id);
}, 10 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Phone Scribe call server on :${PORT} (public URL: ${PUBLIC_URL || "not set"})`);
  if (!APP_PASSCODE) console.warn("APP_PASSCODE is not set: calls are disabled until it is.");
});
