// Which list a session is in. The server, the pages and the menu bar all ask here, so their counts always agree.
import type { Activity, Group, Session, StatusKind } from "./types.ts";

/** It can't go on without you: a prompt is open, or its last reply waits for your answer. */
export function needsYou(s: { activity: Activity }): boolean {
  const a = s.activity;
  return a.kind === "approval" || a.kind === "question" || a.kind === "waiting" || a.askedYou;
}

export function groupOf(s: { activity: Activity }): Group {
  if (needsYou(s)) return "needs";
  const k = s.activity.kind;
  if (k === "working" || k === "background") return "working";
  return k === "inactive" ? "inactive" : "idle";
}

/** The colour and mark of a session: one whose last reply waits for you looks like any other that waits for you. */
export function lookOf(s: { activity: Activity }): StatusKind {
  return s.activity.askedYou ? "waiting" : s.activity.kind;
}

/** Its turn is over: nothing runs that a restart would cut off. */
export function isSettled(s: Pick<Session, "activity">): boolean {
  return s.activity.kind === "idle" || s.activity.kind === "inactive";
}

/**
 * Why the session can't change its Claude account, or null when it can. It starts again on the other account, so nothing
 * may still run in it. One that sleeps just wakes up there.
 */
export function switchRefusal(s: Pick<Session, "activity" | "terminal" | "asleep" | "hosted" | "jobId" | "served" | "coordinates">): string | null {
  if (s.terminal) return "Only a Claude Code session runs on a Claude account.";
  if (s.served) return "claude.ai started it, on this account.";
  if (s.jobId) return "A session in the background stays on its account.";
  if (s.coordinates) return `It coordinates “${s.coordinates}”, and that project's sessions reach it on this account only.`;
  if (s.asleep) return null;
  if (!isSettled(s)) return "Wait until it is idle. It starts again on the other account, which would stop what it does now.";
  return s.hosted ? null : "It runs in another terminal. Move it here first (Move here, in its details).";
}

/** Why the session can't sleep, or null when it can. Sleeping ends its process, so nothing may still run in it. */
export function sleepRefusal(s: Pick<Session, "activity" | "terminal" | "asleep" | "hosted" | "tmux" | "jobId" | "served">): string | null {
  if (s.terminal) return "Only a Claude Code session can sleep.";
  if (s.served) return "It works for claude.ai, which starts and stops it.";
  if (s.asleep) return "It sleeps already.";
  if (s.activity.kind === "background") return "It goes on by itself, and it could not do that asleep.";
  if (!isSettled(s)) return "Wait until it is idle. Sleep would stop what it does now.";
  if (!s.hosted && (s.tmux || !s.jobId)) return "It runs in another terminal. Move it here first (Move here, in its details).";
  return null;
}
