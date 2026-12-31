// The name your phone shows for a session, where Claude Code keeps the session's own name back (PhoneNote in
// transcript.ts). Kept by the session's id on claude.ai, in ~/.claude-control-room/phone-names.json.
import { join } from "node:path";
import { APP_DIR } from "./paths.ts";
import { MapFile } from "./store-file.ts";
import type { PhoneNote } from "./transcript.ts";

/** How Claude Code names such a session: "Chat on", and the Mac's network name or the folder. */
export const MADE_UP = "Chat on …";

const file = new MapFile<string>(join(APP_DIR, "phone-names.json"), (v): v is string => typeof v === "string", 200);

export function notePhoneName(bridgeId: string, name: string): Promise<void> {
  return file.get(bridgeId) === name ? Promise.resolve() : file.set(bridgeId, name);
}

const START_MS = 30_000; // Claude Code starts and connects within this time

/**
 * The name your phone shows for a session that is on it, as far as this Mac can tell. `name` is Claude Code's own for it,
 * and `runsMs` is how long its process has run: right after a start, a new title is the name it was started with.
 */
export function nameOnPhone(bridgeId: string, name: string | null, note: PhoneNote | null, runsMs: number): string | null {
  if (!note?.held) return name; // a new name here goes there too
  const given = note.id === bridgeId ? note.name : null;
  if (given) void notePhoneName(bridgeId, given).catch(() => {});
  const newest = note.id === bridgeId && runsMs > START_MS ? note.next : null;
  return newest ?? given ?? file.get(bridgeId) ?? MADE_UP;
}
