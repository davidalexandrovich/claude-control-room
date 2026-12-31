import { type MouseEvent, useSyncExternalStore } from "react";
import { hostedName } from "../../shared/hosted.ts";
import { ideName, openTarget, targetPlace } from "../../shared/ides.ts";
import { groupOf } from "../../shared/state.ts";
import type { ActionResult, Group, SavedPrompt, Session, Snapshot } from "../../shared/types.ts";
import { CARDS } from "./lib/cards.ts";

export type Filter = "all" | Group;
export type Panel = "settings" | "worktrees" | "new" | "keys" | "jump" | "news" | "projects" | null;

export interface Toast {
  id: number;
  tone: "ok" | "error" | "info";
  text: string;
}

export interface State {
  snapshot: Snapshot | null;
  connected: boolean;
  popout: number | null; // pid of the one session this window shows
  selected: number | null; // pid with keyboard focus
  drawer: number | null; // pid shown in the detail drawer
  closing: number | null; // pid in the close dialog
  marked: number[]; // pids ticked in their number box, to close together or put in a project
  closingMarked: boolean; // the dialog that closes the marked sessions
  panel: Panel;
  filter: Filter;
  accountFilter: string; // whose sessions show: "" every account's, "default" the usual one's, else another's folder
  ovHidden: string[]; // the cards at the top folded to chips (lib/overview.ts)
  ovBefore: string[] | null; // the ones folded before ^ folded them all, to bring back
  ovWidths: Record<string, number>; // dragged widths of the cards, by card
  toasts: Toast[];
  busy: Record<string, boolean>; // "pid:action" while a request runs
  typeInto: number | null; // pid whose console takes the keyboard when it shows
  consoleView: ConsoleView;
  drawerWidths: Record<string, number>; // dragged widths of the details panel, with a console and without one
  consoleHeight: number | null; // dragged height of a console in its details; null fills the room
  focusListWidth: number | null; // dragged width of the session list in Focus; null is the usual 300px
  menu: { pid: number; x: number; y: number } | null; // a session's right-click menu, where it opened
  renaming: number | null; // pid whose name is being edited, in its details when they show, else on its tile
  draft: SavedPrompt | null; // the saved prompt New session opens with, as ▶ in the top bar's Prompts leaves it
  // Your projects, which the code calls folders.
  folded: string[]; // the ones shut in the side list
  folderMenu: { name: string; x: number; y: number } | null; // a project's right-click menu, where it opened
  folderPick: { pids: number[]; from: Element; x: number; y: number } | null; // the menu that picks a project for these sessions, where it opened, and what you clicked for it
  newFolderAt: { x: number; y: number } | null; // the side list's right-click menu, which makes a project, where it opened
  newIn: string | null; // the project New session starts in, as that project's menu leaves it
  coordinatorFor: string | null; // the project New session starts a coordinator for, while it does
  projectsFor: string | null; // the project whose menu opened the panel for claude.ai projects, while it shows
  newsSeen: string; // the date of the AI news last opened, so the button shows a dot for a newer day's
}

/** How a session's console shows: in its details, folded to its bar, or filling the window. */
export type ConsoleView = "normal" | "min" | "max";

const params = new URLSearchParams(location.search);
export const VIEW = {
  wallOnly: params.get("view") === "wall",
  menubar: params.get("view") === "menubar",
  sessionPid: params.get("session") ? Number(params.get("session")) : null,
};

export function stored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function remember(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private window or blocked storage */
  }
}

/** The tab you were on last time. "Needs you" was kept as "attention" before. */
function storedFilter(): Filter {
  const was = stored<string>("cr.filter", "all");
  const tabs: Filter[] = ["all", "needs", "working", "idle", "inactive"];
  return was === "attention" ? "needs" : (tabs.find((f) => f === was) ?? "all");
}

let state: State = {
  snapshot: null,
  connected: false,
  popout: VIEW.sessionPid,
  selected: null,
  drawer: null,
  closing: null,
  marked: [],
  closingMarked: false,
  panel: null,
  filter: storedFilter(),
  accountFilter: stored("cr.accountFilter", ""),
  folded: stored<string[]>("cr.folded", []),
  folderMenu: null,
  folderPick: null,
  newFolderAt: null,
  newIn: null,
  coordinatorFor: null,
  projectsFor: null,
  newsSeen: stored("cr.newsSeen", ""),
  // The wall shows the cards as chips only. The old one-switch fold carries over as every card folded.
  ovHidden: VIEW.wallOnly ? [...CARDS] : stored<string[]>("cr.ovHidden", stored("cr.overviewCollapsed", false) ? [...CARDS] : []),
  ovBefore: VIEW.wallOnly ? null : stored<string[] | null>("cr.ovBefore", null),
  ovWidths: VIEW.wallOnly ? {} : stored<Record<string, number>>("cr.ovWidths", {}),
  toasts: [],
  busy: {},
  typeInto: null,
  consoleView: "normal",
  drawerWidths: stored<Record<string, number>>("cr.drawerWidths", {}),
  consoleHeight: stored<number | null>("cr.consoleHeight", null),
  focusListWidth: stored<number | null>("cr.focusListWidth", null),
  menu: null,
  renaming: null,
  draft: null,
};
const listeners = new Set<() => void>();

export function getState(): State {
  return state;
}

export function setState(patch: Partial<State> | ((s: State) => Partial<State>)): void {
  const next = typeof patch === "function" ? patch(state) : patch;
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
  );
}

/** Ticks or unticks a session, to do something to all the ticked ones at once. */
export function toggleMark(pid: number): void {
  setState((st) => ({ marked: st.marked.includes(pid) ? st.marked.filter((p) => p !== pid) : [...st.marked, pid] }));
}

/** Where "Open …" takes this session, in words: "in PyCharm", "in Terminal", "on claude.ai". The server decides the same way. */
export function useOpenPlace(s: Session): string {
  return useStore((st) => targetPlace(openTarget(s, st.snapshot?.settings.ide ?? "vscode")));
}

/** The IDE from Settings, where a session's folder opens. */
export function useIdeName(): string {
  return useStore((st) => ideName(st.snapshot?.settings.ide ?? "vscode"));
}

/** Shows a session with its console, ready to type in. */
export function showConsole(pid: number): void {
  setState({ drawer: pid, selected: pid, typeInto: pid });
}

/** Opens a terminal in the folder of the account you are on, else in the one Settings has for terminals. */
export async function openTerminal(): Promise<void> {
  const r = (await act("terminal", "/api/terminal", { account: startAccount(getState()) }, true)) as ActionResult & { pid?: number };
  if (r.ok && r.pid) showConsole(r.pid);
}

/** Opens the session's folder in the IDE from Settings, to see its changes. */
export function openInIde(s: Session): Promise<ActionResult> {
  return act(`${s.pid}:ide`, `/api/sessions/${s.pid}/ide`, {}, true);
}

/** Whether its console opens here: it runs here, or it has no terminal at all and gets one, as one that sleeps. */
export function opensHere(s: Session): boolean {
  return openTarget(s, "vscode").kind === "console";
}

/** Opens the session where you can type into it: in its console here, in its own terminal, or on claude.ai. */
export function openSession(s: Session): void {
  if (!opensHere(s)) return void act(`${s.pid}:focus`, `/api/sessions/${s.pid}/focus`, {}, true);
  showConsole(s.pid);
  if (!s.hosted) void openConsole(s);
}

/**
 * Gives a session a console here: one that sleeps wakes up, one in the background shows in it. Answers with its pid, a
 * new one when it woke up, or null when it did not work.
 */
export async function openConsole(s: Session): Promise<number | null> {
  if (s.hosted) return s.pid;
  const r = (await act(`${s.pid}:wake`, `/api/sessions/${s.pid}/wake`, {}, true)) as ActionResult & { pid?: number; note?: string };
  if (r.note) toast(r.note, "error");
  return r.ok ? (r.pid ?? null) : null;
}

/** Opens a session's menu where you right-clicked; a name being typed keeps the usual text menu. */
export function openMenu(e: MouseEvent, pid: number): void {
  if ((e.target as HTMLElement).closest("input, textarea")) return;
  e.preventDefault();
  e.stopPropagation();
  setState({ menu: { pid, x: e.clientX, y: e.clientY } });
}

export function toggleFolded(name: string): void {
  const folded = state.folded.includes(name) ? state.folded.filter((n) => n !== name) : [...state.folded, name];
  setState({ folded });
  remember("cr.folded", folded);
}

/** Renames, removes or moves a folder. A folder shut in the list stays shut under its new name. */
export async function editFolder(
  name: string,
  change: { rename: string } | { remove: true } | { shift: -1 | 1 } | { before: string | null },
): Promise<ActionResult> {
  const moving = "shift" in change || "before" in change;
  const r = await act(`folder:${name}`, "/api/folders", { name, ...change }, moving);
  if (r.ok && state.folded.includes(name) && !moving) {
    const folded = state.folded.filter((n) => n !== name);
    if ("rename" in change && !folded.includes(change.rename.trim())) folded.push(change.rename.trim());
    setState({ folded });
    remember("cr.folded", folded);
  }
  return r;
}

/** Makes a folder with no sessions yet. Its header shows at once, so no toast unless it failed. */
export function newFolder(name: string): Promise<ActionResult> {
  return act("folder:new", "/api/folders/new", { name }, true);
}

/** Continues a folder's stopped coordinator, in its folder and on its account, and opens it. */
export async function restartCoordinator(folder: string): Promise<void> {
  const r = (await act(`folder:${folder}`, "/api/sessions/new", { coordinatorFor: folder, restart: true }, true)) as ActionResult & { pid?: number };
  if (r.ok && r.pid) showConsole(r.pid);
  else if (r.ok) toast(r.message, "ok");
}

/** Puts sessions in a folder, made if it is new; null takes them out. Several go one after another, with one toast. */
export async function setFolder(list: Session[], folder: string | null): Promise<ActionResult> {
  const moving = list.filter((s) => s.folder !== folder);
  const put = (s: Session, quiet: boolean) => act(`${s.pid}:folder`, `/api/sessions/${s.pid}/folder`, { folder }, quiet);
  if (moving.length === 1) return put(moving[0], false);
  let done = 0;
  for (const s of moving) if ((await put(s, true)).ok) done++;
  const message = folder ? `Moved ${done} sessions to “${folder}”` : `Took ${done} sessions out of their project`;
  if (done) toast(message, "ok");
  return { ok: done === moving.length, message };
}

/** Makes the session the coordinator of its folder, or takes that role away. */
export function setCoordinator(s: Session, on: boolean): Promise<ActionResult> {
  return act(`${s.pid}:coordinate`, `/api/sessions/${s.pid}/coordinate`, { on });
}

/** The tmux session behind a session that runs here, from Claude Code's "name:@window.%pane". */
export function consoleName(s: Session): string | null {
  return s.hosted ? hostedName(s.tmux) : null;
}

let toastId = 0;
export function toast(text: string, tone: Toast["tone"] = "info"): void {
  const id = ++toastId;
  setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, tone, text }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), tone === "error" ? 7000 : 4200);
}

export async function api<T = ActionResult>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", "X-Control-Room": "1" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (await res.json()) as T;
}

/** Runs an action, marks it busy meanwhile, and reports the result as a toast. */
export async function act(key: string, path: string, body: unknown = {}, quiet = false): Promise<ActionResult> {
  setState((s) => ({ busy: { ...s.busy, [key]: true } }));
  try {
    const out = await api<ActionResult>(path, body);
    if (!quiet || !out.ok) toast(out.message, out.ok ? "ok" : "error");
    return out;
  } catch (err) {
    const out = { ok: false, message: `Request failed: ${(err as Error).message}` };
    toast(out.message, "error");
    return out;
  } finally {
    setState((s) => {
      const busy = { ...s.busy };
      delete busy[key];
      return { busy };
    });
  }
}

const WINDOW = crypto.randomUUID(); // this window, to the server
const texts = new WeakMap<Session, string>();

/** Keeps the object of every session that did not change, so its tile is not drawn again. */
function keepSame(prev: Snapshot | null, next: Snapshot): Snapshot {
  const old = new Map(prev?.sessions.map((s) => [s.sessionId, s]));
  const sessions = next.sessions.map((s) => {
    const text = JSON.stringify(s);
    const was = old.get(s.sessionId);
    if (was && texts.get(was) === text) return was;
    texts.set(s, text);
    return s;
  });
  return { ...next, sessions };
}

/**
 * A session gets a new pid when it falls asleep, wakes up or moves here. What shows it, or has it picked, follows it
 * there; what belongs to a session that is gone lets go.
 */
function follow(st: State, next: Snapshot): Partial<State> {
  const now = new Map(next.sessions.map((s) => [s.sessionId, s.pid]));
  const idOf = new Map(st.snapshot?.sessions.map((s) => [s.pid, s.sessionId]));
  const moved = (pid: number) => {
    const id = idOf.get(pid);
    // Not in the list before: a session that just started, or one whose window opened before the list came.
    return id === undefined ? pid : (now.get(id) ?? null);
  };
  const of = (pid: number | null) => (pid === null ? null : moved(pid));
  return {
    // A window of one session goes on telling that it ended.
    popout: st.popout === null ? null : (moved(st.popout) ?? st.popout),
    selected: of(st.selected),
    drawer: of(st.drawer),
    typeInto: of(st.typeInto),
    renaming: of(st.renaming),
    closing: st.closing === null ? null : (moved(st.closing) ?? st.closing),
    marked: st.marked.map(moved).filter((p) => p !== null),
    folderPick: st.folderPick && { ...st.folderPick, pids: st.folderPick.pids.map(moved).filter((p) => p !== null) },
  };
}

/** The state of the sessions, live. A window nobody sees draws nothing: it catches up when it shows again. */
export function connect(onSnapshot: (prev: Snapshot | null, next: Snapshot) => void): () => void {
  let latest: Snapshot | null = null;
  const draw = () => {
    if (latest && latest !== state.snapshot) setState((st) => ({ snapshot: latest, ...follow(st, latest!) }));
  };
  // The server looks at some things less often while no window shows them.
  const tell = () => void api("/api/visible", { window: WINDOW, on: !document.hidden }).catch(() => null);
  const es = new EventSource(`/api/stream?window=${WINDOW}&visible=${document.hidden ? 0 : 1}`);
  es.addEventListener("snapshot", (ev) => {
    const next = keepSame(latest, JSON.parse((ev as MessageEvent).data) as Snapshot);
    onSnapshot(latest, next);
    latest = next;
    if (!document.hidden || !state.snapshot) draw();
  });
  es.onopen = () => {
    setState({ connected: true });
    tell();
  };
  es.onerror = () => setState({ connected: false });
  const onVisibility = () => {
    tell();
    if (!document.hidden) draw();
  };
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    es.close();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

/** The accounts to filter by, once there is more than one: the usual one first. */
export function accountChoices(snap: Snapshot | null): { id: string; label: string }[] {
  const others = snap?.otherAccounts ?? [];
  const usual = snap?.settings.defaultAccountLabel ?? "Default";
  return others.length ? [{ id: "default", label: usual }, ...others.map((a) => ({ id: a.dir, label: a.label }))] : [];
}

/** The account filter in force: none once that account, or every other one, is gone from Settings. */
export function accountFilterOf(st: State): string {
  return accountChoices(st.snapshot).some((c) => c.id === st.accountFilter) ? st.accountFilter : "";
}

/**
 * The account New session and a terminal start on: the one whose tab you are on, so New session from Personal starts on
 * Personal; on All accounts, the one from Settings. "" is the usual account, else another one's config folder.
 */
export function startAccount(st: State): string {
  const tab = accountFilterOf(st);
  const id = tab === "default" ? "" : tab || (st.snapshot?.settings.newSessionAccount ?? "");
  return st.snapshot?.otherAccounts.some((a) => a.dir === id) ? id : "";
}

/** Where New session and a terminal start for the account, if it has a folder of its own. */
export function startFolder(st: State, account = startAccount(st)): string | null {
  return st.snapshot?.settings.accountFolders?.[account] ?? null;
}

export function setAccountFilter(id: string): void {
  setState({ accountFilter: id });
  remember("cr.accountFilter", id);
}

/** A terminal with your shell in it, not a coding agent such as Codex, which counts and alerts like a session. */
export function isShell(s: Session): boolean {
  return !!s.terminal && !s.agent;
}

/** What closing it is called: a terminal, or the agent it runs. */
export function closeName(s: Session): string {
  return s.agent ? s.agent.label : s.terminal ? "terminal" : "session";
}

/** "default" is every session not on another account: a terminal too. */
export function matchesAccount(s: Session, account: string): boolean {
  return !account || (account === "default" ? !s.account : s.account?.dir === account);
}

export function matchesFilter(s: Session, f: Filter): boolean {
  // The filters sort Claude Code and the other agents by what they do; a terminal shows under All.
  return f === "all" || (!isShell(s) && groupOf(s) === f);
}
