// The phone button of a session: what it says and does. The tile, the details, a full console, the menus, the menu bar
// and the C key all ask here, so they always agree.
import type { Activity, Session } from "./types.ts";

export interface PhoneButton {
  on: boolean; // the session is on your phone
  does: "open" | "send" | null; // open it on claude.ai, or type the commands into it; null when it can't now
  label: string;
  tip: string;
}

type OnPhone = Pick<Session, "name" | "remoteUrl" | "remoteName" | "asleep" | "tmux" | "vscodeLinked" | "jobId" | "ide"> & { activity: Pick<Activity, "kind"> };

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
    if (asks || !typeable(s)) return { on, does: "open", label, tip: `${other} Click to open it at claude.ai` };
    return { on, does: "send", label, tip: `${other} Click to name it “${s.name}” there too` };
  }
  if (asks) return { on, does: null, label, tip: "Answer the session first, then send it to your phone" };
  return { on, does: "send", label, tip: s.asleep ? "Remote control: wake it and continue on your phone" : "Remote control: continue this session on your phone" };
}

/** Control Room can type into it, or into the console it opens for it. */
function typeable(s: OnPhone): boolean {
  return s.tmux !== null || s.vscodeLinked || s.jobId !== null || s.asleep;
}
