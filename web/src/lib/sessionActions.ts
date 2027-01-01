// What a session's menu items do, shared with their keys: a click and a key press do the same thing.
import { claudeCommand, shellQuote } from "../../../shared/claude.ts";
import { phoneButton } from "../../../shared/phone.ts";
import type { ActionResult, Session } from "../../../shared/types.ts";
import { act, api, getState, openInIde, openSession, setState, showConsole, toast } from "../store.ts";
import type { SessionKey } from "./keys.ts";
import { native, popoutSession } from "./native.ts";

/** Control Room can type the answer: into tmux, or a VS Code terminal the helper reaches. */
export function reachable(s: Session): boolean {
  return s.vscodeLinked || !!s.tmux;
}

/** A question with one pick from a few options, which a click or a number key can answer. */
export function answerable(s: Session): boolean {
  const q = s.activity.question;
  return reachable(s) && s.activity.kind === "question" && !!q && q.count === 1 && !q.multiSelect && q.options.length > 0;
}

/** What every phone button, menu item and key does. shared/phone.ts says what they show, and what this will do. */
export function toPhone(s: Session): void {
  // The first click still types into the session: a second one would type on top of it. It may start again meanwhile,
  // with another pid.
  if (getState().busy[`${s.sessionId}:remote`]) return;
  const { does, tip } = phoneButton(s);
  if (does === "open") void api("/api/open", { url: s.remoteUrl, pid: s.pid });
  else if (does === "send") void act(`${s.sessionId}:remote`, `/api/sessions/${s.pid}/remote`);
  else toast(tip, "error");
}

/** Ends its process to free the memory. Its tile and its conversation stay, and opening it wakes it. */
export function putToSleep(s: Session): void {
  void act(`${s.pid}:sleep`, `/api/sessions/${s.pid}/sleep`);
}

/**
 * Continues the session on another Claude account: "" is the usual one, else the account's config folder. It starts again
 * there, so its console shows. One that sleeps stays asleep.
 */
export async function switchAccount(s: Session, account: string): Promise<void> {
  const r = (await act(`${s.pid}:account`, `/api/sessions/${s.pid}/account`, { account })) as ActionResult & { pid?: number; note?: string };
  if (r.note) toast(r.note, "error");
  if (r.ok && r.pid) showConsole(r.pid);
}

/** Its last reply needs nothing from you: it leaves the Needs you list, until its next reply. */
export function dismissNeed(s: Session): void {
  void act(`${s.pid}:dismiss`, `/api/sessions/${s.pid}/dismiss`);
}

export function showDetails(s: Session): void {
  setState(getState().snapshot?.settings.layout === "focus" ? { selected: s.pid } : { drawer: s.pid, selected: s.pid });
}

export function showInFinder(s: Session): void {
  void api("/api/open", { folder: s.git?.root ?? s.cwd });
}

/** To the front or the end of the list, where a drag would put it. */
export function moveTo(s: Session, where: "front" | "end"): void {
  // The list keeps each project together, so the front or the end of its own project.
  const order = (getState().snapshot?.sessions ?? []).filter((x) => x.folder === s.folder);
  const other = where === "front" ? order[0] : order.at(-1);
  if (!other || other.pid === s.pid) return;
  void act(`${s.pid}:place`, `/api/sessions/${s.pid}/place`, where === "front" ? { below: other.pid } : { above: other.pid }, true);
}

/** In a browser tab whose clipboard API refuses, the old copy command may still work. */
function copyByCommand(text: string): boolean {
  const box = document.createElement("textarea");
  box.value = text;
  box.style.position = "fixed";
  box.style.opacity = "0";
  document.body.appendChild(box);
  box.select();
  const ok = document.execCommand("copy");
  box.remove();
  return ok;
}

function copy(text: string, what: string): void {
  void (native ? native.copyText(text) : navigator.clipboard.writeText(text))
    .then(
      () => true,
      () => copyByCommand(text),
    )
    .then((ok) => toast(ok ? `Copied ${what}` : `Couldn't copy ${what}`, ok ? "ok" : "error"));
}

export function copyResumeCommand(s: Session): void {
  copy(`cd ${shellQuote(s.cwd)} && ${claudeCommand(s.account)} --resume ${s.sessionId}`, "the resume command");
}

export function copySessionId(s: Session): void {
  copy(s.sessionId, "the session ID");
}

/** Renames where the name shows: in its details when they show, else on its tile. */
export function rename(s: Session): void {
  if (s.ide === "vscode" && !s.vscodeLinked) return toast("Renaming a VS Code session needs the VS Code helper (Settings)", "error");
  setState({ renaming: s.pid, selected: s.pid });
}

/** Does what the key stands for, to this session. False when it does not apply to it, so nothing happened. */
export function runSessionKey(k: SessionKey, s: Session): boolean {
  const a = s.activity;
  const claude = !s.terminal;
  switch (k.id) {
    case "open":
      openSession(s);
      return true;
    case "details": {
      // In Focus the details are always on show; elsewhere the key opens and closes them.
      const st = getState();
      if (st.snapshot?.settings.layout !== "focus" && st.drawer === s.pid) setState({ drawer: null });
      else showDetails(s);
      return true;
    }
    case "ide":
      void openInIde(s);
      return true;
    case "popout":
      popoutSession(s.pid);
      return true;
    case "rename":
      rename(s);
      return true;
    case "remote":
      if (claude) toPhone(s);
      return claude;
    case "finder":
      showInFinder(s);
      return true;
    case "moveFront":
    case "moveEnd":
      moveTo(s, k.id === "moveFront" ? "front" : "end");
      return true;
    case "copyResume":
      if (claude) copyResumeCommand(s);
      return claude;
    case "copyId":
      if (claude) copySessionId(s);
      return claude;
    case "approve":
    case "reject": {
      // One it can't reach still asks: the answer says why.
      if (a.kind !== "approval") return false;
      void act(`${s.pid}:${k.id}`, `/api/sessions/${s.pid}/${k.id}`);
      return true;
    }
    case "answer": {
      if (!answerable(s) || k.n > Math.min(4, a.question!.options.length)) return false;
      void act(`${s.pid}:answer`, `/api/sessions/${s.pid}/answer`, { option: k.n - 1 });
      return true;
    }
    case "pr":
      if (s.pr) void api("/api/open", { url: s.pr.url, pid: s.pid });
      return !!s.pr;
    case "close":
      setState({ closing: s.pid });
      return true;
  }
}
