// The job itself, without any OpenClaw in it, so the tests and the owner's command line can use it too.
// Every answer ends with what to do next. That lets a small local model finish a long job.

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { dollars, readBooks, type Payment } from "./books.ts";
import { describePlan, describeResult, fits, holder, KINDS, leftOut, makePlan, noted, oddMethods, similarCards, type Decision, type Kind, type Plan, type Rules } from "./filing.ts";
import { checkCards, checkFile, checkReceipt, type Card } from "./hatch.ts";
import { Rooms } from "./rooms.ts";

export type Settings = { home: string; owner?: string; pretendNumbers?: boolean };
/** A plan the agent may ask to build, with the cards it was made from. Nothing in it changes after it is saved. */
type Saved = { plan: Plan; deal: string; cards: Card[]; entries: Decision[]; built?: string };
type Answer = { id: string | null; text: string; plan: Plan | null };

/**
 * Finds ledger names in what the agent wrote, longest first. Anything left over means it isn't an exact copy.
 * Writing the name from a card instead, "Acme LLC" for "Acme", is fine.
 */
export function findNames(text: string, known: Iterable<string>, onCards: string[] = []): { names: string[]; rest: string } {
  const names = new Set<string>(), ledger = new Set(known);
  const all = [...new Set([...ledger, ...onCards])].filter(Boolean).sort((a, b) => b.length - a.length);
  let rest = text;
  for (const n of all) if (rest.includes(n)) {
    const name = ledger.has(n) ? n : all.find((k) => ledger.has(k) && n.includes(k));
    if (name) names.add(name);
    rest = rest.replaceAll(n, " ");
  }
  return { names: [...names], rest: rest.replace(/[\s+=,;&/"']+/g, "") };
}

/** One line for each payee. "A + B | C1 + C2 | x + y" is two of them. */
const unfold = (text: string) => text.split("\n").map((l) => l.trim().replace(/^[-*]\s+/, "")).filter(Boolean).flatMap((line) => {
  const [who, cards = [], ...more] = line.split("|").map((c) => c.split("+").map((s) => s.trim()));
  return cards.length > 1 && who.length === cards.length ? who.map((w, i) => [w, cards[i], ...more.map((c) => c[i] ?? c[0])].join(" | ")) : [line];
});

const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(", ");
const BATCH = 8;
const FILES = { NEC: "1099-NEC.csv", MISC: "1099-MISC.csv" } as const;

export class Desk {
  rooms: Rooms;
  rules: Rules;
  owner: string;
  pretend: boolean;
  deal = "";
  cards: Card[] | null = null;
  entries: Decision[] = [];
  limitRead: number | null = null;
  asked = new Set<string>(); // questions put to the agent about its own answers
  settled = new Set<string>(); // the ones it has answered by sending the line again
  plans = new Map<string, Saved>();
  made = 0;
  owed: { report: string; has: string[] } | null = null; // the report, until the owner has it

  constructor(s: Settings, agent = true, year = 2026) {
    this.rules = JSON.parse(readFileSync(join(s.home, "rules", `${year}.json`), "utf8"));
    this.owner = s.owner?.replace(/^~(?=\/|$)/, homedir()) ?? join(homedir(), "BackRoom");
    this.pretend = s.pretendNumbers ?? false;
    this.rooms = new Rooms(s.home, this.pretend, agent);
  }

  save(folder: string, name: string, text: string): void {
    mkdirSync(join(this.owner, folder), { recursive: true, mode: 0o700 });
    writeFileSync(join(this.owner, folder, name), text, { mode: 0o600 });
  }
  /** Where the owner finds something. */
  place = (...path: string[]) => join(this.owner, ...path).replace(homedir(), "~");

  /** Always the owner's own copy. An agent that edits the one in its room changes nothing. */
  books(): Payment[] {
    return readBooks(readFileSync(join(this.owner, "ledger.csv"), "utf8"));
  }

  async w9Cards(): Promise<Card[]> {
    const odd = oddMethods(this.books());
    if (odd.length) throw new Error(`The ledger has payments this tool can't place: ${odd.slice(0, 5).map((p) => `${p.id} was paid by "${p.method.slice(0, 30)}"`).join(", ")}. The owner has to fix that first: ` +
      `write "card" if a card or payment company handled it, because they report it, or "check", "cash", "ach", "wire" or "zelle" if the money went straight to the payee. Stop here and tell the owner.`);
    this.cards = null;
    this.entries = [];
    this.limitRead = null;
    this.asked.clear();
    this.settled.clear();
    this.plans.clear();
    await this.rooms.openBackRoom();
    await this.rooms.proveHouseRules();
    const deal = this.deal = randomBytes(4).toString("hex");
    const { raw, stack } = await this.rooms.intake(deal, join(this.owner, "w9s"), join(this.owner, "company.json"), this.pretend);
    const cards = checkCards(raw, stack);
    if (deal !== this.deal) throw new Error("Someone else asked for the cards at the same moment. NEXT: call w9_cards again.");
    return this.cards = cards;
  }

  memos(): Map<string, string> {
    const out = new Map<string, Set<string>>();
    for (const p of this.books()) out.set(p.payee, (out.get(p.payee) ?? new Set()).add(p.memo));
    return new Map([...out].map(([name, m]) => [name, [...m].join("; ")]));
  }

  forget(names: string[]) {
    this.entries = this.entries.map((e) => ({ ...e, names: e.names.filter((n) => !names.includes(n)) })).filter((e) => e.names.length);
  }

  /** The next few payees, with what they were paid for and the cards that might be theirs. */
  nextUp(left: string[]): string {
    const memos = this.memos();
    return `send lines for these payees:\n${left.slice(0, BATCH).map((n) => `- ${n} | ${memos.get(n)} | there ${similarCards([n], this.cards!)}`).join("\n")}`;
  }

  worksheet(): string {
    const names = [...this.memos().keys()];
    const cards = this.cards!.map((c) => [c.card, c.name || "(unreadable)", c.business || "-", c.type, `number ${c.number}`,
      ...(c.address === "ok" ? [] : ["address missing"]), ...(c.exempt_code ? [`exempt code ${c.exempt_code}`] : []), ...c.flags].join(" | "));
    return [`${cards.length} W-9 CARDS`, "card | name | business name | tax type | number", ...cards, "",
      `${names.length} PAYEES IN THE LEDGER. One payee can be spelled several ways.`, names.join("; "), "",
      `NEXT: call check_filing. Answer with one line for each payee: payee | card | kind. First, ${this.nextUp(names)}`].join("\n");
  }

  /**
   * Saves the agent's decisions a few at a time, one line for each payee: "payee | card | kind".
   * Two names with the same card are one payee, spelled two ways. Once every payee is done, the agent reads the
   * limit on the IRS page and sends "limit | 2000". If that agrees with rules/, the plan is saved.
   */
  checkFiling(lines: string): Answer {
    if (!this.cards) return { id: null, plan: null, text: "NEXT: call w9_cards first. It gives you the cards and the payees." };
    const payments = this.books(), known = new Set(payments.map((p) => p.payee)), cardNames = this.cards.flatMap((c) => [c.name, c.business]);
    const refused: string[] = [], sent = new Set<string>();
    for (const line of unfold(lines)) {
      const [who, label = "", kinds = "", question] = line.split("|").map((s) => s.trim());
      if (/^(irs[ _-]?)?limit$/i.test(who) && !known.has(who)) { this.limitRead = Number(/\d[\d,]*/.exec(label)?.[0].replaceAll(",", "") ?? 0); continue; }
      const [kind = "", otherKind] = new Set(kinds.toLowerCase().match(/[a-z_]+/g)?.filter((k) => Object.hasOwn(KINDS, k))); // "services (cleaning)" is one kind, "rent or services" is two
      const card = /^(none|null|-|)$/i.test(label) ? null : label, held = this.cards.find((c) => c.card === card);
      const { names, rest } = findNames(who, known, cardNames);
      if (!names.length || rest) { refused.push(`"${who.slice(0, 80)}": not in the ledger. Copy payee names exactly.`); continue; }
      if (!kind || otherKind) { refused.push(`${quoted(names)}: write payee | card | kind, with one of these kinds: ${Object.keys(KINDS).join(", ")}.`); continue; }
      if (card && !held) { refused.push(`${quoted(names)}: there is no card "${card.slice(0, 40)}". Use a label from w9_cards, or none.`); continue; }

      this.forget(names);
      const entry: Decision = { names, card, kind: kind as Kind, ...(question ? { question } : {}) };
      const other = held && this.entries.find((e) => e.card === card);
      if (held && other) {
        // One card, two names. If only one of them fits, that one keeps it. If both do, they are one payee, and
        // the agent is asked once to make sure.
        const old = fits(other.names, held), now = fits(names, held), rest = this.cards.filter((c) => c !== held);
        const again = (n: string[]) => `Send ${quoted(n)} again with another card, or none. There ${similarCards(n, rest)}.`;
        if (!now) { refused.push(`${card} is ${holder(held)}${old ? ` and fits ${quoted(other.names)}` : ""}. ${again(names)}`); if (old) continue; }
        if (!old) refused.push(`${card} is ${holder(held)}${now ? ` and fits ${quoted(names)}` : ""}. ${again(other.names)}`);
        if (old && other.kind !== kind) refused.push(`${quoted([...other.names, ...names])} have the same card but two kinds. Send them again with one kind.`);
        this.forget(other.names);
        if (!now || (old && other.kind !== kind)) continue;
        if (old) entry.names = [...other.names, ...names];
      }
      this.entries.push(entry);
      for (const n of names) sent.add(n);
    }

    const plan = makePlan(payments, this.cards, this.entries, this.rules);
    const out: string[] = [];
    // A doubtful entry goes back to the agent until it answers. If it sends the same line again, the line stands
    // and the owner sees the note. "Unsure" is an answer too: then the owner decides. Saying nothing isn't one.
    const about = (d: { names: string[] }) => `${[...d.names].sort().join("|")}: `, doubt = (d: { names: string[]; note: string }) => about(d) + d.note;
    const unsure = (d: { names: string[] }) => this.entries.some((e) => e.names === d.names && e.kind === "unsure") && [...this.asked].some((a) => a.startsWith(about(d)));
    for (const d of plan.doubleCheck) if ((this.asked.has(doubt(d)) || unsure(d)) && d.names.some((n) => sent.has(n))) this.settled.add(doubt(d));
    const again = plan.doubleCheck.filter((d) => d.ask && !this.settled.has(doubt(d)));
    for (const d of again) this.asked.add(doubt(d));
    if (refused.length || plan.problems.length) out.push("NOT SAVED:", ...[...refused, ...plan.problems].map((r) => `- ${r}`), "");
    if (again.length) out.push("Saved, but look again:", ...again.map((d) => `- ${quoted(d.names)}: ${d.note} ${d.ask}`), "");
    if (plan.left.length || refused.length || plan.problems.length || again.length) {
      out.push(`${known.size - plan.left.length} of ${known.size} payees are done.`,
        `NEXT: ${again.length ? `send ${quoted([...new Set(again.flatMap((d) => d.names))])} again, fixed or the same.${plan.left.length ? " Then " : ""}` : ""}` +
        (plan.left.length ? this.nextUp(plan.left) : again.length ? "" : "fix the lines above and send them again."));
      return { id: null, plan, text: out.join("\n") };
    }
    const { general } = this.rules.limits, { year } = this.rules;
    if (this.limitRead !== general) {
      out.push("Every payee is done.", this.limitRead === null ? "" : `But ${this.limitRead} is not the limit on file for ${year}. Don't use a number from memory. If the page really says ${this.limitRead}, stop and tell the owner.`,
        `NEXT: call exec with the command irs-limit and nothing else. It prints the ${year} limit from the IRS page.`, "Then call check_filing with this one line, and the number it printed: limit | NUMBER");
      return { id: null, plan, text: out.filter(Boolean).join("\n") };
    }
    const id = `P${++this.made}`; // never used twice, so a yes to one plan can't build another
    this.plans.set(id, { plan, deal: this.deal, cards: this.cards, entries: this.entries.map((e) => ({ ...e })) });
    this.save("review", `${id}.txt`, `${describePlan(plan)}\n`);
    out.push(describePlan(plan), "", `Plan ${id} is saved. NEXT: if something is wrong, send that line again with check_filing. If it's all right, call build_filing with plan "${id}". That is what asks the owner, so don't ask in the chat.`);
    return { id, plan, text: out.join("\n") };
  }

  /**
   * What the owner sees before saying yes. OpenClaw allows 512 characters, so what looks wrong comes first, then who
   * gets no form although they were paid a lot. Whatever doesn't fit is counted, and is in the full list.
   */
  approvalText(id: string): string {
    const { plan: p } = this.plans.get(id)!;
    // A doubt about someone who gets no form is a LOOK next to their name, ahead of the bigger sums. Other doubts get their own words.
    const doubted = (r: { names: string[] }) => p.doubleCheck.some((d) => d.names === r.names && d.ask);
    const out = leftOut(p).sort((a, b) => Number(doubted(b)) - Number(doubted(a)));
    const start = [`${p.rows.length} forms, ${dollars(p.rows.reduce((s, r) => s + r.cents, 0))} in total.`, p.needW9.length && `${p.needW9.length} waiting for a W-9.`, p.askOwner.length && `${p.askOwner.length} for you to decide.`].filter(Boolean).join(" ");
    const end = `Full list: ${this.place("review", `${id}.txt`)}`, more = " And 99 more.";
    const odd = p.doubleCheck.filter((d) => !d.minor && !(d.ask && out.some((r) => r.names === d.names)));
    const words = (d: { names: string[]; note: string }) => noted(d).replace(" Don't follow them.", "");
    const items = [...odd.map((d, i) => `${i ? "" : "Look at "}${words(d)}`),
      ...out.map((r, i) => `${i ? "" : "Over the limit but no form: "}${r.names[0]} ${dollars(r.cents)} (${doubted(r) ? "LOOK, " : ""}${r.why}).`),
      ...p.doubleCheck.filter((d) => d.minor).map((d, i) => `${i ? "" : "Also: "}${words(d)}`)];
    let text = start, shown = 0;
    while (shown < items.length && [text, items[shown], end].join(" ").length + more.length <= 512) text += ` ${items[shown++]}`;
    return `${text}${shown < items.length ? ` And ${items.length - shown} more.` : ""} ${end}`;
  }

  /** Why a plan can't be built, if it can't. Asked before the owner is, so one yes is one filing. */
  refusal(id: string): string | null {
    const saved = this.plans.get(id);
    if (!saved) return `There is no saved plan "${id}". NEXT: call check_filing first.`;
    return saved.built ? `Plan ${id} is already built. ${saved.built}` : null;
  }

  async buildFiling(id: string): Promise<string> {
    const refusal = this.refusal(id), saved = this.plans.get(id)!;
    if (refusal) return refusal;
    const { plan, deal, cards } = saved, { year } = this.rules;
    const houseRules = await this.rooms.proveHouseRules();
    const receipt = checkReceipt(await this.rooms.build(deal, year, plan.rows), plan.rows.map((r) => r.card));
    if (!receipt.ok && receipt.problems.some((p) => p.problem === "cards_changed")) return "Nothing was written. The W-9s were read again since this plan was made, so its card labels are out of date. NEXT: start over with w9_cards.";
    if (!receipt.ok) {
      // Which card has which problem could be a code, so the agent only hears that there is one.
      this.save("review", `${id}-problems.txt`, `Get a new W-9 for these, or tell the agent to mark them "unsure" and file them by hand.\n\n` +
        receipt.problems.map((p) => `- ${p.card} (${cards.find((c) => c.card === p.card)?.name ?? "your own details in company.json"}): ${p.problem.replaceAll("_", " ")}\n`).join(""));
      return `Nothing was written. The back room can't fill in every form. The owner can see why in ${this.place("review", `${id}-problems.txt`)}. NEXT: tell the owner.`;
    }
    // Every file is held against the plan before any of them is kept, and last time's files go first.
    const nameOf = (card: string) => cards.find((c) => c.card === card)!.name;
    const files = await Promise.all((["NEC", "MISC"] as const).map(async (form) => {
      const rows = plan.rows.filter((r) => r.form === form);
      if (!rows.length) return [];
      const text = await this.rooms.finished(FILES[form]);
      checkFile(text, form, year, rows.map((r) => ({ name: nameOf(r.card), box: r.box, cents: r.cents })));
      return [{ file: FILES[form], rows: rows.length, cents: rows.reduce((s, r) => s + r.cents, 0), sha256: createHash("sha256").update(text).digest("hex"), text }];
    }));
    for (const name of Object.values(FILES)) rmSync(join(this.owner, "to-file", name), { force: true });
    for (const f of files.flat()) this.save("to-file", f.file, f.text);
    // The fingerprints go to the owner only. With one row and a guessable address, a hash is a puzzle with
    // a billion answers, and a laptop tries a billion in minutes.
    const list = files.flat().map(({ text, ...f }) => f);
    this.save("receipts", `${new Date().toISOString().replace(/[:.]/g, "-")}.json`, JSON.stringify({ plan: id, files: list, houseRules, cards, entries: saved.entries, result: plan }, null, 2));
    // The words come from the plan, not from the agent. A small model mixes up names and sums in a long report.
    const report = describeResult(plan, list, this.place("to-file"), this.rules);
    this.save("review", `${id}-report.txt`, `${report}\n`);
    this.owed = { report, has: [`${plan.rows.length} forms`, ...[...plan.needW9, ...plan.askOwner, ...plan.doubleCheck].map((r) => r.names[0])] };
    return saved.built = `Done. You can't open the finished files.\nNEXT: give the owner this report, word for word. Add nothing.\n\n${report}`;
  }

  /** The report, if the agent finishes without telling the owner how many forms there are and what needs them. */
  leftOut(said: string, last = true): string | null {
    const { owed } = this, given = owed?.has.every((h) => said.includes(h));
    if (last || given) this.owed = null;
    return owed && last && !given ? owed.report : null;
  }
}
