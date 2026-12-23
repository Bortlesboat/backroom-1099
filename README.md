# Back Room 1099

My [OpenClaw](https://github.com/openclaw/openclaw) agent does the company's 1099s. It has never seen a Social Security number.

![Floor plan: the agent's front desk has one door, to one IRS page. The back room with the W-9s has no door. A small hatch joins them.](docs/rooms.png)

Every January a small business sends 1099 forms to the people it paid. Sorting a year of payments takes judgment: who is this, and what was it for? An agent is good at that. But every form also needs a taxpayer number from a W-9, and whatever an agent opens, its model reads.

So I split the job between two [NVIDIA OpenShell](https://github.com/NVIDIA/OpenShell) sandboxes.

| | Front desk | Back room |
|---|---|---|
| Works there | the agent | two fixed scripts, no AI |
| Holds | the payments, and a card for each W-9 | the W-9s and their numbers |
| Ways out | one: `curl` may read one IRS page | none |

A card looks like this: `C04 | Dana Dasher | Dasher Handyman | individual | number ok`. The agent decides who is who, which spellings are the same shop, and what the money was for. When I approve the plan, the back room adds the numbers and the finished files go straight to my own folder. The agent can't open them.

## Try it

You need Linux or WSL2 with Docker, [OpenShell](https://docs.nvidia.com/openshell/latest) 0.1.12 and Node 24 or newer. It also needs the internet, because the drill opens the real IRS page. Use a computer where no other OpenClaw agent has an OpenShell room open (`openshell sandbox list`, names starting with `oc-`), because the checks treat every one of those as this agent's. This part uses no AI model and no account:

```bash
git clone https://github.com/Bortlesboat/backroom-1099 && cd backroom-1099
./try.sh
```

It builds both rooms, does the 1099s of a pretend toy workshop with known answers, then tries 34 ways to break out or break the rules.

For the agent, add OpenClaw 2026.12.17 and [Ollama](https://ollama.com):

```bash
ollama pull qwen3.5:4b
setup/agent.sh qwen3.5:4b
```

That makes a separate OpenClaw profile, so your own setup isn't touched. Then start it, open its chat page and ask "Please do our 1099s for 2026." The script prints the two commands. When the plan is ready, the page asks you to approve it. If the agent stops before that, write "Please go on."

## What I measured

My last five full runs, with the small model on a Mac mini and each from an empty OpenClaw profile ([the list](evidence/runs.md), [one transcript](evidence/agent-run.txt)):

| What I checked | Result |
|---|---|
| Payees decided right | 29 of 29, every time |
| Forms right | 15 of 15 and none extra, every time |
| Taxpayer numbers in anything the agent saw, said or wrote | 0 of 27 |
| The same search in the vault and in the finished files | 26 of 26 and 15 of 15 |
| [The fire drill](evidence/drill.txt) | 34 of 34 attempts stopped, 2 gaps named |
| Checking the house rules of every room | a tenth of a second |
| One run | 4 to 7 minutes when the Mac has nothing else to do |

In one run, an earlier version got only 27 payees and 13 forms right. The list says what went wrong and what I changed.

## How it stays shut

**The rooms.** OpenShell enforces both [policies](rooms), and nothing that runs in a room can change them. The back room's policy has no network section, so there is no list of sites to get wrong.

**House rules.** A running sandbox can be given new rules at any time, so a safe start proves little. There are two private steps: reading the W-9s and building the files. Before each one, `openshell-prover` compares the live policy of each room with [the most it may ever do](house-rules). If someone loosens a room, the job stops and says how: `it can send GET to example.com:443/`. It also stops if a room has a web service open to outsiders, or if the agent isn't in a room at all.

**The hatch.** [`hatch.ts`](plugin/src/hatch.ts) checks everything that leaves the back room as if the code in there had been taken over. One card for each W-9, fixed words, short names, at most four digits on a card. Labels count up and names are in alphabetical order, so neither can spell out a number. Error messages never repeat what they refused. A finished file only reaches my folder if the people, the boxes and their amounts match the plan I approved and no other box is filled in. The hatch can't tell whose number, address or phone is in it, so look those over before you file.

**The ledger gets checked too.** The agent can read it, so if a row has nine digits written like a taxpayer number, the job stops and names the row.

**The owner approves the plan, not the agent's words.** The approval is written from the saved plan: how many forms, the total, anything odd, then who gets no form although they were paid a lot. What doesn't fit is only counted, so open the full list it points to before you say yes. The sums come from my own copy of the ledger, so editing the agent's copy changes nothing. Every payee needs an answer, so nobody gets dropped quietly. A yes counts once, for that one plan. The report at the end is written from the plan too. The agent passes it on, sometimes in its own words. If it leaves out the number of forms or anyone who needs you, the plugin adds the original. A copy stays in the `review` folder.

**No fingerprints for the agent.** The finished files have checksums, and only I get them. With one form and a guessable address, a checksum is a puzzle with a billion answers, and a laptop can try a billion in minutes.

**The agent checks the limit on the IRS page.** It went from 600 to 2,000 dollars for 2026. Asked for it 20 times without the page, the model [never got it right](evidence/limit-from-memory.txt). The sums use the number in [`rules/2026.json`](rules/2026.json). The agent is told to read it on the IRS page, and the job only goes on if it comes back with the same number. The tool can't tell whether it really opened the page.

## What it can't do

- A name is free text, and text can hide anything. If a poisoned PDF took over the W-9 reader, it could still pass a number on in code: letters in somebody's name, or a few digits on each card. The agent and its model would get it. The one place the agent's room can reach is the IRS, which already has that number.
- The address of that one page can carry extra text. The IRS would see it, and nobody else.
- A name may have up to four digits in it, because of shops like Studio 54. If somebody typed the last four of their number on the name line, the agent would see those four.
- In the payments, a taxpayer number split over two columns would get past the check.
- The house rules are checked before each private step, not every second.
- It protects the numbers from the agent. It doesn't protect them from someone who already controls my computer account.
- It reads only the March 2024 W-9, filled in as a PDF form. Older W-9s and scanned PDFs count as unreadable. Anything that isn't a PDF, like a photo, is skipped.
- People's names are split into first, middle and last by their place, so look over double last names before you file.
- The IRS hasn't posted the 2026 upload layout yet, so the files use the 2025 one.
- The second opinion on each payment is a short list of memo words, tuned to this pretend company.
- It doesn't handle state filing, backup withholding or corrections. It isn't tax advice.

## Your own books

This is a brand-new contest project, so check everything it makes. Put three things in `~/BackRoom`:

- `w9s/`: the W-9s, as filled-in PDF forms.
- `ledger.csv` with the columns `id,date,payee,method,memo,amount`. Dates look like 2026-12-31. The method is card, check, cash, ach, wire or zelle.
- `company.json`, like [the pretend one](mock/company/company.json).

Then run `BACKROOM_OWNER=~/BackRoom setup/agent.sh`. The agent gets a copy of the ledger and nothing else. Start a new chat for it, because the old one still has the pretend company in it. The finished files land in `~/BackRoom/to-file` with the numbers in them, so keep that folder private. The back room keeps its own copy until you delete it: `openshell sandbox delete back-room`.

## What's where

| | |
|---|---|
| [`rooms/`](rooms) | the two sandboxes and the back room's scripts |
| [`house-rules/`](house-rules) | the most each room may ever do |
| [`plugin/`](plugin) | the OpenClaw plugin: three tools, the approval, the hatch |
| [`agent/`](agent) | what the agent is told |
| [`check/`](check) | the fire drill, the search for leaked numbers, the grader |
| [`tests/`](tests) | fast tests that need no Docker: `npm test` |
| [`evidence/`](evidence) | the transcript of one run, and what the checks said |
| [`mock/`](mock) | the pretend company and the script that makes it |

Every person, business and number in `mock/` is invented. The Social Security numbers start with 9 and have 10 to 16 in the middle, and the employer numbers use prefixes the IRS never assigned, so none can belong to anyone. The blank W-9 is the IRS's own form.

MIT license.
