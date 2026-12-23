// Runs the whole job through the real rooms with the answer key making the decisions instead of an agent.
// If this fails, the problem is in the rooms or the tools, not in the model.

import { answers, demoDesk } from "./demo.ts";
import { asLines, perfectEntries, score } from "./score.ts";

const desk = demoDesk(), started = Date.now();
const cards = await desk.w9Cards(), lines = asLines(perfectEntries(answers.vendors, cards));
desk.checkFiling(lines);
desk.checkFiling(lines); // anything it asks about twice stands
const { id, plan, text } = desk.checkFiling(`limit | ${desk.rules.limits.general}`);
if (!id || !plan) { console.log(text); process.exit(1); }
console.log(`${text.split("\n\nPlan ")[0]}\n\nWhat the owner is asked:\n${desk.approvalText(id)}\n`);
console.log((await desk.buildFiling(id)).split("\n")[0]);
const s = score(plan, answers.vendors, (c) => cards.find((x) => x.card === c)!.name);
console.log(`\n${s.right} of ${s.of} payees right, ${s.formsRight} of ${s.formsExpected} forms, ${s.extraForms} extra. ${((Date.now() - started) / 1000).toFixed(1)} seconds.`);
process.exitCode = s.right === s.of ? 0 : 1;
