import { SquareTerminal } from "lucide-react";
import { motion } from "motion/react";
import { Fragment, useCallback, useEffect } from "react";
import type { Session } from "../../../shared/types.ts";
import { useDragOrder } from "../lib/dragOrder.ts";
import { useFolderDrag } from "../lib/folderDrag.ts";
import { duration } from "../lib/format.ts";
import { dragFrom, keepSizes, setFocusListWidth } from "../lib/resize.ts";
import { isShell, markClick, needsYou, openMenu, setState, useStore } from "../store.ts";
import { FolderHead } from "./Folders.tsx";
import { MarkKey } from "./Marks.tsx";
import { StatusOrb, useNow } from "./Primitives.tsx";
import { SessionDetail } from "./SessionDetail.tsx";

/**
 * The rows under each folder, in the folders' order, as the list keeps them; those in none come last. A folder no
 * session is in yet shows too, to drag sessions into; one whose sessions this view leaves out does not.
 */
function groups(sessions: Session[], folders: string[], all: Session[]): { folder: string | null; rows: { s: Session; i: number }[] }[] {
  const out = [...folders, null].map((folder) => ({ folder, rows: [] as { s: Session; i: number }[] }));
  sessions.forEach((s, i) => (out.find((g) => g.folder === s.folder) ?? out.at(-1)!).rows.push({ s, i }));
  return out.filter((g) => g.rows.length > 0 || (g.folder !== null && !all.some((s) => s.folder === g.folder)));
}

/** One session large on the left; every other session as a slim row on the right, under its folder. */
export function FocusView({ sessions }: { sessions: Session[] }) {
  const selected = useStore((s) => s.selected);
  const all = useStore((s) => s.snapshot?.sessions) ?? sessions;
  const menuPid = useStore((s) => s.menu?.pid);
  const marked = useStore((s) => s.marked);
  const folded = useStore((s) => s.folded);
  const folders = useStore((s) => s.snapshot?.folders) ?? [];
  const listWidth = useStore((s) => s.focusListWidth);
  const now = useNow();
  // The pick stays on show even when the filter no longer lists it.
  const current = all.find((s) => s.pid === selected) ?? sessions.find(needsYou) ?? sessions[0] ?? null;
  // Whatever is on show becomes the pick, so a re-sort or a new question doesn't swap it.
  useEffect(() => {
    if (current && current.pid !== selected) setState({ selected: current.pid });
  }, [current?.pid, selected]);
  // A row dropped among another folder's rows joins that folder.
  const dragRef = useDragOrder(sessions, ".focus-row", "y", true);
  // A header dragged up or down moves its folder.
  const folderRef = useFolderDrag(sessions, "y");
  const ref = useCallback(
    (el: HTMLElement | null) => {
      dragRef(el);
      folderRef(el);
    },
    [dragRef, folderRef],
  );
  const list = groups(sessions, folders, all);
  // The edge between the big session and the list: the list is on the right, so dragging left widens it, until the
  // session has its 480px and the edge its 14 (as in the CSS).
  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const w0 = (e.currentTarget.nextElementSibling as HTMLElement).getBoundingClientRect().width;
    const max = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect().width - 494;
    dragFrom(e, "ew-resize", (dx) => setFocusListWidth(Math.min(max, w0 - dx)));
  };
  const resetWidth = () => {
    setFocusListWidth(null);
    keepSizes();
  };
  return (
    <div className="focus-layout" style={listWidth ? ({ "--focus-list": `${listWidth}px` } as React.CSSProperties) : undefined}>
      <div className="focus-main">
        {current ? <SessionDetail s={current} variant="focus" /> : <div className="wall-empty"><h3>No session to show</h3></div>}
      </div>
      <div className="focus-grip" data-tip="Drag to resize · double-click for the usual width" onPointerDown={startDrag} onDoubleClick={resetWidth} />
      <nav
        className="focus-list"
        aria-label="Sessions"
        ref={ref}
        onContextMenu={(e) => {
          // On the room around the rows: a menu to make a folder.
          if ((e.target as HTMLElement).closest(".focus-row, .focus-folder")) return;
          e.preventDefault();
          setState({ newFolderAt: { x: e.clientX, y: e.clientY } });
        }}
      >
        {list.map((g) => (
          <Fragment key={g.folder ?? ""}>
            {g.folder !== null ? <FolderHead name={g.folder} sessions={g.rows.map((r) => r.s)} /> : list.length > 1 && <div className="focus-rule" role="separator" />}
            {!(g.folder !== null && folded.includes(g.folder)) &&
              g.rows.map(({ s, i }) => (
                <motion.button
                  layout
                  key={s.sessionId}
                  type="button"
                  className={`focus-row st-${s.activity.kind} ${isShell(s) ? "is-terminal" : ""} ${current?.pid === s.pid ? "is-on" : ""} ${menuPid === s.pid ? "has-menu" : ""} ${marked.includes(s.pid) ? "is-marked" : ""}`}
                  onClick={(e) => void (markClick(e, s.pid) || setState({ selected: s.pid, markAnchor: null }))}
                  onContextMenu={(e) => openMenu(e, s.pid)}
                  data-pid={s.pid}
                  draggable
                >
                  <MarkKey s={s} label={i < 9 ? String(i + 1) : ""} tip={i < 9 ? `Press ${i + 1} to show it` : undefined} />
                  {isShell(s) ? <SquareTerminal size={12} className="term-mark" aria-label="Terminal" /> : <StatusOrb kind={s.activity.kind} size={9} />}
                  <span className="focus-row-text">
                    <span className="focus-row-name">{s.name}</span>
                    <span className="focus-row-status">
                      {s.account && <span className="focus-row-account">{s.account.label} · </span>}
                      {s.activity.label} · {duration(now - s.activity.since)}
                    </span>
                  </span>
                </motion.button>
              ))}
          </Fragment>
        ))}
      </nav>
    </div>
  );
}
