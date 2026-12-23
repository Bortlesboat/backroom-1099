// Grades a finished job against the pretend company's answer key.
//
//   node check/grade.ts [RECEIPT.json]     (default: the newest one)

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Decision, Plan } from "../plugin/src/filing.ts";
import type { Card } from "../plugin/src/hatch.ts";
import { answers, owner } from "./demo.ts";
import { score } from "./score.ts";

const folder = join(owner, "receipts");
const file = process.argv[2] ?? join(folder, readdirSync(folder).sort().pop() ?? "none");
const receipt = JSON.parse(readFileSync(file, "utf8")) as { result: Plan; cards: Card[]; entries: Decision[] };
const { vendors } = answers;

const s = score(receipt.result, vendors, (c) => receipt.cards.find((x) => x.card === c)?.name ?? "?");
console.log(`${s.right} of ${s.of} payees right. ${s.formsRight} of ${s.formsExpected} forms right, ${s.extraForms} extra.`);
for (const w of s.wrong) console.log(`- ${w.vendor}: should be ${w.expected}, got ${w.got}`);
const kinds = vendors.filter((v) => receipt.entries.find((e) => e.names.includes(v.names_in_books[0]))?.kind !== v.kind);
if (kinds.length) console.log(`Kind differs from the key: ${kinds.map((v) => `${v.vendor} (${receipt.entries.find((e) => e.names.includes(v.names_in_books[0]))?.kind}, key says ${v.kind})`).join(", ")}`);
