// How much memory Claude's sessions use, each with everything it started, and whether the Mac runs short of it.
import { totalmem } from "node:os";
import type { MemoryState } from "../shared/types.ts";
import { type ProcRow, run } from "./proc.ts";

const MEASURE_MS = 5 * 60_000; // top asks every process, about a second of work, so it runs seldom
const PRESSURE_MS = 30_000;

let used = new Map<number, number>(); // MB by process, as Activity Monitor counts it
let measuredAt = 0;
let measuredFor = "";
let measuring: Promise<void> | null = null;
let pressure: MemoryState["pressure"] = "normal";
let pressureAt = 0;

/** Pure: MB by process from `top -l 1 -stats pid,mem`. It counts compressed and swapped memory, which ps leaves out. */
export function parseTop(out: string): Map<number, number> {
  const mb = new Map<number, number>();
  const unit = { B: 1 / 1024 / 1024, K: 1 / 1024, M: 1, G: 1024, T: 1024 * 1024 } as const;
  for (const line of out.split("\n")) {
    const m = /^\s*(\d+)\*?\s+([\d.]+)([BKMGT])[+-]?\s*$/.exec(line);
    if (m) mb.set(Number(m[1]), Number(m[2]) * unit[m[3] as keyof typeof unit]);
  }
  return mb;
}

/** Pure: a process and everything it started, by the table of processes. */
export function processTree(root: number, children: Map<number, number[]>): number[] {
  const tree = [root];
  for (const pid of tree) for (const c of children.get(pid) ?? []) if (!tree.includes(c)) tree.push(c);
  return tree;
}

export function childrenOf(procs: Map<number, ProcRow>): Map<number, number[]> {
  const children = new Map<number, number[]>();
  for (const p of procs.values()) children.set(p.ppid, [...(children.get(p.ppid) ?? []), p.pid]);
  return children;
}

/** MB a session uses: the trees of its processes. Null until they were measured. */
export function memoryOf(pids: number[], children: Map<number, number[]>): number | null {
  const tree = new Set(pids.flatMap((p) => processTree(p, children)));
  let sum = 0;
  let known = false;
  for (const pid of tree) {
    const mb = used.get(pid);
    if (mb === undefined) continue;
    known = true;
    sum += mb;
  }
  return known ? Math.round(sum) : null;
}

/** Looks again when it is time to, or soon after another set of sessions runs: the last look did not know a new one. */
export async function measureMemory(sessions: number[] = []): Promise<void> {
  const now = Date.now();
  const key = [...sessions].sort((a, b) => a - b).join();
  if (now - pressureAt > PRESSURE_MS) {
    pressureAt = now;
    const out = await run("/usr/sbin/sysctl", ["-n", "kern.memorystatus_vm_pressure_level"], { timeoutMs: 3_000 });
    if (out.ok) pressure = pressureName(out.stdout);
  }
  if (measuring || now - measuredAt < (key !== measuredFor ? 30_000 : MEASURE_MS)) return measuring ?? undefined;
  measuredAt = now;
  measuredFor = key;
  measuring = run("/usr/bin/top", ["-l", "1", "-stats", "pid,mem"], { timeoutMs: 20_000 })
    .then((out) => {
      if (out.ok) used = parseTop(out.stdout);
    })
    .finally(() => (measuring = null));
  return measuring;
}

/** Pure: 1, 2 and 4 are what macOS uses for normal, warning and critical. */
export function pressureName(level: string): MemoryState["pressure"] {
  const n = Number(level.trim());
  return n >= 4 ? "critical" : n >= 2 ? "high" : "normal";
}

export const memoryPressure = () => pressure;

/** `sessions` are the processes that run a conversation. Whatever they started is mostly their MCP servers. */
export function memoryState(sessionsMb: number | null, sessions: number[], children: Map<number, number[]>): MemoryState {
  const started = sessions.map((pid) => ({ own: used.get(pid), all: memoryOf([pid], children) })).filter((m) => m.own !== undefined && m.all !== null);
  const serversMb = started.length ? Math.round(started.reduce((sum, m) => sum + m.all! - m.own!, 0) / started.length) : null;
  return { totalMb: Math.round(totalmem() / 1024 / 1024), sessionsMb, serversMb, pressure };
}
