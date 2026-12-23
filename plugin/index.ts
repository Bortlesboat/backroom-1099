import { definePluginEntry, type AnyAgentTool } from "openclaw/plugin-sdk/plugin-entry";
import { Type } from "typebox";
import { Desk, type Settings } from "./src/desk.ts";
import { KINDS } from "./src/filing.ts";

const say = (text: string, details: Record<string, unknown> = {}) => ({ content: [{ type: "text" as const, text }], details });

// Problems become plain answers. An error from inside a room is never passed on word for word.
const answer = async (work: () => string | Promise<string>) => {
  try { return say(await work()); } catch (e) { return say(e instanceof Error ? e.message : "That didn't work.", { failed: true }); }
};

export default definePluginEntry({
  id: "backroom-1099",
  name: "Back Room 1099",
  description: "Prepares 1099s with the taxpayer numbers locked in an OpenShell sandbox that has no network.",
  register(api) {
    const desk = new Desk(api.pluginConfig as Settings);
    // An agent that isn't in a sandbox doesn't get the tools at all.
    const inARoom = (tool: AnyAgentTool) => api.registerTool((ctx) => (ctx.sandboxed ? tool : null), { name: tool.name });

    inARoom({
      name: "w9_cards",
      label: "W-9 cards",
      description: "Start here for 1099s. The back room reads the W-9s and gives you one card for each: a label, the name, the business name, the tax type, and whether a usable taxpayer number is on file. You never get the number. You also get the payees in the ledger, a few at a time.",
      parameters: Type.Object({}),
      execute: () => answer(async () => { await desk.w9Cards(); return desk.worksheet(); }),
    });

    inARoom({
      name: "check_filing",
      label: "Check filing",
      description: "Saves your decision about each payee: which card is theirs, and what they were paid for. Send a few lines at a time. It does the sums, dates, card payments and limits for you, and tells you what is left.",
      parameters: Type.Object({
        lines: Type.String({ description: `One line for each payee name: payee | card | kind. For example:\nAcme Repair | C07 | services\nACME REPAIR INC | C07 | services\nBob Smith | none | rent\n` +
          `payee: copied exactly. card: the card whose name or business name fits, or none. Two spellings of the same payee get the same card. ` +
          `kind: ${Object.entries(KINDS).map(([k, v]) => `${k} (${v})`).join(", ")}. For unsure, add | and your question for the owner.` }),
      }),
      execute: (_id: string, p: { lines?: string }) => answer(() => desk.checkFiling(p.lines ?? "").text),
    });

    inARoom({
      name: "build_filing",
      label: "Build filing",
      description: "Asks the owner to approve a saved plan. If they do, the back room writes the IRS upload files into the owner's private folder, and you get a report to pass on.",
      parameters: Type.Object({ plan: Type.String({ description: "The plan label from check_filing, like P1" }) }),
      execute: (_id: string, p: { plan: string }) => answer(() => desk.buildFiling(p.plan)),
    });

    // The owner approves exactly the saved plan, not whatever the agent says about it.
    let chat: string | undefined;
    api.on("before_tool_call", (event: { params: Record<string, unknown> }, ctx: { sessionKey?: string }) => {
      chat = ctx.sessionKey;
      const id = String(event.params.plan ?? "");
      const refusal = desk.refusal(id);
      if (refusal) return { block: true, blockReason: refusal };
      return { requireApproval: { title: `Write the 1099 files from plan ${id}?`, description: desk.approvalText(id), severity: "warning" as const,
        allowedDecisions: ["allow-once" as const, "deny" as const], timeoutMs: 600_000 } };
    }, { matcher: ["build_filing"], priority: 100 });

    // The owner gets the report in the chat, whatever the agent says. A small model sometimes just says "Done".
    api.on("before_message_write", ({ message }, ctx) => {
      if (message.role !== "assistant" || ctx.sessionKey !== chat) return;
      const said = message.content.map((c) => (c.type === "text" ? c.text : "")).join("");
      const report = desk.leftOut(said, message.stopReason === "stop");
      if (report) return { message: { ...message, content: [{ type: "text" as const, text: `${said}\n\n*The agent left out the report. Here it is, straight from the back room:*\n\n${report}` }] } };
    });
  },
});
