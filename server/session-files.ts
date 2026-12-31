// What Claude Code writes about its sessions: ~/.claude/sessions/<pid>.json for each running process, and
// ~/.claude/jobs/<id>/state.json for each session that runs in the background.
//
// A conversation can move from its terminal into the background: with ← on an empty prompt, or /bg. A second process
// then goes on with it under a new session id. The terminal still shows it, but its own file keeps the status of the
// moment it moved. joinParked puts the two together, so a session has one tile, with the status of the process that works.
import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { AccountRef } from "../shared/types.ts";
import type { StatusFile } from "./activity.ts";
import { type Home, homes, jobsDir, sessionsDir } from "./homes.ts";
import { hostedName } from "./hosted.ts";
import { isAlive } from "./proc.ts";
import { bridgeIdOf } from "./remote.ts";

export interface SessionFile extends StatusFile {
  pid: number; // the process in the terminal; a made-up number while the session sleeps
  sessionId: string;
  cwd: string;
  kind: string; // "interactive", or "bg" in the background
  entrypoint: string;
  name: string | null;
  nameSource: string | null;
  tmux: string | null;
  bridgeSessionId: string | null; // set while Remote Control is on
  promptedAt: number | null; // when it got its last message; null before the first
  account: AccountRef | null; // the account whose config folder holds the file; null for ~/.claude
  jobId: string | null; // of a session in the background: what `claude attach` opens
  parkedJobId: string | null; // in a terminal's file: the background session its conversation moved to
  workPid: number; // the process that runs the conversation: pid itself, or the one in the background
  wasSessionId: string | null; // the id the conversation had in its terminal, before it moved to the background
  asleep: boolean; // no process runs it now; opening it starts one
}

/** What Claude Code notes about a session in the background. Its format may change, so each field is checked. */
export interface JobState {
  id: string;
  sessionId: string | null;
  cwd: string | null;
  name: string | null;
  state: string; // "working", "blocked", "done", "failed" or "stopped"
  needs: string | null; // what it needs from you, in plain words, while it is blocked
  createdAt: number;
  updatedAt: number;
  account: AccountRef | null;
}

/** The session files of every account whose process runs, each conversation once. */
export async function readSessionFiles(list: Home[] = homes(), alive = isAlive): Promise<SessionFile[]> {
  const [files, jobs] = await Promise.all([Promise.all(list.map(readHomeSessions)), readJobs(list)]);
  // A process that was killed leaves its file behind, with a status that never changes again.
  return joinParked(files.flat().filter((f) => alive(f.pid)), jobs);
}

const lastGood = new Map<string, SessionFile>(); // by path

async function readHomeSessions(home: Home): Promise<SessionFile[]> {
  const dir = sessionsDir(home.dir);
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => /^\d+\.json$/.test(n));
  } catch {
    return [];
  }
  const files = await Promise.all(
    names.map(async (n) => {
      const path = join(dir, n);
      const file = parseSessionFile(await readFile(path, "utf8").catch(() => ""), home.account);
      // Half written: what it said a moment ago still holds. The monitor drops it once its process is gone.
      if (!file) return lastGood.get(path) ?? null;
      lastGood.set(path, file);
      return file;
    }),
  );
  for (const path of lastGood.keys()) if (path.startsWith(`${dir}/`) && !names.includes(path.slice(dir.length + 1))) lastGood.delete(path);
  return files.filter((f): f is SessionFile => f !== null && f.pid > 0 && !!f.sessionId);
}

/**
 * Pure: a session file's content, or null when it is cut off. Two writes at once can leave a file with more behind its
 * end. Claude Code can't read such a file either, so it never updates it again: the session goes on, but the status in
 * its file is an old one. It is marked as broken, without that status: the conversation and the screen tell it instead.
 */
export function parseSessionFile(text: string, account: AccountRef | null): SessionFile | null {
  let d: Record<string, any>;
  let broken = false;
  try {
    d = JSON.parse(text);
  } catch {
    try {
      d = JSON.parse(firstObject(text) ?? "");
      broken = true;
    } catch {
      return null;
    }
  }
  if (!d || typeof d !== "object") return null;
  const text_ = (v: unknown) => (typeof v === "string" && v ? v : null);
  const time = (v: unknown) => (typeof v === "number" ? v : null);
  const pid = Number(d.pid);
  const startedAt = Number(d.startedAt ?? 0);
  return {
    pid,
    sessionId: String(d.sessionId ?? ""),
    cwd: String(d.cwd ?? ""),
    startedAt,
    kind: String(d.kind ?? ""),
    entrypoint: String(d.entrypoint ?? ""),
    name: d.name ?? null,
    nameSource: d.nameSource ?? null,
    status: broken ? null : (d.status ?? null),
    waitingFor: broken ? null : (d.waitingFor ?? null),
    updatedAt: time(d.updatedAt),
    statusUpdatedAt: time(d.statusUpdatedAt),
    tmux: text_(d.tmux),
    bridgeSessionId: bridgeIdOf(d.bridgeSessionId),
    promptedAt: time(d.promptedAt),
    account,
    jobId: jobIdOf(d.jobId),
    parkedJobId: jobIdOf(d.parkedJobId),
    broken,
    workPid: pid,
    workStartedAt: startedAt,
    wasSessionId: null,
    asleep: false,
  };
}

/** Pure: the first whole JSON object of a text that has more behind it, or null when none ends. */
export function firstObject(text: string): string | null {
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === "\\") i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return text.slice(0, i + 1);
  }
  return null;
}

/** Job ids become a tmux session name and an argument of `claude`, so only their own form passes. */
export function jobIdOf(raw: unknown): string | null {
  return typeof raw === "string" && /^[0-9a-f]{8}$/.test(raw) ? raw : null;
}

/** Pure: each conversation once. A terminal whose conversation moved to the background gets that process's status. */
export function joinParked(files: SessionFile[], jobs: JobState[] = []): SessionFile[] {
  const background = new Map(files.filter((f) => f.kind === "bg" && f.jobId).map((f) => [f.jobId, f]));
  const states = new Map(jobs.map((j) => [j.id, j]));
  const shown = new Set<SessionFile>(); // background sessions that a terminal shows
  const terminals = files.map((f): SessionFile => {
    if (f.kind === "bg" || !f.parkedJobId) return f;
    const id = f.parkedJobId;
    const work = background.get(id);
    if (work) {
      shown.add(work);
      const { pid, tmux, kind, entrypoint, account, startedAt } = f;
      return { ...work, pid, tmux, kind, entrypoint, account, startedAt, workPid: work.pid, workStartedAt: work.startedAt, wasSessionId: f.sessionId };
    }
    // Claude Code stops a finished background session after a while; opening it in the terminal starts it again.
    const job = states.get(id);
    if (!job) return { ...f, status: "idle", waitingFor: null, broken: true, jobId: id };
    const sessionId = job.sessionId ?? f.sessionId;
    return {
      ...f,
      sessionId,
      cwd: job.cwd ?? f.cwd,
      name: job.name ?? f.name,
      status: "idle",
      waitingFor: null,
      statusUpdatedAt: job.updatedAt,
      updatedAt: job.updatedAt,
      broken: false,
      jobId: id,
      wasSessionId: sessionId === f.sessionId ? null : f.sessionId,
    };
  });
  return terminals.filter((f) => !shown.has(f)).map((f) => (f.jobId ? { ...f, needs: needsOf(states.get(f.jobId), f) } : f));
}

/** What Claude Code itself says a background session needs, unless it went on since. */
function needsOf(job: JobState | undefined, f: SessionFile): string | null {
  if (job?.state !== "blocked" || !job.needs) return null;
  return f.status === "idle" || f.asleep ? job.needs : null;
}

const jobFiles = new Map<string, { mtime: number; job: JobState | null }>(); // by path

/** The background sessions of every account, running or not. A file is read again only once it changed. */
export async function readJobs(list: Home[] = homes()): Promise<JobState[]> {
  const all = await Promise.all(
    list.map(async (home) => {
      const dir = jobsDir(home.dir);
      const ids = (await readdir(dir).catch(() => [] as string[])).filter(jobIdOf);
      return Promise.all(ids.map((id) => readJob(join(dir, id, "state.json"), id, home.account)));
    }),
  );
  return all.flat().filter((j): j is JobState => j !== null);
}

async function readJob(path: string, id: string, account: AccountRef | null): Promise<JobState | null> {
  try {
    const mtime = (await stat(path)).mtimeMs;
    const hit = jobFiles.get(path);
    if (hit?.mtime === mtime) return hit.job;
    const job = parseJob(await readFile(path, "utf8"), id, account);
    jobFiles.set(path, { mtime, job });
    return job;
  } catch {
    // Being written, or removed just now.
    return jobFiles.get(path)?.job ?? null;
  }
}

/** Pure: a job's state file; throws when it is no JSON. */
export function parseJob(text: string, id: string, account: AccountRef | null): JobState {
  const d = JSON.parse(text) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const time = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" ? Date.parse(v) || 0 : 0);
  return {
    id,
    sessionId: str(d.sessionId),
    cwd: str(d.cwd),
    name: str(d.name),
    state: str(d.state) ?? "",
    needs: str(d.needs),
    createdAt: time(d.createdAt),
    updatedAt: time(d.updatedAt),
    account,
  };
}

/** One process per conversation. `claude --continue` in a folder whose last conversation is still open starts a second
 * process on the same session, so it would show as a second tab of the same chat, and the status, permission prompt
 * and notifications, which go by session, would flip between the two. Keep the one Control Room runs, else the newest:
 * a choice that holds still, so the tab, its terminal and what you selected stay put. */
export function oneProcessEach<T extends Pick<SessionFile, "sessionId" | "startedAt" | "tmux">>(files: T[]): T[] {
  const kept = new Map<string, T>();
  const ours = (f: T) => hostedName(f.tmux) !== null;
  for (const f of files) {
    const had = kept.get(f.sessionId);
    if (!had || (ours(f) !== ours(had) ? ours(f) : f.startedAt > had.startedAt)) kept.set(f.sessionId, f);
  }
  return files.filter((f) => kept.get(f.sessionId) === f);
}
