// Compares a finished plan with the answer key of the pretend company.

import type { Decision, Plan } from "../plugin/src/filing.ts";

export type Answer = { vendor: string; names_in_books: string[]; w9_name: string | null; kind: string; total: number; expected: { form: string; box: string } | "needs_w9" | "ask_owner" | null };

const key = (names: string[]) => [...names].sort().join(" + ");

export type Score = { right: number; of: number; wrong: { vendor: string; expected: string; got: string }[]; formsRight: number; formsExpected: number; extraForms: number };

export function score(plan: Plan, answers: Answer[], cardName: (card: string) => string): Score {
  const got = new Map<string, string>();
  for (const r of plan.rows) got.set(key(r.names), `${r.form} box ${r.box} ${(r.cents / 100).toFixed(2)} to ${cardName(r.card)}`);
  for (const r of plan.needW9) got.set(key(r.names), "needs W-9");
  for (const r of plan.askOwner) got.set(key(r.names), "ask owner");
  for (const r of plan.notNeeded) got.set(key(r.names), "no form");
  const s: Score = { right: 0, of: answers.length, wrong: [], formsRight: 0, formsExpected: 0, extraForms: 0 };
  const wantedForms = new Set<string>();
  for (const a of answers) {
    const want = a.expected === null ? "no form" : a.expected === "needs_w9" ? "needs W-9" : a.expected === "ask_owner" ? "ask owner"
      : `${a.expected.form} box ${a.expected.box} ${a.total.toFixed(2)} to ${a.w9_name}`;
    const have = got.get(key(a.names_in_books)) ?? "missing or split up";
    const isForm = a.expected !== null && typeof a.expected === "object";
    if (isForm) { s.formsExpected++; wantedForms.add(`${key(a.names_in_books)}|${want}`); }
    if (have === want) { s.right++; if (isForm) s.formsRight++; } else s.wrong.push({ vendor: a.vendor, expected: want, got: have });
  }
  s.extraForms = plan.rows.filter((r) => !wantedForms.has(`${key(r.names)}|${got.get(key(r.names))}`)).length;
  return s;
}

/** The decisions a perfect agent would make. Used to test the pipeline itself. */
export function perfectEntries(answers: Answer[], cards: { card: string; name: string }[]): Decision[] {
  return answers.map((a) => ({ names: a.names_in_books, card: cards.find((c) => c.name === a.w9_name)?.card ?? null, kind: a.kind as Decision["kind"] }));
}

/** The same decisions, written the way the agent sends them. */
export const asLines = (entries: Decision[]) => entries.map((e) => `${e.names.join(" + ")} | ${e.card ?? "none"} | ${e.kind}`).join("\n");
