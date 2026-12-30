// Stands in for Claude Code in live.test.ts. It draws a prompt box, keeps a session file as Claude Code does, and knows
// /rename, /remote-control, --name, --resume, and Ctrl+S, which sets the typed words aside. Anything else typed into it
// is a message, and lands in to-claude.log. The message "ask me" makes it ask for permission; answers.log has the answer.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { HOME, TMUX_PANE } = process.env;
if (!TMUX_PANE) process.exit(1); // the app asks `claude auth status` and the like: no answer
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
appendFileSync(join(HOME, "started.log"), `${JSON.stringify(args)}\n`);

const dir = join(HOME, ".claude", "sessions");
const path = join(dir, `${process.pid}.json`);
mkdirSync(dir, { recursive: true });
const tmux = execFileSync("tmux", ["display-message", "-p", "-t", TMUX_PANE, "#{session_name}:#{window_id}.#{pane_id}"], { encoding: "utf8" }).trim();
const file = {
  pid: process.pid,
  sessionId: option("--resume") ?? randomUUID(),
  cwd: process.cwd(),
  startedAt: Date.now(),
  kind: "interactive",
  entrypoint: "cli",
  name: option("--name") ?? "work-1a",
  status: "idle",
  statusUpdatedAt: Date.now(),
  tmux,
};
const save = () => writeFileSync(path, JSON.stringify(file));

let typed = "";
let aside = "";
const rule = "─".repeat(60);
const asking = () => file.status === "waiting";
function draw() {
  const hint = aside ? "draft stashed" : "";
  const mark = typed ? " " : "❯";
  const question = asking() ? ` Do you want to proceed?\r\n ${mark} 1. Yes\r\n   2. No\r\n` : "";
  // An open question takes the place of the prompt box, unless words wait in it.
  const box = asking() && !typed ? "" : `\x1b[39m❯\u00a0${typed}\r\n${rule}\r\n  ⏵⏵ auto mode on\r\n`;
  process.stdout.write(`\x1b[2J\x1b[H${question}${hint.padStart(60)}\r\n── ${file.name} ─\r\n${box}`);
}

function is(status, waitingFor) {
  Object.assign(file, { status, waitingFor, statusUpdatedAt: Date.now() });
  save();
  draw();
}

/** Without words in the box, a question takes the keys. */
function answer(c) {
  if (c !== "\r" && c !== "\u001b") return;
  appendFileSync(join(HOME, "answers.log"), c === "\r" ? "yes\n" : "no\n");
  is("idle");
}

function enter(line) {
  if (line.startsWith("/rename ")) file.name = line.slice("/rename ".length).trim();
  else if (line.trim() === "/remote-control") file.bridgeSessionId = "session_01StandIn";
  else if (line.trim()) appendFileSync(join(HOME, "to-claude.log"), `${line}\n`);
  if (line === "ask me") {
    is("busy");
    setTimeout(() => is("waiting", "permission prompt"), 600);
  }
  save();
}

process.stdin.setRawMode(true);
process.stdin.on("data", (chunk) => {
  for (const c of chunk.toString("utf8")) {
    if (asking() && !typed) answer(c);
    else if (c === "\u0015") typed = "";
    else if (c === "\u0013") [typed, aside] = typed ? ["", typed] : [aside, ""];
    else if (c === "\r") {
      const line = typed;
      // Words come back by themselves; a command waits for Ctrl+S, as in Claude Code.
      const back = aside && !/^[/!]/.test(aside);
      [typed, aside] = back ? [aside, ""] : ["", aside];
      enter(line);
    } else if (c >= " ") typed += c;
  }
  draw();
});
process.on("SIGTERM", () => {
  rmSync(path, { force: true });
  process.exit(0);
});
save();
draw();
