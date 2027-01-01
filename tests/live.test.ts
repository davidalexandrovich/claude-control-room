// The phone, rename, sleep, wake and project paths from end to end: the real server code types into a real tmux, where a
// stand-in for Claude Code runs (stand-in-claude.mjs). Everything is in a home folder and on a tmux server of the test's own.
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { phoneButton } from "../shared/phone.ts";
import type { Session } from "../shared/types.ts";

const home = realpathSync(mkdtempSync(join(tmpdir(), "cr-live-")));
const work = join(home, "work");
const bin = join(home, "bin");
const SOCKET = `cr-live-${process.pid}`;
process.env.HOME = home;
process.env.SHELL = "/bin/zsh";
process.env.CONTROL_ROOM_TMUX_SOCKET = SOCKET;
delete process.env.CONTROL_ROOM_DIR;
// Set when the tests start from a Claude Code session on another account: the stand-in would write into that account.
delete process.env.CLAUDE_CONFIG_DIR;

const TMUX = ["/opt/homebrew/bin/tmux", "/usr/local/bin/tmux", "/usr/bin/tmux"].find((p) => existsSync(p));
const read = (name: string) => (existsSync(join(home, name)) ? readFileSync(join(home, name), "utf8").trim().split("\n") : []);

describe.skipIf(!TMUX)("a session from start to sleep and back", () => {
  let actions: typeof import("../server/actions.ts");
  let hosted: typeof import("../server/hosted.ts");
  let sleeping: typeof import("../server/sleeping.ts");
  let typing: typeof import("../server/typing.ts");
  let names: typeof import("../server/names.ts");
  let monitor: import("../server/monitor.ts").Monitor;
  let pid = 0;
  let id = "";

  const now = async (): Promise<Session> => {
    await monitor.fresh();
    return monitor.snapshot!.sessions.find((s) => s.sessionId === id)!;
  };
  const file = () => JSON.parse(readFileSync(join(home, ".claude", "sessions", `${pid}.json`), "utf8")) as { name: string; bridgeSessionId?: string };
  const type = async (text: string) => {
    const s = await now();
    execFileSync(TMUX!, ["-L", SOCKET, "send-keys", "-t", `=${hosted.hostedName(s.tmux)}:`, "-l", text]);
    await new Promise((r) => setTimeout(r, 200));
  };
  /** A first message and Claude's reply to it: a session without a conversation can't sleep. */
  const talk = (sessionId: string) => {
    const folder = join(home, ".claude", "projects", work.replace(/[^a-zA-Z0-9]/g, "-"));
    mkdirSync(folder, { recursive: true });
    const at = new Date().toISOString();
    const said = { type: "user", message: { content: "Fix the cart" }, timestamp: at };
    const reply = { type: "assistant", message: { model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "It is fixed. Should I push it?" }] }, timestamp: at };
    writeFileSync(join(folder, `${sessionId}.jsonl`), `${JSON.stringify(said)}\n${JSON.stringify(reply)}\n`);
  };
  const CLEAR = "\u0015";
  const box = async () => (await typing.boxOf(await now()))!;

  beforeAll(async () => {
    for (const dir of [work, bin, join(home, ".claude-control-room")]) mkdirSync(dir, { recursive: true });
    const standIn = join(import.meta.dirname, "stand-in-claude.mjs");
    // Under the name claude, as ps shows the real one.
    writeFileSync(join(bin, "claude"), `#!/bin/bash\nexec -a claude "${process.execPath}" "${standIn}" "$@"\n`, { mode: 0o755 });
    // A login shell sorts PATH anew, so its own file puts the stand-in first.
    writeFileSync(join(home, ".zprofile"), `export PATH="${bin}:$PATH"\n`);
    writeFileSync(join(home, ".claude-control-room", "config.json"), JSON.stringify({ aiSummaries: false, skipMcpServers: ["db"] }));
    const proc = await import("../server/proc.ts");
    proc.CHILD_ENV.PATH = `${bin}:${proc.CHILD_ENV.PATH}`;
    await (await import("../server/config.ts")).loadSettings();
    actions = await import("../server/actions.ts");
    hosted = await import("../server/hosted.ts");
    sleeping = await import("../server/sleeping.ts");
    typing = await import("../server/typing.ts");
    names = await import("../server/names.ts");
    monitor = new (await import("../server/monitor.ts")).Monitor();

    const r = await actions.newSession(monitor, { cwd: work });
    expect(r).toMatchObject({ ok: true, message: "Started" });
    pid = r.pid!;
    id = monitor.snapshot!.sessions.find((s) => s.pid === pid)!.sessionId;
    talk(id);
  }, 30_000);

  afterAll(() => {
    try {
      execFileSync(TMUX!, ["-L", SOCKET, "kill-server"], { stdio: "ignore" });
    } catch {
      /* already gone */
    }
  });

  it("starts it without the MCP servers that Settings leaves out", () => {
    const args = JSON.parse(read("started.log")[0]) as string[];
    expect(args.slice(0, 2)).toEqual(["--settings", '{"deniedMcpServers":[{"serverName":"db"}]}']);
  });

  it("puts it on the phone under the name of its tile, and sends Claude no message", async () => {
    await names.saveName(id, "Cart: fix #812");
    expect(await now()).toMatchObject({ name: "Cart: fix #812", activity: { askedYou: true, ask: "Should I push it?" } });
    const r = await actions.startRemoteControl(monitor, pid);
    expect(r).toMatchObject({ ok: true, message: "On your phone now as “Cart: fix #812”. Open the Claude app and tap Code." });
    expect(file()).toMatchObject({ name: "Cart: fix #812", bridgeSessionId: "session_01StandIn" });
    const s = await now();
    expect(s).toMatchObject({ remoteUrl: "https://claude.ai/code/session_01StandIn", remoteName: null });
    expect(phoneButton(s).does).toBe("open");
    // A second click does not type the command again: that would open a menu in the terminal.
    expect((await actions.startRemoteControl(monitor, pid)).message).toBe("It is already on your phone.");
    expect(read("to-claude.log")).toEqual([]);
  });

  it("renames it on the phone too, and leaves a message you are typing in its place", async () => {
    await type("half a mess");
    void monitor.tick(); // one runs already, as it often does: it read the old name
    expect((await actions.renameSession(monitor, pid, "Cart tests")).message).toBe("Renamed to “Cart tests”, on your phone too");
    expect([file().name, monitor.snapshot!.sessions[0].name, monitor.snapshot!.sessions[0].remoteName]).toEqual(["Cart tests", "Cart tests", null]);
    expect(await box()).toEqual({ typed: "half a mess", stashed: false });
    // A command you began waits aside until the key for it, so that one is pressed for you.
    await type(`${CLEAR}/mod`);
    await actions.renameSession(monitor, pid, "Cart of a customer");
    expect([file().name, await box()]).toEqual(["Cart of a customer", { typed: "/mod", stashed: false }]);
    // Claude Code keeps one message aside: a second would push it out, so nothing is typed.
    await type("\u0013more words");
    expect((await actions.renameSession(monitor, pid, "Cart")).message).toMatch(/^Renamed to “Cart” here\. Click its phone button/);
    expect([file().name, await box()]).toEqual(["Cart of a customer", { typed: "more words", stashed: true }]);
    expect(read("to-claude.log")).toEqual([]);
  });

  it("gives the phone the right name with one click, when it shows another", async () => {
    const s = await now();
    expect([s.name, s.remoteName, phoneButton(s).does]).toEqual(["Cart", "Cart of a customer", "send"]);
    expect(await actions.startRemoteControl(monitor, pid)).toMatchObject({ ok: false, message: expect.stringMatching(/two messages you have not sent/) });
    await type(CLEAR);
    expect((await actions.startRemoteControl(monitor, pid)).message).toBe("Your phone shows it as “Cart” now.");
    expect([file().name, (await now()).remoteName]).toEqual(["Cart", null]);
    expect(read("to-claude.log")).toEqual([]);
  });

  it("answers a question without sending the words you were typing", async () => {
    const asks = () => vi.waitFor(async () => expect((await now()).activity.kind).toBe("approval"), 5_000);
    await type(`${CLEAR}\u0013${CLEAR}ask me\r`);
    await type("half a mess"); // while it works; the question opens after that
    await asks();
    expect((await box()).typed).toBe("half a mess");
    expect(await actions.answerPermission(monitor, pid, true)).toEqual({ ok: true, message: "Approved" });
    expect([read("answers.log"), await box()]).toEqual([["yes"], { typed: "half a mess", stashed: false }]);
    await type(`${CLEAR}ask me\r`);
    await asks();
    expect(await actions.answerPermission(monitor, pid, false)).toEqual({ ok: true, message: "Rejected" });
    expect(read("answers.log")).toEqual(["yes", "no"]);
    expect(read("to-claude.log")).toEqual(["ask me", "ask me"]);
    await type("more words\u0013");
  });

  it("does not sleep over a message you have not sent, nor over one set aside", async () => {
    const refused = { ok: false, message: expect.stringMatching(/message you have not sent/) };
    expect(await box()).toEqual({ typed: "", stashed: true });
    expect(await sleeping.sleepSession(monitor, pid)).toMatchObject(refused);
    await type("\u0013");
    expect(await sleeping.sleepSession(monitor, pid)).toMatchObject(refused);
    await type(CLEAR);
  });

  it("sleeps: its process ends, its tile and what it asked you stay", async () => {
    expect(await sleeping.sleepSession(monitor, pid)).toMatchObject({ ok: true, message: expect.stringMatching(/^“Cart” sleeps now\./) });
    expect(existsSync(join(home, ".claude", "sessions", `${pid}.json`))).toBe(false);
    expect((await hosted.hostedSessions())!.size).toBe(0);
    const s = await now();
    expect(s).toMatchObject({ name: "Cart", asleep: true, hosted: false, tmux: null, remoteUrl: null, activity: { askedYou: true } });
    expect(s.pid).not.toBe(pid);
    expect(monitor.snapshot!.sessions).toHaveLength(1);
    pid = s.pid;
  });

  it("wakes where it stopped, once, whoever clicks how often", async () => {
    const [a, b] = await Promise.all([sleeping.wakeSession(monitor, pid), sleeping.wakeSession(monitor, pid)]);
    expect(a).toMatchObject({ ok: true, message: "It is awake again." });
    expect(b.pid).toBe(a.pid);
    pid = a.pid!;
    expect(await now()).toMatchObject({ pid, name: "Cart", asleep: false, hosted: true });
    expect(file().name).toBe("Cart");
    expect(read("started.log")).toHaveLength(2);
    expect(JSON.parse(read("started.log")[1])).toEqual(["--name", "Cart", "--model", "claude-opus-5-5", "--settings", '{"deniedMcpServers":[{"serverName":"db"}]}', "--resume", id]);
  });

  it("goes to the phone from its sleep: the button wakes it first", async () => {
    await sleeping.sleepSession(monitor, pid);
    const r = await actions.startRemoteControl(monitor, (await now()).pid);
    expect(r).toMatchObject({ ok: true, message: "On your phone now as “Cart”. Open the Claude app and tap Code." });
    pid = r.pid!;
    expect(file()).toMatchObject({ name: "Cart", bridgeSessionId: "session_01StandIn" });
    expect(read("to-claude.log")).toEqual(["ask me", "ask me"]);
  });

  it("becomes the coordinator of its folder while it runs, and stays that through its sleep", async () => {
    const lead = (on = true) => actions.coordinate(monitor, pid, on);
    expect(await lead()).toEqual({ ok: false, message: "Put it in a project first." });
    await actions.folderSession(monitor, pid, "Cart work");
    await type("half a mess");
    expect(await lead()).toEqual({ ok: true, message: "“Cart” coordinates “Cart work” now." });
    const { THREAD_SCRIPT, promotion } = await import("../server/projects.ts");
    expect(read("to-claude.log").slice(2)).toEqual([promotion("Cart work")]); // once, and all of it
    expect((await box()).typed).toBe("half a mess");
    expect(existsSync(THREAD_SCRIPT)).toBe(true);
    expect([(await now()).coordinates, monitor.snapshot!.coordinated]).toEqual(["Cart work", ["Cart work"]]);
    expect(await lead()).toEqual({ ok: false, message: "It coordinates “Cart work” already." });

    // Asleep, it can't be told anything. Awake again, it still knows its role.
    await type(CLEAR);
    await sleeping.sleepSession(monitor, pid);
    pid = (await now()).pid;
    expect((await now()).coordinates).toBe("Cart work");
    pid = (await sleeping.wakeSession(monitor, pid)).pid!;
    const args = JSON.parse(read("started.log").at(-1)!) as string[];
    expect(args[args.indexOf("--append-system-prompt") + 1]).toMatch(/^You are the coordinator of the project "Cart work"[\s\S]*That work, and what the user told you before, stay as they are/);
    expect(args[args.indexOf("--allowed-tools") + 1]).toBe(`Bash(${THREAD_SCRIPT}:*)`);
  });

  /** What the session that started last was told on top of Claude Code's own system prompt. */
  const told = () => {
    const args = JSON.parse(read("started.log").at(-1)!) as string[];
    const at = args.indexOf("--append-system-prompt");
    return at < 0 ? null : args[at + 1];
  };
  const close = async (which: number) => expect((await actions.closeSession(monitor, which, { close: true, deleteWorktree: false, force: false })).ok).toBe(true);
  const tile = (which: number | undefined) => monitor.snapshot!.sessions.find((s) => s.pid === which)!;

  it("starts a session in a project: one that has a coordinator, or a new one", async () => {
    const start = (folder?: unknown) => actions.newSession(monitor, { cwd: work, folder });
    const count = read("started.log").length;
    expect(await start("  ")).toEqual({ ok: false, message: "Type a project name first." });
    expect(read("started.log")).toHaveLength(count);

    const mine = await start("Cart work");
    expect(mine).toMatchObject({ ok: true, message: "Started" });
    expect(tile(mine.pid)).toMatchObject({ folder: "Cart work", coordinates: null });
    expect(told()).toMatch(/^You are a session of the project "Cart work"[\s\S]*tell the coordinator with SendMessage \(to: "Cart"\)/);
    // Asleep and awake again, it still knows that. One you put there later was never told, and is not now.
    talk(tile(mine.pid).sessionId);
    const sleepAndWake = async (which: number) => {
      await monitor.fresh();
      expect(await sleeping.sleepSession(monitor, which)).toMatchObject({ ok: true });
      return (await sleeping.wakeSession(monitor, monitor.snapshot!.sessions.find((s) => s.asleep)!.pid)).pid!;
    };
    let second = await sleepAndWake(mine.pid!);
    expect(told()).toMatch(/^You are a session of the project "Cart work"/);
    await actions.folderSession(monitor, second, null);
    await actions.folderSession(monitor, second, "Cart work");
    second = await sleepAndWake(second);
    expect([tile(second).folder, told()]).toEqual(["Cart work", null]);
    await close(second);

    // Another account's sessions can't message the coordinator, so nobody tells them to.
    const { memberOptions } = await import("../server/projects.ts");
    expect(await memberOptions("Cart work", "you", null)).toHaveProperty("appendSystemPrompt");
    expect(await memberOptions("Cart work", "you", { dir: join(home, ".claude-personal"), label: "Personal" })).toEqual({});

    // A new project is there once its first session is.
    const fresh = await start(" Checkout   v2 ");
    expect([tile(fresh.pid).folder, told(), monitor.snapshot!.folders]).toEqual(["Checkout v2", null, ["Cart work", "Checkout v2"]]);
    await close(fresh.pid!);
    const none = await start();
    expect([tile(none.pid).folder, told()]).toEqual([null, null]);
    await close(none.pid!);
    await actions.editFolder(monitor, { name: "Checkout v2", remove: true });
  }, 30_000);

  it("starts sessions in its folder, which report to it, until it is the coordinator no longer", async () => {
    // It was told the name the project had then, and still uses it.
    await actions.editFolder(monitor, { name: "Cart work", rename: "Cart" });
    await actions.editFolder(monitor, { name: "Cart", rename: "All cart work" });
    const thread = await actions.newSession(monitor, { thread: "Cart work", cwd: work, prompt: "Test the cart" });
    expect(thread).toMatchObject({ ok: true, message: "Started" });
    expect(told()).toMatch(/^You are a thread of the project "All cart work"[\s\S]*SendMessage \(to: "Cart"\)/);
    await actions.editFolder(monitor, { name: "All cart work", rename: "Cart work" });
    const second = tile(thread.pid);
    expect([second.folder, second.coordinates]).toEqual(["Cart work", null]);
    expect(await actions.coordinate(monitor, second.pid, true)).toEqual({ ok: false, message: "“Cart” is the coordinator of “Cart work” already." });

    expect(await actions.coordinate(monitor, pid, false)).toEqual({ ok: true, message: "“Cart” is not the coordinator of “Cart work” any more." });
    expect([(await now()).coordinates, (await now()).folder, monitor.snapshot!.coordinated]).toEqual([null, "Cart work", []]);
    expect((await actions.newSession(monitor, { thread: "Cart work", cwd: work, prompt: "More" })).message).toBe("“Cart work” has no coordinator running.");
    expect((await actions.newSession(monitor, { thread: "Gone", cwd: work, prompt: "More" })).message).toBe("There is no project “Gone” in Control Room.");
    expect(await actions.coordinate(monitor, pid, false)).toEqual({ ok: false, message: "It is not a coordinator." });
    await close(second.pid);
    expect(read("to-claude.log")).toHaveLength(3);
  });

  // What claude.ai shows, on the account that is signed in now.
  const shown = () => Object.values(JSON.parse(read("phone.json")[0]) as Record<string, string>);
  const phone = async (r = actions.startRemoteControl(monitor, pid)) => {
    const { pid: next, ...said } = await r;
    pid = next ?? pid;
    return said;
  };
  /** Another Claude account signs in, which takes it off the phone. From then on Claude Code holds its name back. */
  const signIn = async (account: string) => {
    writeFileSync(join(home, "account"), account);
    await vi.waitFor(async () => expect((await now()).remoteUrl).toBeNull(), 5_000);
  };
  const isNow = (kind: string) => vi.waitFor(async () => expect((await now()).activity.kind).toBe(kind), 5_000);

  it("has its name on the phone after you changed the account, too: it starts again with it, once", async () => {
    const before = read("started.log").length;
    await signIn("two");
    const [a, b] = await Promise.all([actions.startRemoteControl(monitor, pid), actions.startRemoteControl(monitor, pid)]);
    expect(b).toBe(a);
    expect(await phone(Promise.resolve(a))).toEqual({ ok: true, message: "On your phone now as “Cart”. Open the Claude app and tap Code." });
    expect(shown()).toEqual(["Cart"]);
    expect(await now()).toMatchObject({ pid, name: "Cart", hosted: true, remoteName: null, nameHeld: true });
    expect(read("started.log")).toHaveLength(before + 1);
    expect(JSON.parse(read("started.log").at(-1)!).slice(0, 3)).toEqual(["--name", "Cart", "--remote-control=Cart"]);
  });

  it("gets a new name there with one click, but not over a message you have not sent", async () => {
    expect((await actions.renameSession(monitor, pid, "- Cart, part 2")).message).toBe("Renamed to “- Cart, part 2” here. Click its phone button to rename it on your phone too.");
    expect([shown(), (await now()).remoteName]).toEqual([["Cart"], "Cart"]);
    expect(phoneButton(await now())).toMatchObject({ does: "send", tip: "On your phone as “Cart”. Click to name it “- Cart, part 2” there too. It starts again for that" });
    await type("half a mess");
    expect(await phone()).toEqual({ ok: false, message: expect.stringMatching(/^Another Claude account had it there before.* a message you have not sent/) });
    expect([shown(), (await box()).typed]).toEqual([["Cart"], "half a mess"]);
    await type(CLEAR);
    expect(await phone()).toEqual({ ok: true, message: "On your phone now as “- Cart, part 2”. Open the Claude app and tap Code." });
    expect([shown(), (await now()).remoteName]).toEqual([["- Cart, part 2"], null]);
  });

  it("goes to the phone while it works, and gets its name there when it is idle", async () => {
    await signIn("three");
    await type("work\r");
    await isNow("working");
    expect(await phone()).toEqual({ ok: true, message: expect.stringMatching(/^On your phone now, but as “Chat on …”\. .* Click again when it is idle\.$/) });
    // At least it says which session it is, not the network name of this Mac.
    expect(shown()).toEqual(["Chat on - Cart, part 2"]);
    expect(phoneButton(await now())).toMatchObject({ on: true, does: "open" });
    expect(await phone()).toEqual({ ok: false, message: expect.stringMatching(/Click again when it is idle\.$/) });
    await type("stop\r");
    await isNow("idle");
    expect(phoneButton(await now()).does).toBe("send");
    // Asleep, it would come back as the same session there, with the same name.
    await sleeping.sleepSession(monitor, pid);
    pid = (await now()).pid;
    expect(await phone()).toEqual({ ok: true, message: "On your phone now as “- Cart, part 2”. Open the Claude app and tap Code." });
    expect([shown(), (await now()).remoteName, (await now()).asleep]).toEqual([["- Cart, part 2"], null, false]);
    expect(read("to-claude.log").slice(3)).toEqual(["work", "stop"]);
  });

  it("knows the name you gave it on the phone", async () => {
    const conversation = (await now()).transcriptPath!;
    const say = (...entries: object[]) => appendFileSync(conversation, entries.map((e) => `${JSON.stringify(e)}\n`).join(""));
    say({ type: "custom-title", customTitle: "From the phone" }, { type: "agent-name", agentName: "From the phone" });
    say({ type: "assistant", message: { model: "claude-opus-5-5", stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] }, timestamp: new Date().toISOString() });
    expect((await now()).remoteName).toBe("From the phone");
    // Kept, for when the conversation has gone on so long that this part is not read any more.
    await vi.waitFor(() => expect(readFileSync(join(home, ".claude-control-room", "phone-names.json"), "utf8")).toContain("From the phone"));
  });

  it("closes asleep too, and its tile goes", async () => {
    await sleeping.sleepSession(monitor, pid);
    const s = await now();
    expect(s.asleep).toBe(true);
    expect(await actions.coordinate(monitor, s.pid, true)).toEqual({ ok: false, message: "It sleeps. Wake it first." });
    expect((await actions.closeSession(monitor, s.pid, { close: true, deleteWorktree: false, force: false })).ok).toBe(true);
    expect(await now()).toBeUndefined();
    expect(readFileSync(join(home, ".claude-control-room", "asleep.json"), "utf8").trim()).toBe("{}");
  });

  it("sees what a session asks though its file is damaged, and sends your answer", async () => {
    pid = (await actions.newSession(monitor, { cwd: work })).pid!;
    id = tile(pid).sessionId;
    talk(id);
    await type("break\r");
    expect(readFileSync(join(home, ".claude", "sessions", `${pid}.json`), "utf8")).toMatch(/"status":"busy".*\}\}$/);
    expect((await now()).activity).toMatchObject({ kind: "idle", askedYou: true });
    expect(await actions.setModel(monitor, pid, "sonnet")).toMatchObject({ ok: false, message: expect.stringMatching(/Put it to sleep and wake it once/) });

    await type("ask me what\r");
    await isNow("question");
    const { activity } = await now();
    expect(activity).toMatchObject({ label: "Asked you a question", question: { question: "May I push it?", options: [{ label: "Push" }, { label: "Hold" }] } });
    expect(Date.now() - activity.since).toBeLessThan(5_000);
    expect(await actions.answerQuestion(monitor, pid, 1)).toEqual({ ok: true, message: "Answered “Hold”" });
    expect([read("answers.log").at(-1), (await now()).activity.kind]).toEqual(["2", "idle"]);
    expect(await actions.answerQuestion(monitor, pid, 1)).toEqual({ ok: false, message: "The session is no longer asking." });

    await type("ask me\r");
    await isNow("approval");
    expect((await now()).activity).toMatchObject({ label: "Needs your approval", detail: "Run a command: make" });
    expect(await actions.answerPermission(monitor, pid, true)).toEqual({ ok: true, message: "Approved" });
    expect([read("answers.log").at(-1), (await now()).activity.kind]).toEqual(["yes", "idle"]);
    await close(pid);
  }, 30_000);

  it("moves a session here though its file is damaged, and that gives it a new file", async () => {
    // It runs in a terminal of your own. The file is from the middle of a turn that is over now.
    const folder = join(home, ".claude", "sessions");
    const before = readdirSync(folder);
    execFileSync(TMUX!, ["-L", SOCKET, "new-session", "-d", "-s", "own", "-c", work, join(bin, "claude")]);
    const own = await vi.waitFor(() => {
      const added = readdirSync(folder).filter((n) => !before.includes(n));
      return JSON.parse(readFileSync(join(folder, added[0]), "utf8")) as { pid: number; sessionId: string };
    }, 5_000);
    [pid, id] = [own.pid, own.sessionId];
    talk(id);
    writeFileSync(join(folder, `${pid}.json`), `${JSON.stringify({ ...own, tmux: undefined, status: "busy" })}}`);
    expect(await now()).toMatchObject({ hosted: false, tmux: null, activity: { kind: "idle" } });

    const r = await actions.moveSession(monitor, pid);
    expect(r).toMatchObject({ ok: true, message: "Moved to Control Room. Its old terminal tab can be closed." });
    expect(r.pid).not.toBe(pid);
    pid = r.pid!;
    expect(await now()).toMatchObject({ pid, hosted: true, activity: { kind: "idle" } });
    expect(file()).toMatchObject({ pid, status: "idle" });
    await close(pid);
  }, 30_000);

  it("continues on another Claude account with its conversation, and a sleeping one wakes up there", async () => {
    const personal = join(home, ".claude-personal");
    for (const dir of [personal, join(home, ".claude")]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "signed-in"), "");
    }
    await (await import("../server/config.ts")).saveSettings({ accounts: [{ label: "Personal", dir: personal }] });
    pid = (await actions.newSession(monitor, { cwd: work })).pid!;
    id = tile(pid).sessionId;
    await names.saveName(id, "Cart");
    expect(await actions.switchAccount(monitor, pid, personal)).toEqual({ ok: false, message: "It has no conversation yet. Start a new session on Personal instead." });
    talk(id);
    expect((await now()).name).toBe("Cart");
    expect(await actions.switchAccount(monitor, pid, "/opt/claude-gone")).toEqual({ ok: false, message: "That account is not in Settings any more." });
    expect(await actions.switchAccount(monitor, pid, "")).toEqual({ ok: true, message: "It runs on Default already." });

    const r = await actions.switchAccount(monitor, pid, personal);
    expect(r).toMatchObject({ ok: true, message: "“Cart” continues on Personal." });
    expect(r.pid).not.toBe(pid);
    pid = r.pid!;
    const there = join(personal, "projects", work.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
    expect(await now()).toMatchObject({ pid, name: "Cart", asleep: false, hosted: true, account: { label: "Personal", dir: personal }, transcriptPath: there });
    expect(existsSync(join(personal, "sessions", `${pid}.json`))).toBe(true);
    expect(JSON.parse(read("started.log").at(-1)!).slice(-2)).toEqual(["--resume", id]);
    // What it goes on to say is read from the account it runs on now, not from the copy the first one keeps.
    appendFileSync(there, `${JSON.stringify({ type: "assistant", message: { stop_reason: "end_turn", content: [{ type: "text", text: "It is pushed now." }] }, timestamp: new Date().toISOString() })}\n`);
    expect((await now()).chat.at(-1)).toMatchObject({ role: "assistant", text: "It is pushed now." });

    await sleeping.sleepSession(monitor, pid);
    const asleep = (await now()).pid;
    const count = read("started.log").length;
    expect(await actions.switchAccount(monitor, asleep, "")).toEqual({ ok: true, message: "“Cart” is on Default now, and wakes up there." });
    expect(await now()).toMatchObject({ asleep: true, account: null });
    expect(read("started.log")).toHaveLength(count);
    pid = (await sleeping.wakeSession(monitor, asleep)).pid!;
    expect(await now()).toMatchObject({ pid, asleep: false, account: null, chat: [{ text: "Fix the cart" }, { text: "It is fixed. Should I push it?" }, { text: "It is pushed now." }] });
    expect(existsSync(join(home, ".claude", "sessions", `${pid}.json`))).toBe(true);
    await close(pid);
  }, 30_000);
});
