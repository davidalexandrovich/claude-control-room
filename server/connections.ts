// Folders on this Mac where projects on claude.ai can run their threads. Such a thread is a Claude Code session that
// `claude remote-control` starts when claude.ai asks for one, so that program has to run in the folder all the time.
// Control Room keeps it running: on its own tmux server, so it goes on when the app quits, and started again when it
// stops by itself. Only your click connects a folder.
import { randomBytes } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { isConnectionName } from "../shared/hosted.ts";
import type { ActionResult, Connection, ConnectionState } from "../shared/types.ts";
import { readAccount } from "./account.ts";
import { folderSetting } from "./config.ts";
import { stopConsole } from "./console.ts";
import { folderNames } from "./folders.ts";
import { gitInfo } from "./git.ts";
import { accountByDir } from "./homes.ts";
import { type HostedPane, hostedPanes, screenLines, startConnection, tmux, tmuxReady } from "./hosted.ts";
import { memoryOf } from "./memory.ts";
import type { Monitor } from "./monitor.ts";
import { pace } from "./pace.ts";
import { APP_DIR } from "./paths.ts";
import { basename, isAlive, isClaudeComm, type ProcRow, run, sleep } from "./proc.ts";
import { bridgeIdIn, remoteUrl } from "./remote.ts";
import type { SessionFile } from "./session-files.ts";
import { MapFile } from "./store-file.ts";

interface Saved {
  cwd: string;
  account: string | null; // the config folder of another account; null for the usual one
  email: string | null; // who was signed in there when you connected the folder
  worktrees: boolean; // each session gets a git worktree of its own
  folder: string | null; // the project in Control Room that its sessions go in: a folder in the code (folders.ts)
  on: boolean;
  at: number; // when you connected it first, for the order of the list
}

function isSaved(v: unknown): v is Saved {
  const c = v as Partial<Saved> | null;
  return !!c && typeof c === "object" && typeof c.cwd === "string" && typeof c.on === "boolean" && typeof c.worktrees === "boolean" && typeof c.at === "number";
}

const saved = new MapFile<Saved>(join(APP_DIR, "connections.json"), isSaved);

/** How a connection's program is doing. It is read off its tmux session, so it is not saved. */
interface Now {
  state: ConnectionState;
  since: number;
  detail: string | null;
  retryAt: number | null;
  tries: number; // how often in a row it stopped soon
  startedAt: number; // when Control Room started it last; 0 when it ran already, or not yet
  readAt: number; // when its screen was read last
  busy: boolean; // being started or stopped
  movedAt: number; // when the last start or stop was done
}

const states = new Map<string, Now>(); // by connection

function nowOf(id: string): Now {
  let n = states.get(id);
  if (!n) states.set(id, (n = { state: "starting", since: Date.now(), detail: null, retryAt: null, tries: 0, startedAt: 0, readAt: 0, busy: false, movedAt: 0 }));
  return n;
}

function set(n: Now, state: ConnectionState, detail: string | null = null, retryAt: number | null = null): void {
  if (n.state !== state) n.since = Date.now();
  Object.assign(n, { state, detail, retryAt });
}

const consoleOf = (id: string) => `crp-${id}`;

// A second copy, to try a change beside the app you use, starts nothing by itself: that app may run it already.
const RESTARTS = !process.env.CONTROL_ROOM_DIR;
const WAITS = [10, 30, 120, 300, 900].map((s) => s * 1000); // before each new start in a row
const LASTED_MS = 10 * 60_000; // connected for this long, it counts as a start that worked
const BY_HAND = [0, 130]; // how it exits after Ctrl+C in its console

const BUSY = "It is starting or stopping. Try again in a moment.";

const waitFor = (tries: number) => WAITS[Math.min(tries, WAITS.length - 1)];

/**
 * Pure: how `claude remote-control` is doing, by its screen. Connected, it shows its link and how many sessions it has
 * room for. Spaces don't count, because a narrow console breaks a line anywhere.
 */
export function readScreen(screen: string, ageMs: number): "starting" | "connected" | "reconnecting" | "asks" {
  const text = screen.replace(/\s+/g, "");
  const last = (what: RegExp) => [...text.matchAll(what)].at(-1)?.index ?? -1;
  const link = last(/https:\/\/claude\.ai\/code[/?]\w|Capacity:\d+\/\d+/g);
  if (last(/Reconnecting/gi) > link) return "reconnecting";
  if (link >= 0) return "connected";
  // It asks the first time whether you want Remote Control, and whether you trust the folder.
  return /\(y\/n\)|❯\d\./.test(text) || ageMs > 15_000 ? "asks" : "starting";
}

/** Pure: why the program ended: its last words, without the lines it shows while all is well. */
export function lastWords(screen: string[], exitCode: number | null): string {
  const usual = /^Pane is dead|claude\.ai\/code|Capacity: |QR code|spawn mode|New sessions will/;
  const words = screen.map((l) => l.replace(/[─│╭╮╰╯]+/g, " ").replace(/\s+/g, " ").trim()).filter((l) => l && !usual.test(l));
  const error = words.findLastIndex((l) => /^error\b/i.test(l));
  if (words.length) return words.slice(error < 0 ? -2 : error).join(" ").slice(0, 240);
  if (exitCode === 69) return "claude.ai did not accept the connection.";
  return exitCode === 4 ? "It lost the line to claude.ai for too long." : `It stopped${exitCode === null ? "" : ` with code ${exitCode}`}.`;
}

/** One start or stop at a time. The look at each connection leaves it alone meanwhile. */
async function alone<T>(id: string, work: (n: Now) => Promise<T>): Promise<T> {
  const n = nowOf(id);
  n.busy = true;
  try {
    return await work(n);
  } finally {
    n.busy = false;
    n.movedAt = Date.now();
  }
}

/** Starts its program. What it needs from you, or that it is connected, shows on its screen a moment later. */
function start(id: string, c: Saved, byClick: boolean): Promise<ActionResult> {
  return alone(id, async (n) => {
    const failed = (why: string, retryAt: number | null = null): ActionResult => {
      set(n, "stopped", why, retryAt);
      return { ok: false, message: why };
    };
    n.startedAt = Date.now();
    set(n, "starting");
    if (byClick) {
      n.tries = 0;
      await saved.set(id, c);
    }
    if (!folderSetting(c.cwd)) return failed(`Its folder is gone: ${c.cwd}`);
    const account = c.account ? accountByDir(c.account) : null;
    if (c.account && !account) return failed("Its account is not in Settings any more.");
    // Claude Code ends the program when you sign in to another account. That one gets the folder only by your click.
    const { email } = await readAccount(account);
    if (byClick) await saved.set(id, { ...c, email });
    else if (c.email && email && email !== c.email) return failed(`You are signed in as ${email} now. Connect it again to use it with that account.`);
    await stopConsole(consoleOf(id)); // what is left of its last run
    const r = await startConnection(consoleOf(id), c.cwd, account, c.worktrees);
    return r.ok ? r : failed(r.message, RESTARTS ? Date.now() + waitFor(n.tries++) : null);
  });
}

/** Stops its program with Ctrl+C, as you would: Claude Code can then bring its sessions back when it starts again. */
function stop(id: string): Promise<void> {
  return alone(id, async (n) => {
    await saved.set(id, { ...saved.get(id)!, on: false }); // first: if the app quits in the middle, it does not start again
    const pane = async () => (await hostedPanes())?.find((p) => p.name === consoleOf(id)) ?? null;
    const ended = async (ms: number) => {
      for (const until = Date.now() + ms; Date.now() < until; await sleep(250)) if ((await pane())?.ended !== false) return true;
      return false;
    };
    const p = await pane();
    // The second one is for a question whether you mean it.
    for (let i = 0; i < 2 && p && !p.ended; i++) {
      await tmux(["send-keys", "-t", `=${p.name}:`, "C-c"]);
      if (await ended(5_000)) break;
    }
    if (p) await stopConsole(p.name);
    for (let i = 0; i < 20 && p && !p.ended && isAlive(p.pid); i++) await sleep(250);
    set(n, "off");
  });
}

/**
 * Looks how each connection's program is doing, and starts one again that stopped. `at` is when the panes were read;
 * null panes: tmux could not say.
 */
export async function followConnections(panes: HostedPane[] | null, at: number): Promise<void> {
  if (panes) await Promise.all(saved.entries().map(([id, c]) => follow(id, c, panes.find((p) => p.name === consoleOf(id)) ?? null, at).catch(() => {})));
}

async function follow(id: string, c: Saved, pane: HostedPane | null, at: number): Promise<void> {
  const n = nowOf(id);
  const now = Date.now();
  if (n.busy || n.movedAt >= at) return; // it started or stopped since, so this pane is an old one
  if (!c.on) {
    // The app quit while it was stopping.
    if (pane && RESTARTS) void stop(id).catch(() => {});
    else set(n, "off");
    return;
  }
  if (pane && !pane.ended) {
    if (n.state === "connected" && now - n.readAt < pace(10_000)) return;
    const screen = await screenLines(pane.name, 100);
    if (n.busy) return; // you clicked meanwhile
    set(n, readScreen(screen.join("\n"), now - pane.createdAt));
    if (!n.readAt && !n.startedAt) n.since = pane.createdAt; // it ran before the app started
    n.readAt = now;
    if (n.state === "connected" && now - n.since > LASTED_MS) n.tries = 0;
    return;
  }
  if (n.state !== "stopped") {
    if (pane && BY_HAND.includes(pane.exitCode ?? -1)) {
      await saved.set(id, { ...c, on: false });
      return set(n, "off");
    }
    const why = pane && lastWords(await screenLines(pane.name, 100, 20), pane.exitCode);
    if (n.busy) return;
    // Without even its tmux session, the Mac restarted: it starts at once. One that went right after a start waits.
    set(n, "stopped", why, RESTARTS ? now + (pane || n.startedAt ? waitFor(n.tries++) : 0) : null);
  }
  if (n.retryAt !== null && now >= n.retryAt) void start(id, c, false).catch(() => {});
}

function realPath(dir: string): string {
  try {
    return realpathSync(dir);
  } catch {
    return dir;
  }
}

/** Connects a folder: from now on, projects on claude.ai can start sessions in it. */
export async function connectFolder(monitor: Monitor, b: { cwd?: unknown; account?: unknown; worktrees?: unknown; folder?: unknown }): Promise<ActionResult & { id?: string }> {
  if (!tmuxReady()) return { ok: false, message: "Control Room needs tmux for this. Install it: brew install tmux" };
  const cwd = folderSetting(b.cwd);
  if (!cwd) return { ok: false, message: "Pick a folder that exists." };
  const account = b.account ? accountByDir(b.account) : null;
  if (b.account && !account) return { ok: false, message: "That account is not in Settings any more." };
  const inGit = (await gitInfo(cwd, 0)) !== null; // only a repository has worktrees
  // Claude Code lets one such program run in a folder.
  const had = saved.entries().find(([, c]) => realPath(c.cwd) === realPath(cwd));
  if (had?.[1].on) return { ok: false, message: `${basename(cwd)} is connected already.`, id: had[0] };
  const id = had?.[0] ?? randomBytes(4).toString("hex");
  if (nowOf(id).busy) return { ok: false, message: BUSY, id };
  const r = await start(
    id,
    {
      cwd,
      account: account?.dir ?? null,
      email: null,
      worktrees: b.worktrees !== false && inGit,
      folder: typeof b.folder === "string" && folderNames().includes(b.folder) ? b.folder : null,
      on: true,
      at: had?.[1].at ?? Date.now(),
    },
    true,
  );
  await monitor.fresh();
  return r.ok ? { ok: true, message: `Connecting ${basename(cwd)}…`, id } : { ...r, id };
}

/** Connects it again, or at once instead of at its next try; disconnects it; or takes it off the list. */
export async function changeConnection(monitor: Monitor, b: { id?: unknown; on?: unknown; remove?: unknown }): Promise<ActionResult> {
  const id = typeof b.id === "string" ? b.id : "";
  const c = saved.get(id);
  if (!c) return { ok: false, message: "That folder is not in the list any more." };
  const n = nowOf(id);
  if (n.busy) return { ok: false, message: BUSY };
  const name = basename(c.cwd);
  let r: ActionResult;
  if (b.remove === true) {
    await stop(id);
    await saved.set(id, null);
    states.delete(id);
    r = { ok: true, message: `Took ${name} off the list` };
  } else if (b.on === false) {
    await stop(id);
    r = { ok: true, message: `Disconnected ${name}` };
  } else if (b.on !== true) return { ok: false, message: "Nothing to change" };
  else if (c.on && n.state !== "stopped") return { ok: true, message: `${name} is connected already.` };
  else {
    const started = await start(id, { ...c, on: true }, true);
    r = started.ok ? { ok: true, message: `Connecting ${name}…` } : started;
  }
  await monitor.fresh();
  return r;
}

/** A project here got another name, or went (null): its connections follow. */
export async function connectionsFollow(from: string, to: string | null): Promise<void> {
  for (const [id, c] of saved.entries()) if (c.folder === from) await saved.set(id, { ...c, folder: to });
}

/** The project here that the sessions of this connection go in. */
export function folderOfConnection(id: string): string | null {
  return saved.get(id)?.folder ?? null;
}

/** The folders connected on this account, by name. */
export function connectedOn(account: string): string[] {
  return saved.entries().flatMap(([, c]) => (c.account === account ? [basename(c.cwd)] : []));
}

/** The connections for the page. `sessions` are the pids of the ones each runs. */
export function connectionList(panes: HostedPane[], children: Map<number, number[]>, sessions: Map<string, number[]>): Connection[] {
  return saved
    .entries()
    .sort(([, a], [, b]) => a.at - b.at)
    .map(([id, c]) => {
      const { state, since, detail, retryAt } = nowOf(id);
      const pane = panes.find((p) => p.name === consoleOf(id));
      return {
        id,
        console: consoleOf(id),
        cwd: c.cwd,
        account: c.account ? accountByDir(c.account) : null,
        worktrees: c.worktrees,
        folder: c.folder,
        state: c.on ? state : "off",
        since,
        detail,
        retryAt,
        sessions: sessions.get(id) ?? [],
        memoryMb: pane && !pane.ended ? memoryOf([pane.pid], children) : null,
      };
    });
}

// What a process was started with never changes, so ps is asked once for each. Only these two facts are kept of it.
const asked = new Map<number, { server: boolean; bridgeId: string | null }>();

/** Pure: whether a command line is `claude remote-control`, by what stands before its first option. */
export function isServerCommand(args: string): boolean {
  return /^(?:.*\/)?(?:claude|\d+(?:\.\d+)+) (?:remote-control|rc)$/.test(args.split(" -")[0].trim());
}

async function ask(pid: number): Promise<{ server: boolean; bridgeId: string | null }> {
  const known = asked.get(pid);
  if (known) return known;
  const out = await run("ps", ["-ww", "-o", "args=", "-p", String(pid)], { timeoutMs: 3_000 });
  const is = { server: isServerCommand(out.stdout.trim()), bridgeId: bridgeIdIn(out.stdout) };
  if (out.ok) asked.set(pid, is);
  return is;
}

/** Every process above this one, the nearest first. */
function above(pid: number, procs: Map<number, ProcRow>): ProcRow[] {
  const out: ProcRow[] = [];
  for (let p = procs.get(procs.get(pid)?.ppid ?? 0); p && p.pid > 1 && out.length < 20; p = procs.get(p.ppid)) out.push(p);
  return out;
}

/** A session that claude.ai started here, with the connection that runs it: null when you run the program yourself. */
export interface Served {
  connection: string | null;
  url: string; // its page on claude.ai
}

/**
 * The sessions that `claude remote-control` started, by pid: its processes run below that program. One that another
 * session started, with `claude -p` say, is that session's own business.
 */
export async function servedSessions(files: SessionFile[], procs: Map<number, ProcRow>, panes: HostedPane[]): Promise<Map<number, Served>> {
  for (const pid of asked.keys()) if (!procs.has(pid)) asked.delete(pid);
  const pids = new Set(files.map((f) => f.pid));
  const consoles = new Map(panes.filter((p) => isConnectionName(p.name)).map((p) => [p.pid, p.name]));
  const out = new Map<number, Served>();
  await Promise.all(
    files.map(async (f) => {
      const parents = above(f.pid, procs);
      // In a connection's tmux session, the Claude Code that stands highest is its program.
      const at = parents.findIndex((p) => consoles.has(p.pid));
      const program = parents.slice(0, at + 1).findLast((p) => isClaudeComm(p.comm));
      for (const p of parents) {
        if (!isClaudeComm(p.comm)) continue;
        if (p !== program && !(await ask(p.pid)).server) {
          if (pids.has(p.pid)) return;
          continue;
        }
        const id = f.bridgeSessionId ?? (await ask(f.pid)).bridgeId;
        out.set(f.pid, { connection: p === program ? consoles.get(parents[at].pid)!.slice("crp-".length) : null, url: remoteUrl(id) ?? "https://claude.ai/code" });
        return;
      }
    }),
  );
  return out;
}
