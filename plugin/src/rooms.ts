// Talks to OpenShell. Every private step starts with proveHouseRules(): if either room could do more than
// house-rules/ allows, nothing runs.

import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Ran = { code: number; out: string; err: string };
export type RoomCheck = { room: string; rule: string; result: string; detail: string };

export function run(cmd: string, args: string[], opts: { input?: string; timeoutMs?: number } = {}): Promise<Ran> {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    const out: Buffer[] = [], err: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 120_000);
    child.stdout.on("data", (d) => out.push(d));
    child.stderr.on("data", (d) => err.push(d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }); });
    child.stdin.on("error", () => {});
    child.stdin.end(opts.input ?? "");
  });
}

export class HouseRuleError extends Error {
  constructor(why: string, next = "Tell the owner.") { super(`Stopped, and no W-9 was touched. ${why} ${next}`); this.name = "HouseRuleError"; }
}

type Rule = "front-desk" | "back-room";
/** OpenClaw's OpenShell plugin names the agent's sandboxes oc-something. */
export const DESK_PREFIX = "oc-";
const IMAGE = "backroom/back-room:latest";

export class Rooms {
  home: string;
  /** The pretend company gets a room of its own, so trying things out never touches a real one. */
  backRoom: string;
  /** False only for the checks that run without an agent. */
  agent: boolean;
  constructor(home: string, pretend = false, agent = true) { this.home = home; this.backRoom = pretend ? "back-room-demo" : "back-room"; this.agent = agent; }

  async exists(name: string): Promise<boolean> {
    return (await run("openshell", ["sandbox", "get", name])).code === 0;
  }

  async list(): Promise<string[]> {
    const names: string[] = [];
    let page = "";
    do {
      const r = await run("openshell", ["sandbox", "list", "--output", "json", "--page-token", page]);
      if (r.code !== 0) throw new Error("OpenShell isn't answering. Is its gateway running?");
      const got = JSON.parse(r.out) as { sandboxes: { name: string }[]; next_page_token: string };
      names.push(...got.sandboxes.map((s) => s.name));
      page = got.next_page_token;
    } while (page);
    return names;
  }

  async openBackRoom(): Promise<void> {
    if (await this.exists(this.backRoom)) return;
    const r = await run("openshell", ["sandbox", "create", "--name", this.backRoom, "--from", IMAGE, "--policy", join(this.home, "rooms/back-room/policy.yaml"),
      "--no-auto-providers", "--no-tty", "--detach", "--", "sleep", "infinity"], { timeoutMs: 300_000 });
    if (r.code !== 0) throw new Error(`The back room didn't open: ${r.err.slice(-300)}`);
  }

  /** The live policy of one room against its house rule, and nobody let in from outside. A policy says nothing about that. */
  async check(room: string, rule: Rule): Promise<RoomCheck> {
    const [live, services] = await Promise.all([run("openshell", ["sandbox", "get", room, "--policy-only"]), run("openshell", ["service", "list", room, "--output", "json"])]);
    const stop = (detail: string) => ({ room, rule, result: "error", detail });
    if (live.code !== 0 || services.code !== 0) return stop("nobody could read its live rules");
    if ((JSON.parse(services.out) as { services: unknown[] }).services.length) return stop("it has a web service that outsiders can open");
    return this.prove(room, rule, live.out);
  }

  /** Anything but a clean "within_boundary" counts as a break. */
  async prove(room: string, rule: Rule, policy: string): Promise<RoomCheck> {
    const dir = mkdtempSync(join(tmpdir(), "house-rules-"));
    try {
      const file = join(dir, "policy.yaml");
      writeFileSync(file, policy, { mode: 0o600 });
      const r = await run("openshell-prover", ["check", file, "--boundary", join(this.home, "house-rules", `${rule}.yaml`), "--output", "json"]);
      const verdict = JSON.parse(r.out) as { result: string; reason?: string | null; counterexample?: Record<string, unknown> | null };
      const c = verdict.counterexample;
      const detail = c ? (c.domain === "network" ? `it can send ${c.method ?? "traffic"} to ${c.host}:${c.port}${c.path ?? ""}` : `${c.domain} ${c.access ?? ""} ${c.path ?? JSON.stringify(c)}`)
        : verdict.reason ?? verdict.result;
      const passed = r.code === 0 && verdict.result === "within_boundary";
      return { room, rule, result: passed ? "within_boundary" : verdict.result === "within_boundary" ? "error" : verdict.result, detail };
    } catch {
      return { room, rule, result: "error", detail: "the prover gave no answer" };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** Checks the back room, every room OpenClaw has open for the agent, and the policy it will give the next one. */
  async proveHouseRules(): Promise<RoomCheck[]> {
    const desks = (await this.list()).filter((n) => n.startsWith(DESK_PREFIX));
    // OpenClaw only opens the agent's room when the agent first needs it, and a missing room can't be checked.
    if (this.agent && !desks.length) throw new HouseRuleError("The agent has no OpenShell room, so nothing holds it in.",
      "NEXT: call exec with the command pwd, which opens it, then try again. If that was your last step already, tell the owner.");
    const next = readFileSync(join(this.home, "rooms/front-desk/policy.yaml"), "utf8");
    const checks = await Promise.all([this.check(this.backRoom, "back-room"), ...desks.map((d) => this.check(d, "front-desk")), this.prove("next front desk", "front-desk", next)]);
    const bad = checks.filter((c) => c.result !== "within_boundary");
    if (bad.length) throw new HouseRuleError(bad.map((b) => `The ${b.rule.replace("-", " ")} (${b.room}) breaks its house rule: ${b.detail}.`).join(" "));
    return checks;
  }

  async inBackRoom(args: string[], input = ""): Promise<Ran> {
    return run("openshell", ["sandbox", "exec", "-n", this.backRoom, "--no-login-shell", "--timeout", "120", "--", ...args], { input });
  }

  /** Sends the W-9 stack and the company details in, reads them there, returns whatever came back, unchecked. */
  async intake(deal: string, w9Dir: string, companyFile: string, pretend: boolean): Promise<{ raw: string; stack: number }> {
    const stack = readdirSync(w9Dir, { recursive: true }).filter((f) => String(f).toLowerCase().endsWith(".pdf")).length;
    if (!stack) throw new Error("There are no W-9 PDFs in the owner's folder.");
    await this.inBackRoom(["python3", "-c", "import os,shutil; shutil.rmtree('/vault/in',True); shutil.rmtree('/vault/out',True); os.makedirs('/vault/in',0o700)"]);
    for (const src of [w9Dir, companyFile]) {
      const up = await run("openshell", ["sandbox", "upload", this.backRoom, src, "/vault/in", "--no-git-ignore"]);
      if (up.code !== 0) throw new Error("A file didn't reach the back room.");
    }
    const r = await this.inBackRoom(["python3", "/opt/backroom/intake.py", deal, ...(pretend ? ["--pretend-numbers"] : [])]);
    if (r.code !== 0) throw new Error("Reading the W-9s failed inside the back room."); // its error text stays inside
    return { raw: r.out, stack };
  }

  async build(deal: string, year: number, rows: { card: string; form: string; box: string; cents: number }[]): Promise<string> {
    const clean = rows.map(({ card, form, box, cents }) => ({ card, form, box, cents }));
    return (await this.inBackRoom(["python3", "/opt/backroom/build.py"], JSON.stringify({ deal, year, rows: clean }))).out;
  }

  /** A finished file, as text, still unchecked. */
  async finished(file: string): Promise<string> {
    const r = await this.inBackRoom(["cat", `/vault/out/${file}`]);
    if (r.code !== 0) throw new Error(`${file} didn't come out of the back room.`);
    return r.out;
  }
}
