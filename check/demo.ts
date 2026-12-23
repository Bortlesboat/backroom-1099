// The pretend company the checks run on. It has its own back room and its own folder.

import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Desk } from "../plugin/src/desk.ts";
import type { Answer } from "./score.ts";

export const home = fileURLToPath(new URL("..", import.meta.url)).replace(/[\\/]$/, "");
export const owner = join(homedir(), "BackRoom-demo");
export const answers = JSON.parse(readFileSync(join(home, "mock", "company", "answers.json"), "utf8")) as { vendors: Answer[]; numbers: { vendor: string; number: string }[] };
export const demoDesk = () => new Desk({ home, owner, pretendNumbers: true }, false); // no agent works in these checks
