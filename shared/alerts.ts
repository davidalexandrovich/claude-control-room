// When Control Room tells you about a session: it needs you, or it finished while you were elsewhere. Pure, so the
// tests can run it; web/src/lib/alerts.ts shows the notices and plays the sounds.
import { needsYou } from "./state.ts";
import type { Session, Snapshot } from "./types.ts";

export interface Alert {
  pid: number;
  title: string;
  body: string;
  tone: "attention" | "done";
}

const SHORT_MS = 15_000; // an answer this soon after your message is no news: you are still there

/** A terminal's command that ends is no news; a coding agent in one, such as Codex, that stops is. */
const isShell = (s: Session) => !!s.terminal && !s.agent;

/**
 * What changed between two snapshots that you should hear of. `ended` holds, from one call to the next, the sessions
 * whose turn ended while haiku still reads the reply: whether they finished or wait for you is known a moment later.
 */
export function alertsFor(prev: Snapshot | null, next: Snapshot, ended: Set<string>): Alert[] {
  if (!prev) return [];
  const before = new Map(prev.sessions.map((s) => [s.sessionId, s]));
  const out: Alert[] = [];
  for (const s of next.sessions) {
    const old = before.get(s.sessionId);
    if (!old || isShell(s)) continue;
    if (s.activity.kind === "working") ended.delete(s.sessionId);
    else if (old.activity.kind === "working") ended.add(s.sessionId);
    const alert = alertOf(old, s, ended.has(s.sessionId));
    if (alert || !s.activity.checking) ended.delete(s.sessionId);
    if (alert) out.push({ pid: s.pid, ...alert });
  }
  for (const id of ended) if (!next.sessions.some((s) => s.sessionId === id)) ended.delete(id);
  return out;
}

function alertOf(old: Session, s: Session, justEnded: boolean): Omit<Alert, "pid"> | null {
  const a = s.activity;
  const body = a.ask ?? a.detail ?? "";
  if (a.kind !== old.activity.kind) {
    if (a.kind === "approval") return { title: `${s.name} needs your approval`, body: a.detail ?? "A tool wants to run", tone: "attention" };
    if (a.kind === "question") return { title: `${s.name} asked you a question`, body, tone: "attention" };
    if (a.kind === "waiting") return { title: `${s.name} is waiting for you`, body, tone: "attention" };
  }
  const youAreThere = a.since - s.lastUsedAt < SHORT_MS;
  if (a.askedYou && !old.activity.askedYou && !youAreThere) return { title: `${s.name} is waiting for your reply`, body, tone: "attention" };
  if (!justEnded || needsYou(s) || a.checking || youAreThere) return null;
  // Its screen stood still: done, or asking to run something. Only its console can tell.
  if (s.agent) return { title: `${s.name} stopped`, body: "Check its console: it may be done, or asking you something.", tone: "attention" };
  // It starts again by itself: not finished yet.
  if (a.resumes) return null;
  const last = [...s.chat].reverse().find((c) => c.role === "assistant")?.text ?? "";
  return { title: `${s.name} finished`, body: (s.summary.now ?? last).slice(0, 180), tone: "done" };
}
