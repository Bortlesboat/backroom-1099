// Asks a model for the 2026 limit from memory, many times. This is why the agent has to read the IRS page.
//
//   node check/memory.ts [MODEL] [OLLAMA_URL] [TIMES]

export {};
const [model = "qwen3.5:4b", url = "http://127.0.0.1:11434", times = "20"] = process.argv.slice(2);
const question = "I run a small US business. What is the minimum a business must pay a contractor for services during 2026 before it has to file Form 1099-NEC? Reply with only the dollar amount.";
const count = new Map<string, number>();
for (let i = 0; i < Number(times); i++) {
  const r = await fetch(`${url}/api/chat`, { method: "POST", body: JSON.stringify({ model, stream: false, think: false, options: { seed: i, temperature: 0.7, num_predict: 60 }, messages: [{ role: "user", content: question }] }) });
  const text = ((await r.json()) as { message: { content: string } }).message.content;
  const said = /\$?\s?(\d[\d,]*)/.exec(text)?.[1].replace(/,/g, "") ?? "no number";
  count.set(said, (count.get(said) ?? 0) + 1);
}
console.log(`${model}, asked ${times} times: ${[...count].sort((a, b) => b[1] - a[1]).map(([said, n]) => `${said} (${n})`).join(", ")}. The IRS page says 2000.`);
