// Stands in for `claude remote-control` in connections.test.ts, and for the sessions it starts. It draws a screen with a
// link and a count, as Claude Code does. A key in its console does what claude.ai or the internet would do: "t" starts a
// thread, "x" ends the program with an error. Ctrl+C ends it with its threads. `claude auth status` answers account.json.
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const { HOME, TMUX_PANE } = process.env;
const args = process.argv.slice(2);
if (args[0] === "auth") {
  const file = join(HOME, "account.json");
  if (existsSync(file)) process.stdout.write(readFileSync(file, "utf8"));
  process.exit(existsSync(file) ? 0 : 1);
}
const thread = args.includes("--sdk-url");
if (!TMUX_PANE || (args[0] !== "remote-control" && !thread)) process.exit(1);

const dir = join(HOME, ".claude", "sessions");
const path = join(dir, `${process.pid}.json`);
mkdirSync(dir, { recursive: true });
const tmux = execFileSync("tmux", ["display-message", "-p", "-t", TMUX_PANE, "#{session_name}:#{window_id}.#{pane_id}"], { encoding: "utf8" }).trim();
/** Both keep a session file, and both name the terminal of the program in it. */
function keepFile(more) {
  const now = Date.now();
  writeFileSync(path, JSON.stringify({ pid: process.pid, sessionId: randomUUID(), cwd: process.cwd(), startedAt: now, statusUpdatedAt: now, status: "idle", tmux, ...more }));
}
const leave = (code) => {
  rmSync(path, { force: true });
  process.exit(code);
};
process.on("SIGTERM", () => leave(0));

if (thread) {
  // The one that is ready for a first message has none yet, and a name that Claude Code made up.
  keepFile({ kind: "remote", entrypoint: "remote-control", ...(args.includes("--ready") ? { name: "work-1a" } : { name: "Fix the login page", status: "busy", promptedAt: Date.now() }) });
  setInterval(() => {}, 60_000);
} else {
  appendFileSync(join(HOME, "started.log"), `${JSON.stringify(args)}\n`);
  keepFile({ kind: "interactive", entrypoint: "cli", name: "work-2b" });
  const threads = [];
  const start = (...more) =>
    threads.push(spawn(process.execPath, [fileURLToPath(import.meta.url), "--print", "--sdk-url", "https://claude.invalid/x", "--session-id", `cse_01Thread${threads.length}`, ...more], { argv0: "claude", stdio: "ignore" }));
  const draw = (text) => process.stdout.write(`\x1b[2J\x1b[H${text.replaceAll("\n", "\r\n")}`);
  const connected = () => draw(`Continue coding in the Claude mobile app or https://claude.ai/code?environment=env_01StandIn\nCapacity: ${threads.length}/32\n`);
  const connect = () => {
    start("--ready");
    connected();
  };
  process.stdin.setRawMode(true);
  let asks = existsSync(join(HOME, "asks"));
  process.stdin.on("data", (keys) => {
    for (const key of keys.toString("utf8")) {
      if (key === "\u0003" || key === "x") {
        for (const t of threads) t.kill("SIGTERM");
        if (key === "x") draw("Error: Remote Control is disabled by your organization's policy.\n");
        setTimeout(() => leave(key === "x" ? 1 : 0), 200);
      } else if (asks && key === "y") {
        asks = false;
        rmSync(join(HOME, "asks"));
        connect();
      } else if (!asks && key === "t") {
        start();
        connected();
      }
    }
  });
  if (asks) draw("Enable Remote Control? (y/n) ");
  else connect();
}
