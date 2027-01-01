import { existsSync } from "node:fs";
import { claudeCommand, isEffort, isMode, isModel, modeName, modelAlias, MODELS } from "../shared/claude.ts";
import { leadRefusal } from "../shared/folders.ts";
import { openTarget } from "../shared/ides.ts";
import { restartRefusal } from "../shared/phone.ts";
import { switchRefusal } from "../shared/state.ts";
import type { AccountRef, ActionResult, ClosePlan, CloseRequest, Session, WorktreeReport } from "../shared/types.ts";
import { accountByDir, copyConversation, homeDir } from "./homes.ts";
import { chromeArgs, chromeProfiles, profileOf } from "./chrome.ts";
import { currentAccount, readAccount } from "./account.ts";
import { addSleeper, sleeperOf } from "./asleep.ts";
import { endClaim, forgetClaims, repoClaims } from "./claims.ts";
import { accountFolder, folderSetting, settings } from "./config.ts";
import { connectionsFollow } from "./connections.ts";
import { git, listWorktrees } from "./git.ts";
import { prForBranch, type PrRow } from "./github.ts";
import { stopConsole } from "./console.ts";
import { dismiss } from "./dismissed.ts";
import { hostedSessions, type StartOptions, startAgent, startSession, startShell, tmuxReady } from "./hosted.ts";
import { agentTool } from "./agents.ts";
import { chosenIde, openInIde } from "./ide.ts";
import type { Monitor } from "./monitor.ts";
import { findTranscript, noteMode, replyKey } from "./monitor.ts";
import { readSessionFiles, type SessionFile } from "./session-files.ts";
import { continueHere, endProcesses, forgetAsleep, hostedFile, jobKey, sleepRefusalNow, sleepSession, type Started, stopProcess, takeClaimsAlong, wakeSession } from "./sleeping.ts";
import { addFolder, cleanFolder, coordinatorOf, folderNamed, folderNames, placeFolder, removeFolder, renameFolder, setCoordinator, setFolder, shiftFolder } from "./folders.ts";
import { leadOptions, memberOptions, promotion, writeThreadScript } from "./projects.ts";
import { cleanName, saveName } from "./names.ts";
import { launch, run, sleep } from "./proc.ts";
import { notePhoneName } from "./phone-names.ts";
import { isNamed, REMOTE_COMMAND, REMOTE_OFF, remoteRefusal, remoteTitle, renameCommand } from "./remote.ts";
import { place } from "./order.ts";
import { keepDefaults, readTap, type Tap } from "./statusline.ts";
import { boxOf, find, freshFile, KEYS, screenOf, sendAnswer, sendKeys, typeCommand } from "./typing.ts";
import { closeTerminal, focusTerminal, renameTerminal } from "./vscode.ts";
import { buildReport, insidePath, worksIn } from "./worktrees.ts";

async function settle(pid: number, from: string): Promise<boolean> {
  for (let i = 0; i < 10; i++) {
    await sleep(200);
    const now = await freshFile(pid);
    if (!now || now.status !== from) return true;
  }
  return false;
}

const UNSEEN = "Claude Code can't read its own file of this session any more, and Control Room can't see its terminal. Answer it there.";

export async function answerPermission(monitor: Monitor, pid: number, approve: boolean): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  // Re-read the status right now: a stale card must never press Enter into a prompt that moved on.
  const now = await freshFile(pid);
  if (now?.broken && !now.tmux) return { ok: false, message: UNSEEN };
  if (!now || now.status !== "waiting" || !(now.waitingFor ?? "").includes("permission")) {
    return { ok: false, message: "The session is no longer waiting for approval." };
  }
  const r = await sendAnswer(s, approve ? KEYS.enter : KEYS.escape, approve ? "Enter" : "Escape");
  if (!r.ok) return r;
  const moved = await settle(pid, "waiting");
  await monitor.fresh();
  return { ok: true, message: moved ? (approve ? "Approved" : "Rejected") : "Sent — the session has not moved yet" };
}

export async function answerQuestion(monitor: Monitor, pid: number, option: number): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const now = await freshFile(pid);
  if (now?.broken && !now.tmux) return { ok: false, message: UNSEEN };
  const q = s.activity.question;
  if (!now || now.status !== "waiting" || !(now.waitingFor ?? "").includes("input") || !q) {
    return { ok: false, message: "The session is no longer asking." };
  }
  if (q.count !== 1 || q.multiSelect || option < 0 || option >= q.options.length || option > 8) {
    return { ok: false, message: "Answer this one in the terminal." };
  }
  const r = await sendAnswer(s, String(option + 1), null);
  if (!r.ok) return r;
  const moved = await settle(pid, "waiting");
  await monitor.fresh();
  return moved
    ? { ok: true, message: `Answered “${q.options[option].label}”` }
    : { ok: false, message: "Sent your answer, but the question is still open. Look at its console." };
}

const DAMAGED = "Claude Code can't read its own file of this session any more, so Control Room can't see if that worked. Put it to sleep and wake it once: that repairs it.";

/** Gives the session this name in Claude Code too, so your phone, /resume and its other sessions show the same one. */
async function giveName(s: Session, title: string): Promise<ActionResult> {
  const r = await typeCommand(s, renameCommand(title));
  if (!r.ok) return r;
  for (let i = 0; i < 16; i++) {
    await sleep(250);
    if (isNamed((await freshFile(s.pid))?.name ?? null, title)) return { ok: true, message: `Named “${title}”` };
  }
  return { ok: false, message: "Claude Code did not take its name. Look at the session to see why." };
}

type OnPhone = ActionResult & { pid?: number };

const sending = new Map<string, Promise<OnPhone>>(); // a second click joins the first, which can take some seconds

/** Puts the session on your phone under the name it has here. Every phone button and key comes through this. */
export function startRemoteControl(monitor: Monitor, pid: number): Promise<OnPhone> {
  const s = find(monitor, pid);
  if (!s) return Promise.resolve({ ok: false, message: "That session is gone." });
  const sent = sending.get(s.sessionId) ?? toPhone(monitor, s).finally(() => sending.delete(s.sessionId));
  sending.set(s.sessionId, sent);
  return sent;
}

/**
 * The name goes in first, with /rename: whatever follows /remote-control itself goes to Claude as a message. Claude Code
 * runs both at once, even mid-turn. One that is there already under another name gets the right one. Where Claude Code
 * holds the name back, the session starts again with it.
 */
async function toPhone(monitor: Monitor, picked: Session): Promise<OnPhone> {
  let s: Session | null = picked;
  if (s.terminal) return { ok: false, message: "Only a Claude Code session can go to your phone." };
  const title = remoteTitle(s.name, s.nameSource);
  const there = s.remoteUrl !== null;
  if (there && s.remoteName === null) return { ok: true, message: "It is already on your phone." };
  if (title && s.nameHeld) {
    const why = await cantRestart(monitor, s);
    if (!why) return startOnPhone(monitor, s, title);
    if (there) return { ok: false, message: `${HELD} ${why}` };
  }
  // One that sleeps, or runs in the background without a console, needs a terminal to type in.
  if (s.asleep || (s.jobId && !s.tmux && !s.vscodeLinked)) {
    const woken = await wakeSession(monitor, s.pid);
    if (!woken.ok || !woken.pid) return woken;
    s = find(monitor, woken.pid);
    if (!s || !(await atItsPrompt(s))) return { ok: false, message: "It is awake, but asks something first. Answer it in its console, then try again.", pid: woken.pid };
    // One that fell asleep on your phone goes there again by itself. A command meanwhile would open a menu.
    if (monitor.transcriptOf(s.pid)?.phone?.id) await onPhone(s.sessionId, 8_000);
  }
  if (!s.tmux && !s.vscodeLinked) {
    const helper = s.ide === "vscode" ? ", or install the VS Code helper (Settings)" : "";
    return { ok: false, message: `Control Room can't type in this terminal. Type there: ${title ? `${renameCommand(title).trim()}, then ` : ""}/remote-control${helper}.` };
  }
  const before = await freshFile(s.pid);
  const refused = remoteRefusal(before);
  if (refused) return { ok: false, message: refused };
  if (before!.broken) return { ok: false, message: DAMAGED };
  const named = !title || isNamed(before!.name, title) ? null : await giveName(s, title);
  // A second /remote-control would open Claude Code's Remote Control menu in the terminal.
  if (!before!.bridgeSessionId) {
    const r = await typeCommand(s, REMOTE_COMMAND);
    if (!r.ok) return r;
  }
  const id = before!.bridgeSessionId ?? (await onPhone(s.sessionId, 6_000));
  if (!id) return { ok: false, message: "Sent /remote-control, but it did not connect. Look at the session to see why." };
  if (named?.ok !== false) await keepName(s, title);
  const now = await notedOnPhone(monitor, s.pid, id);
  if (now?.nameHeld && now.remoteName !== null) {
    const why = await cantRestart(monitor, now);
    if (!why) return startOnPhone(monitor, now, title);
    return { ok: true, message: `On your phone now, but as “${now.remoteName}”. ${HELD} ${why}`, pid: s.pid };
  }
  if (there) return { ok: named?.ok !== false, message: named?.ok === false ? named.message : `Your phone shows it as “${title}” now.` };
  const as = !title ? "" : named?.ok === false ? `, but not under its name: ${named.message}` : ` as “${title}”`;
  return { ok: true, message: `On your phone now${as}${as.endsWith(".") ? "" : "."} ${OPEN_APP}`, pid: s.pid };
}

const OPEN_APP = "Open the Claude app and tap Code.";
const HELD = "Another Claude account had it there before, so Claude Code holds its name back until it starts again.";
const SOON_MS = 20_000; // Claude Code starts and connects within this time, unless it asks you something first

/** The session once its conversation tells of its time on your phone, which is a moment after it connects. */
async function notedOnPhone(monitor: Monitor, pid: number, bridgeId: string): Promise<Session | null> {
  for (let i = 0; ; i++) {
    await monitor.fresh();
    const t = monitor.transcriptOf(pid);
    // Without a message there is no conversation yet.
    if (!t || t.phone?.id === bridgeId || i === 8) return find(monitor, pid);
    await sleep(250);
  }
}

/** The session's id on claude.ai, once it is on your phone; null when that takes too long. */
async function onPhone(sessionId: string, waitMs: number): Promise<string | null> {
  for (const from = Date.now(); Date.now() < from + waitMs; ) {
    await sleep(Date.now() < from + SOON_MS ? 250 : 2_000);
    const f = (await readSessionFiles()).find((x) => x.sessionId === sessionId && x.bridgeSessionId);
    if (f) return f.bridgeSessionId;
  }
  return null;
}

/** Why the session can't start again right now to get its name on your phone, and what to do; null when it can. */
async function cantRestart(monitor: Monitor, s: Session): Promise<string | null> {
  const why = restartRefusal(s);
  if (why || s.asleep) return why;
  const f = monitor.files.get(s.pid);
  return f ? sleepRefusalNow(s, f) : "That session is gone.";
}

/**
 * Starts the session again and puts it on your phone under this name: the one a session starts with is the only name
 * Claude Code passes on for a conversation that another account had there. The conversation goes on where it was.
 */
async function startOnPhone(monitor: Monitor, s: Session, title: string, again = true): Promise<OnPhone> {
  // Without this it would come back as the session it is on claude.ai now, which keeps the name it has there.
  const left = s.remoteUrl !== null;
  if (left && !(await leavePhone(s))) return { ok: false, message: "Claude Code did not take it off your phone, so it keeps its name there. Look at the session to see why." };
  if (!s.asleep) {
    const slept = await sleepSession(monitor, s.pid);
    if (!slept.ok) return { ok: false, message: left ? `It is off your phone now, but did not start again. ${slept.message}` : slept.message };
  }
  const asleep = monitor.snapshot?.sessions.find((x) => x.sessionId === s.sessionId);
  if (!asleep) return { ok: false, message: "That session is gone." };
  const before = left ? null : monitor.transcriptOf(asleep.pid)?.phone?.id;
  const woken = await wakeSession(monitor, asleep.pid, title);
  if (!woken.ok) return woken;
  await keepName(s, title);
  const sessionId = find(monitor, woken.pid ?? asleep.pid)?.sessionId ?? s.sessionId;
  // You may answer what it asks first a while later. Its name there is noted then too.
  const connected = onPhone(sessionId, 10 * 60_000).then(async (id) => {
    if (id && id !== before) await notePhoneName(id, title);
    return id;
  });
  const id = await Promise.race([connected, sleep(SOON_MS).then(() => null)]);
  await monitor.fresh();
  const now = monitor.snapshot?.sessions.find((x) => x.sessionId === sessionId);
  if (!now) return { ok: false, message: "Claude Code stopped right after it started." };
  if (!id) {
    const asks = now.asleep || (await freshFile(now.pid))?.status === "waiting";
    const message = asks ? `It asks something first. Answer it in its console, and it goes to your phone as “${title}”.` : "It started again, but is not on your phone yet. Look at the session to see why.";
    return { ok: false, message, pid: now.pid };
  }
  // It fell asleep on your phone, and came back as the same session there, under the name it had.
  if (id === before && now.remoteName && again) return startOnPhone(monitor, now, title, false);
  return { ok: true, message: `On your phone now as “${now.remoteName ?? title}”. ${OPEN_APP}`, pid: now.pid };
}

/** Turns Remote Control off in the session. Says whether that worked. */
async function leavePhone(s: Session): Promise<boolean> {
  if (!(await typeCommand(s, REMOTE_OFF)).ok) return false;
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    if (!(await freshFile(s.pid))?.bridgeSessionId) return true;
  }
  return false;
}

/** Your phone keeps the name it got. Kept here too, the tile can't move on to a newer title or summary. */
async function keepName(s: Session, title: string): Promise<void> {
  if (title && s.nameSource !== "tab" && s.nameSource !== "saved") await saveName(s.sessionId, title).catch(() => {});
}

/** Whether a session that was just woken takes commands: a long conversation may ask first how to continue it. */
async function atItsPrompt(s: Session): Promise<boolean> {
  for (let i = 0; i < 40; i++) {
    if ((await freshFile(s.pid))?.status === "waiting") return false;
    if (await boxOf(s)) return true;
    await sleep(250);
  }
  return false;
}

const MOVE_HINT = "Move it here first (Move here, in its details).";

/** Why Control Room can't type in the session's terminal, or null when it can. */
function outOfReach(s: Session): string | null {
  if (s.asleep) return "It sleeps. Wake it first.";
  if (s.jobId && !s.tmux) return "It runs in the background. Open its console first.";
  return s.tmux || s.vscodeLinked ? null : `Control Room can't type in this terminal. ${MOVE_HINT}`;
}

/** Why the session's model, effort or mode can't change from here right now, or null when it can. */
async function tuneRefusal(s: Session, what: "model" | "effort" | "mode"): Promise<string | null> {
  const far = outOfReach(s);
  if (far) return far;
  // The mode moves one Shift+Tab at a time, so Control Room has to see the screen to know where it is.
  if (what === "mode" && !s.tmux) return `Press Shift+Tab in its terminal to change the mode, or ${MOVE_HINT.toLowerCase()}`;
  const now = await freshFile(s.pid);
  if (!now) return "That session is gone.";
  // An open prompt takes every key: Shift+Tab there approves edits for the rest of the session.
  if (now.status === "waiting") return "Answer the session first, then try again.";
  // A command typed during a turn waits for the turn to end, after the saved default was put back.
  if (what !== "mode" && now.status !== "idle") return now.broken ? DAMAGED : `Wait until it is idle. Claude Code changes the ${what} between turns.`;
  return null;
}

/** A command that Claude Code runs between turns only: one typed during a turn would wait, and run after this has ended. */
const typeWhileIdle = (s: Session, command: string) =>
  typeCommand(s, `${command} `, (f) => (f?.status === "idle" ? null : "It started something meanwhile, so nothing changed."));

// Claude Code asks first when the conversation is cached: "Switch model?" or "Change effort level?", Yes chosen.
export const ASKS_TO_SWITCH = /(Switch model|Change effort level)\?[\s\S]*❯ 1\. Yes/;

/** Whether the question on screen is Claude Code asking to confirm the switch just typed. */
async function asksToSwitch(s: Session): Promise<boolean> {
  // A VS Code terminal can't be read; it was idle right before the command, so the command is what asks.
  return !s.tmux || ASKS_TO_SWITCH.test((await screenOf(s)) ?? "");
}

/**
 * Waits for the status line to report what the command changed; it can lag a few seconds behind. When Claude Code asks
 * to confirm first, this says yes, as you would: the switch is what you picked. It happens here, while your defaults
 * are kept, because Claude Code saves the new one as your default right when you say yes.
 */
async function switched(s: Session, done: (t: Tap) => boolean): Promise<Tap | null> {
  let confirmed = false;
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    const t = await readTap(s.sessionId);
    if (t && done(t)) return t;
    if (!confirmed && (await freshFile(s.pid))?.status === "waiting" && (await asksToSwitch(s))) {
      confirmed = true;
      if (!(await sendKeys(s, KEYS.enter, "Enter")).ok) return null;
    }
  }
  return null;
}

export async function setModel(monitor: Monitor, pid: number, model: unknown): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (!isModel(model)) return { ok: false, message: "That is not a model name." };
  const label = MODELS.find((m) => m.id === model)?.label ?? model;
  if (modelAlias(s.modelId) === model) return { ok: true, message: `It already runs ${label}.` };
  const refused = await tuneRefusal(s, "model");
  if (refused) return { ok: false, message: refused };
  const out = await keepDefaults(async () => {
    const sent = await typeWhileIdle(s, `/model ${model}`);
    if (!sent.ok) return sent;
    const t = await switched(s, (x) => modelAlias(x.modelId) === model);
    await sleep(300); // Claude Code saves the default right around the time it reports the change
    return t ? { ok: true, message: `Now on ${t.model ?? label}` } : { ok: true, message: `Sent /model ${model}. If it did not change, look at the session to see why.` };
  }, homeDir(s.account));
  await monitor.fresh();
  return out;
}

export async function setEffort(monitor: Monitor, pid: number, effort: unknown): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (!isEffort(effort)) return { ok: false, message: "That is not an effort level." };
  if (s.effort === effort && !s.effortIsDefault) return { ok: true, message: `Effort is ${effort} already.` };
  const refused = await tuneRefusal(s, "effort");
  if (refused) return { ok: false, message: refused };
  const out = await keepDefaults(async () => {
    const sent = await typeWhileIdle(s, `/effort ${effort}`);
    if (!sent.ok) return sent;
    const t = await switched(s, (x) => x.effort === effort);
    await sleep(300);
    return t ? { ok: true, message: `Effort set to ${effort}` } : { ok: true, message: `Sent /effort ${effort}. If it did not change, look at the session to see why.` };
  }, homeDir(s.account));
  await monitor.fresh();
  return out;
}

const MODE_LINES: [RegExp, string][] = [
  [/auto mode on/i, "auto"],
  [/manual mode on/i, "manual"],
  [/accept edits on/i, "acceptEdits"],
  [/plan mode on/i, "plan"],
  [/bypass permissions on/i, "bypassPermissions"],
];

/** The permission mode Claude Code shows under its prompt, read off the pane. */
async function screenMode(s: Session): Promise<string | null> {
  const screen = await screenOf(s);
  if (screen === null) return null;
  const bottom = screen.split("\n").filter((l) => l.trim()).slice(-4).join("\n");
  return MODE_LINES.find(([re]) => re.test(bottom))?.[1] ?? null;
}

/** Presses Shift+Tab until the mode under the prompt is the one asked for, as you would by hand. */
export async function setMode(monitor: Monitor, pid: number, mode: unknown): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (!isMode(mode)) return { ok: false, message: "That is not a permission mode." };
  const refused = await tuneRefusal(s, "mode");
  if (refused || !s.tmux) return { ok: false, message: refused ?? MOVE_HINT };
  const start = await screenMode(s);
  if (!start) return { ok: false, message: "Control Room could not read the mode on its screen. Close any open menu in the session and try again." };
  let current = start;
  for (let i = 0; i < 6 && current !== mode; i++) {
    if ((await freshFile(pid))?.status === "waiting") return { ok: false, message: `It asked something meanwhile. The mode is ${modeName(current)}.` };
    const r = await sendKeys(s, "\u001b[Z", "BTab");
    if (!r.ok) return r;
    const was = current;
    for (let j = 0; j < 8 && current === was; j++) {
      await sleep(100);
      current = (await screenMode(s)) ?? current;
    }
    // Back where it started: this session's cycle has no such mode.
    if (current === start) break;
  }
  if (current !== mode) return { ok: false, message: `Its Shift+Tab cycle has no ${modeName(mode)} mode. It is in ${modeName(current)} mode.` };
  noteMode(s.sessionId, mode);
  await monitor.fresh();
  return { ok: true, message: `Mode set to ${modeName(mode)}` };
}

/** Puts a session where its card was dropped: between the cards `above` and `below` in the list you saw. */
export async function placeSession(monitor: Monitor, pid: number, b: { above?: unknown; below?: unknown }): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const keyOf = (other: unknown) => (typeof other === "number" && other !== pid ? (find(monitor, other)?.sortKey ?? null) : null);
  await place(s.sessionId, keyOf(b.above), keyOf(b.below));
  await monitor.fresh();
  return { ok: true, message: "Moved" };
}

// What the app calls a project is a folder in the code (folders.ts).
const NO_NAME = "Type a project name first.";
const GONE = "That project is gone.";

/** Puts the session in a folder, made if it is new; null takes it out of its folder. */
export async function folderSession(monitor: Monitor, pid: number, raw: unknown): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const folder = raw === null ? null : cleanFolder(raw);
  if (raw !== null && !folder) return { ok: false, message: NO_NAME };
  if (folder === s.folder) return { ok: true, message: folder ? `Already in “${folder}”` : "It is in no project" };
  try {
    await setFolder(s.sessionId, folder);
  } catch (err) {
    return { ok: false, message: `The project was not saved: ${(err as Error).message}` };
  }
  await monitor.fresh();
  return { ok: true, message: folder ? `Moved to “${folder}”` : `Taken out of “${s.folder}”` };
}

/**
 * Makes a session that runs already the coordinator of its folder, or takes that role away. One that starts as a
 * coordinator is told so in its system prompt. This one is told in a message, and in its system prompt from its next start.
 */
export async function coordinate(monitor: Monitor, pid: number, on: boolean): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (!on) {
    const folder = s.coordinates;
    if (!folder) return { ok: false, message: "It is not a coordinator." };
    await setCoordinator(folder, null);
    await monitor.fresh();
    return { ok: true, message: `“${s.name}” is not the coordinator of “${folder}” any more.` };
  }
  const refused = leadRefusal(s, monitor.snapshot?.sessions ?? []) ?? outOfReach(s);
  if (refused) return { ok: false, message: refused };
  const f = await freshFile(pid);
  if (!f) return { ok: false, message: "That session is gone." };
  const folder = s.folder!;
  await writeThreadScript();
  const told = await typeCommand(s, promotion(folder));
  if (!told.ok) return told;
  await setCoordinator(folder, { sessionId: s.sessionId, cwd: f.cwd, account: f.account?.dir ?? null, promoted: true });
  await monitor.fresh();
  return { ok: true, message: `“${s.name}” coordinates “${folder}” now.` };
}

/** Makes an empty folder, to drag sessions into. */
export async function newFolder(monitor: Monitor, raw: unknown): Promise<ActionResult> {
  const name = cleanFolder(raw);
  if (!name) return { ok: false, message: NO_NAME };
  if (folderNames().includes(name)) return { ok: false, message: `There is a “${name}” already.` };
  try {
    await addFolder(name);
  } catch (err) {
    return { ok: false, message: `The project was not saved: ${(err as Error).message}` };
  }
  await monitor.fresh();
  return { ok: true, message: `Made “${name}”` };
}

/** Renames, removes or moves a folder. Removing one leaves its sessions out of any folder. */
export async function editFolder(
  monitor: Monitor,
  b: { name?: unknown; rename?: unknown; remove?: unknown; shift?: unknown; before?: unknown },
): Promise<ActionResult> {
  const name = typeof b.name === "string" && folderNames().includes(b.name) ? b.name : null;
  if (!name) return { ok: false, message: GONE };
  let message: string;
  try {
    if (b.rename !== undefined) {
      const to = cleanFolder(b.rename);
      if (!to) return { ok: false, message: NO_NAME };
      const into = to !== name && folderNames().includes(to);
      await renameFolder(name, to);
      await connectionsFollow(name, to);
      message = into ? `“${name}” joined “${to}”` : `Renamed to “${to}”`;
    } else if (b.remove === true) {
      await removeFolder(name);
      await connectionsFollow(name, null);
      message = `Removed “${name}”. Its sessions are still here.`;
    } else if (b.shift === -1 || b.shift === 1) {
      await shiftFolder(name, b.shift);
      message = "Moved";
    } else if (b.before !== undefined) {
      // Dragged in front of another folder, or past them all.
      const before = b.before === null ? null : typeof b.before === "string" && folderNames().includes(b.before) ? b.before : undefined;
      if (before === undefined) return { ok: false, message: GONE };
      await placeFolder(name, before);
      message = "Moved";
    } else {
      return { ok: false, message: "Nothing to change" };
    }
  } catch (err) {
    return { ok: false, message: `The project was not saved: ${(err as Error).message}` };
  }
  await monitor.fresh();
  return { ok: true, message };
}

export async function focusSession(monitor: Monitor, pid: number): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const target = openTarget(s, chosenIde(settings().ide));
  // The page opens the console itself; this answers a menu or a keyboard shortcut that asked the server.
  if (target.kind === "console") return s.hosted ? { ok: true, message: "Its console is in Control Room." } : wakeSession(monitor, pid);
  if (target.kind === "web") return openUrl(s.remoteUrl ?? "https://claude.ai/code", currentAccount(s.account?.dir ?? null).email);
  if (target.kind === "tmux") {
    launch("open", ["-a", "Terminal"]);
    return { ok: true, message: `It runs in tmux (${(s.tmux ?? "").split(":")[0]}).` };
  }
  // A VS Code session goes through the helper: it jumps to the session's terminal, or says how to get that jump.
  if (s.ide === "vscode") {
    const r = await focusTerminal(s.shellPid);
    return { ok: r.ok, message: r.ok ? "Opened in VS Code" : r.message };
  }
  return openInIde(target.ide, s.git?.root ?? s.cwd, !!s.git);
}

/** Opens the session's folder in the IDE from Settings, to see its changes. A session in a console here has no IDE of its own. */
export async function openFolderInIde(monitor: Monitor, pid: number): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  return openInIde(chosenIde(settings().ide), s.git?.root ?? s.cwd, !!s.git);
}

/**
 * Renames the session's VS Code tab, and the tile takes the tab's name. A session outside VS Code keeps its name in
 * Control Room; an empty name there brings back the name Claude Code gives it. Where Control Room can see that you are
 * not in the middle of a message, Claude Code gets the name too, and your phone with it.
 */
export async function renameSession(monitor: Monitor, pid: number, raw: unknown): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const name = cleanName(raw);
  if (s.ide === "vscode") {
    // A name saved here would lose to the tab's name once the helper connects, so VS Code tabs go through the helper only.
    if (!name) return { ok: false, message: "Type a name first." };
    if (!s.vscodeLinked) return { ok: false, message: "Rename works for sessions in a VS Code terminal, with the VS Code helper (Settings)." };
    const r = await renameTerminal(s.shellPid, name);
    if (!r.ok) return r;
  } else {
    if (!name && s.nameSource !== "saved") return { ok: false, message: "Type a name first." };
    try {
      await saveName(s.sessionId, name);
      // The name it had before it moved to the background would come back otherwise.
      const was = monitor.files.get(pid)?.wasSessionId;
      if (!name && was) await saveName(was, null);
    } catch (err) {
      return { ok: false, message: `The name was not saved: ${(err as Error).message}` };
    }
  }
  const told = name !== null && !s.terminal && (await canTypeName(s)) && (await giveName(s, remoteTitle(name, "saved"))).ok && !s.nameHeld;
  await monitor.fresh();
  if (!name) return { ok: true, message: "Name cleared" };
  if (!s.remoteUrl) return { ok: true, message: `Renamed to “${name}”` };
  if (s.served) return { ok: true, message: `Renamed to “${name}” here. claude.ai keeps its own name for it.` };
  return { ok: true, message: told ? `Renamed to “${name}”, on your phone too` : `Renamed to “${name}” here. Click its phone button to rename it on your phone too.` };
}

/** Whether /rename can go in now: Control Room can type there, and nothing is open that would take the keys. */
async function canTypeName(s: Session): Promise<boolean> {
  if (!s.tmux) return false;
  const now = await freshFile(s.pid);
  return now !== null && !now.broken && now.status !== "waiting" && (await boxOf(s)) !== null;
}

/** You said its last reply doesn't need you. It counts again with its next reply. */
export async function dismissNeed(monitor: Monitor, pid: number): Promise<ActionResult> {
  const s = find(monitor, pid);
  const f = monitor.files.get(pid);
  if (!s || !f) return { ok: false, message: "That session is gone." };
  if (!s.activity.askedYou) return { ok: false, message: "It is not waiting for you now." };
  await dismiss(s.sessionId, replyKey(f, monitor.transcriptOf(pid)));
  // Claude Code's own note of what a background session needs would ask again after a restart.
  if (f.asleep && f.jobId) await dismiss(jobKey(f.jobId), f.statusUpdatedAt ?? 0);
  await monitor.fresh();
  return { ok: true, message: `“${s.name}” doesn't count as waiting for you now. Its next reply counts again.` };
}

interface NewSessionBody {
  cwd?: unknown;
  prompt?: unknown;
  model?: unknown;
  effort?: unknown;
  mode?: unknown;
  account?: unknown; // the config folder of an account in Settings; left out, the usual one
  tool?: unknown; // another coding agent, such as "codex"; left out, Claude Code
  worktree?: unknown; // a name: Claude Code makes a git worktree and branch of it for the session
  folder?: unknown; // the folder you sort it into, made if it is new
  coordinatorFor?: unknown; // a folder: the session becomes its coordinator (projects.ts)
  restart?: unknown; // with coordinatorFor: continue the folder's last coordinator instead
  thread?: unknown; // a folder with a coordinator: the session becomes one of its threads, on the coordinator's account
}

/** Starts Claude Code in Control Room, where you pick, with an optional first message, and puts it in a project if you want. */
export async function newSession(monitor: Monitor, b: NewSessionBody): Promise<Started> {
  const prompt = typeof b.prompt === "string" && b.prompt.trim() ? b.prompt.trim() : null;
  const into = b.folder ?? null;
  const folder = into === null ? null : cleanFolder(into);
  if (into !== null && !folder) return { ok: false, message: NO_NAME };
  if (b.tool !== undefined && b.tool !== "claude") return newAgentSession(monitor, b.tool, typeof b.cwd === "string" ? b.cwd : "", prompt, folder);
  // Left out, each one is Claude Code's own default.
  const o: StartOptions = {
    cwd: typeof b.cwd === "string" ? b.cwd : "",
    prompt,
    model: isModel(b.model) ? b.model : null,
    effort: isEffort(b.effort) ? b.effort : null,
    mode: isMode(b.mode) ? b.mode : null,
    worktree: typeof b.worktree === "string" && b.worktree.trim() ? b.worktree.trim() : null,
  };
  if (b.thread !== undefined) return newThread(monitor, b.thread, o);
  // Only an account from Settings: the folder becomes CLAUDE_CONFIG_DIR.
  const account = b.account ? accountByDir(b.account) : null;
  if (b.account && !account) return { ok: false, message: "That account is not in Settings any more." };
  if (b.coordinatorFor !== undefined) return newCoordinator(monitor, b.coordinatorFor, { ...o, account }, b.restart === true);
  if (!folder) return launchClaude(monitor, { ...o, account });
  const told = await memberOptions(folder, "you", account);
  return launchClaude(monitor, { ...o, account, ...told }, (f) => setFolder(f.sessionId, folder, "you"));
}

/**
 * Starts Claude Code in a tmux session here and waits for its session file. `adopt` gets the file once there is one:
 * at once, or after you answer what Claude Code asks first in the console, such as whether you trust the folder.
 */
async function launchClaude(monitor: Monitor, o: StartOptions, adopt?: (f: SessionFile) => Promise<unknown>): Promise<Started> {
  const r = await startSession(o);
  if (!r.ok || !r.name) return r;
  // Claude Code writes its session file within a second or two; a longer wait means it asks something first.
  const file = await hostedFile(r.name, 5_000);
  if (!file && (await hostedSessions())?.has(r.name) === false) return { ok: false, message: STOPPED_AT_START };
  if (!file) {
    if (adopt) void hostedFile(r.name, 15 * 60_000).then((f) => f && adopt(f).then(() => monitor.fresh())).catch(() => {});
    return { ok: true, message: "Claude Code asks something first. Answer it in the console.", name: r.name };
  }
  if (o.mode) noteMode(file.sessionId, o.mode);
  await adopt?.(file);
  await monitor.fresh();
  const note = landedElsewhere(o.account ?? null, file.account, settings().defaultAccountLabel);
  return { ok: true, message: "Started", pid: file.pid, name: r.name, ...(file.name ? { shortName: file.name } : {}), ...(note ? { note } : {}) };
}

function existingFolder(raw: unknown): string | null {
  return typeof raw === "string" && folderNames().includes(raw) ? raw : null;
}

/** The folder's coordinator while it runs. */
function liveCoordinator(monitor: Monitor, folder: string): Session | null {
  const c = coordinatorOf(folder);
  return (c && monitor.snapshot?.sessions.find((s) => s.sessionId === c.sessionId)) || null;
}

/**
 * Starts a folder's coordinator: in the folder, told how to start threads, and allowed to run the thread script without
 * asking. `restart` continues the last one, where it ran and on its account.
 */
async function newCoordinator(monitor: Monitor, raw: unknown, o: StartOptions, restart: boolean): Promise<Started> {
  const folder = existingFolder(raw);
  if (!folder) return { ok: false, message: GONE };
  const live = liveCoordinator(monitor, folder);
  if (live) return { ok: false, message: `“${folder}” has a coordinator already.`, pid: live.pid };
  await writeThreadScript();
  const was = restart ? coordinatorOf(folder) : null;
  const adopt = async (f: SessionFile) => {
    await setFolder(f.sessionId, folder);
    await setCoordinator(folder, { ...was, sessionId: f.sessionId, cwd: f.cwd, account: f.account?.dir ?? null });
  };
  const lead = leadOptions(folder, was?.promoted);
  if (!restart) return launchClaude(monitor, { ...o, ...lead }, adopt);
  if (!was) return { ok: false, message: `“${folder}” has no coordinator to restart.` };
  const account = was.account ? accountByDir(was.account) : null;
  if (was.account && !account) return { ok: false, message: "Its account is not in Settings any more." };
  return launchClaude(monitor, { cwd: was.cwd, resume: was.sessionId, account, ...lead }, adopt);
}

/** Starts a thread of a folder's coordinator: in the folder, on the coordinator's account, told whom to report to. */
async function newThread(monitor: Monitor, raw: unknown, o: StartOptions): Promise<Started> {
  const folder = typeof raw === "string" ? folderNamed(raw) : null;
  if (!folder) return { ok: false, message: `There is no project “${String(raw)}” in Control Room.` };
  const lead = liveCoordinator(monitor, folder);
  if (!lead) return { ok: false, message: `“${folder}” has no coordinator running.` };
  // On its coordinator's account, so the two see the same sessions in ListAgents.
  const account = lead.account ? accountByDir(lead.account.dir) : null;
  const told = await memberOptions(folder, "coordinator", account);
  if (!told.appendSystemPrompt) return { ok: false, message: `“${folder}”'s coordinator has no name other sessions can message it by.` };
  return launchClaude(monitor, { ...o, account, ...told }, (f) => setFolder(f.sessionId, folder, "coordinator"));
}

/**
 * Pure: what to tell you when a session runs on another account than the one you picked, else null. Control Room
 * starts it on that account, so this only happens when something it does not know of sends Claude Code elsewhere.
 */
export function landedElsewhere(picked: AccountRef | null, landed: AccountRef | null, usual: string): string | null {
  if ((picked?.dir ?? null) === (landed?.dir ?? null)) return null;
  const on = landed?.label ?? usual;
  return `Started on ${on}, not ${picked?.label ?? usual}.`;
}

const STOPPED_AT_START = "Claude Code stopped right after it started. Run claude in that folder in a terminal once to see why.";

/** Starts another coding agent, such as Codex, in a console here. It shows as a tile once it runs, which is at once. */
async function newAgentSession(monitor: Monitor, id: unknown, cwd: string, prompt: string | null, folder: string | null): Promise<ActionResult & { pid?: number; name?: string }> {
  const tool = agentTool(id);
  if (!tool) return { ok: false, message: "That coding agent is not in Control Room any more." };
  const r = await startAgent(cwd, tool, prompt);
  if (!r.ok || !r.name) return r;
  await monitor.fresh();
  const s = monitor.snapshot?.sessions.find((x) => x.sessionId === r.name);
  if (!s) return { ok: false, message: `${tool.label} stopped right after it started. Run ${tool.bin} in that folder in a terminal once to see why.` };
  if (folder) {
    await setFolder(r.name, folder, "you");
    await monitor.fresh();
  }
  return { ok: true, message: `Started ${tool.label}`, pid: s.pid, name: r.name };
}
const moving = new Set<number>();

/**
 * Moves a session from another terminal into Control Room: stops it, then continues the same conversation here with
 * `claude --resume`. Only an idle session moves, so no turn is cut off.
 */
export async function moveSession(monitor: Monitor, pid: number): Promise<Started> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (s.hosted) return { ok: true, message: "It already runs in Control Room.", pid };
  // A second click, or a second window, must not resume the same conversation twice.
  if (moving.has(pid)) return { ok: false, message: "It is moving already." };
  moving.add(pid);
  try {
    const file = (await readSessionFiles()).find((x) => x.pid === pid);
    // A damaged file never says "idle", so the conversation decides alone, as it does for sleep.
    if (!file || (file.status !== "idle" && !file.broken) || !["idle", "inactive"].includes(s.activity.kind)) {
      return { ok: false, message: "Wait until it is idle. Moving restarts Claude Code, so a running turn or background task would stop." };
    }
    // Everything a restart here needs is checked before Claude Code stops there.
    if (!tmuxReady()) return { ok: false, message: "Control Room needs tmux for this. Install it: brew install tmux" };
    if (!existsSync(file.cwd)) return { ok: false, message: `Its folder is gone: ${file.cwd}` };
    // Claude Code saves a conversation at its first message; one with none has nothing to resume, so it starts fresh.
    const resume = (await findTranscript(s.sessionId, file.cwd, file.account, true)) ? s.sessionId : undefined;
    if (!(await endProcesses(file))) return { ok: false, message: "Claude did not stop, so the session stays where it is." };
    const claude = claudeCommand(file.account);
    const resumeHint = resume ? `To continue it yourself, run in ${file.cwd}: ${claude} --resume ${resume}` : `To start it yourself, run ${claude} in ${file.cwd}`;
    const r = await continueHere(s, { cwd: file.cwd, account: file.account, resume, model: s.modelId, effort: s.effortIsDefault ? null : s.effort, mode: s.mode });
    if (!r.ok) return { ok: false, message: `It stopped, but did not start here: ${r.message} ${resumeHint}` };
    const note = r.file ? await takeClaimsAlong(s, r.file) : undefined;
    await monitor.fresh();
    const message = r.pid ? "Moved to Control Room. Its old terminal tab can be closed." : "Moved. It shows up here as soon as Claude Code is ready.";
    return { ok: true, message, pid: r.pid, name: r.name, ...(note ? { note } : {}) };
  } finally {
    moving.delete(pid);
  }
}

/**
 * Continues a session on another Claude account, as when one account is out of usage. Claude Code keeps an account's
 * conversations in its config folder, so the conversation is copied to the other account's, and the session starts again
 * there with `claude --resume`. It sleeps in between, so its tile, name and project stay. `raw` is the config folder of an
 * account in Settings, or "" for the usual one.
 */
export async function switchAccount(monitor: Monitor, pid: number, raw: unknown): Promise<Started> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  const to = raw === "" ? null : accountByDir(raw);
  if (raw !== "" && !to) return { ok: false, message: "That account is not in Settings any more." };
  const label = to?.label ?? settings().defaultAccountLabel;
  if ((s.account?.dir ?? null) === (to?.dir ?? null)) return { ok: true, message: `It runs on ${label} already.` };
  const refused = switchRefusal(s);
  if (refused) return { ok: false, message: refused };
  const transcript = await findTranscript(s.sessionId, monitor.files.get(pid)?.cwd ?? s.cwd, s.account, true);
  if (!transcript) return { ok: false, message: `It has no conversation yet. Start a new session on ${label} instead.` };
  if (!(await readAccount(to)).loggedIn) return { ok: false, message: `Sign in to ${label} first, in Settings → Claude accounts.` };
  if (!s.asleep) {
    const slept = await sleepSession(monitor, pid);
    if (!slept.ok) return slept;
  }
  const asleep = monitor.snapshot?.sessions.find((x) => x.sessionId === s.sessionId);
  const as = sleeperOf(s.sessionId);
  if (!asleep?.asleep || !as) return { ok: false, message: "That session is gone." };
  try {
    await copyConversation(transcript, s.sessionId, homeDir(s.account), homeDir(to));
  } catch (err) {
    return { ok: false, message: `Its conversation was not copied to ${label}, so it stays where it is, asleep: ${(err as Error).message}`, pid: asleep.pid };
  }
  await addSleeper(s.sessionId, { ...as, account: to?.dir ?? null });
  await monitor.fresh();
  if (s.asleep) return { ok: true, message: `“${s.name}” is on ${label} now, and wakes up there.` };
  const woken = await wakeSession(monitor, asleep.pid);
  if (!woken.ok) return { ...woken, message: `It is on ${label} now, but did not wake up: ${woken.message}`, pid: asleep.pid };
  return { ...woken, message: `“${s.name}” continues on ${label}.` };
}

/** A link from a session or an account opens in the Chrome profile signed in to that account's email, as its sessions' do. */
export async function openUrl(url: string, email: string | null = null): Promise<ActionResult> {
  // Web pages only: http too, for a dev server on this Mac. `open` would also run file: and app links.
  if (typeof url !== "string" || !/^https?:\/\/[^\s]+$/i.test(url)) return { ok: false, message: "Only web links open from here." };
  const profile = email ? profileOf(await chromeProfiles(), email) : null;
  if (profile && (await run("open", chromeArgs(profile, url), { timeoutMs: 10_000 })).ok) return { ok: true, message: `Opened in Chrome as ${email}` };
  launch("open", [url]);
  return { ok: true, message: "Opened" };
}

export function openFolder(path: string): ActionResult {
  launch("open", [path]);
  return { ok: true, message: "Opened in Finder" };
}

/** A new terminal in Control Room, in the folder from Settings. It shows as a tile once it runs, which is at once. */
/** Opens a terminal in the account's own folder, else in the one Settings has for terminals. */
export async function startTerminal(monitor: Monitor, account?: unknown): Promise<ActionResult & { pid?: number }> {
  const folder = (typeof account === "string" && accountFolder(account)) || folderSetting(settings().terminalFolder);
  if (!folder) return { ok: false, message: `That folder is gone: ${settings().terminalFolder}. Pick another in Settings.` };
  const r = await startShell(folder);
  if (!r.ok || !r.name) return r;
  await monitor.fresh();
  const s = monitor.snapshot?.sessions.find((x) => x.sessionId === r.name);
  return s ? { ok: true, message: "Opened a terminal", pid: s.pid } : { ok: false, message: "The terminal closed right after it started." };
}

export async function worktreeReportFor(monitor: Monitor, s: Session): Promise<WorktreeReport | null> {
  // Only the worktree it started in: one it went on to work in (`cd ../shield-27336`) may hold others' work too.
  if (!s.git || !s.git.isWorktree || !insidePath(s.cwd, s.git.root)) return null;
  const entries = await listWorktrees(s.git.mainRoot);
  const entry = entries.find((e) => e.path === s.git?.root);
  if (!entry) return null;
  const slug = s.git.remote ? `${s.git.remote.owner}/${s.git.remote.name}` : null;
  const prs = new Map<string, PrRow>();
  const pr = slug && entry.branch ? prForBranch(slug, entry.branch) : null;
  if (pr && entry.branch) prs.set(entry.branch, pr);
  const reg = await repoClaims(s.git.mainRoot, monitor.isLiveClaude);
  const others = (path: string) =>
    (monitor.snapshot?.sessions ?? []).filter((o) => o.pid !== s.pid && worksIn(o, path)).map((o) => o.pid);
  return buildReport(s.git.mainRoot, entry, {
    prs,
    livePids: others,
    claim: (path) => {
      const c = reg?.claims.find((x) => x.worktree === path);
      return c ? { live: c.live, note: c.note } : null;
    },
  });
}

export async function closePlan(monitor: Monitor, pid: number): Promise<ClosePlan | null> {
  const s = find(monitor, pid);
  if (!s) return null;
  // Claude Code made the worktree of a session from claude.ai, and looks after it.
  return { pid, claims: s.claims, worktree: s.served ? null : await worktreeReportFor(monitor, s) };
}

export async function closeSession(monitor: Monitor, pid: number, req: CloseRequest): Promise<ActionResult> {
  const s = find(monitor, pid);
  if (!s) return { ok: false, message: "That session is gone." };
  if (!req.close) return { ok: false, message: "Nothing to do." };
  // A terminal ends with its tmux session, and whatever runs in it with it.
  if (s.terminal) {
    if (!(await stopConsole(s.sessionId))) return { ok: false, message: "The terminal did not close." };
    await monitor.fresh();
    return { ok: true, message: "Terminal closed" };
  }
  const log: string[] = [];
  const report = req.deleteWorktree && !s.served ? await worktreeReportFor(monitor, s) : null;
  if (req.deleteWorktree) {
    if (!report) return { ok: false, message: "This session is not in a worktree that can be deleted." };
    if (report.verdict === "in-use" || report.verdict === "main") return { ok: false, message: report.reason };
    if (report.verdict === "keep" && !req.force) return { ok: false, message: `Not deleted: ${report.reason}` };
  }

  const file = monitor.files.get(pid);
  const stopped = file ? await endProcesses(file) : await stopProcess(pid);
  if (stopped && file?.asleep) await forgetAsleep(file);
  log.push(stopped ? "Stopped Claude." : "Claude did not stop.");
  if (!stopped) return { ok: false, message: "Claude did not stop, so nothing else was changed.", log };
  // closeTerminal checks the helper itself, so it also says when an unlinked tab stays open.
  if (s.ide === "vscode" || s.vscodeLinked) {
    const closed = await closeTerminal(s.shellPid);
    log.push(closed.ok ? "Closed its VS Code terminal." : closed.message);
  }

  const reg = s.git ? await repoClaims(s.git.mainRoot, monitor.isLiveClaude) : null;
  const worktree = s.git?.isWorktree && insidePath(s.cwd, s.git.root) ? s.git.root : null;
  const held = new Set(s.claims.map((c) => c.worktree));
  if (reg) {
    for (const w of held) {
      const remove = req.deleteWorktree && w === worktree;
      // A merged PR whose head is this HEAD has every commit, so the script's own unpushed check may be overruled.
      const force = remove && (req.force || (report !== null && report.verdict === "safe"));
      const out = await endClaim(reg, w, { remove, force });
      log.push(out.output || (out.ok ? `Released ${w}` : `Could not release ${w}`));
      if (remove && !out.ok) return { ok: false, message: "The session stopped, but the worktree was not deleted.", log };
    }
  }
  if (req.deleteWorktree && worktree && !held.has(worktree)) {
    let out;
    if (reg?.script) {
      const force = req.force || report?.verdict === "safe";
      out = await endClaim(reg, worktree, { remove: true, force });
      log.push(out.output);
    } else {
      const args = ["worktree", "remove", ...(req.force ? ["--force"] : []), worktree];
      const r = await git(s.git!.mainRoot, args, 60_000);
      out = { ok: r.ok, output: (r.stdout + r.stderr).trim() };
      log.push(out.ok ? `Deleted ${worktree}` : out.output);
    }
    if (!out.ok) return { ok: false, message: "The session stopped, but the worktree was not deleted.", log };
  }
  if (s.git) forgetClaims(s.git.mainRoot);
  await monitor.fresh();
  const parts = ["Session closed"];
  if (held.size) parts.push(`${held.size} claim${held.size === 1 ? "" : "s"} released`);
  if (req.deleteWorktree) parts.push("worktree deleted");
  return { ok: true, message: parts.join(" · "), log };
}

/** Deletes worktrees, each one re-checked right before: a scan can be minutes old. */
export async function removeWorktrees(
  mainRoot: string,
  paths: string[],
  isLiveClaude: (pid: number) => boolean,
  freshReport: (path: string) => Promise<WorktreeReport | null>,
  onDone: (path: string) => void,
): Promise<ActionResult> {
  const reg = await repoClaims(mainRoot, isLiveClaude);
  const log: string[] = [];
  let removed = 0;
  for (const path of paths) {
    const report = path === mainRoot ? null : await freshReport(path);
    if (!report || (report.verdict !== "safe" && report.verdict !== "probably-safe")) {
      log.push(`Kept ${path}: ${report?.reason ?? "not a removable worktree"}`);
      continue;
    }
    // "safe" means a merged PR holds every commit, so the script's own unpushed check may be overruled.
    const force = report.verdict === "safe";
    const out = reg?.script
      ? await endClaim(reg, path, { remove: true, force })
      : await git(mainRoot, ["worktree", "remove", ...(force ? ["--force"] : []), path], 60_000).then((r) => ({
          ok: r.ok,
          output: (r.stdout + r.stderr).trim(),
        }));
    if (out.ok) {
      removed++;
      onDone(path);
    }
    log.push(out.ok ? `Deleted ${path}` : `Failed ${path}: ${out.output.split("\n").pop()}`);
  }
  return { ok: removed === paths.length, message: `Deleted ${removed} of ${paths.length} worktrees`, log };
}

export async function pruneWorktrees(mainRoot: string): Promise<ActionResult> {
  const r = await git(mainRoot, ["worktree", "prune"], 60_000);
  return { ok: r.ok, message: r.ok ? "Pruned worktree entries whose folders are gone" : r.stderr.trim() };
}
