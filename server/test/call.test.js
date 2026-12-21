// End-to-end test of the call flow with a fake Twilio API and a fake translator.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { WebSocket } from "ws";

const PORT = 3917, TWILIO_PORT = 3918;
const BASE = `http://127.0.0.1:${PORT}`;
const calls = [];
let server, twilio;

before(async () => {
  twilio = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const p = Object.fromEntries(new URLSearchParams(body));
      calls.push({ path: req.url, ...p });
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify({ sid: "CA" + calls.length }));
    });
  });
  await new Promise((r) => twilio.listen(TWILIO_PORT, r));
  server = spawn(process.execPath, ["server.js"], {
    env: { ...process.env, PORT: String(PORT), PUBLIC_URL: BASE, TWILIO_API_BASE: `http://127.0.0.1:${TWILIO_PORT}`,
      TWILIO_ACCOUNT_SID: "AC1", TWILIO_AUTH_TOKEN: "t", TWILIO_NUMBER: "+15550000000", APP_PASSCODE: "secret", TRANSLATOR: "fake" },
    stdio: "ignore",
  });
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(BASE + "/health")).ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error("server did not start");
});

after(() => { server.kill(); twilio.close(); });

const post = (path, body) => fetch(BASE + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const call = { passcode: "secret", yourNumber: "+15551112222", theirNumber: "+34600111222", yourLang: "en-US", theirLang: "es-ES" };

function relay(leg, id) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/relay/${leg}/${id}`);
  ws.got = [];
  ws.on("message", (m) => ws.got.push(JSON.parse(m)));
  return new Promise((r) => ws.on("open", () => r(ws)));
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("rejects a wrong passcode and bad numbers", async () => {
  assert.equal((await post("/api/call", { ...call, passcode: "nope" })).status, 401);
  assert.equal((await post("/api/call", { ...call, theirNumber: "600111222" })).status, 400);
});

test("rings you, then them, and translates both ways", async () => {
  const res = await post("/api/call", call);
  assert.equal(res.status, 200);
  const { id } = await res.json();
  assert.equal(calls.at(-1).To, call.yourNumber);

  const twiml = await (await fetch(`${BASE}/twiml/B/${id}`, { method: "POST" })).text();
  assert.match(twiml, /<ConversationRelay url="ws:\/\/127\.0\.0\.1:3917\/relay\/B\//);
  assert.match(twiml, /language="es-ES"/);
  assert.match(twiml, /welcomeGreeting="\[es-ES\] Hello\. This call is being translated/);

  const a = await relay("A", id);
  a.send(JSON.stringify({ type: "setup" }));
  await wait(200);
  assert.equal(calls.at(-1).To, call.theirNumber, "dials them once you are connected");

  const b = await relay("B", id);
  b.send(JSON.stringify({ type: "setup" }));
  a.send(JSON.stringify({ type: "prompt", voicePrompt: "Hello, how are you?", last: true }));
  b.send(JSON.stringify({ type: "prompt", voicePrompt: "Muy bien, gracias.", last: true }));
  await wait(300);
  assert.deepEqual(b.got.at(-1), { type: "text", token: "[es-ES] Hello, how are you?", last: true, lang: "es-ES" });
  assert.deepEqual(a.got.at(-1), { type: "text", token: "[en-US] Muy bien, gracias.", last: true, lang: "en-US" });

  const session = await (await fetch(`${BASE}/api/session/${id}`)).json();
  assert.equal(session.state, "live");
  assert.equal(session.log.filter((e) => e.kind === "turn").length, 2);

  b.close();
  await wait(200);
  assert.equal((await (await fetch(`${BASE}/api/session/${id}`)).json()).state, "ended");
  assert.deepEqual(a.got.at(-1), { type: "end" });
  a.close();
});
