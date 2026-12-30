// Folders connected to claude.ai, from end to end: the real server code keeps `claude remote-control` running in a real
// tmux, where a stand-in for it runs (stand-in-remote.mjs). Everything is in a home folder and on a tmux server of the
// test's own, and nothing reaches claude.ai.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { isConnectionName, isHostedName } from "../shared/hosted.ts";
import { openTarget, targetPlace } from "../shared/ides.ts";
import { phoneButton } from "../shared/phone.ts";
import { sleepRefusal } from "../shared/state.ts";
import type { ConnectionState, Session } from "../shared/types.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "cr-link-")));
const work = join(home, "work");
const bin = join(home, "bin");
const SOCKET = `cr-link-${process.pid}`;
process.env.HOME = home;
process.env.SHELL = "/bin/zsh";
process.env.CONTROL_ROOM_TMUX_SOCKET = SOCKET;
delete process.env.CONTROL_ROOM_DIR;
delete process.env.ZDOTDIR;

const TMUX = ["/opt/homebrew/bin/tmux", "/usr/local/bin/tmux", "/usr/bin/tmux"].find((p) => existsSync(p));

describe("a folder connected to claude.ai", async () => {
  const { isServerCommand, lastWords, readScreen, servedSessions } = await import("../server/connections.ts");
  const { connectionArgs } = await import("../server/hosted.ts");
  const { bridgeIdIn, madeUpName } = await import("../server/remote.ts");
  const { parseSessionFile } = await import("../server/session-files.ts");

  it("reads how it does off its screen, in a narrow console too", () => {
    const link = "Continue coding in the Claude mobile app or https://claude.ai/code?environment=env_1";
    expect(readScreen("Connecting…", 1_000)).toBe("starting");
    expect(readScreen(`${link}\nCapacity: 0/32`, 1_000)).toBe("connected");
    expect(readScreen("Continue coding in the Claude mobile app or https://cla\nude.ai/code?environment=env_1", 1_000)).toBe("connected");
    expect(readScreen(`${link}\nReconnecting, retrying in 5s`, 60_000)).toBe("reconnecting");
    expect(readScreen(`Reconnecting\n${link}\nCapacity: 1/32`, 60_000)).toBe("connected");
    expect(readScreen("Enable Remote Control? (y/n)", 1_000)).toBe("asks");
    expect(readScreen("Do you trust this folder?\n❯ 1. Yes\n  2. No", 1_000)).toBe("asks");
    // Words it does not know: after a while you look for yourself.
    expect(readScreen("Something new", 20_000)).toBe("asks");
  });

  it("says why it stopped in its own words, or by its exit code", () => {
    expect(lastWords(["Capacity: 1/32", "", "Error: You must be logged in to use Remote Control.", "Pane is dead (status 1)"], 1)).toBe("Error: You must be logged in to use Remote Control.");
    expect(lastWords(["nt=env_1", "Error: Workspace not trusted.", "Run claude in this folder first."], 1)).toBe("Error: Workspace not trusted. Run claude in this folder first.");
    expect(lastWords(["Capacity: 0/32"], 4)).toBe("It lost the line to claude.ai for too long.");
    expect(lastWords([], 69)).toBe("claude.ai did not accept the connection.");
    expect([lastWords([], 7), lastWords([], null)]).toEqual(["It stopped with code 7.", "It stopped."]);
  });

  it("starts claude remote-control on the account you picked, and keeps its last screen", () => {
    const usual = connectionArgs("crp-0a1b2c3d", "/x/storefront", null, true, "/bin/zsh");
    expect(usual.slice(usual.indexOf("claude"))).toEqual(["claude", "remote-control", "--spawn", "worktree", ";", "set-option", "-w", "-t", "=crp-0a1b2c3d:", "remain-on-exit", "on"]);
    expect(usual[usual.indexOf("-c") + 1]).toBe("/x/storefront");
    const other = connectionArgs("crp-0a1b2c3d", "/x/docs", { label: "Personal", dir: "/x/.claude-personal" }, false, "/bin/zsh");
    expect(other.slice(other.indexOf("claude"), other.indexOf(";"))).toEqual(["claude", "/x/.claude-personal", "remote-control", "--spawn", "same-dir"]);
    expect([isHostedName("crp-0a1b2c3d"), isConnectionName("crp-0a1b2c3d"), isConnectionName("cr-0a1b2c3d")]).toEqual([true, true, false]);
  });

  it("knows the program, and the page of a session on claude.ai, by a command line", () => {
    for (const yes of ["claude remote-control", "/Users/you/.local/bin/claude remote-control --spawn worktree", "/x/versions/2.1.358 rc --name a"]) expect(isServerCommand(yes)).toBe(true);
    for (const no of ["claude", "claude --remote-control", "claude -- remote-control", "claude fix remote-control", "node remote-control"]) expect(isServerCommand(no)).toBe(false);
    expect(bridgeIdIn("claude --print --sdk-url https://x/y --session-id cse_01AbC --input-format stream-json")).toBe("session_01AbC");
    expect(bridgeIdIn("claude --print --resume session_01AbC")).toBe("session_01AbC");
    expect(bridgeIdIn("claude --session-id 0b1c")).toBeNull();
    expect(["storefront-9a", "", "Fix the login page"].map(madeUpName)).toEqual([true, true, false]);
  });

  it("opens, answers and stops only on claude.ai", () => {
    const target = openTarget({ served: true, tmux: null, ide: null }, "vscode");
    expect([target, targetPlace(target)]).toEqual([{ kind: "web" }, "on claude.ai"]);
    const s = { served: true, terminal: null, asleep: false, hosted: false, tmux: null, jobId: null, activity: { kind: "idle" } } as Session;
    expect(sleepRefusal(s)).toMatch(/claude\.ai/);
    expect(sleepRefusal({ ...s, served: false })).not.toMatch(/claude\.ai/);
  });

  it("takes only what the program itself started, not what a thread starts", async () => {
    const file = (pid: number, more = {}) => parseSessionFile(JSON.stringify({ pid, sessionId: `0000000${pid % 10}-0000-4000-8000-000000000000`, cwd: "/x", startedAt: 1, ...more }), null)!;
    // Process numbers above the ones macOS gives, so nothing here is a process of this Mac.
    const row = (pid: number, ppid: number, comm: string) => [pid, { pid, ppid, comm }] as const;
    const procs = new Map([row(900001, 1, "tmux"), row(900002, 900001, "claude"), row(900003, 900002, "claude"), row(900004, 900003, "/bin/zsh"), row(900005, 900004, "claude"), row(900006, 1, "claude")]);
    const pane = { name: "crp-0a1b2c3d", createdAt: 1, pid: 900002, cwd: "/x", command: "claude", agent: "", prompt: "", ended: false, exitCode: null };
    const files = [file(900003, { bridgeSessionId: "session_01AbC" }), file(900005), file(900006)];
    const served = await servedSessions(files, procs as never, [pane]);
    expect([...served]).toEqual([[900003, { connection: "0a1b2c3d", url: "https://claude.ai/code/session_01AbC" }]]);
  });
});

describe.skipIf(!TMUX)("a connection from start to end", () => {
  let connections: typeof import("../server/connections.ts");
  let actions: typeof import("../server/actions.ts");
  let monitor: import("../server/monitor.ts").Monitor;
  let id = "";

  /** Control Room as it starts: it knows only what is on disk and in tmux. */
  const startApp = async () => {
    vi.resetModules();
    const proc = await import("../server/proc.ts");
    proc.CHILD_ENV.PATH = `${bin}:${proc.CHILD_ENV.PATH}`;
    await (await import("../server/config.ts")).loadSettings();
    connections = await import("../server/connections.ts");
    actions = await import("../server/actions.ts");
    monitor = new (await import("../server/monitor.ts")).Monitor();
  };
  const tmux = (...args: string[]) => execFileSync(TMUX!, ["-L", SOCKET, ...args], { encoding: "utf8" });
  const press = (key: string) => tmux("send-keys", "-t", `=crp-${id}:`, key);
  const now = async () => {
    await monitor.fresh();
    return monitor.snapshot!;
  };
  const until = (state: ConnectionState) =>
    vi.waitFor(
      async () => {
        const c = (await now()).connections[0];
        expect(c.state).toBe(state);
        return c;
      },
      { timeout: 10_000, interval: 200 },
    );
  const started = () => (existsSync(join(home, "started.log")) ? readFileSync(join(home, "started.log"), "utf8").trim().split("\n") : []).map((l) => JSON.parse(l) as string[]);
  const onDisk = () => JSON.parse(readFileSync(join(home, ".claude-control-room", "connections.json"), "utf8")) as Record<string, { on: boolean; email: string | null }>;
  const signIn = (email: string) => writeFileSync(join(home, "account.json"), JSON.stringify({ email, loggedIn: true }));

  beforeAll(async () => {
    for (const dir of [work, bin, join(home, ".claude-control-room")]) mkdirSync(dir, { recursive: true });
    writeFileSync(join(bin, "claude"), `#!/bin/bash\nexec -a claude "${process.execPath}" "${join(import.meta.dirname, "stand-in-remote.mjs")}" "$@"\n`, { mode: 0o755 });
    writeFileSync(join(home, ".zprofile"), `export PATH="${bin}:$PATH"\n`);
    writeFileSync(join(home, ".claude-control-room", "config.json"), JSON.stringify({ aiSummaries: false }));
    // The real program would connect this Mac to claude.ai, so nothing starts unless the shell finds the stand-in.
    expect(execFileSync("/bin/zsh", ["-lic", "command -v claude"], { encoding: "utf8" }).trim()).toBe(join(bin, "claude"));
    execFileSync("git", ["init", "-q", work]);
    writeFileSync(join(home, "asks"), "");
    signIn("you@example.com");
    await startApp();
    expect((await actions.newFolder(monitor, "Shop")).ok).toBe(true);
  }, 30_000);

  afterAll(() => {
    try {
      tmux("kill-server");
    } catch {
      /* already gone */
    }
  });

  it("connects a folder once, after what the program asks first", async () => {
    const r = await connections.connectFolder(monitor, { cwd: work, folder: "Shop" });
    expect(r).toMatchObject({ ok: true, message: "Connecting work…" });
    id = r.id!;
    await until("asks");
    press("y");
    expect(await until("connected")).toMatchObject({ id, console: `crp-${id}`, cwd: work, account: null, worktrees: true, folder: "Shop", sessions: [] });
    expect(started()).toEqual([["remote-control", "--spawn", "worktree"]]);
    // The folder of its sessions gets another name: it goes along.
    await actions.editFolder(monitor, { name: "Shop", rename: "Web" });
    expect((await now()).connections[0].folder).toBe("Web");
    expect(await connections.connectFolder(monitor, { cwd: `${work}/` })).toMatchObject({ ok: false, message: "work is connected already.", id });
    expect(onDisk()[id]).toMatchObject({ on: true, email: "you@example.com" });
    // The program is no session, and neither is the one it keeps ready for your first message.
    expect((await now()).sessions).toEqual([]);
  });

  it("shows a thread as a session of claude.ai, in the folder you picked", async () => {
    press("t");
    const s = await vi.waitFor(
      async () => {
        const [first] = (await now()).sessions;
        expect(first?.folder).toBe("Web");
        return first;
      },
      { timeout: 10_000, interval: 200 },
    );
    expect(s).toMatchObject({ name: "Fix the login page", served: true, hosted: false, tmux: null, ide: null, remoteUrl: "https://claude.ai/code/session_01Thread1", remoteName: null });
    expect(phoneButton(s).does).toBe("open");
    const c = (await now()).connections[0];
    expect([c.sessions, c.memoryMb! >= s.memoryMb!]).toEqual([[s.pid], true]);
    expect((await actions.closePlan(monitor, s.pid))?.worktree).toBeNull();
    expect((await actions.renameSession(monitor, s.pid, "Login")).message).toMatch(/claude\.ai keeps its own name/);
    // Out of its folder by your hand, it stays out.
    expect((await actions.folderSession(monitor, s.pid, null)).ok).toBe(true);
    expect((await now()).sessions[0]).toMatchObject({ name: "Login", folder: null });
  });

  it("disconnects with everything it runs", async () => {
    const pids = [...(await now()).connections[0].sessions, Number(tmux("list-panes", "-t", `=crp-${id}:`, "-F", "#{pane_pid}"))];
    expect(await connections.changeConnection(monitor, { id, on: false })).toEqual({ ok: true, message: "Disconnected work" });
    const { isAlive } = await import("../server/proc.ts");
    expect(pids.map(isAlive)).toEqual([false, false]);
    const snap = await now();
    expect([snap.sessions, snap.connections[0].state, onDisk()[id].on]).toEqual([[], "off", false]);
    await now();
    expect(started()).toHaveLength(1);
  });

  it("says why it stopped, waits before it tries again, and tries at once when you ask", async () => {
    expect(await connections.changeConnection(monitor, { id, on: true })).toEqual({ ok: true, message: "Connecting work…" });
    await until("connected");
    press("x");
    const c = await until("stopped");
    expect(c.detail).toBe("Error: Remote Control is disabled by your organization's policy.");
    expect(c.retryAt! - Date.now()).toBeGreaterThan(5_000);
    expect(started()).toHaveLength(2);
    await connections.changeConnection(monitor, { id, on: true });
    expect(await until("connected")).toMatchObject({ detail: null, retryAt: null });
    // A look at tmux from before your click does not know the new program.
    await connections.followConnections([], Date.now() - 60_000);
    expect((await until("connected")).retryAt).toBeNull();
    expect(started()).toHaveLength(3);
  });

  it("goes on when the app starts again, and starts by itself after the Mac did", async () => {
    await startApp();
    expect(Date.now() - (await until("connected")).since).toBeGreaterThan(200);
    expect(started()).toHaveLength(3);
    tmux("kill-session", "-t", `=crp-${id}`);
    await startApp();
    await until("connected");
    expect(started()).toHaveLength(4);
  });

  it("gives the folder to another account only by your click", async () => {
    tmux("kill-session", "-t", `=crp-${id}`);
    signIn("new@example.com");
    await startApp();
    expect(await until("stopped")).toMatchObject({ detail: "You are signed in as new@example.com now. Connect it again to use it with that account.", retryAt: null });
    expect(started()).toHaveLength(4);
    await connections.changeConnection(monitor, { id, on: true });
    await until("connected");
    expect(onDisk()[id].email).toBe("new@example.com");
  });

  it("takes Ctrl+C in its console as Disconnect", async () => {
    press("C-c");
    await until("off");
    expect(onDisk()[id].on).toBe(false);
  });

  it("goes off the list", async () => {
    expect(await connections.changeConnection(monitor, { id, remove: true })).toEqual({ ok: true, message: "Took work off the list" });
    expect((await now()).connections).toEqual([]);
    expect(onDisk()).toEqual({});
    expect(await connections.changeConnection(monitor, { id, on: true })).toMatchObject({ ok: false });
  });
});
