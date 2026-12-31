// The phone button of a session: what it says and does. The tile, the details, a full console, the menus, the menu bar
// and the C key all ask here, so they always agree.
import { isSettled } from "./state.ts";
import type { Session } from "./types.ts";

export interface PhoneButton {
  on: boolean; // the session is on your phone
  does: "open" | "send" | null; // open it on claude.ai, or type the commands into it; null when it can't now
  label: string;
  tip: string;
}

type OnPhone = Pick<Session, "name" | "remoteUrl" | "remoteName" | "nameHeld" | "asleep" | "hosted" | "tmux" | "vscodeLinked" | "jobId" | "ide" | "activity">;

/**
 * Pure: why a session whose name Claude Code holds back can't start again now, and what to do; null when it can. Only the
 * name a session starts with gets to your phone then.
 */
export function restartRefusal(s: Pick<Session, "asleep" | "hosted" | "jobId" | "activity">): string | null {
  if (s.jobId) return "Change its name in the Claude app.";
  if (s.asleep) return null;
  if (!s.hosted) return "Move it here first (Move here, in its details), then click again.";
  return isSettled(s) ? null : "Click again when it is idle.";
}

/** Pure: the button for this session right now. */
export function phoneButton(s: OnPhone): PhoneButton {
  const on = s.remoteUrl !== null;
  const label = on ? "On your phone" : "Remote control";
  if (on && s.remoteName === null) return { on, does: "open", label, tip: "On your phone: it is in the Claude app, under Code. Click to open it at claude.ai" };
  // An open prompt takes every key, so nothing can be typed into the session now.
  const asks = s.activity.kind === "approval" || s.activity.kind === "question" || s.activity.kind === "waiting";
  if (on) {
    const other = `On your phone as “${s.remoteName}”.`;
    // It is there and works; only its name has to wait.
    const later = asks || !typeable(s) || (s.nameHeld && restartRefusal(s) !== null);
    if (later) return { on, does: "open", label, tip: `${other} Click to open it at claude.ai` };
    return { on, does: "send", label, tip: `${other} Click to name it “${s.name}” there too${s.nameHeld ? ". It starts again for that" : ""}` };
  }
  if (asks) return { on, does: null, label, tip: "Answer the session first, then send it to your phone" };
  const again = s.nameHeld && restartRefusal(s) === null ? ". It starts again to get its name there" : "";
  return { on, does: "send", label, tip: s.asleep ? "Remote control: wake it and continue on your phone" : `Remote control: continue this session on your phone${again}` };
}

/** Control Room can type into it, or into the console it opens for it. */
function typeable(s: OnPhone): boolean {
  return s.tmux !== null || s.vscodeLinked || s.jobId !== null || s.asleep;
}
