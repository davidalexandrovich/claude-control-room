// Typing into a session's terminal the way you would: through tmux, or in VS Code through the helper.
import type { ActionResult, Session } from "../shared/types.ts";
import { hostedName, tmux } from "./hosted.ts";
import type { Monitor } from "./monitor.ts";
import { run, sleep } from "./proc.ts";
import { CLEAR_DRAFT, remoteRefusal } from "./remote.ts";
import { readSessionFiles, type SessionFile } from "./session-files.ts";
import { readPermission } from "./statusline.ts";
import { sendText } from "./vscode.ts";

export const KEYS = { enter: "\r", escape: "\u001b" } as const;

export function find(monitor: Monitor, pid: number): Session | null {
  return monitor.snapshot?.sessions.find((s) => s.pid === pid) ?? null;
}

/** What the session's file says right now. The snapshot can be a second old, and a key must never land in a newer prompt. */
export async function freshFile(pid: number): Promise<SessionFile | null> {
  const f = (await readSessionFiles()).find((x) => x.pid === pid) ?? null;
  return f?.broken ? withPrompt(f) : f;
}

const CHOICE = /❯\s*\d+\. /; // an open question or prompt that has the keyboard marks one of its choices, as "❯ 1. Yes"

/**
 * A damaged file can't say that the session waits for you. Its screen shows whether a question or a prompt is open, and
 * the note of the permission hook what that is. `workedAt`: when a tool last ran, as an older note is of one you answered.
 */
export async function withPrompt(f: SessionFile, workedAt = 0): Promise<SessionFile> {
  const ask = await readPermission(f.sessionId);
  if (!ask || ask.at < workedAt - 5_000) return f;
  const screen = (await screenOf(f)) ?? "";
  if (!CHOICE.test(screen) || promptBox(screen)) return f;
  return { ...f, status: "waiting", waitingFor: ask.toolName === "AskUserQuestion" ? "input needed" : "permission prompt", statusUpdatedAt: ask.at };
}

/**
 * Runs a tmux command on the session's pane. A session started here lives on Control Room's own tmux server; pane ids
 * like %0 count per server. Its name decides, not the last list from tmux, so a key never lands in a pane of the same
 * id on your own tmux.
 */
export function paneTmux(s: { tmux: string }, command: string, ...args: string[]) {
  // A background session's console is known by its name alone, without a pane id.
  const pane = s.tmux.includes(".") ? s.tmux.split(".").pop()! : hostedName(s.tmux) ? `=${s.tmux}:` : s.tmux;
  const full = [command, "-t", pane, ...args];
  return hostedName(s.tmux) ? tmux(full) : run("tmux", full, { timeoutMs: 5_000 });
}

/** What the session's terminal shows, as plain text or with its colours; null when it can't be read. */
export async function screenOf(s: Pick<Session, "tmux">, colours = false): Promise<string | null> {
  if (!s.tmux) return null;
  const out = await paneTmux({ tmux: s.tmux }, "capture-pane", "-p", ...(colours ? ["-e"] : []));
  return out.ok ? out.stdout : null;
}

/** Sends raw keys to the terminal that runs the session: tmux directly, VS Code through the helper. */
export async function sendKeys(s: Session, text: string, tmuxKey: string | null): Promise<ActionResult> {
  if (s.tmux) {
    const out = await paneTmux({ tmux: s.tmux }, "send-keys", ...(tmuxKey ? [tmuxKey] : ["-l", text]));
    return { ok: out.ok, message: out.ok ? "Sent" : out.stderr.trim() };
  }
  if (s.vscodeLinked) {
    const r = await sendText(s.shellPid, text);
    return { ok: r.ok, message: r.message };
  }
  return { ok: false, message: "This terminal can't receive keys from the dashboard. Open the session instead." };
}

/** Types a slash command and presses Enter, unless a prompt opened meanwhile: that would take Enter as "yes". */
export async function typeCommand(s: Session, command: string, refusal: (f: SessionFile | null) => string | null = remoteRefusal): Promise<ActionResult> {
  const room = await makeRoom(s);
  if (!room.ok) return room;
  // Making room took a moment. A name such as "Cart 1" typed into a question that opened since would answer it.
  const early = refusal(await freshFile(s.pid));
  if (early) return { ok: false, message: early };
  const typed = await sendKeys(s, command, null);
  if (!typed.ok) return typed;
  await sleep(300);
  const late = refusal(await freshFile(s.pid));
  if (late) {
    await clearBox(s);
    return { ok: false, message: late };
  }
  const sent = await sendKeys(s, KEYS.enter, "Enter");
  if (sent.ok && room.aside) await bringBack(s, command);
  return sent;
}

/**
 * Sends the key that answers the question Claude Code has open. While words of yours wait in the prompt box, the question
 * takes no keys: Enter would send those words to Claude. So they are set aside first.
 */
export async function sendAnswer(s: Session, text: string, tmuxKey: string | null): Promise<ActionResult> {
  if (!s.tmux) {
    // A VS Code terminal can't be read. Without words in the box the question ignores this key.
    await sendKeys(s, ...STASH);
    await sleep(300);
    return sendKeys(s, text, tmuxKey);
  }
  const words = Boolean((await boxOf(s))?.typed);
  const room = words ? await makeRoom(s) : null;
  if (room && !room.ok) return room;
  // Then it takes a moment until the question has the keys. In the terminal of a background session it may not show at all.
  if ((words || s.jobId) && !(await questionHasKeys(s, words ? 20 : 1))) {
    return { ok: false, message: words ? "Its question is behind the message you were typing. Answer it in its console." : "It runs in the background. Open its console and answer it there." };
  }
  const r = await sendKeys(s, text, tmuxKey);
  if (room?.aside) await bringBack(s);
  return r;
}

/** Whether an open question has the keyboard. */
async function questionHasKeys(s: Session, tries: number): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    if (i) await sleep(100);
    if (CHOICE.test((await screenOf(s)) ?? "")) return true;
  }
  return false;
}

const STASH = ["\u0013", "C-s"] as const; // sets the words in the prompt box aside, and brings them back

/**
 * Empties the prompt box for a command. Claude Code sets a message you have not sent aside meanwhile. A VS Code terminal
 * can't be read, so there the box is cleared, and Ctrl+Y brings your words back.
 */
async function makeRoom(s: Session): Promise<ActionResult & { aside?: boolean }> {
  if (!s.tmux) return clearBox(s);
  let box = await boxOf(s);
  for (let i = 0; !box && i < 4; i++) {
    await sleep(150); // it may be drawing right now
    box = await boxOf(s);
  }
  if (!box) return { ok: false, message: "Something is open in its console. Close that first, then try again." };
  if (!box.typed) return { ok: true, message: "Empty" };
  // Shell mode without a command: a slash command typed here would run in the shell.
  const [key, name] = box.typed === "!" ? ["\u007f", "BSpace"] : STASH;
  const aside = name === STASH[1];
  // Only one message can wait aside, so a second would push out the first.
  if (aside && box.stashed) return { ok: false, message: "Its console holds two messages you have not sent, one set aside with Ctrl+S. Send or clear one first." };
  await sendKeys(s, key, name);
  for (let i = 0; i < 10; i++) {
    await sleep(100);
    if (!(await boxOf(s))?.typed) return { ok: true, message: "Emptied", aside };
  }
  return { ok: false, message: "Its console holds a message you have not sent. Send it or clear it first." };
}

async function clearBox(s: Session): Promise<ActionResult> {
  for (const [text, key] of CLEAR_DRAFT) {
    const r = await sendKeys(s, text, key);
    if (!r.ok) return r;
  }
  return { ok: true, message: "Cleared" };
}

/**
 * Gives you your words back. After a command they come by themselves, except a command among them, which waits for the
 * key so that it can't run unseen. After an answer they always wait.
 */
async function bringBack(s: Session, command?: string): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await sleep(150);
    const box = await boxOf(s);
    if (!box || box.typed === command?.trim()) continue; // the next question is open, or Enter is still on its way
    if (box.typed) return;
    if (box.stashed && i >= 3) {
      await sendKeys(s, ...STASH);
      return;
    }
  }
}

const CODES = /\x1b\[[0-9;:]*m/g;
const DIM = /\x1b\[2m[\s\S]*?(?:\x1b\[(?:0|22)?m|$)/g; // how Claude Code draws a suggestion, which you did not type

export interface PromptBox {
  typed: string; // on one line, "" when it is empty; a command for the shell has its "!" in front
  stashed: boolean; // another message waits aside, which Ctrl+S brings back
}

/**
 * Pure: the prompt box on a session's screen, or null when none shows, as when a menu or a question is open. It is between
 * two lines drawn across the screen. The upper one also holds the session's name, and "↑ 3 more" while a long message is
 * scrolled.
 */
export function promptBox(screen: string): PromptBox | null {
  const lines = screen.split("\n");
  const plain = lines.map((l) => l.replace(CODES, "").trim());
  const bottom = plain.findLastIndex((l) => /^[─━]{20,}$/.test(l));
  const top = plain.findLastIndex((l, i) => i < bottom && /(?:^|\s)[─━]+$/.test(l));
  if (top < 0 || !(/^[❯!]/.test(plain[top + 1]) || /↑ \d+ more\b/.test(plain[top]))) return null;
  const typed = lines.slice(top + 1, bottom).join("\n").replace(DIM, "").replace(CODES, "").replace(/^\s*❯/, "");
  return { typed: typed.replace(/[\s\u00a0]+/g, " ").trim(), stashed: /\bdraft stashed\b/.test(plain[top - 1] ?? "") };
}

export async function boxOf(s: Session): Promise<PromptBox | null> {
  return promptBox((await screenOf(s, true)) ?? "");
}
