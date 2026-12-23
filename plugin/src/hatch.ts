// The hatch: the only way anything leaves the back room. Everything is checked here, on the host,
// as if the code inside the room had been taken over.
//
// It can't promise everything. A name is free text, and text can hide anything, so a taken-over back room
// could still spell a number in letters. That's why the agent's own room can reach nothing but the IRS.

import { parseCsv, toCents } from "./books.ts";

export const TYPES = ["individual", "c_corp", "s_corp", "partnership", "trust_estate", "llc_c_corp", "llc_s_corp", "llc_partnership", "other", "unclear"] as const;
const NUMBER = ["ok", "invalid", "missing", "unreadable"] as const;
const FLAGS = ["odd_text_removed", "not_a_fillable_w9"] as const;
const PROBLEMS = ["cards_changed", "no_usable_number", "name_does_not_fit", "address_does_not_fit"] as const;

export type Card = {
  card: string; name: string; business: string; type: (typeof TYPES)[number]; number: (typeof NUMBER)[number];
  address: "ok" | "missing"; exempt_code: string; flags: (typeof FLAGS)[number][];
};
export type Receipt = { ok: true } | { ok: false; problems: { card: string; problem: string }[] };

/** Never quote what came through: the message itself could carry a number out. */
export class HatchError extends Error {
  constructor(why: string) { super(`The hatch stayed shut: ${why}`); this.name = "HatchError"; }
}

function parse(raw: string): unknown {
  if (raw.length > 200_000) throw new HatchError("the back room sent far too much");
  try { return JSON.parse(raw); } catch { throw new HatchError("the back room did not send JSON"); }
}

function exactKeys(o: unknown, keys: string[], what: string): Record<string, unknown> {
  if (!o || typeof o !== "object" || Array.isArray(o)) throw new HatchError(`${what} has the wrong shape`);
  const have = Object.keys(o).sort().join();
  if (have !== [...keys].sort().join()) throw new HatchError(`${what} has fields that are not allowed`);
  return o as Record<string, unknown>;
}

const oneOf = <T extends string>(v: unknown, list: readonly T[], what: string): T => {
  if (typeof v !== "string" || !list.includes(v as T)) throw new HatchError(`${what} is not on the list`);
  return v as T;
};

function nameText(v: unknown): string {
  if (typeof v !== "string" || !/^[A-Za-z0-9 &'.,#()\-]{0,40}$/.test(v)) throw new HatchError("a name has characters that are not allowed");
  return v;
}

/** `stack` is how many W-9s went in. */
export function checkCards(raw: string, stack: number): Card[] {
  const { cards } = exactKeys(parse(raw), ["cards"], "the reply");
  if (!Array.isArray(cards) || cards.length !== stack) throw new HatchError("there has to be one card for each W-9");
  let before = "";
  return cards.map((c, i) => {
    const o = exactKeys(c, ["card", "name", "business", "type", "number", "address", "exempt_code", "flags"], "a card");
    // Labels count up and the cards are in alphabetical order, so neither can spell out a number.
    if (o.card !== `C${String(i + 1).padStart(2, "0")}`) throw new HatchError("a card has a bad label");
    const name = nameText(o.name), business = nameText(o.business);
    if (typeof o.exempt_code !== "string" || !/^([1-9]|1[0-3])?$/.test(o.exempt_code)) throw new HatchError("an exempt code is not on the list");
    // "Studio 54" is fine. Nine digits on one card are not.
    if ((name + business + o.exempt_code).replace(/\D/g, "").length > 4) throw new HatchError("a card has too many digits in it");
    if (!Array.isArray(o.flags)) throw new HatchError("card flags have the wrong shape");
    const flags = [...new Set(o.flags.map((f) => oneOf(f, FLAGS, "a flag")))].sort();
    const card = { card: o.card, name, business, type: oneOf(o.type, TYPES, "a business type"), number: oneOf(o.number, NUMBER, "a number status"),
      address: oneOf(o.address, ["ok", "missing"] as const, "an address status"), exempt_code: o.exempt_code, flags };
    const place = [name, business, card.type, card.number, card.address, card.exempt_code, ...flags].join("\n");
    if (place < before) throw new HatchError("the cards are out of order");
    before = place;
    return card;
  });
}

/** The back room only says that it's done, or which of the cards it couldn't use. The host reads the files itself. */
export function checkReceipt(raw: string, asked: string[]): Receipt {
  const top = parse(raw) as { ok?: unknown } | null;
  if (top?.ok === true) { exactKeys(top, ["ok"], "the receipt"); return { ok: true }; }
  const { ok, problems } = exactKeys(top, ["ok", "problems"], "the receipt");
  if (ok !== false || !Array.isArray(problems) || !problems.length) throw new HatchError("the receipt has the wrong shape");
  const left = new Set([...asked, "company"]);
  return { ok: false, problems: problems.map((p) => {
    const o = exactKeys(p, ["card", "problem"], "a problem");
    if (typeof o.card !== "string" || !left.delete(o.card)) throw new HatchError("a problem is about a card that was not in the plan");
    return { card: o.card, problem: oneOf(o.problem, PROBLEMS, "a problem") };
  }) };
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const NAME_COLUMNS = ["Business or Entity Name Line 1", "Business or Entity Name Line 2", "First Name", "Middle Name", "Last Name (Surname)", "Suffix"];

const WHO = /^(Form Type|Tax Year|(Payer|Recipient) .+)$/;

/**
 * A finished file against the approved plan, row by row: the same people, in the same order, with the right amount
 * in the right box and nothing in any other box or state column. The hatch can't tell whose number and address it is,
 * so the number is only checked for its shape.
 */
export function checkFile(text: string, form: string, year: number, want: { name: string; box: string; cents: number }[]): void {
  const [head = [], ...rows] = parseCsv(text);
  const same = rows.length === want.length && rows.every((cells, i) => {
    const at = (column: string) => cells[head.indexOf(column)] ?? "";
    const filled = head.map((h, k) => [h, cells[k]]).filter(([h, v]) => v && !WHO.test(h) && !(h === "2nd TIN Notice" && v === "N"));
    return cells.length === head.length && at("Form Type") === `1099-${form}` && at("Tax Year") === String(year)
      && letters(NAME_COLUMNS.map((c) => at(`Recipient ${c}`)).join("")) === letters(want[i].name)
      && /^(\d{3}-\d{2}-\d{4}|\d{2}-\d{7})$/.test(at("Recipient Taxpayer ID Number"))
      && filled.length === 1 && filled[0][0].startsWith(`Box ${parseInt(want[i].box)} -`) && /^\d+\.\d\d$/.test(filled[0][1]) && toCents(filled[0][1]) === want[i].cents;
  });
  if (!same) throw new HatchError(`1099-${form}.csv is not what was approved`);
}
