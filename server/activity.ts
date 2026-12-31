import { timeOfDay } from "../shared/format.ts";
import type { Activity } from "../shared/types.ts";
import { askIn } from "./needs.ts";
import type { PermissionAsk } from "./statusline.ts";
import { describeTool, questionOf, type Timer, type ToolUse, type TranscriptState, WAKE_UP } from "./transcript.ts";

export interface StatusFile {
  status: string | null; // "busy" | "idle" | "waiting" | "shell"
  waitingFor: string | null; // "permission prompt" | "input needed" | ...
  statusUpdatedAt: number | null;
  updatedAt: number | null;
  startedAt: number;
  broken?: boolean; // the file is damaged and no longer updated: its status is left out, unless its screen shows "waiting"
  workStartedAt?: number; // when the process that runs the conversation started, when that is another one
  needs?: string | null; // what Claude Code itself says a background session needs from you
}

/** What haiku read in the last reply: who must act next, and what you must do when it is you. */
export interface Verdict {
  waitsFor: "person" | "others" | "nobody";
  ask: string | null;
}

export interface Reading {
  verdict?: Verdict | null; // of this very reply; null when haiku has not read it
  checking?: boolean; // haiku reads it now
  dismissed?: boolean; // you said this reply doesn't need you
}

// Tools that never ask for permission, so they are never the call a prompt is about.
const AUTO_TOOLS = new Set(["Read", "Grep", "Glob", "LS", "TodoWrite", "TaskCreate", "TaskUpdate", "ToolSearch", "BashOutput"]);

// The calls that are a question to you by themselves, and what Claude Code's file says while one is open.
const ASKS_YOU: Record<string, string> = { AskUserQuestion: "input needed", ExitPlanMode: "permission prompt" };

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SETTLED_MS = 8_000; // Claude Code writes the end of a turn and the new status within this time
const SILENT_MS = 10 * MINUTE; // "busy" with nothing written since the turn ended: the status is an old one
const LATE_MS = 10 * MINUTE; // a timer that is due and did not run by then will not run
const TASK_LIFE = 7 * DAY; // Claude Code drops a repeating task after a week

/** Pure: the timers that will still run. A wake-up ends with its process; a scheduled task lives on when you resume. */
export function timersLeft(file: Pick<StatusFile, "startedAt" | "workStartedAt">, t: Pick<TranscriptState, "timers"> | null, now: number): Timer[] {
  const born = file.workStartedAt ?? file.startedAt;
  return (t?.timers ?? []).filter((x) => {
    if (x.id === WAKE_UP && x.madeAt < born) return false;
    if (x.every) return now - x.madeAt < TASK_LIFE;
    return x.at !== null && now - x.at < LATE_MS;
  });
}

interface Now {
  status: string | null;
  since: number;
  agents: number; // helper agents that still run after the turn ended
  waitingFor: string | null;
}

/** Pure: what the session does now. Its file says so, unless the conversation shows that the file fell behind. */
export function statusNow(file: StatusFile, t: TranscriptState | null, now: number): Now {
  const since = file.statusUpdatedAt ?? file.updatedAt ?? file.startedAt;
  const as = (status: string | null, at = since, agents = 0, waitingFor = file.waitingFor): Now => ({ status, since: at, agents, waitingFor });
  const ended = t?.turnEnd?.at ?? 0;
  const seen = Math.max(t?.workedAt ?? 0, t?.heardAt ?? 0); // the last sign of a turn that goes on
  if (file.broken && file.status !== "waiting") {
    // Calls run one after another, so a question is on the screen once it is the oldest one without a result. It is gone
    // from there when the process that asked it ended.
    const oldest = t?.pending[0];
    const asked = Date.parse(oldest?.at ?? "");
    if (oldest && ASKS_YOU[oldest.name] && asked > (file.workStartedAt ?? file.startedAt)) return as("waiting", asked, 0, ASKS_YOU[oldest.name]);
    return seen > ended ? as("busy", seen) : as("idle", ended || since);
  }
  if (!t) return as(file.status);
  if (file.status === "busy" && ended > since && ended > seen && now - ended > SETTLED_MS) {
    // It stays "busy" while helper agents run, though the turn is over and the reply is there to read.
    if (t.turnEnd?.agents) return as("agents", ended, t.turnEnd.agents);
    if (now - Math.max(ended, t.lastEntryAt ?? 0) > SILENT_MS) return as("idle", ended);
  }
  // A tool ran after the status was written, and that turn has not ended.
  const worked = t.workedAt ?? 0;
  if ((file.status === "idle" || file.status === "shell") && file.statusUpdatedAt !== null && worked > since + 5_000 && worked > ended) return as("busy", worked);
  return as(file.status);
}

export function deriveActivity(
  file: StatusFile,
  t: TranscriptState | null,
  now: number,
  inactiveAfterMs: number,
  ask: PermissionAsk | null = null,
  read: Reading = {},
): Activity {
  const { status, since, agents, waitingFor } = statusNow(file, t, now);
  const pending = t && t.pending.length ? t.pending[t.pending.length - 1] : null;
  // The hook's record is the truth for a prompt on screen; the transcript only has calls already approved.
  const asked: ToolUse | null = ask && ask.at >= since - 5_000 ? { id: "hook", name: ask.toolName, input: ask.toolInput, at: null } : null;
  const base = { since, tool: null, question: null, askedYou: false, ask: null, checking: false, resumes: false } as const;

  if (status === "busy") {
    const tool = pending ? describeTool(pending.name, pending.input) : null;
    const lastChat = t?.chat[t.chat.length - 1];
    const doing = tool ? (tool.detail ? `${tool.action}: ${tool.detail}` : tool.action) : lastChat?.role === "assistant" ? "Writing a reply" : "Thinking…";
    return { ...base, kind: "working", label: "Working", detail: doing, tool };
  }
  if (status === "waiting") {
    const reason = (waitingFor ?? "").toLowerCase();
    if (reason.includes("permission")) {
      const asking = asked ?? t?.pending.find((p) => !AUTO_TOOLS.has(p.name)) ?? pending;
      const tool = asking ? describeTool(asking.name, asking.input) : null;
      if (asking?.name === "ExitPlanMode") {
        return { ...base, kind: "approval", label: "Plan ready for review", detail: "Approve the plan to let it start", tool };
      }
      return {
        ...base,
        kind: "approval",
        label: "Needs your approval",
        detail: tool ? (tool.detail ? `${tool.action}: ${tool.detail}` : tool.action) : "A tool wants permission to run",
        tool,
      };
    }
    if (reason.includes("input")) {
      const question = questionOf(asked?.name === "AskUserQuestion" ? asked : (t?.pending.find((p) => p.name === "AskUserQuestion") ?? null));
      return {
        ...base,
        kind: "question",
        label: "Asked you a question",
        detail: question?.question ?? "Claude needs an answer from you",
        question,
      };
    }
    return { ...base, kind: "waiting", label: "Waiting for you", detail: waitingFor ? capitalize(waitingFor) : null };
  }

  const need = needOf(file, t, read);
  const mine = { askedYou: need !== null, ask: need?.ask ?? null, checking: need === null && read.checking === true } as const;
  const goesOn = continues(status, agents, file, t, now);
  const quiet = now - since > inactiveAfterMs;
  // Another session answers it, as in work that two sessions share. Haiku says it waits for others, and the two wrote
  // to each other since your last message; without that, nothing would wake it up.
  const others = !goesOn && !quiet && need === null && read.verdict?.waitsFor === "others" && (t?.peerAt ?? 0) > (t?.answeredAt ?? 0);
  const kind = goesOn || others ? "background" : quiet ? "inactive" : "idle";
  if (need) {
    const resumes = goesOn?.resumes === true;
    return { ...base, ...mine, resumes, kind, label: t?.failed ? "Stopped on an error" : "Waiting for your reply", detail: need.ask ?? "The last reply asked you something" };
  }
  if (goesOn) return { ...base, ...mine, kind, ...goesOn };
  if (others) return { ...base, ...mine, resumes: true, kind, label: "Waiting for another session", detail: "It continues when that session answers" };
  if (quiet) return { ...base, ...mine, kind, label: "Inactive", detail: null };
  return { ...base, ...mine, kind, label: "Idle", detail: "Done — ready for the next step" };
}

/** What the last reply needs from you, or null when it needs nothing, or you answered it. */
function needOf(file: StatusFile, t: TranscriptState | null, read: Reading): { ask: string | null } | null {
  if (read.dismissed) return null;
  const reply = lastReply(t);
  if (!reply) return file.needs ? { ask: file.needs } : null;
  if (reply.failed) return { ask: firstLine(reply.text) };
  const words = askIn(reply.text);
  // Haiku reads the whole reply, but it can take a real question at its end for an offer. Missing a session that
  // waits for you is worse than showing one too many, so either of the two is enough.
  if (read.verdict?.waitsFor === "person") return { ask: read.verdict.ask ?? file.needs ?? words };
  if (words) return { ask: words };
  return file.needs ? { ask: file.needs } : null;
}

/** The last reply, unless you wrote to the session, or stopped it, after that. */
export function lastReply(t: TranscriptState | null): { text: string; at: number; failed: boolean } | null {
  if (!t?.lastAssistantText) return null;
  const at = t.lastAssistantAt ?? 0;
  return t.answeredAt !== null && t.answeredAt > at ? null : { text: t.lastAssistantText, at, failed: t.failed };
}

/** Why the session goes on without you though its turn is over, or null when it does not. */
function continues(status: string | null, agents: number, file: StatusFile, t: TranscriptState | null, now: number): { label: string; detail: string; resumes: boolean } | null {
  if (status === "agents") {
    return { label: `Waiting for ${agents === 1 ? "a helper agent" : `${agents} helper agents`}`, detail: "It continues when they report back", resumes: true };
  }
  if (status === "shell") return { label: "Background task running", detail: "The turn is done; a command still runs in the background", resumes: false };
  // A word this version does not know: Claude Code is doing something, so it is not idle.
  if (status && status !== "idle") return { label: capitalize(status), detail: "Claude Code is busy", resumes: false };
  const timers = timersLeft(file, t, now);
  if (!timers.length) return null;
  const next = timers.filter((x) => x.at !== null).sort((a, b) => a.at! - b.at!)[0];
  const every = timers.find((x) => x.every)?.every;
  return {
    label: next ? `Continues at ${timeOfDay(next.at!, now)}` : "Runs on a schedule",
    detail: every ? `It runs by itself: ${every[0].toLowerCase()}${every.slice(1)}` : "It set a timer to wake itself up",
    resumes: true,
  };
}

function firstLine(text: string): string {
  const line = text.split("\n").find((l) => l.trim())?.trim() ?? text;
  return line.length > 200 ? `${line.slice(0, 199)}…` : line;
}

function capitalize(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}
