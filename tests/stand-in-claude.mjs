// Stands in for Claude Code in live.test.ts. It draws a prompt box, keeps a session file as Claude Code does, and knows
// /rename, /remote-control, --name, --resume, and Ctrl+S, which sets the typed words aside. Anything else typed into it
// is a message, and lands in to-claude.log. The message "ask me" makes it ask for permission, and "ask me what" a question;
// answers.log has the answer. "work" keeps it busy until "stop". "break" damages its session file. Its files are in the
// config folder CLAUDE_CONFIG_DIR names, as another account's are, and an account is signed in once that folder has a file
// signed-in.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const { HOME, TMUX_PANE } = process.env;
const config = process.env.CLAUDE_CONFIG_DIR ?? join(HOME, ".claude");
const args = process.argv.slice(2);
if (args[0] === "auth" && existsSync(join(config, "signed-in"))) {
  console.log(JSON.stringify({ loggedIn: true }));
  process.exit(0);
}
if (!TMUX_PANE) process.exit(1); // the app asks `claude auth status` and the like: no answer
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
appendFileSync(join(HOME, "started.log"), `${JSON.stringify(args)}\n`);

const dir = join(config, "sessions");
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
let damaged = false; // Claude Code can't read such a file, so it never writes to it again
const save = () => damaged || writeFileSync(path, JSON.stringify(file));

// Your phone, as Claude Code 2.1.358 treats it. The file account says who is signed in, and phone.json is what claude.ai
// shows: a name for each session there. A conversation that another account had there is held back from then on: only the
// name the process starts with gets there, as --remote-control=<name>, and no /rename.
const conversation = join(config, "projects", file.cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${file.sessionId}.jsonl`);
const text = (p, or) => (existsSync(p) ? readFileSync(p, "utf8") : or);
const account = () => text(join(HOME, "account"), "one").trim();
const shown = () => JSON.parse(text(join(HOME, "phone.json"), "{}"));
const show = (names) => writeFileSync(join(HOME, "phone.json"), JSON.stringify(names));
const times = () => text(conversation, "").split("\n").filter((l) => l.includes('"bridge-session"')).map((l) => JSON.parse(l));
/** Without a message there is no conversation to write to yet. */
const note = (...entries) => existsSync(conversation) && appendFileSync(conversation, entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
const ran = (command, args) => ({ type: "system", subtype: "local_command", content: `<command-name>${command}</command-name>\n<command-args>${args}</command-args>`, timestamp: new Date().toISOString() });
let owner = null; // the account that has it on the phone now
let held = false;

function connect(name) {
  const last = times().at(-1);
  owner = account();
  held = times().some((t) => t.noHistoryBackfill || (t.ownerAccountUuid && t.ownerAccountUuid !== owner));
  const names = shown();
  // The session it was there before, if that is still this account's.
  const back = last?.bridgeSessionId && last.ownerAccountUuid === owner ? last.bridgeSessionId : null;
  const count = Number(text(join(HOME, "phone-count"), "0")) + (back ? 0 : 1);
  writeFileSync(join(HOME, "phone-count"), String(count));
  const id = back ?? `cse_0${count}StandIn`;
  if (!back) show({ ...names, [id]: name ?? (held ? `Chat on ${process.env.CLAUDE_REMOTE_CONTROL_SESSION_NAME_PREFIX ?? "ip-192-168-1-2"}` : file.name) });
  file.bridgeSessionId = id.replace("cse_", "session_");
  note({ type: "bridge-session", bridgeSessionId: id, ...(held ? { noHistoryBackfill: true } : {}), ownerAccountUuid: owner }, { type: "system", subtype: "bridge_status", content: "/remote-control is active", timestamp: new Date().toISOString() });
}

function leave() {
  const { [file.bridgeSessionId.replace("session_", "cse_")]: _, ...rest } = shown();
  show(rest);
  delete file.bridgeSessionId;
}

function rename(name) {
  file.name = name;
  note({ type: "custom-title", customTitle: name }, { type: "agent-name", agentName: name });
  if (file.bridgeSessionId && !held) show({ ...shown(), [file.bridgeSessionId.replace("session_", "cse_")]: name });
}

// Another account signed in: it is off the phone, and its conversation says nothing of that.
setInterval(() => {
  if (!file.bridgeSessionId || account() === owner) return;
  leave();
  save();
}, 100);

let typed = "";
let aside = "";
const rule = "─".repeat(60);
const asking = () => file.status === "waiting";
const PERMISSION = { tool: "Bash", input: { command: "make" }, waitingFor: "permission prompt", title: "Do you want to proceed?", choices: ["Yes", "No"] };
const FORM = { questions: [{ question: "May I push it?", options: [{ label: "Push" }, { label: "Hold" }] }] };
const QUESTION = { tool: "AskUserQuestion", input: FORM, waitingFor: "input needed", title: "May I push it?", choices: ["Push", "Hold"] };
let open = PERMISSION; // what it asks, or asked last
function draw() {
  const hint = aside ? "draft stashed" : "";
  const mark = typed ? " " : "❯";
  const question = asking() ? ` ${open.title}\r\n ${mark} 1. ${open.choices[0]}\r\n   2. ${open.choices[1]}\r\n` : "";
  // An open question takes the place of the prompt box, unless words wait in it.
  const box = asking() && !typed ? "" : `\x1b[39m❯\u00a0${typed}\r\n${rule}\r\n  ⏵⏵ auto mode on\r\n`;
  process.stdout.write(`\x1b[2J\x1b[H${question}${hint.padStart(60)}\r\n── ${file.name} ─\r\n${box}`);
}

function is(status, waitingFor) {
  Object.assign(file, { status, waitingFor, statusUpdatedAt: Date.now() });
  save();
  draw();
}

/** Its permission hook notes what it asks. The conversation has the call of a question at once, and that of a tool later. */
function ask(what) {
  open = what;
  const notes = join(HOME, ".claude-control-room", "permissions");
  mkdirSync(notes, { recursive: true });
  writeFileSync(join(notes, `${file.sessionId}.json`), JSON.stringify({ tool_name: what.tool, tool_input: what.input }));
  if (what === QUESTION) note({ type: "assistant", message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: "ask", name: what.tool, input: what.input }] }, timestamp: new Date().toISOString() });
  is("waiting", what.waitingFor);
}

/** Without words in the box, a question takes the keys. */
function answer(c) {
  const said = open === QUESTION ? (/[12]/.test(c) ? c : null) : { "\r": "yes", "\u001b": "no" }[c];
  if (!said) return;
  appendFileSync(join(HOME, "answers.log"), `${said}\n`);
  const at = new Date().toISOString();
  if (open === QUESTION) note({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "ask", content: said }] }, timestamp: at }, { type: "system", subtype: "turn_duration", timestamp: at });
  is("idle");
}

function enter(line) {
  if (line.startsWith("/rename ")) {
    rename(line.slice("/rename ".length).trim());
    note(ran("/rename", file.name));
  } else if (line.trim() === "/remote-control off" && file.bridgeSessionId) {
    leave();
    note({ type: "bridge-session", bridgeSessionId: "" }, ran("/remote-control", "off"));
  }
  // A second one opens a menu, which takes the keys: a test then finds the command among the messages.
  else if (line.trim() === "/remote-control" && !file.bridgeSessionId) connect(null);
  else if (line.trim()) appendFileSync(join(HOME, "to-claude.log"), `${line}\n`);
  if (line === "ask me" || line === "ask me what") {
    is("busy");
    setTimeout(() => ask(line === "ask me" ? PERMISSION : QUESTION), 600);
  }
  if (line === "break") {
    is("busy");
    appendFileSync(path, "}");
    damaged = true;
    is("idle");
  }
  if (line === "work") is("busy");
  if (line === "stop") is("idle");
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
if (option("--name") && existsSync(conversation)) rename(file.name);
save();
draw();
// It connects a moment after it started: with the name for the phone, or by itself when it ended while it was there.
const forPhone = args.find((a) => a.startsWith("--remote-control="))?.slice("--remote-control=".length);
if (forPhone || times().at(-1)?.bridgeSessionId) {
  setTimeout(() => {
    connect(forPhone ?? null);
    save();
  }, 400);
}
