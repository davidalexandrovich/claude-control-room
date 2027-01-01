// What each session needs and does, and what follows from it: its list, its phone button, the alerts, and when it sleeps.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { alertsFor } from "../shared/alerts.ts";
import { gigabytes } from "../shared/format.ts";
import { openTarget } from "../shared/ides.ts";
import { phoneButton, restartRefusal } from "../shared/phone.ts";
import { groupOf, lookOf, needsYou, sleepRefusal, switchRefusal } from "../shared/state.ts";
import type { Activity, Session, Snapshot } from "../shared/types.ts";
import type { StatusFile } from "../server/activity.ts";
import type { JobState, SessionFile } from "../server/session-files.ts";

// The modules below keep files in the home folder, so they are loaded once it is a temporary one.
const home = mkdtempSync(join(tmpdir(), "cr-state-"));
process.env.HOME = home;
process.env.CONTROL_ROOM_TMUX_SOCKET = `cr-state-${process.pid}`;

let activity: typeof import("../server/activity.ts");
let needs: typeof import("../server/needs.ts");
let transcript: typeof import("../server/transcript.ts");
let files: typeof import("../server/session-files.ts");
let asleep: typeof import("../server/asleep.ts");
let sleeping: typeof import("../server/sleeping.ts");
let demo: typeof import("../server/demo-data.ts");
beforeAll(async () => {
  activity = await import("../server/activity.ts");
  needs = await import("../server/needs.ts");
  transcript = await import("../server/transcript.ts");
  files = await import("../server/session-files.ts");
  asleep = await import("../server/asleep.ts");
  sleeping = await import("../server/sleeping.ts");
  demo = await import("../server/demo-data.ts");
});

const NOW = Date.parse("2026-12-01T12:00:00Z");
const MIN = 60_000;
const HOUR = 60 * MIN;
const QUIET = 2 * HOUR;
const iso = (at: number) => new Date(at).toISOString();
const line = (o: object) => JSON.stringify(o);
const file = (status: string, ago = MIN, more: Partial<StatusFile> = {}): StatusFile => ({ status, waitingFor: null, statusUpdatedAt: NOW - ago, updatedAt: NOW - ago, startedAt: NOW - 5 * HOUR, ...more });

/** A conversation from its entries, each with the minutes ago it was written. */
function conversation(...entries: [ago: number, entry: object][]) {
  const t = transcript.emptyState("/x.jsonl");
  transcript.applyLines(t, entries.map(([ago, e]) => line({ timestamp: iso(NOW - ago * MIN), ...e })));
  return t;
}
const said = (text: string) => ({ type: "user", message: { content: text } });
const reply = (text: string) => ({ type: "assistant", message: { stop_reason: "end_turn", content: [{ type: "text", text }] } });
const call = (name: string, input: object = {}) => ({ type: "assistant", message: { stop_reason: "tool_use", content: [{ type: "tool_use", id: name, name, input }] } });
const result = (toolUseResult: object, id = "x") => ({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] }, toolUseResult });
const turnEnd = (agents = 0) => ({ type: "system", subtype: "turn_duration", ...(agents ? { pendingBackgroundAgentCount: agents } : {}) });

const act = (f: StatusFile, t: ReturnType<typeof conversation> | null, read = {}) => activity.deriveActivity(f, t, NOW, QUIET, null, read);
const group = (a: Activity) => groupOf({ activity: a });

describe("a session that goes on by itself is not idle", () => {
  it("works while helper agents run, though its turn is over", () => {
    const t = conversation([9, said("Check all of it")], [5, reply("Three agents check it now.")], [5, turnEnd(3)]);
    const a = act(file("busy", 9 * MIN), t);
    expect([a.kind, a.label, a.resumes, group(a)]).toEqual(["background", "Waiting for 3 helper agents", true, "working"]);
    expect(a.since).toBe(NOW - 5 * MIN);
  });

  it("works while a timer is to wake it up, and is idle once that timer ran", () => {
    const set = conversation([8, call("ScheduleWakeup")], [8, result({ scheduledFor: NOW + 20 * MIN })], [8, reply("I look at the build again in 20 minutes.")]);
    const a = act(file("idle", 8 * MIN), set);
    expect([a.kind, a.resumes, group(a)]).toEqual(["background", true, "working"]);
    expect(a.label).toMatch(/^Continues at /);
    transcript.applyLines(set, [line({ type: "system", subtype: "scheduled_task_fire", taskId: "abc", timestamp: iso(NOW - MIN) })]);
    expect(act(file("idle", MIN / 2), set).kind).toBe("idle");
  });

  it("knows a wake-up that was called off, is long due, or ended with its process", () => {
    const wake = (at: number) => conversation([30, result({ scheduledFor: at })], [30, reply("Done for now.")]);
    expect(act(file("idle", 30 * MIN), wake(NOW + MIN)).kind).toBe("background");
    expect(act(file("idle", 30 * MIN), wake(NOW - 15 * MIN)).kind).toBe("idle");
    expect(act(file("idle", 30 * MIN, { startedAt: NOW - 10 * MIN }), wake(NOW + MIN)).kind).toBe("idle");
    const off = wake(NOW + MIN);
    transcript.applyLines(off, [line({ ...call("ScheduleWakeup", { stop: true }), timestamp: iso(NOW - MIN) })]);
    expect(off.timers).toEqual([]);
  });

  it("keeps a scheduled task, through a restart too, until it is deleted or a week old", () => {
    const task = { id: "t1", nextFireAt: NOW + 3 * MIN, recurring: true, humanSchedule: "Every 5 minutes" };
    const t = conversation([30, result(task)], [30, reply("It runs every 5 minutes.")]);
    const a = act(file("idle", 30 * MIN, { startedAt: NOW - MIN }), t);
    expect([a.kind, a.detail]).toEqual(["background", "It runs by itself: every 5 minutes"]);
    transcript.applyLines(t, [line({ type: "system", subtype: "scheduled_task_fire", taskId: "t1", timestamp: iso(NOW - MIN) })]);
    expect(act(file("idle"), t).label).toBe("Runs on a schedule"); // when it runs next was only noted the first time
    expect(activity.timersLeft(file("idle"), t, NOW + 8 * 24 * HOUR)).toEqual([]);
    const gone = [call("CronDelete", { id: "t1" }), result({}), reply("It is off."), turnEnd()];
    transcript.applyLines(t, gone.map((e) => line({ ...e, timestamp: iso(NOW - 1_000) })));
    expect(act(file("idle", 0), t).kind).toBe("idle");
  });

  it("works when another session is to answer it, and not without a message between them", () => {
    const others = { verdict: { waitsFor: "others", ask: null } };
    const sent = conversation([9, said("Agree on it with the API session")], [6, result({ msg_id: "m1" })], [5, reply("I sent it my question.")]);
    expect(act(file("idle", 5 * MIN), sent, others)).toMatchObject({ kind: "background", label: "Waiting for another session", resumes: true });
    expect(act(file("idle", 5 * MIN), conversation([5, reply("The team looks at it on Monday.")]), others).kind).toBe("idle");
  });

  it("trusts the conversation when the status fell behind", () => {
    // A tool ran after the file said idle.
    const works = conversation([9, reply("Done.")], [9, turnEnd()], [2, said("Go on")], [1, call("Bash", { command: "make" })]);
    expect(act(file("idle", 9 * MIN), works).kind).toBe("working");
    // The turn ended long ago, and the file still says busy.
    const over = conversation([40, said("Go")], [30, reply("Done.")], [30, turnEnd()]);
    expect(act(file("busy", 40 * MIN), over)).toMatchObject({ kind: "idle", since: NOW - 30 * MIN });
    // Right after a turn, the file has a moment to follow.
    expect(act(file("busy", 9 * MIN), conversation([0.05, reply("Done.")], [0.05, turnEnd()])).kind).toBe("working");
    // A damaged file never changes again.
    const broken = { broken: true };
    expect(act(file("busy", 90 * MIN, broken), over).kind).toBe("idle");
    expect(act(file("idle", 90 * MIN, broken), works).kind).toBe("working");
  });

  it("hears an open question or plan, though its file is damaged", () => {
    const old = (startedAt = NOW - 5 * HOUR) => file("busy", 90 * MIN, { broken: true, status: null, startedAt });
    const ask = call("AskUserQuestion", { questions: [{ question: "May I push it?", options: [{ label: "Push" }, { label: "Hold" }] }] });
    const asks = conversation([30, said("Fix it")], [21, call("Edit")], [20, ask], [20, result({}, "Edit")]);
    expect(act(old(), asks)).toMatchObject({ kind: "question", since: NOW - 20 * MIN, question: { question: "May I push it?" } });
    expect(act(old(), conversation([30, said("Plan it")], [20, call("ExitPlanMode")]))).toMatchObject({ kind: "approval", label: "Plan ready for review" });
    // It comes on the screen when the calls before it are done, and is gone from there once its process ended.
    expect(act(old(), conversation([30, said("Fix it")], [21, call("Bash")], [20, ask])).kind).toBe("working");
    expect(act(old(NOW - 10 * MIN), asks).kind).toBe("working");
    transcript.applyLines(asks, [line({ ...result({}, "AskUserQuestion"), timestamp: iso(NOW - MIN) })]);
    expect(act(old(), asks).kind).toBe("working");
  });

  it("shows a word of a newer Claude Code as busy, never as idle", () => {
    expect(act(file("compacting"), null)).toMatchObject({ kind: "background", label: "Compacting" });
  });
});

describe("a session that waits for your answer", () => {
  it("hears a question, and also a need without a question mark", () => {
    for (const text of [
      "All done. Should I open the PR?",
      "Want me to merge it now",
      "The branch is ready. It waits for your word before I push it.",
      "Two things are still open for you:\n- the price\n- the date",
      "I need your decision on the colors, then I go on.",
      "Everything passes, but I can't sign in. Please log in once in that window.",
      "Both work. Which one do you want?",
      "Run this in your terminal, then tell me what it says.",
    ])
      expect(needs.askIn(text), text).not.toBeNull();
  });

  it("leaves out offers, reports, code and what others are to do", () => {
    for (const text of [
      "The PR is merged.",
      "Done. Is there anything else you'd like me to do?",
      "All tests pass. Let me know if you want more detail.",
      "It is live. If you want, I can also add a chart.",
      "Nothing needs you now. The build runs for 20 minutes.",
      "I fixed it:\n```\nif (shall_I_go?) { echo 'should I stop?' }\n```\nIt works now.",
      "> Should I merge it?\nThat was the old question. It is merged.",
      'The page now asks "Are you sure?" before it deletes a file.',
      "I check the staging site now: does it load?",
    ])
      expect(needs.askIn(text), text).toBeNull();
  });

  it("gives the sentence that asks, short and without its marks", () => {
    expect(needs.askIn("The plan has 3 steps.\n\n- **Which** database should it use, `a` or `b`?\n\nThe rest is done.")).toBe("Which database should it use, a or b?");
    expect(needs.askIn(`Should I ${"very ".repeat(80)}slowly go on?`)!.length).toBeLessThanOrEqual(200);
  });

  it("is in Needs you wherever it stands: idle, long quiet, or with work that still runs", () => {
    const t = conversation([20, said("Fix it")], [10, reply("It is fixed. Should I push it?")], [10, turnEnd()]);
    const a = act(file("idle", 10 * MIN), t);
    expect(a).toMatchObject({ kind: "idle", askedYou: true, label: "Waiting for your reply", ask: "Should I push it?" });
    const states = [a, act(file("shell", 10 * MIN), t), activity.deriveActivity(file("idle", 10 * MIN), t, NOW + 9 * HOUR, QUIET)];
    expect(states.map((s) => s.kind)).toEqual(["idle", "background", "inactive"]);
    for (const s of states) expect([group(s), lookOf({ activity: s }), needsYou({ activity: s })]).toEqual(["needs", "waiting", true]);
  });

  it("asks until you answer. A command such as /model answers nothing", () => {
    const t = conversation([20, said("Fix it")], [10, reply("Should I push it?")], [10, turnEnd()], [5, said("<command-name>/model</command-name><command-args>opus</command-args>")]);
    expect(act(file("idle"), t).askedYou).toBe(true);
    transcript.applyLines(t, [line({ ...said("Yes"), timestamp: iso(NOW - MIN) })]);
    expect(act(file("idle"), t).askedYou).toBe(false);
  });

  it("still asks after a rename and a restart, where Claude Code writes a reply of its own", () => {
    const note = { type: "user", isMeta: true, message: { content: '<system-reminder>\nThe user named this session "Cart".\n</system-reminder>' } };
    const standIn = { type: "assistant", message: { model: "<synthetic>", stop_reason: "stop_sequence", content: [{ type: "text", text: "No response requested." }] } };
    const t = conversation([20, said("Fix it")], [10, reply("Should I push it?")], [10, turnEnd()], [5, note], [4, standIn]);
    expect(act(file("idle", 4 * MIN), t)).toMatchObject({ kind: "idle", askedYou: true, ask: "Should I push it?" });
  });

  it("takes haiku's word that you are needed, and a question in the reply against haiku's", () => {
    const quiet = conversation([5, reply("The draft is in the folder. I publish it after that.")]);
    expect(act(file("idle"), quiet).askedYou).toBe(false);
    expect(act(file("idle"), quiet, { verdict: { waitsFor: "person", ask: "Read the draft" } })).toMatchObject({ askedYou: true, ask: "Read the draft" });
    const asks = conversation([5, reply("Should I also add a chart?")]);
    expect(act(file("idle"), asks, { verdict: { waitsFor: "nobody", ask: null } }).askedYou).toBe(true);
    expect(act(file("idle"), asks, { dismissed: true }).askedYou).toBe(false);
    expect(act(file("idle"), quiet, { checking: true })).toMatchObject({ askedYou: false, checking: true });
  });

  it("needs you when its turn stopped on an error, and says which", () => {
    const t = conversation([5, { ...reply("You've reached your usage limit"), isApiErrorMessage: true }]);
    expect(act(file("idle"), t)).toMatchObject({ askedYou: true, label: "Stopped on an error", ask: "You've reached your usage limit" });
  });

  it("believes Claude Code about what a session in the background needs", () => {
    expect(act(file("idle", MIN, { needs: "approve the plan" }), null)).toMatchObject({ askedYou: true, ask: "approve the plan" });
  });

  it("puts each session in one list, the prompts in Needs you", () => {
    const kinds = ["working", "approval", "question", "waiting", "background", "idle", "inactive"] as const;
    const a = act(file("idle"), null);
    expect(kinds.map((kind) => group({ ...a, kind }))).toEqual(["working", "needs", "needs", "needs", "working", "idle", "inactive"]);
  });
});

describe("messages from other sessions", () => {
  const peer = (name: string) => ({ type: "user", message: { content: `<cross-session-message from="s1" from-name="${name}">Is the API ready?</cross-session-message>` } });

  it("are not yours: they answer nothing, and don't move the session to the front", () => {
    const t = conversation([20, said("Fix it")], [10, reply("Should I push it?")], [5, peer("API session")]);
    expect(t.lastPromptAt).toBe(NOW - 20 * MIN);
    expect(t.answeredAt).toBe(NOW - 20 * MIN);
    expect(t.peerAt).toBe(NOW - 5 * MIN);
    expect(t.chat.at(-1)).toMatchObject({ role: "tool", text: "Got a message from “API session”" });
  });
});

describe("session files", () => {
  const text = (o: object) => JSON.stringify({ pid: 7, sessionId: "a", cwd: "/w", startedAt: 1, kind: "interactive", entrypoint: "cli", status: "busy", ...o });

  it("reads a damaged file, and knows that its status is an old one", () => {
    expect(files.parseSessionFile(text({}), null)).toMatchObject({ pid: 7, status: "busy", broken: false });
    expect(files.parseSessionFile(`${text({ name: "a } b", waitingFor: "input needed" })}}`, null)).toMatchObject({ pid: 7, name: "a } b", broken: true, status: null, waitingFor: null });
    expect(files.parseSessionFile(text({}).slice(0, 40), null)).toBeNull();
    expect(files.parseSessionFile("", null)).toBeNull();
  });

  it("shows a conversation that moved to the background once, with the status of the process that works", () => {
    const f = (o: object) => files.parseSessionFile(text(o), null)!;
    const terminal = f({ pid: 7, sessionId: "old", status: "idle", parkedJobId: "0a1b2c3d", tmux: "cr-11111111:@0.%0" });
    const work = f({ pid: 9, sessionId: "new", kind: "bg", jobId: "0a1b2c3d", status: "busy", startedAt: 5 });
    const [one, ...rest] = files.joinParked([terminal, work]);
    expect(rest).toEqual([]);
    expect(one).toMatchObject({ pid: 7, workPid: 9, sessionId: "new", wasSessionId: "old", status: "busy", tmux: "cr-11111111:@0.%0", jobId: "0a1b2c3d", workStartedAt: 5 });
    // Without a terminal it has a tile of its own.
    expect(files.joinParked([work]).map((x) => [x.pid, x.kind])).toEqual([[9, "bg"]]);
    // Claude Code ended its process: what it still needs is in its job.
    const job: JobState = { id: "0a1b2c3d", sessionId: "new", cwd: "/w", name: "Mail", state: "blocked", needs: "say yes", createdAt: 1, updatedAt: 8, account: null };
    expect(files.joinParked([terminal], [job])[0]).toMatchObject({ pid: 7, sessionId: "new", status: "idle", needs: "say yes", statusUpdatedAt: 8 });
  });
});

/** A sample session, changed where the test needs it. */
function session(more: Partial<Session> = {}, doing: Partial<Activity> = {}): Session {
  const s = demo.demoSnapshot(NOW, demo.DEMO_MAX_COUNT).sessions.find((x) => x.activity.kind === "idle" && !x.activity.askedYou && !x.remoteUrl)!;
  return { ...s, ide: null, vscodeLinked: false, tmux: "cr-0a1b2c3d:@0.%0", hosted: true, claims: [], folder: null, coordinates: null, ...more, activity: { ...s.activity, ...doing } };
}

describe("the name on your phone", () => {
  const title = (name: string) => [{ type: "custom-title", customTitle: name }, { type: "agent-name", agentName: name }];
  const phone = (id: string, held = true) => ({ type: "bridge-session", bridgeSessionId: id, lastSequenceNum: 0, ...(held ? { noHistoryBackfill: true } : {}) });
  const connected = { type: "system", subtype: "bridge_status", content: "/remote-control is active" };
  const typed = (name: string) => ({ type: "system", subtype: "local_command", content: `<command-name>/rename</command-name>\n<command-args>${name}</command-args>` });
  const said = { type: "assistant", message: { model: "claude-opus-5-5", content: [{ type: "text", text: "Done." }] } };
  const noted = (...entries: object[]) => {
    const s = transcript.emptyState("/x.jsonl");
    transcript.applyLines(s, entries.map((e) => JSON.stringify(e)));
    return s.phone;
  };

  it("reads whether Claude Code holds it back, which never ends", () => {
    expect(noted(...title("Cart"), said)).toBeNull();
    expect(noted(phone("cse_1", false))).toMatchObject({ id: "session_1", held: false });
    expect(noted(phone("cse_1", false), phone("cse_2"))).toMatchObject({ id: "session_2", held: true });
    expect(noted(phone("cse_2"), phone("", false))).toMatchObject({ id: null, held: true });
    expect(noted(phone("cse_2"), phone("", false), phone("cse_3", false))).toMatchObject({ id: "session_3", held: true });
  });

  it("tells a name you gave on your phone from a /rename typed here, and from the name it was started with", () => {
    const there = [...title("Cart"), phone("cse_1"), connected];
    expect(noted(...there, ...title("Phone"), said)).toMatchObject({ name: "Phone", next: null });
    expect(noted(...there, ...title("Phone"))).toMatchObject({ name: null, next: "Phone" });
    expect(noted(...there, ...title("Typed"), typed("Typed"), said)).toMatchObject({ name: null, next: null });
    expect(noted(...there, ...title("Typed"), said, typed("Typed"))).toMatchObject({ name: null }); // renamed while it worked
    expect(noted(...there, ...title("Started"), phone("cse_1"), connected, said)).toMatchObject({ name: null, next: null });
    expect(noted(...there, ...title("Phone"), ...title("Started"), phone("cse_1"), connected)).toMatchObject({ name: "Phone", next: null });
    // Claude Code writes the title again with every turn. That is no new one.
    expect(noted(...there, ...title("Cart"), said)).toMatchObject({ name: null, next: null });
    // On claude.ai it is another session now, with a name of its own.
    expect(noted(...there, ...title("Phone"), said, phone("cse_2"))).toMatchObject({ id: "session_2", name: null });
    // Off the phone, a new title is only a new title.
    expect(noted(...there, phone(""), ...title("Later"), said)).toMatchObject({ name: null, next: null });
  });

  it("shows what your phone shows", async () => {
    const { MADE_UP, nameOnPhone, notePhoneName } = await import("../server/phone-names.ts");
    const note = { id: "session_1", held: true, name: null, next: null };
    expect(nameOnPhone("session_1", "Cart", null, HOUR)).toBe("Cart");
    expect(nameOnPhone("session_1", "Cart", { ...note, held: false }, HOUR)).toBe("Cart");
    expect(nameOnPhone("session_1", "Cart", note, HOUR)).toBe(MADE_UP);
    await notePhoneName("session_1", "Sent");
    expect(nameOnPhone("session_1", "Cart", note, HOUR)).toBe("Sent");
    expect(nameOnPhone("session_2", "Cart", note, HOUR)).toBe(MADE_UP);
    // Right after a start, a new title is the one it was started with.
    expect([2_000, HOUR].map((runsMs) => nameOnPhone("session_1", "Cart", { ...note, next: "Phone" }, runsMs))).toEqual(["Sent", "Phone"]);
    expect(nameOnPhone("session_1", "Cart", { ...note, name: "Phone" }, 2_000)).toBe("Phone");
    expect(nameOnPhone("session_1", "Cart", note, HOUR)).toBe("Phone"); // kept
  });
});

describe("the phone button", () => {
  const url = "https://claude.ai/code/session_1";

  it("sends a session, opens one that is there, and gives one the name it has here", () => {
    expect(phoneButton(session())).toMatchObject({ on: false, does: "send", label: "Remote control" });
    expect(phoneButton(session({ remoteUrl: url }))).toMatchObject({ on: true, does: "open", label: "On your phone" });
    const other = phoneButton(session({ name: "Checkout", remoteUrl: url, remoteName: "shield-9a" }));
    expect(other).toMatchObject({ on: true, does: "send" });
    expect(other.tip).toBe("On your phone as “shield-9a”. Click to name it “Checkout” there too");
  });

  it("waits while a prompt is open, but not for a reply that asks you something", () => {
    for (const kind of ["approval", "question", "waiting"] as const) expect(phoneButton(session({}, { kind })).does).toBeNull();
    expect(phoneButton(session({}, { askedYou: true })).does).toBe("send");
    // It is there already: only its name has to wait.
    expect(phoneButton(session({ remoteUrl: url, remoteName: "x" }, { kind: "question" })).does).toBe("open");
    expect(phoneButton(session({ remoteUrl: url, remoteName: "x", tmux: null, hosted: false })).does).toBe("open");
  });

  it("starts a session again for a name that Claude Code holds back, but never cuts off its work", () => {
    const held = { nameHeld: true, remoteUrl: url, remoteName: "Chat on …" };
    expect(phoneButton(session({ ...held, name: "Checkout" }))).toMatchObject({ does: "send", tip: "On your phone as “Chat on …”. Click to name it “Checkout” there too. It starts again for that" });
    expect(phoneButton(session({ nameHeld: true })).tip).toBe("Remote control: continue this session on your phone. It starts again to get its name there");
    // Its name has to wait. It works on your phone all the same.
    expect(phoneButton(session(held, { kind: "working" }))).toMatchObject({ on: true, does: "open" });
    expect(phoneButton(session({ nameHeld: true }, { kind: "working" })).does).toBe("send");
    expect(phoneButton(session({ ...held, hosted: false })).does).toBe("open");
    expect([
      restartRefusal(session()),
      restartRefusal(session({ asleep: true, hosted: false })),
      restartRefusal(session({}, { kind: "background" })),
      restartRefusal(session({ hosted: false })),
      restartRefusal(session({ jobId: "0a1b2c3d" })),
    ]).toEqual([null, null, "Click again when it is idle.", expect.stringMatching(/^Move it here first/), expect.stringMatching(/in the Claude app/)]);
  });

  it("wakes a session that sleeps", () => {
    expect(phoneButton(session({ asleep: true, tmux: null, hosted: false }))).toMatchObject({ does: "send", tip: "Remote control: wake it and continue on your phone" });
  });
});

describe("alerts", () => {
  const snap = (...sessions: Session[]): Snapshot => ({ ...demo.demoSnapshot(NOW, 1), sessions });
  const s = (doing: Partial<Activity>, more: Partial<Session> = {}) => session({ name: "Checkout", lastUsedAt: NOW - HOUR, ...more }, { since: NOW, ...doing });
  const titles = (...steps: Session[]) => {
    const ended = new Set<string>();
    return steps.map((x, i) => alertsFor(i ? snap(steps[i - 1]) : null, snap(x), ended).map((a) => `${a.tone}: ${a.title}`)).flat();
  };

  it("says that a session waits for your reply, once", () => {
    const asks = s({ kind: "idle", askedYou: true, ask: "Should I push it?" });
    expect(titles(s({ kind: "working" }), asks, asks)).toEqual(["attention: Checkout is waiting for your reply"]);
    // Haiku needs a moment to read the reply: no "finished" before it did.
    expect(titles(s({ kind: "working" }), s({ kind: "idle", checking: true }), asks)).toEqual(["attention: Checkout is waiting for your reply"]);
    expect(titles(s({ kind: "working" }), s({ kind: "idle", checking: true }), s({ kind: "idle" }))).toEqual(["done: Checkout finished"]);
  });

  it("says finished only when it is: not while it goes on by itself", () => {
    expect(titles(s({ kind: "working" }), s({ kind: "background", resumes: true }))).toEqual([]);
    expect(titles(s({ kind: "working" }), s({ kind: "background", resumes: false }))).toEqual(["done: Checkout finished"]);
  });

  it("keeps still when you wrote to the session a moment ago, and for a session that is new or asleep", () => {
    const here = { lastUsedAt: NOW - 5_000 };
    expect(titles(s({ kind: "working" }, here), s({ kind: "idle", askedYou: true }, here))).toEqual([]);
    expect(titles(s({ kind: "idle" }), s({ kind: "idle" }, { asleep: true }))).toEqual([]);
    expect(alertsFor(snap(), snap(s({ kind: "idle", askedYou: true })), new Set())).toEqual([]);
  });

  it("still tells of prompts", () => {
    expect(titles(s({ kind: "working" }), s({ kind: "approval" }), s({ kind: "working" }), s({ kind: "question" }))).toEqual(["attention: Checkout needs your approval", "attention: Checkout asked you a question"]);
  });
});

describe("another Claude account", () => {
  it("takes a session at rest that Control Room can start again, and one that sleeps", () => {
    expect(switchRefusal(session())).toBeNull();
    expect(switchRefusal(session({}, { kind: "inactive", askedYou: true }))).toBeNull();
    expect(switchRefusal(session({ asleep: true, hosted: false, tmux: null }))).toBeNull();
    for (const kind of ["working", "approval", "question", "waiting", "background"] as const) expect(switchRefusal(session({}, { kind }))).toMatch(/Wait until it is idle/);
    expect(switchRefusal(session({ hosted: false, tmux: null, ide: "vscode" }))).toMatch(/Move it here/);
  });

  it("leaves alone what belongs to its account", () => {
    expect(switchRefusal(session({ terminal: { command: null, screen: [] } }))).toMatch(/Only a Claude Code session/);
    expect(switchRefusal(session({ served: true }))).toMatch(/claude\.ai/);
    expect(switchRefusal(session({ asleep: true, jobId: "0a1b2c3d" }))).toMatch(/background/);
    // Its threads message it by name, which works on one account only.
    expect(switchRefusal(session({ folder: "Cart work", coordinates: "Cart work" }))).toMatch(/coordinates “Cart work”/);
  });
});

describe("sleep", () => {
  it("is only for a session at rest that can come back here", () => {
    expect(sleepRefusal(session())).toBeNull();
    expect(sleepRefusal(session({}, { kind: "inactive", askedYou: true }))).toBeNull();
    for (const kind of ["working", "approval", "question", "waiting", "background"] as const) expect(sleepRefusal(session({}, { kind }))).not.toBeNull();
    expect(sleepRefusal(session({ asleep: true }))).toMatch(/already/);
    expect(sleepRefusal(session({ hosted: false, tmux: null, ide: "vscode" }))).toMatch(/Move it here/);
    // In the background without a terminal: Claude Code itself can stop and start it.
    expect(sleepRefusal(session({ hosted: false, tmux: null, jobId: "0a1b2c3d" }))).toBeNull();
    expect(sleepRefusal(session({ terminal: { command: null, screen: [] } }))).not.toBeNull();
  });

  it("comes by itself after a time of rest, unless something may still need the session", () => {
    const old = { lastUsedAt: NOW - 9 * HOUR, lastActivityAt: NOW - 3 * HOUR };
    const rests = (more: Partial<Session> = {}, doing: Partial<Activity> = {}, peerAt: number | null = null, lead: string[] = []) =>
      sleeping.restsLongEnough(session({ ...old, ...more }, { since: NOW - 3 * HOUR, ...doing }), peerAt, lead, NOW, 2 * HOUR);
    expect(rests()).toBe(true);
    expect(rests({ lastUsedAt: NOW - HOUR })).toBe(false);
    expect(rests({}, { askedYou: true })).toBe(true); // its tile stays in Needs you
    expect(rests({}, { checking: true })).toBe(false);
    expect(rests({}, { kind: "background" })).toBe(false);
    expect(rests({ remoteUrl: "https://claude.ai/code/session_1" })).toBe(false);
    expect(rests({ coordinates: "Bugs" })).toBe(false);
    expect(rests({ folder: "Bugs" })).toBe(true);
    expect(rests({ folder: "Bugs" }, {}, null, ["Bugs"])).toBe(false);
    expect(rests({}, {}, NOW - 5 * HOUR)).toBe(false);
    expect(rests({}, {}, NOW - 13 * HOUR)).toBe(true);
    expect(rests({ hosted: false, tmux: null, ide: "vscode" })).toBe(false);
    const claims = [{ repo: "/r", worktree: "/w", branch: "b", note: "", paths: ["a"], leases: [], live: true }];
    expect(rests({ claims })).toBe(false);
    const long = { lastUsedAt: NOW - 20 * HOUR, lastActivityAt: NOW - 13 * HOUR };
    expect(rests({ claims, ...long }, { since: NOW - 13 * HOUR })).toBe(true);
  });

  it("keeps the tile, under a number that is no process, until the conversation runs again", () => {
    const slept = { cwd: "/w", account: null, jobId: null, name: "Checkout", startedAt: 1, idleSince: 5, sleptAt: 9, model: "claude-opus-5-5", effort: "high", mode: "auto" };
    const id = "0a1b2c3d-0000-4000-8000-000000000000";
    const [f] = asleep.asleepFiles([], [], NOW, [[id, slept]]);
    expect(f).toMatchObject({ sessionId: id, asleep: true, status: "idle", statusUpdatedAt: 5, cwd: "/w" });
    expect(asleep.isAsleepPid(f.pid)).toBe(true);
    expect(asleep.asleepPid(id)).toBe(f.pid);
    const running = { ...f, pid: 7, workPid: 7, asleep: false } as SessionFile;
    expect(asleep.asleepFiles([running], [], NOW, [[id, slept]])).toEqual([]);
  });

  it("shows a background session that Claude Code stopped while it waits for you, for two weeks", () => {
    const job: JobState = { id: "0a1b2c3d", sessionId: "s1", cwd: "/w", name: "Mail", state: "blocked", needs: "say yes", createdAt: 1, updatedAt: NOW - HOUR, account: null };
    expect(asleep.asleepFiles([], [job], NOW, [])).toMatchObject([{ sessionId: "s1", jobId: "0a1b2c3d", needs: "say yes", asleep: true }]);
    for (const more of [{ state: "done" }, { updatedAt: NOW - 15 * 24 * HOUR }, { sessionId: null }]) expect(asleep.asleepFiles([], [{ ...job, ...more }], NOW, [])).toEqual([]);
  });

  it("opens a session without a terminal in a console here", () => {
    expect(openTarget({ tmux: null, ide: null, asleep: true }, "vscode")).toEqual({ kind: "console" });
    expect(openTarget({ tmux: null, ide: null, jobId: "0a1b2c3d" }, "vscode")).toEqual({ kind: "console" });
    expect(openTarget({ tmux: null, ide: "vscode", jobId: "0a1b2c3d" }, "zed")).toEqual({ kind: "ide", ide: "vscode" });
  });
});

describe("a message you have not sent", () => {
  const rule = "─".repeat(60);
  const box = (typed: string, top = rule, above = "  Done.") => `${above}\n${top}\n${typed}\n${rule}\n  ⏵⏵ auto mode on`;

  it("is told apart from an empty box and from a suggestion", async () => {
    const { promptBox } = await import("../server/typing.ts");
    const typed = (screen: string) => promptBox(screen)?.typed;
    expect(typed(box("\x1b[39m❯\u00a0"))).toBe("");
    expect(typed(box("\x1b[2m❯\u00a0\x1b[0m"))).toBe("");
    expect(typed(box("\x1b[39m❯\u00a0\x1b[2mrun the tests again\x1b[0m"))).toBe("");
    expect(typed(box("\x1b[39m❯\u00a0please fix"))).toBe("please fix");
    expect(typed(box("\x1b[39m❯\u00a0first\n  a second line"))).toBe("first a second line");
    expect(typed(box("\x1b[38;5;204m!\u00a0\x1b[39mls"))).toBe("! ls");
  });

  it("is found under a long name, and in a message longer than the box", async () => {
    const { promptBox } = await import("../server/typing.ts");
    // The name takes the whole upper line of a narrow console.
    expect(promptBox(box("❯\u00a0", " Control Room: a very long name of a session with many wo… ─"))).toEqual({ typed: "", stashed: false });
    expect(promptBox(box("  line 17\n  line 18", "─── ↑ 17 more  Cart ─"))?.typed).toBe("line 17 line 18");
  });

  it("is seen when it waits aside, but not when the conversation only talks about it", async () => {
    const { promptBox } = await import("../server/typing.ts");
    const aside = (above: string) => promptBox(box("❯\u00a0", rule, above))?.stashed;
    expect(aside(`${" ".repeat(30)}ctrl+y to paste deleted text · draft stashed`)).toBe(true);
    expect(aside("  It shows “draft stashed” then.\n")).toBe(false);
  });

  it("is not looked for where no prompt box shows", async () => {
    const { promptBox } = await import("../server/typing.ts");
    expect(promptBox("  Do you want to proceed?\n  ❯ 1. Yes\n    2. No")).toBeNull();
    expect(promptBox(`${rule}\n  Showing detailed transcript · ctrl+o to toggle`)).toBeNull();
    expect(promptBox("")).toBeNull();
  });
});

describe("memory", () => {
  it("counts a session with everything it started, as Activity Monitor does", async () => {
    const m = await import("../server/memory.ts");
    expect([...m.parseTop("Processes: 3 total\nPID    MEM\n17     512M+\n4*     1G\n9      2048K-\nx      1M\n")]).toEqual([[17, 512], [4, 1024], [9, 2]]);
    const row = (pid: number, ppid: number) => [pid, { pid, ppid, cpu: 0, comm: "x" }] as const;
    const children = m.childrenOf(new Map([row(1, 0), row(17, 1), row(4, 17), row(9, 4), row(30, 1)]));
    expect(m.processTree(17, children)).toEqual([17, 4, 9]);
    expect(["1\n", "2\n", "4\n", ""].map(m.pressureName)).toEqual(["normal", "high", "critical", "normal"]);
    expect([gigabytes(640), gigabytes(1482)]).toEqual(["640 MB", "1.4 GB"]);
  });

  it("knows which MCP servers run on this Mac, by name only", async () => {
    const { localServers } = await import("../server/mcp.ts");
    expect(localServers(JSON.stringify({ mcpServers: { db: { command: "uvx", env: { KEY: "secret" } }, web: { type: "http", url: "https://x" } } }))).toEqual(["db"]);
    expect(localServers("{")).toEqual([]);
  });
});

describe("what haiku reads in a reply", () => {
  it("gives who acts next, and what you must do only when it is you", async () => {
    const { parseSummary } = await import("../server/summaries.ts");
    const answer = (o: object) => parseSummary(JSON.stringify({ headline: "Fixing it.", now: "Done", ...o }));
    expect(answer({ waits_for: "person", ask: " Pick a color " })).toEqual({ headline: "Fixing it", now: "Done", waitsFor: "person", ask: "Pick a color" });
    expect(answer({ waits_for: "nobody", ask: "Pick a color" })).toMatchObject({ waitsFor: "nobody", ask: null });
    expect(answer({ waits_for: "maybe" })).toMatchObject({ waitsFor: null, ask: null });
  });

  it("gets the last reply whole at its end, once, and a very long one without its middle", async () => {
    const { buildPrompt, clipReply } = await import("../server/summaries.ts");
    const last = `Start ${"word ".repeat(200)}. Should I push it?`;
    const prompt = buildPrompt({ sessionId: "a", account: null, basisAt: 1, status: "Its turn is over", title: null, story: null, note: null, firstPrompt: "Fix it", recent: [{ role: "user", text: "Fix it" }, { role: "assistant", text: last }], reply: { text: last, at: 1 } });
    expect(prompt.endsWith("Should I push it?")).toBe(true);
    expect(prompt.split("Start word")).toHaveLength(2);
    const clipped = clipReply(`${"a".repeat(9_000)}END`);
    expect([clipped.length < 5_100, clipped.endsWith("END"), clipped.includes("[…]")]).toEqual([true, true, true]);
  });
});

describe("small files of the app", () => {
  it("keep the newest entries, and survive a file that is no JSON", async () => {
    const { MapFile } = await import("../server/store-file.ts");
    const path = join(home, "small", "x.json");
    const isNumber = (v: unknown): v is number => typeof v === "number";
    const a = new MapFile<number>(path, isNumber, 2);
    await Promise.all([a.set("one", 1), a.set("two", 2), a.set("three", 3), a.set("two", null)]);
    expect(new MapFile<number>(path, isNumber).entries()).toEqual([["three", 3]]);
    mkdirSync(join(home, "small"), { recursive: true });
    writeFileSync(path, '{"a": 1, "b": "x"');
    expect(new MapFile<number>(path, isNumber).entries()).toEqual([]);
  });

  it("remember which reply you said doesn't need you, and no later one", async () => {
    const { dismiss, isDismissed } = await import("../server/dismissed.ts");
    await dismiss("s1", 5);
    expect([isDismissed("s1", 5), isDismissed("s1", 6), isDismissed("s2", 5)]).toEqual([true, false, false]);
  });
});

describe("a session that goes on in a new process", () => {
  it("writes its claims again, and says which one another session took meanwhile", async () => {
    const { renewClaims } = await import("../server/claims.ts");
    const repo = mkdtempSync(join(home, "repo-"));
    mkdirSync(join(repo, "scripts"));
    // The repo's own script refuses files that a live session claimed.
    writeFileSync(join(repo, "scripts", "worktree_session.py"), "import json, sys\nopen('said', 'a').write(json.dumps(sys.argv[1:]) + '\\n')\nsys.exit('taken' in sys.argv)\n");
    const claim = (branch: string, paths: string[]) => ({ worktree: `/w/${branch}`, branch, paths, leases: [], note: "", live: true, repo });
    expect(await renewClaims([claim("cart", ["src", "-x"]), claim("search", ["taken"]), claim("empty", [])], "abc", 42)).toEqual(["search"]);
    const said = readFileSync(join(repo, "said"), "utf8").trim().split("\n").map((l) => JSON.parse(l) as string[]);
    expect(said).toEqual([
      ["--session", "abc", "--pid", "42", "claim", "--worktree", "/w/cart", "--", "src", "-x"],
      ["--session", "abc", "--pid", "42", "claim", "--worktree", "/w/search", "--", "taken"],
    ]);
  });

  it("keeps its place in the list when its conversation gets a new id", async () => {
    const order = await import("../server/order.ts");
    await order.place("was", 9_000, 8_000);
    order.noteUsed("was");
    order.keepPlace("was", "now");
    expect([order.usedAt("now"), order.sortKey("now", 1)]).toEqual([order.usedAt("was"), order.sortKey("was", 1)]);
    order.noteUsed("other");
    order.keepPlace("was", "other"); // it has a time of its own
    expect(order.usedAt("other")).toBeGreaterThanOrEqual(order.usedAt("was"));
  });
});

describe("how often Control Room looks", () => {
  it("looks less often while no window is on screen", async () => {
    const { isWatched, pace, setVisible, windowClosed, windowOpened } = await import("../server/pace.ts");
    windowOpened("a", false);
    expect([isWatched(), pace(10)]).toEqual([false, 40]);
    setVisible("a", true);
    expect([isWatched(), pace(10)]).toEqual([true, 10]);
    windowClosed("a");
    setVisible("a", true); // its last word can come after it closed
    expect(isWatched()).toBe(false);
  });
});
