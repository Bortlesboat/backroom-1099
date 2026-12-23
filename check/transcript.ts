// Writes a finished run out as plain text, from the requests check/tap.mjs recorded.
//
//   node check/transcript.ts REQUESTS.jsonl > run.txt

import { readFileSync } from "node:fs";

type Message = { role: string; content?: string; tool_calls?: { function: { name: string; arguments: Record<string, unknown> } }[] };
const calls = readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { at: string; ms: number; path: string; sent: string; got: string }).filter((c) => c.path === "/api/chat");
const start = Date.parse(calls[0].at);
const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms / 1000) % 60)).padStart(2, "0")}`;
const indent = (s: string) => s.trim().split("\n").map((l) => `        ${l}`).join("\n");

/** What the owner typed, without the notes OpenClaw adds for the model (they name the computer, among other things). */
const ownWords = (text = "") => (/^OpenClaw runtime context/.test(text) ? "" : text.replace(/^\[[^\]]*\]\s*Conversation info:[^]*?```json[^]*?```/, "").trim());

let seen = 0;
for (const c of calls) {
  const messages = (JSON.parse(c.sent) as { messages: Message[] }).messages;
  for (const m of messages.slice(seen)) {
    if (m.role === "user" && ownWords(m.content)) console.log(`OWNER   ${ownWords(m.content)}\n`);
    if (m.role === "tool") console.log(`TOOL\n${indent(m.content ?? "")}\n`);
  }
  seen = messages.length;
  const said = c.got.split("\n").filter((l) => l.trim()).map((l) => (JSON.parse(l) as { message?: Message }).message ?? { role: "" });
  const text = said.map((m) => m.content ?? "").join("").trim();
  console.log(`AGENT   ${clock(Date.parse(c.at) - start)}, took ${Math.round(c.ms / 1000)} s`);
  if (text) console.log(indent(text));
  for (const t of said.flatMap((m) => m.tool_calls ?? [])) {
    const { title, ...args } = t.function.arguments; void title;
    console.log(indent(`${t.function.name}${Object.entries(args).map(([k, v]) => `\n${k}: ${String(v).includes("\n") ? "\n" : ""}${typeof v === "string" ? v : JSON.stringify(v)}`).join("")}`));
  }
  console.log();
}
