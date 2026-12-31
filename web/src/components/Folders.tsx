// Your projects, which the code calls folders (server/folders.ts): the label that says which one a session is in, the
// menu that picks another, a header over each project's rows in the side list, a project's right-click menu, the side
// list's menu that makes one, and the Project row of a session's menu.
import { ArrowDown, ArrowUp, Check, ChevronRight, Globe, Layers, Network, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { needsYou } from "../../../shared/state.ts";
import type { Session } from "../../../shared/types.ts";
import { plural } from "../lib/format.ts";
import { editFolder, newFolder, restartCoordinator, setFolder, setState, toggleFolded, useStore, VIEW } from "../store.ts";
import { StatusOrb } from "./Primitives.tsx";

export const MAX_FOLDER = 40;

/** A one-line box for a project's name: Enter or leaving it saves, Esc cancels. `save` says whether it took. */
function FolderInput(props: { initial: string; className: string; placeholder?: string; save: (name: string) => Promise<boolean>; done: () => void }) {
  const [value, setValue] = useState(props.initial);
  const box = useRef<HTMLInputElement>(null);
  // Enter, Esc and the blur that follows them all end the edit; only the first one counts.
  const ended = useRef(false);
  const finish = async (keep: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const name = value.trim();
    if (!keep || !name || name === props.initial) return props.done();
    if (await props.save(name)) return props.done();
    ended.current = false;
    box.current?.focus();
  };
  return (
    <input
      ref={box}
      className={`name-input ${props.className}`}
      value={value}
      maxLength={MAX_FOLDER}
      autoFocus
      aria-label="Project name"
      placeholder={props.placeholder}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") void finish(true);
        else if (e.key === "Escape") void finish(false);
      }}
      onBlur={(e) => {
        // You clicked another item of its menu instead: that one counts.
        if (!e.relatedTarget?.closest('[role^="menuitem"], [role="radio"]')) void finish(true);
      }}
    />
  );
}

/** Opens a project's right-click menu. */
function openFolderMenu(e: MouseEvent, name: string): void {
  e.preventDefault();
  e.stopPropagation();
  setState({ folderMenu: { name, x: e.clientX, y: e.clientY } });
}

/** Opens the menu that picks a project for these sessions, under what you clicked. A second click there closes it. */
export function pickFolder(e: MouseEvent, pids: number[]): void {
  e.stopPropagation();
  const from = e.currentTarget;
  const r = from.getBoundingClientRect();
  setState((st) => ({ folderPick: st.folderPick?.from === from ? null : { pids, from, x: r.left, y: r.bottom + 6 } }));
}

/**
 * The project a session is in: on the top edge of its card, where a card of any size has room for it, or as a chip in
 * its details. A click picks another one. On a card, a drag moves the whole project left or right (folderDrag.ts).
 */
export function ProjectLabel({ s, look }: { s: Session; look: "card" | "chip" }) {
  const name = s.folder;
  const any = useStore((st) => !!st.snapshot?.folders.length);
  const menuOn = useStore((st) => (name !== null && st.folderMenu?.name === name) || !!st.folderPick?.pids.includes(s.pid));
  // The cards say nothing of projects until you have one. The details offer one all the same.
  if (name === null && !any && look === "card") return null;
  // The project it is the coordinator of: its own, unless you moved it since.
  const leads = s.coordinates;
  const role = leads && (leads === name ? "Coordinator" : `Coordinator of ${leads}`);
  // A window of one session has no menu for the whole project.
  const menu = name !== null && VIEW.sessionPid === null;
  const drags = name !== null && look === "card";
  const tip = [
    leads ? `Coordinates “${leads}”: it starts sessions for its tasks, and follows them.` : name === null ? "In no project." : `In the project “${name}”.`,
    name === null ? "Click to pick one." : "Click to pick another.",
    menu && "Right-click for its menu.",
    drags && "Drag to move the whole project.",
  ]
    .filter(Boolean)
    .join(" ");
  const Mark = leads ? Network : Layers;
  return (
    <button
      type="button"
      className={`${look === "card" ? "mon-project" : "chip chip-project"} ${name === null ? "is-none" : ""} ${menuOn ? "has-menu" : ""}`}
      draggable={drags}
      data-folder-drag={drags ? name : undefined}
      data-tip={tip}
      data-tip-side="bottom"
      onClick={(e) => pickFolder(e, [s.pid])}
      onContextMenu={menu ? (e) => openFolderMenu(e, name) : undefined}
    >
      <Mark size={look === "card" ? 11 : 12} />
      <span className="project-name">{name ?? "No project"}</span>
      {role && <span className={`project-role ${leads === name ? "" : "is-other"}`}>· {role}</span>}
    </button>
  );
}

/** A project's header in the side list: a click shuts or opens it, a drag moves the project up or down (folderDrag.ts). Shut, it still shows when one of its sessions needs you. */
export function FolderHead({ name, sessions }: { name: string; sessions: Session[] }) {
  const folded = useStore((st) => st.folded.includes(name));
  const menuOn = useStore((st) => st.folderMenu?.name === name);
  const asking = sessions.filter(needsYou).length;
  return (
    <button
      type="button"
      className={`focus-folder ${menuOn ? "has-menu" : ""}`}
      aria-expanded={!folded}
      onClick={() => toggleFolded(name)}
      onContextMenu={(e) => openFolderMenu(e, name)}
      draggable
      data-folder-drag={name}
    >
      <ChevronRight size={13} className={`focus-folder-chev ${folded ? "" : "is-open"}`} />
      <span className="focus-folder-name">{name}</span>
      {folded && asking > 0 && (
        <span className="focus-folder-ask" title={`${asking} ${asking === 1 ? "needs" : "need"} you`}>
          <StatusOrb kind="approval" size={7} />
          {asking}
        </span>
      )}
      <span className="focus-folder-count">{sessions.length}</span>
    </button>
  );
}

/** Closes a menu for good once its session or project is gone: it would keep the keys, and come back with a new one of that name. */
export function useGone(gone: boolean, close: () => void): void {
  useEffect(() => {
    if (gone) close();
  }, [gone]);
}

/** Up and down walk a menu's items, as in any menu; Enter or Space picks. */
export function walkMenu(e: KeyboardEvent<HTMLElement>): void {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const items = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
  const i = items.indexOf(document.activeElement as HTMLButtonElement);
  const next = e.key === "ArrowDown" ? (i + 1) % items.length : i <= 0 ? items.length - 1 : i - 1;
  items[next]?.focus();
}

/** Closes the menu that opened at this place. By the time a name is saved, another one may be open: that one stays. */
function shut(menu: "folderPick" | "folderMenu" | "newFolderAt", x: number, y: number): void {
  setState((st) => (st[menu]?.x === x && st[menu].y === y ? { [menu]: null } : {}));
}

/**
 * A menu at the pointer, kept on screen. Esc, a click away, leaving the window or resizing it closes it. A click on
 * `from`, what opened it, is left to that.
 */
function usePopup(x: number, y: number, close: () => void, from?: Element) {
  const box = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ left: x, top: y, visibility: "hidden" });
  useLayoutEffect(() => {
    const el = box.current!;
    const low = innerHeight - el.offsetHeight - 8;
    // With no room under what you clicked it goes above that, never over it: a double click would pick something.
    const top = from && y > low ? from.getBoundingClientRect().top - el.offsetHeight - 6 : y;
    const at = { left: Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8)), top: Math.max(8, Math.min(top, low)) };
    // Shown before the keyboard moves in: a hidden menu can't take it. Its name box takes it, if it has one.
    Object.assign(el.style, { left: `${at.left}px`, top: `${at.top}px`, visibility: "visible" });
    setStyle(at);
    (el.querySelector("input") ?? el).focus();
  }, [x, y]);
  useEffect(() => {
    const away = (e: globalThis.MouseEvent) => {
      const at = e.target as Node;
      if (box.current?.contains(at) || (from?.contains(at) && e.button === 0 && !e.ctrlKey)) return;
      // A name being typed is saved when its box loses the keyboard. Closing first would drop it.
      box.current?.querySelector("input")?.blur();
      close();
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close();
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key, true);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, []);
  return { box, style };
}

function Item(props: { icon?: ReactNode; label: string; meta?: ReactNode; danger?: boolean; disabled?: boolean; checked?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role={props.checked === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={props.checked}
      className={`ctx-item ${props.danger ? "is-danger" : ""}`}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <span className="ctx-icon">{props.icon}</span>
      <span className="ctx-label">{props.label}</span>
      {props.meta !== undefined && <span className="ctx-meta">{props.meta}</span>}
    </button>
  );
}

/** The menu that picks a project: for one session, or for all the marked ones. */
export function FolderPick() {
  const at = useStore((st) => st.folderPick);
  const sessions = useStore((st) => st.snapshot?.sessions) ?? [];
  const list = sessions.filter((s) => at?.pids.includes(s.pid));
  useGone(!!at && !list.length, () => setState({ folderPick: null }));
  if (!at || !list.length) return null;
  return <Pick key={`${at.x}:${at.y}`} list={list} all={sessions} from={at.from} x={at.x} y={at.y} />;
}

function Pick({ list, all, from, x, y }: { list: Session[]; all: Session[]; from: Element; x: number; y: number }) {
  const folders = useStore((st) => st.snapshot?.folders) ?? [];
  const [adding, setAdding] = useState(folders.length === 0);
  const close = () => shut("folderPick", x, y);
  const { box, style } = usePopup(x, y, close, from);
  const isIn = (folder: string | null) => list.every((s) => s.folder === folder);
  const put = async (folder: string | null) => {
    const r = await setFolder(list, folder);
    if (!r.ok) return false;
    close();
    setState((st) => ({ marked: st.marked.filter((pid) => !list.some((s) => s.pid === pid)) }));
    return true;
  };
  const choice = (label: string, folder: string | null, meta?: ReactNode) => (
    <Item
      key={folder ?? ""}
      icon={isIn(folder) ? <Check size={14} /> : folder === null && <X size={14} />}
      label={label}
      meta={meta}
      checked={isIn(folder)}
      onClick={() => {
        close();
        if (!isIn(folder)) void put(folder);
      }}
    />
  );
  return createPortal(
    <div ref={box} className="menu ctx-menu folder-menu" role="menu" aria-label="Project" tabIndex={-1} style={style} onKeyDown={walkMenu} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-head">
        <div className="ctx-name">{list.length === 1 ? list[0].name : plural(list.length, "session")}</div>
        <div className="ctx-sub">Which project?</div>
      </div>
      {folders.length > 0 && <div className="ctx-group folder-picks">{folders.map((f) => choice(f, f, all.filter((s) => s.folder === f).length))}</div>}
      <div className="ctx-group">
        {adding ? (
          <FolderInput initial="" className="new-folder-input" placeholder="Name of the new project" save={put} done={() => setAdding(false)} />
        ) : (
          <Item icon={<Plus size={14} />} label="New project…" onClick={() => setAdding(true)} />
        )}
        {folders.length > 0 && choice("No project", null)}
        <div className="ctx-note folder-menu-note">{list.length === 1 ? "This only sorts it. Its work goes on." : "This only sorts them. Their work goes on."}</div>
      </div>
    </div>,
    document.body,
  );
}

/** A project's right-click menu. */
export function FolderMenu() {
  const at = useStore((st) => st.folderMenu);
  const folders = useStore((st) => st.snapshot?.folders);
  useGone(!!at && !folders?.includes(at.name), () => setState({ folderMenu: null }));
  if (!at || !folders?.includes(at.name)) return null;
  return <Menu key={`${at.name}:${at.x}:${at.y}`} name={at.name} x={at.x} y={at.y} folders={folders} />;
}

function Menu({ name, x, y, folders }: { name: string; x: number; y: number; folders: string[] }) {
  const close = () => shut("folderMenu", x, y);
  const { box, style } = usePopup(x, y, close);
  const [renaming, setRenaming] = useState(false);
  const run = (fn: () => unknown) => () => {
    close();
    void fn();
  };
  const rename = async (to: string) => {
    const r = await editFolder(name, { rename: to });
    if (r.ok) close();
    return r.ok;
  };
  const at = folders.indexOf(name);
  // A project has one coordinator at most; one that stopped can go on where it left off.
  const lead = useStore((st) => st.snapshot?.sessions.find((s) => s.coordinates === name) ?? null);
  const stopped = useStore((st) => !lead && !!st.snapshot?.coordinated.includes(name));
  const startNew = () => setState({ panel: "new", coordinatorFor: name });
  return createPortal(
    <div ref={box} className="menu ctx-menu folder-menu" role="menu" aria-label={`${name}: actions`} tabIndex={-1} style={style} onKeyDown={walkMenu} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-head">
        {renaming ? (
          <FolderInput initial={name} className="ctx-name" save={rename} done={() => setRenaming(false)} />
        ) : (
          <div className="ctx-name">{name}</div>
        )}
      </div>
      <div className="ctx-group">
        <Item icon={<Plus size={14} />} label="New session in this project…" onClick={run(() => setState({ panel: "new", newIn: name }))} />
        <Item icon={<Pencil size={14} />} label="Rename" disabled={renaming} onClick={() => setRenaming(true)} />
        <Item icon={<ArrowUp size={14} />} label="Move up" disabled={at <= 0} onClick={run(() => editFolder(name, { shift: -1 }))} />
        <Item icon={<ArrowDown size={14} />} label="Move down" disabled={at >= folders.length - 1} onClick={run(() => editFolder(name, { shift: 1 }))} />
      </div>
      <div className="ctx-group">
        {lead ? (
          <Item icon={<Network size={14} />} label="Open coordinator" onClick={run(() => setState({ drawer: lead.pid, selected: lead.pid }))} />
        ) : stopped ? (
          <Item icon={<RotateCcw size={14} />} label="Restart coordinator" onClick={run(() => restartCoordinator(name))} />
        ) : (
          <Item icon={<Network size={14} />} label="Start coordinator…" onClick={run(startNew)} />
        )}
        {stopped && <Item icon={<Network size={14} />} label="New coordinator…" onClick={run(startNew)} />}
        <div className="ctx-note folder-menu-note">
          A coordinator splits the project into tasks, starts a session for each one and follows them.
          {!lead && " To give the job to a session in the project, right-click that session."}
        </div>
        <Item icon={<Globe size={14} />} label="Connect a claude.ai project…" onClick={run(() => setState({ panel: "projects", projectsFor: name }))} />
        <div className="ctx-note folder-menu-note">Its threads run on this Mac, and go in this project.</div>
      </div>
      <div className="ctx-group">
        <Item icon={<Trash2 size={14} />} label="Remove project" danger onClick={run(() => editFolder(name, { remove: true }))} />
        <div className="ctx-note folder-menu-note">Its sessions stay, in no project.</div>
      </div>
    </div>,
    document.body,
  );
}

/** The side list's right-click menu, on the room below its sessions: a box for a new project's name. */
export function NewFolderMenu() {
  const at = useStore((st) => st.newFolderAt);
  if (!at) return null;
  return <NewFolderBox key={`${at.x}:${at.y}`} x={at.x} y={at.y} />;
}

function NewFolderBox({ x, y }: { x: number; y: number }) {
  const close = () => shut("newFolderAt", x, y);
  const { box, style } = usePopup(x, y, close);
  return createPortal(
    <div ref={box} className="menu ctx-menu folder-menu" role="dialog" aria-label="New project" tabIndex={-1} style={style} onContextMenu={(e) => e.preventDefault()}>
      <div className="ctx-head">
        <div className="ctx-name">
          <Plus size={13} /> New project
        </div>
      </div>
      <div className="ctx-group">
        <FolderInput initial="" className="new-folder-input" placeholder="Project name" save={async (name) => (await newFolder(name)).ok} done={close} />
        <div className="ctx-note folder-menu-note">Then drag sessions onto its header.</div>
      </div>
    </div>,
    document.body,
  );
}

/** The Project row of a session's menu: one click moves it. `adding` is the menu's, so Esc in the box doesn't close it. */
export function FolderPicker({ s, adding, setAdding, done }: { s: Session; adding: boolean; setAdding: (on: boolean) => void; done: () => void }) {
  const folders = useStore((st) => st.snapshot?.folders) ?? [];
  const busy = useStore((st) => !!st.busy[`${s.pid}:folder`]);
  const pick = (folder: string | null) => {
    done();
    if (folder !== s.folder) void setFolder([s], folder);
  };
  const pill = (label: string, folder: string | null) => (
    <button
      key={folder ?? ""}
      type="button"
      role="radio"
      aria-checked={s.folder === folder}
      className={`ctx-pill ${s.folder === folder ? "is-on" : ""}`}
      disabled={busy}
      onClick={() => pick(folder)}
    >
      {label}
    </button>
  );
  return (
    <div className="ctx-tune" role="radiogroup" aria-label="Project">
      <span className="ctx-tune-label">Project</span>
      <div className="ctx-pills">
        {pill("None", null)}
        {folders.map((f) => pill(f, f))}
        {adding ? (
          <FolderInput
            initial=""
            className="ctx-pill ctx-pill-input"
            placeholder="New project"
            save={async (name) => {
              const r = await setFolder([s], name);
              if (r.ok) done();
              return r.ok;
            }}
            done={() => setAdding(false)}
          />
        ) : (
          <button type="button" className="ctx-pill ctx-pill-new" disabled={busy} onClick={() => setAdding(true)}>
            <Plus size={11} /> New
          </button>
        )}
      </div>
    </div>
  );
}
