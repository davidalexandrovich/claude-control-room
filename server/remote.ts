// Remote Control: Claude Code's /remote-control puts a running session in the Claude app and at claude.ai/code.

// The space closes the command menu, so Enter runs this command and never a suggestion still on screen. What follows
// the command would go to Claude as a message (since Claude Code 2.1.347), so the name goes in first, with /rename.
export const REMOTE_COMMAND = "/remote-control ";
export const REMOTE_OFF = "/remote-control off ";

/** The name your phone gets for the session: its name here on one line, or "" while it is only "New session". */
export function remoteTitle(name: string, nameSource: string): string {
  if (nameSource === "new") return "";
  return name.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 100).trim();
}

/** Pure: whether Claude Code has this name for the session. It leaves out some characters by its own rules. */
export function isNamed(name: string | null, title: string): boolean {
  const letters = (s: string) => s.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "").toLowerCase();
  return name === title || (name !== null && letters(name) !== "" && letters(name) === letters(title));
}

/** Pure: whether Claude Code made the name up, from the folder and two digits, as "storefront-9a". */
export function madeUpName(name: string | null): boolean {
  return !name || /^\S+-[0-9a-f]{2}$/.test(name);
}

/** Pure: the name your phone shows the session under, when that is another one than here; null when they agree. */
export function phoneName(claudeName: string | null, name: string, nameSource: string): string | null {
  const title = remoteTitle(name, nameSource);
  return claudeName && title && !isNamed(claudeName, title) ? claudeName : null;
}

/** Gives the session this name in Claude Code itself, which your phone and claude.ai show too. */
export function renameCommand(title: string): string {
  // The trailing space also closes a suggestion menu that a "#" or "@" in the name opened.
  return `/rename ${title} `;
}

/** Ctrl+E, then Ctrl+U six times: clears an unsent message of up to three lines. Ctrl+Y in the session brings it back. */
export const CLEAR_DRAFT: [text: string, tmuxKey: string][] = [["\u0005", "C-e"], ...Array.from({ length: 6 }, (): [string, string] => ["\u0015", "C-u"])];

/** The id Claude Code keeps in the session file while Remote Control is on, or null. */
export function bridgeIdOf(raw: unknown): string | null {
  return typeof raw === "string" && /^session_[A-Za-z0-9]+$/.test(raw) ? raw : null;
}

/** The same id in the command line of a session that `claude remote-control` started. There it can start with cse_. */
export function bridgeIdIn(args: string): string | null {
  const id = /\b(?:session|cse)_([A-Za-z0-9]+)/.exec(args)?.[1];
  return id ? `session_${id}` : null;
}

export function remoteUrl(bridgeId: string | null): string | null {
  return bridgeId ? `https://claude.ai/code/${bridgeId}` : null;
}

/** Why /remote-control must not be typed into the session right now, or null when it is safe. */
export function remoteRefusal(file: { status: string | null } | null): string | null {
  if (!file) return "That session is gone.";
  // An open prompt takes every key, and Enter there would approve or answer it.
  if (file.status === "waiting") return "Answer the session first, then try again.";
  return null;
}
