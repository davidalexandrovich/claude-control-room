// The projects you sort sessions into, such as "Code reviews" or "Troubleshoot". The app called them folders at first,
// and in the code, the API and the saved file they still are. Kept in ~/.claude-control-room/folders.json: the folders in
// the order you made them, and the folder of each session by its id, so a session stays in its folder after a restart.
// A folder can have a coordinator: a session that starts others in it and follows them (projects.ts).
import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { movedFolder } from "../shared/folders.ts";
import { cleanName } from "./names.ts";
import { APP_DIR } from "./paths.ts";

const FILE = join(APP_DIR, "folders.json");
const MAX_SESSIONS = 500; // sessions remembered, the ones put in a folder last kept
export const MAX_FOLDER = 40;

/** A project's coordinator: enough to find it, and to continue it with --resume once it has stopped. */
export interface Coordinator {
  sessionId: string;
  cwd: string;
  account: string | null; // the config folder of another account; null for the usual one
  promoted?: boolean; // it had work of its own before it got the role, and keeps that
  formerly?: string[]; // names its folder had before: it was told one of them, and still uses it to start threads
}

/** Who started a session in its folder: the folder's coordinator, or you. One you put there later has neither. */
export type Starter = "coordinator" | "you";

interface Stored {
  names: string[];
  of: Map<string, string>; // session id to folder name
  startedBy: Map<string, Starter>; // by session id
  coordinators: Map<string, Coordinator>; // folder name to its coordinator
}

let stored: Stored | null = null;
let writing: Promise<void> = Promise.resolve();

function load(): Stored {
  if (stored) return stored;
  stored = { names: [], of: new Map(), startedBy: new Map(), coordinators: new Map() };
  try {
    const raw = JSON.parse(readFileSync(FILE, "utf8")) as { folders?: unknown } & Partial<Record<"sessions" | "startedBy" | "coordinators", Record<string, unknown>>>;
    if (Array.isArray(raw.folders)) for (const n of raw.folders) addName(stored, cleanFolder(n));
    for (const [id, name] of Object.entries(raw.sessions ?? {})) if (typeof name === "string" && stored.names.includes(name)) stored.of.set(id, name);
    for (const [id, by] of Object.entries(raw.startedBy ?? {})) if (stored.of.has(id) && (by === "coordinator" || by === "you")) stored.startedBy.set(id, by);
    for (const [name, c] of Object.entries(raw.coordinators ?? {})) {
      const r = c as Partial<Coordinator> | null;
      if (stored.names.includes(name) && typeof r?.sessionId === "string" && typeof r.cwd === "string") {
        const account = typeof r.account === "string" ? r.account : null;
        const formerly = Array.isArray(r.formerly) ? r.formerly.filter((n) => typeof n === "string") : [];
        stored.coordinators.set(name, { sessionId: r.sessionId, cwd: r.cwd, account, ...(r.promoted === true && { promoted: true }), ...(formerly.length > 0 && { formerly }) });
      }
    }
  } catch {
    /* none yet */
  }
  return stored;
}

function addName(s: Stored, name: string | null): void {
  if (name && !s.names.includes(name)) s.names.push(name);
}

/** One line, at most MAX_FOLDER characters; null when nothing is left. */
export function cleanFolder(raw: unknown): string | null {
  const name = cleanName(raw);
  return name ? [...name].slice(0, MAX_FOLDER).join("").trim() : null;
}

export function folderNames(): string[] {
  return [...load().names];
}

export function folderOf(sessionId: string): string | null {
  return load().of.get(sessionId) ?? null;
}

/** Who started the session in the folder it is in, or null when you put it there later. */
export function startedBy(sessionId: string): Starter | null {
  return load().startedBy.get(sessionId) ?? null;
}

export function coordinatorOf(folder: string): Coordinator | null {
  return load().coordinators.get(folder) ?? null;
}

/** The folder a coordinator means by this name: the one called so, else the one that was when it was told the name. */
export function folderNamed(name: string): string | null {
  const s = load();
  if (s.names.includes(name)) return name;
  for (const [now, c] of s.coordinators) if (c.formerly?.includes(name)) return now;
  return null;
}

/** The folder the session coordinates, or null. */
export function coordinates(sessionId: string): string | null {
  for (const [name, c] of load().coordinators) if (c.sessionId === sessionId) return name;
  return null;
}

/** Makes the session the folder's coordinator, in place of the one before; null leaves the folder without one. */
export function setCoordinator(folder: string, c: Coordinator | null): Promise<void> {
  const s = load();
  if (c && s.names.includes(folder)) s.coordinators.set(folder, c);
  else s.coordinators.delete(folder);
  return save();
}

/** /clear gave the coordinator a new conversation in the same process: it stays the coordinator. */
export function moveCoordinator(from: string, to: string): Promise<void> {
  const name = coordinates(from);
  if (!name) return writing;
  load().coordinators.get(name)!.sessionId = to;
  return save();
}

/** Puts the session in the folder, made if it is new; null takes it out of its folder. `by` says who starts it there. */
export function setFolder(sessionId: string, folder: string | null, by: Starter | null = null): Promise<void> {
  const s = load();
  const drop = (id: string) => (s.of.delete(id), s.startedBy.delete(id));
  drop(sessionId);
  if (folder) {
    addName(s, folder);
    s.of.set(sessionId, folder);
    if (by) s.startedBy.set(sessionId, by);
    for (const old of s.of.keys()) {
      if (s.of.size <= MAX_SESSIONS) break;
      drop(old);
    }
  }
  return save();
}

/** A session goes on under a new id: it stays in its folder, unless the new id is in one already. */
export function carryFolder(was: string, now: string): Promise<void> {
  const folder = folderOf(was);
  return folder && !folderOf(now) ? setFolder(now, folder, startedBy(was)) : Promise.resolve();
}

/** Makes a folder with no sessions yet, last in the list. */
export function addFolder(name: string): Promise<void> {
  addName(load(), name);
  return save();
}

/** Renames a folder, with its sessions. Into a folder that already exists, the two become one. */
export function renameFolder(from: string, to: string): Promise<void> {
  const s = load();
  const at = s.names.indexOf(from);
  if (at < 0 || from === to) return writing;
  if (s.names.includes(to)) s.names.splice(at, 1);
  else s.names[at] = to;
  for (const [id, name] of s.of) if (name === from) s.of.set(id, to);
  // Joined to a folder with a coordinator of its own, that one stays the coordinator.
  const c = s.coordinators.get(from);
  s.coordinators.delete(from);
  if (c && !s.coordinators.has(to)) s.coordinators.set(to, { ...c, formerly: [...new Set([...(c.formerly ?? []), from])].filter((n) => n !== to) });
  return save();
}

/** Removes a folder. Its sessions stay, out of any folder. */
export function removeFolder(name: string): Promise<void> {
  const s = load();
  s.names = s.names.filter((n) => n !== name);
  for (const [id, n] of [...s.of]) if (n === name) (s.of.delete(id), s.startedBy.delete(id));
  s.coordinators.delete(name);
  return save();
}

/** Moves a folder one place up or down the list. */
export function shiftFolder(name: string, by: -1 | 1): Promise<void> {
  const s = load();
  const at = s.names.indexOf(name);
  const to = at + by;
  if (at < 0 || to < 0 || to >= s.names.length) return writing;
  [s.names[at], s.names[to]] = [s.names[to], s.names[at]];
  return save();
}

/** Moves a folder to just before another one, or to the end when `before` is null. */
export function placeFolder(name: string, before: string | null): Promise<void> {
  const s = load();
  s.names = movedFolder(s.names, name, before);
  return save();
}

/** Writes run one at a time, each with the state as it is when its turn comes. */
function save(): Promise<void> {
  const write = async () => {
    const s = load();
    const maps = { sessions: Object.fromEntries(s.of), startedBy: Object.fromEntries(s.startedBy), coordinators: Object.fromEntries(s.coordinators) };
    const text = JSON.stringify({ folders: s.names, ...maps }, null, 2) + "\n";
    await mkdir(dirname(FILE), { recursive: true });
    await writeFile(`${FILE}.tmp`, text);
    await rename(`${FILE}.tmp`, FILE);
  };
  writing = writing.then(write, write);
  return writing;
}
