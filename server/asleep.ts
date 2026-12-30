// Sessions put to sleep to free their memory. An idle Claude Code holds about 1.5 GB: itself, and every MCP server it
// started. Asleep, its process is gone and its conversation is on disk, where Claude Code keeps it anyway. The tile
// stays, and waking it runs `claude --resume` on the same conversation. The list is in ~/.claude-control-room/asleep.json.
import { join } from "node:path";
import type { AccountRef } from "../shared/types.ts";
import { isDismissed } from "./dismissed.ts";
import { accountByDir } from "./homes.ts";
import { APP_DIR } from "./paths.ts";
import type { JobState, SessionFile } from "./session-files.ts";
import { MapFile } from "./store-file.ts";

export interface Sleeper {
  cwd: string; // the folder it started in: Claude Code continues a conversation only from there
  account: string | null; // the config folder of another account; null for the usual one
  jobId: string | null; // set for one in the background, which `claude attach` wakes
  name: string | null; // Claude Code's own name for it
  startedAt: number;
  idleSince: number;
  sleptAt: number;
  // What it ran on. A resumed session would start on your defaults.
  model: string | null;
  effort: string | null;
  mode: string | null;
}

const isSleeper = (v: unknown): v is Sleeper => {
  const s = v as Partial<Sleeper> | null;
  return typeof s?.cwd === "string" && typeof s.startedAt === "number" && typeof s.idleSince === "number";
};

const file = new MapFile<Sleeper>(join(APP_DIR, "asleep.json"), isSleeper);

export const sleeperOf = (sessionId: string) => file.get(sessionId) ?? null;
export const sleepers = () => file.entries();
export const addSleeper = (sessionId: string, s: Sleeper) => file.set(sessionId, s);
export const dropSleeper = (sessionId: string) => file.set(sessionId, null);

const waking = new Map<string, string>(); // the console a session wakes up in, by session id

export const wakingIn = (sessionId: string) => waking.get(sessionId) ?? null;
export const noteWaking = (sessionId: string, console: string) => void waking.set(sessionId, console);

const FIRST_PID = 10_000_000; // macOS counts to 99,999, so none of these is ever a real process

/** Pure: the number that stands for a sleeping session where a running one has its process id. */
export function asleepPid(id: string): number {
  return FIRST_PID + (Number.parseInt(id.replaceAll("-", "").slice(0, 8), 16) || 0);
}

export const isAsleepPid = (pid: number) => pid >= FIRST_PID;

const ASKED_DAYS = 14; // a background session that asked you something longer ago than this is forgotten work

/**
 * The sessions no process runs now: those put to sleep here, and those in the background that Claude Code stopped by
 * itself while they waited for your answer. `running` are the ones with a process.
 */
export function asleepFiles(running: SessionFile[], jobs: JobState[], now: number, sleepers: [string, Sleeper][] = file.entries()): SessionFile[] {
  const ids = new Set(running.flatMap((f) => [f.sessionId, f.wasSessionId, f.jobId, f.parkedJobId]).filter(Boolean));
  const out: SessionFile[] = [];
  for (const [sessionId, s] of sleepers) {
    if (ids.has(sessionId) || (s.jobId && ids.has(s.jobId))) continue;
    const account = s.account ? accountByDir(s.account) : null;
    if (s.account && !account) continue; // its account left Settings
    ids.add(sessionId);
    if (s.jobId) ids.add(s.jobId);
    const job = jobs.find((j) => j.id === s.jobId);
    out.push(asleepFile(sessionId, account, { ...s, needs: job?.state === "blocked" ? job.needs : null }));
  }
  for (const j of jobs) {
    if (j.state !== "blocked" || !j.sessionId || !j.cwd || ids.has(j.id) || ids.has(j.sessionId)) continue;
    if (now - j.updatedAt > ASKED_DAYS * 86_400_000 || isDismissed(`job:${j.id}`, j.updatedAt)) continue;
    out.push(asleepFile(j.sessionId, j.account, { cwd: j.cwd, jobId: j.id, name: j.name, startedAt: j.createdAt || j.updatedAt, idleSince: j.updatedAt, needs: j.needs }));
  }
  return out;
}

function asleepFile(
  sessionId: string,
  account: AccountRef | null,
  s: Pick<Sleeper, "cwd" | "jobId" | "name" | "startedAt" | "idleSince"> & { needs: string | null },
): SessionFile {
  const pid = asleepPid(sessionId);
  return {
    pid,
    sessionId,
    cwd: s.cwd,
    startedAt: s.startedAt,
    kind: s.jobId ? "bg" : "interactive",
    entrypoint: "cli",
    name: s.name,
    nameSource: null,
    status: "idle",
    waitingFor: null,
    updatedAt: s.idleSince,
    statusUpdatedAt: s.idleSince,
    tmux: null,
    bridgeSessionId: null,
    promptedAt: s.idleSince,
    account,
    jobId: s.jobId,
    parkedJobId: null,
    workPid: pid,
    // Its timers ended with its process; no session sleeps while one of them is still to run.
    workStartedAt: Number.MAX_SAFE_INTEGER,
    wasSessionId: null,
    broken: false,
    needs: s.needs,
    asleep: true,
  };
}
