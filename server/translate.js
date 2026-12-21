// Text translation for the call server.
// Uses Claude when ANTHROPIC_API_KEY is set (better quality, small cost),
// otherwise the free MyMemory service (about 5,000 characters a day, 50,000 with MYMEMORY_EMAIL).

import { languageName } from "./languages.js";

const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";

export async function translate(text, from, to, { history = [] } = {}) {
  if (!text.trim() || from === to) return text;
  if (process.env.TRANSLATOR === "fake") return `[${to}] ${text}`; // for tests
  if (process.env.ANTHROPIC_API_KEY) return translateWithClaude(text, from, to, history);
  return translateWithMyMemory(text, from, to);
}

async function translateWithClaude(text, from, to, history) {
  const context = history.length
    ? `Recent lines of this call, for context only:\n${history.slice(-6).join("\n")}\n\n`
    : "";
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: CLAUDE_MODEL,
      max_tokens: 400,
      system:
        `You are a live phone interpreter. Translate what the speaker said from ${languageName(from)} into ${languageName(to)}. ` +
        "The text comes from speech recognition on a phone line, so fix obvious mishearings. " +
        "Keep the speaker's tone and first person. Reply with only the translation.",
      messages: [{ role: "user", content: `${context}Speaker said:\n${text}` }],
    }),
  });
  if (!res.ok) throw new Error(`Claude translation failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
}

const myMemoryCode = (code) => (code.startsWith("zh") ? "zh-CN" : code.split("-")[0]);

async function translateWithMyMemory(text, from, to) {
  const url = new URL("https://api.mymemory.translated.net/get");
  url.searchParams.set("q", text);
  url.searchParams.set("langpair", `${myMemoryCode(from)}|${myMemoryCode(to)}`);
  if (process.env.MYMEMORY_EMAIL) url.searchParams.set("de", process.env.MYMEMORY_EMAIL);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`MyMemory translation failed: ${res.status}`);
  const data = await res.json();
  if (Number(data.responseStatus) !== 200) throw new Error(`MyMemory: ${data.responseDetails}`);
  return decodeEntities(data.responseData.translatedText);
}

function decodeEntities(s) {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
}
