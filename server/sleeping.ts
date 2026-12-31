// Puts sessions to sleep and wakes them. An idle Claude Code still holds its memory, and that of every MCP server it
// started: 1.5 GB is usual. Asleep, its processes are gone; the conversation is on disk, where Claude Code keeps it
// anyway, and the tile stays. Waking it continues the same conversation in a console here.
import { existsSync } from "node:fs";
import { stat, utimes } from "node:fs/promises";
import { isEffort, isMode, isModel } from "../shared/claude.ts";
import { gigabytes } from "../shared/format.ts";
import { sleepRefusal } from "../shared/state.ts";
import type { AccountRef, ActionResult, Session } from "../shared/types.ts";
import { addSleeper, dropSleeper, noteWaking, type Sleeper, sleeperOf, sleepers, wakingIn } from "./asleep.ts";
import { renewClaims } from "./claims.ts";
import { settings } from "./config.ts";
import { isShown, stopConsole } from "./console.ts";
import { dismiss } from "./dismissed.ts";
import { carryFolder } from "./folders.ts";
import { accountByDir, claudeEnv } from "./homes.ts";
import { hostedName, hostedSessions, startAttach, startSession, tmuxReady } from "./hosted.ts";
import { memoryPressure } from "./memory.ts";
import { findTranscript, type Monitor, noteMode } from "./monitor.ts";
import { saveName } from "./names.ts";
import { isAlive, run, sleep } from "./proc.ts";
import { roleOf } from "./projects.ts";
import { remoteTitle } from "./remote.ts";
import { readSessionFiles, type SessionFile } from "./session-files.ts";
import { boxOf, find, freshFile } from "./typing.ts";

export type Started = ActionResult & { pid?: number; name?: string; note?: string; shortName?: string };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const CLAIM_MS = 12 * HOUR; // a claim holds only while its process runs; the claim script itself lets go after 12 hours
const PEER_MS = 12 * HOUR; // sessions that wrote to each other this recently may do so again
const SHORT_OF_MEMORY_MS = 30 * MINUTE; // when the Mac runs short, a session sleeps after this long already
const FREE_NOW_MS = 10 * MINUTE; // and when you ask for memory yourself, after this long

/** The session file of the Claude Code that `is` finds, once Claude Code has written it. */
async function waitForFile(is: (f: SessionFile) => boolean, waitMs: number): Promise<SessionFile | null> {
  for (const until = Date.now() + waitMs; ; await sleep(250)) {
    const f = (await readSessionFiles()).find(is);
    if (f) return f;
    if (Date.now() > until) return null;
  }
}

export function hostedFile(name: string, waitMs: number): Promise<SessionFile | null> {
  return waitForFile((f) => hostedName(f.tmux) === name, waitMs);
}

/** SIGTERM first, on which Claude Code saves and exits. SIGINT would write into the conversation that you stopped it. */
export async function stopProcess(pid: number): Promise<boolean> {
  try {
    process.kill(pid, "SIGTERM");
  } catch {
    return !isAlive(pid);
  }
  for (let i = 0; i < 25; i++) {
    await sleep(200);
    if (!isAlive(pid)) return true;
  }
  try {
    process.kill(pid, "SIGKILL");
  } catch {
    /* already gone */
  }
  await sleep(300);
  return !isAlive(pid);
}

/** Ends every process of a session: the one in its terminal, and the one in the background that its conversation moved to. */
export async function endProcesses(f: SessionFile): Promise<boolean> {
  if (f.jobId && !f.asleep) {
    // Claude Code watches over these and starts one again that just dies, so it has to do the stopping itself.
    await run("claude", ["stop", f.jobId], { timeoutMs: 20_000, env: claudeEnv(f.account) });
    for (let i = 0; i < 40 && f.workPid !== f.pid && isAlive(f.workPid); i++) await sleep(250);
    if (f.workPid !== f.pid && isAlive(f.workPid)) return false;
  }
  if (!f.asleep && isAlive(f.pid) && !(await stopProcess(f.pid))) return false;
  // The console that only showed it, or the one a sleeping session wakes up in.
  const shownIn = f.jobId ? `cr-${f.jobId}` : f.asleep ? wakingIn(f.sessionId) : null;
  if (shownIn && (await hostedSessions())?.has(shownIn)) await stopConsole(shownIn);
  return true;
}

/** Forgets a sleeping session, so its tile goes. Its conversation stays in Claude Code's /resume. */
export async function forgetAsleep(f: SessionFile): Promise<void> {
  await dropSleeper(f.sessionId);
  if (f.jobId) await dismiss(jobKey(f.jobId), f.statusUpdatedAt ?? 0);
}

/** What a background session without a process asked you is dismissed by its job, since it has a tile only for that. */
export const jobKey = (jobId: string) => `job:${jobId}`;

/**
 * Continues a conversation in a console here, as it was: with its model, effort, mode, name and role. A resumed session
 * would start on your defaults. Claude Code keeps a conversation under the folder it started in, and in its account's
 * config folder, so it continues from both. Without `resume` it has no conversation yet, and starts anew. `phone` puts it
 * on your phone under that name.
 */
export async function continueHere(
  s: Session,
  from: { cwd: string; account: AccountRef | null; resume?: string; model: string | null; effort: string | null; mode: string | null; phone?: string },
  started: (console: string) => void = () => {},
): Promise<Started & { file?: SessionFile }> {
  const mode = from.mode === "default" ? "manual" : from.mode;
  const keep = {
    model: isModel(from.model) ? from.model : null,
    effort: isEffort(from.effort) ? from.effort : null,
    mode: isMode(mode) ? mode : null,
  };
  // Only a name you gave it: any other is Control Room's own idea of what the session does, and that changes.
  const given = s.nameSource === "tab" || s.nameSource === "saved" || s.nameSource === "custom";
  const name = from.phone ?? (given ? remoteTitle(s.name, s.nameSource) || null : null);
  const r = await startSession({ cwd: from.cwd, resume: from.resume, account: from.account, name, phone: from.phone, ...keep, ...(await roleOf(s.sessionId, from.account)) });
  if (!r.ok || !r.name) return r;
  started(r.name);
  const file = await hostedFile(r.name, 15_000);
  if (!file) {
    if ((await hostedSessions())?.has(r.name) === false) return { ok: false, message: "Claude Code stopped right after it started." };
    return { ok: true, message: "It shows up here as soon as Claude Code is ready.", name: r.name };
  }
  if (keep.mode) noteMode(file.sessionId, keep.mode);
  // A VS Code tab's name stays with the tab, so it comes along as a name saved here.
  const renewed = file.sessionId !== s.sessionId;
  if (s.nameSource === "tab" || (s.nameSource === "saved" && renewed)) await saveName(file.sessionId, s.name).catch(() => {});
  if (renewed) await carryFolder(s.sessionId, file.sessionId).catch(() => {});
  return { ok: true, message: "Started", pid: file.pid, name: r.name, file };
}

/** The claims of the session, written again with its new process. Says which ones another session took meanwhile. */
export async function takeClaimsAlong(s: Session, file: SessionFile): Promise<string | undefined> {
  const lost = await renewClaims(s.claims, file.sessionId, file.workPid);
  return lost.length ? `Another session may hold its files now: ${lost.join(", ")}. Ask it to claim them again.` : undefined;
}

/** What sleepRefusal can't see: what only a look at its files and its screen right now can tell. */
export async function sleepRefusalNow(s: Session, f: SessionFile): Promise<string | null> {
  const now = await freshFile(s.pid);
  if (!now) return "That session is gone.";
  if (now.status !== "idle" && !now.broken) return "It started something just now.";
  if (!existsSync(f.cwd)) return `Its folder is gone, so it could not wake up again: ${f.cwd}`;
  if (!(await findTranscript(s.sessionId, f.cwd, f.account, true))) return "It has no conversation yet. Close it instead.";
  if (!s.tmux) return null;
  const box = await boxOf(s);
  if (!box) return "Something is open in its console. Close that first.";
  const unsent = box.stashed || (box.typed !== "" && box.typed !== "!");
  return unsent ? "Its console holds a message you have not sent. Send it or clear it first." : null;
}

export async function sleepSession(monitor: Monitor, pid: number): Promise<ActionResult> {
  const s = find(monitor, pid);
  const f = monitor.files.get(pid);
  if (!s || !f) return { ok: false, message: "That session is gone." };
  const why = sleepRefusal(s) ?? (await sleepRefusalNow(s, f));
  if (why) return { ok: false, message: why };
  // Written down first: if Control Room stops in the middle, the tile is still there afterwards.
  const as: Sleeper = {
    cwd: f.cwd,
    account: f.account?.dir ?? null,
    jobId: f.jobId,
    name: f.name,
    startedAt: s.startedAt,
    idleSince: s.activity.since,
    sleptAt: Date.now(),
    model: s.modelId,
    effort: s.effortIsDefault ? null : s.effort,
    mode: s.mode,
  };
  await addSleeper(s.sessionId, as);
  if (!(await endProcesses(f))) {
    await dropSleeper(s.sessionId);
    return { ok: false, message: "Claude Code did not stop, so the session stays awake." };
  }
  await monitor.fresh();
  return { ok: true, message: `“${s.name}” sleeps now.${s.memoryMb ? ` That frees ${gigabytes(s.memoryMb)}.` : ""}` };
}

const waking = new Map<string, Promise<Started>>(); // a second click joins the first, or two would run one conversation

/**
 * Gives a session a console here: a sleeping one is woken, and one that runs in the background is shown. With `phone`,
 * a sleeping one goes on your phone under that name.
 */
export function wakeSession(monitor: Monitor, pid: number, phone?: string): Promise<Started> {
  const s = find(monitor, pid);
  const f = monitor.files.get(pid);
  if (!s || !f) return Promise.resolve({ ok: false, message: "That session is gone." });
  if (s.hosted) return Promise.resolve({ ok: true, message: "It is awake.", pid });
  if (!s.asleep && !s.jobId) return Promise.resolve({ ok: false, message: "It runs in another terminal." });
  const started = waking.get(s.sessionId) ?? wake(monitor, s, f, phone).finally(() => waking.delete(s.sessionId));
  waking.set(s.sessionId, started);
  return started;
}

async function wake(monitor: Monitor, s: Session, f: SessionFile, phone?: string): Promise<Started> {
  if (!tmuxReady()) return { ok: false, message: "Control Room needs tmux for this. Install it: brew install tmux" };
  // Its console shows from the start: a long conversation can ask how to continue before Claude Code is ready.
  const opened = (name: string) => {
    noteWaking(s.sessionId, name);
    void monitor.fresh();
  };
  const out = f.jobId ? await showJob(f.jobId, f, opened) : await resume(s, f, opened, phone);
  const note = out.file && s.asleep ? await takeClaimsAlong(s, out.file) : undefined;
  await monitor.fresh();
  return { ok: out.ok, message: out.message, pid: out.pid ?? (out.ok ? s.pid : undefined), name: out.name, ...(note ? { note } : {}) };
}

async function resume(s: Session, f: SessionFile, opened: (console: string) => void, phone?: string): Promise<Started & { file?: SessionFile }> {
  if (!existsSync(f.cwd)) return { ok: false, message: `Its folder is gone: ${f.cwd}` };
  const as = sleeperOf(s.sessionId);
  const kept = as ?? { model: s.modelId, effort: s.effortIsDefault ? null : s.effort, mode: s.mode };
  const r = await continueHere(s, { cwd: f.cwd, account: f.account, resume: s.sessionId, model: kept.model, effort: kept.effort, mode: kept.mode, phone }, opened);
  if (r.ok && r.file && r.file.sessionId !== s.sessionId) await dropSleeper(s.sessionId);
  return r.ok ? { ...r, message: "It is awake again." } : r;
}

async function showJob(jobId: string, f: SessionFile, opened: (console: string) => void): Promise<Started & { file?: SessionFile }> {
  const r = await startAttach(jobId, f.cwd, f.account);
  if (!r.ok || !r.name) return r;
  opened(r.name);
  const file = await waitForFile((x) => x.jobId === jobId, 15_000);
  if (!file) {
    if ((await hostedSessions())?.has(r.name) === false) return { ok: false, message: "Claude Code could not open it. Run claude agents in a terminal to see why." };
    return { ok: true, message: "It shows up here as soon as Claude Code is ready.", name: r.name };
  }
  return { ok: true, message: f.asleep ? "It is awake again." : "Its console is open.", pid: file.pid, name: r.name, file };
}

/**
 * Pure: whether the session has rested long enough to sleep by itself. Whatever may still need it keeps it awake: your
 * phone, a project's coordinator, another session it writes with, or its claims, which hold only while it runs.
 */
export function restsLongEnough(s: Session, peerAt: number | null, coordinated: string[], now: number, afterMs: number): boolean {
  if (!s.hosted || s.activity.checking || sleepRefusal(s) !== null) return false;
  if (s.remoteUrl || s.coordinates || (s.folder !== null && coordinated.includes(s.folder))) return false;
  if (peerAt !== null && now - peerAt < PEER_MS) return false;
  return now - restsSince(s) > (s.claims.some((c) => c.live) ? Math.max(afterMs, CLAIM_MS) : afterMs);
}

const restsSince = (s: Session) => Math.max(s.activity.since, s.lastUsedAt, s.lastActivityAt);

/** The sessions that may sleep now, the one that rested longest first. */
function resting(monitor: Monitor, afterMs: number): Session[] {
  const snap = monitor.snapshot;
  if (!snap) return [];
  const peerAt = (s: Session) => monitor.transcriptOf(s.pid)?.peerAt ?? null;
  return snap.sessions
    .filter((s) => restsLongEnough(s, peerAt(s), snap.coordinated, Date.now(), afterMs) && !isShown(hostedName(s.tmux) ?? ""))
    .sort((a, b) => restsSince(a) - restsSince(b));
}

let busy = false;

/** Runs once a minute: puts one session to sleep, when Settings says so and one has rested long enough. */
export async function sleepIdle(monitor: Monitor): Promise<void> {
  const minutes = settings().sleepAfterMinutes;
  if (busy || !minutes) return;
  busy = true;
  try {
    const afterMs = memoryPressure() === "normal" ? minutes * MINUTE : Math.min(minutes * MINUTE, SHORT_OF_MEMORY_MS);
    // One that can't sleep now, because of an unsent message say, does not hold up the next.
    for (const s of resting(monitor, afterMs)) if ((await sleepSession(monitor, s.pid)).ok) break;
    await keepConversations();
  } finally {
    busy = false;
  }
}

/** Puts every session to sleep that rests now, because you asked for memory. */
export async function freeMemory(monitor: Monitor): Promise<ActionResult> {
  if (busy) return { ok: false, message: "It is putting a session to sleep already." };
  busy = true;
  try {
    let count = 0;
    let freed = 0;
    for (const s of resting(monitor, FREE_NOW_MS)) {
      if (!(await sleepSession(monitor, s.pid)).ok) continue;
      count++;
      freed += s.memoryMb ?? 0;
    }
    if (!count) return { ok: true, message: "No session can sleep now. Each one works, was used in the last 10 minutes, or has something that still needs it." };
    return { ok: true, message: `${count} session${count === 1 ? " sleeps" : "s sleep"} now.${freed ? ` That frees ${gigabytes(freed)}.` : ""}` };
  } finally {
    busy = false;
  }
}

const OLD_MS = 5 * 24 * HOUR;
let keptAt = 0;

/**
 * Claude Code deletes a conversation whose file nobody wrote to for 30 days, or for as long as your settings say. A
 * sleeping session still has its tile here, so its file gets a new date before that.
 */
async function keepConversations(): Promise<void> {
  if (Date.now() - keptAt < HOUR) return;
  keptAt = Date.now();
  for (const [sessionId, s] of sleepers()) {
    const path = await findTranscript(sessionId, s.cwd, s.account ? accountByDir(s.account) : null).catch(() => null);
    if (!path) continue;
    const old = await stat(path).then((st) => Date.now() - st.mtimeMs > OLD_MS, () => false);
    if (old) await utimes(path, new Date(), new Date()).catch(() => {});
  }
}
