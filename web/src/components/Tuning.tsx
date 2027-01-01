// A session's model, effort, permission mode and Claude account, each a chip that opens a short menu to change it.
import { Check, ChevronDown } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Choice, EFFORTS, MODELS, MODES, modeName, modelAlias } from "../../../shared/claude.ts";
import { switchRefusal } from "../../../shared/state.ts";
import type { Session } from "../../../shared/types.ts";
import { switchAccount } from "../lib/sessionActions.ts";
import { act, useStore } from "../store.ts";

export type What = "model" | "effort" | "mode" | "account";

/** Changes it: the account through its own action, which starts the session again. */
export function tune(s: Session, what: What, id: string): void {
  if (what === "account") void switchAccount(s, id);
  else void act(`${s.pid}:${what}`, `/api/sessions/${s.pid}/${what}`, { [what]: id });
}

/** The Claude accounts a session can run on, the usual one first, as ""; none while there is only one. */
export function useAccountChoices(): Choice[] {
  const usual = useStore((st) => st.snapshot?.settings.defaultAccountLabel ?? "Default");
  const email = useStore((st) => st.snapshot?.account.email ?? null);
  const others = useStore((st) => st.snapshot?.otherAccounts);
  if (!others?.length) return [];
  return [{ id: "", label: usual, hint: email ?? "" }, ...others.map((a) => ({ id: a.dir, label: a.label, hint: a.email ?? "" }))];
}

/** Why `what` can't change from here right now, or null. The server checks again; this says it before you pick. */
export function blocked(s: Session, what: What): string | null {
  if (what === "account") return switchRefusal(s);
  if (s.asleep) return "It sleeps. Wake it first.";
  if (s.served) return "It was started on claude.ai. Change this there.";
  if (s.jobId && !s.tmux && !s.vscodeLinked) return "It runs in the background. Open its console first.";
  if (what === "mode" ? !s.tmux : !s.tmux && !s.vscodeLinked) {
    return what === "mode" && s.vscodeLinked
      ? "Press Shift+Tab in its terminal, or move it here (Move here, in its details)."
      : "Control Room can't type in this terminal. Move it here first (Move here, in its details).";
  }
  const k = s.activity.kind;
  if (k === "approval" || k === "question" || k === "waiting") return "Answer the session first.";
  if (what !== "mode" && k === "working") return "It changes between turns. Wait until it is idle.";
  return null;
}

/** A menu in its own layer, so no card edge cuts it off. It opens upward only when it does not fit below and there is
 * more room above; a menu too long for either side scrolls. */
export function Popover({ anchor, onClose, children }: { anchor: HTMLElement; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const h = box.current?.offsetHeight ?? 0;
    const w = box.current?.offsetWidth ?? 0;
    const left = Math.max(8, Math.min(r.left - 8, window.innerWidth - w - 8));
    const roomBelow = window.innerHeight - r.bottom - 14;
    const roomAbove = r.top - 14;
    const below = h <= roomBelow || roomBelow >= roomAbove;
    setStyle(below ? { left, top: r.bottom + 6, maxHeight: roomBelow } : { left, bottom: window.innerHeight - r.top + 6, maxHeight: roomAbove });
  }, [anchor]);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    // Esc closes the menu only, not the drawer behind it.
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      onClose();
    };
    const gone = () => onClose();
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", key, true);
    window.addEventListener("resize", gone);
    window.addEventListener("scroll", gone, true);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", key, true);
      window.removeEventListener("resize", gone);
      window.removeEventListener("scroll", gone, true);
    };
  }, [anchor, onClose]);
  // Clicks here must not reach the card underneath, which opens the session's details.
  return createPortal(
    <div ref={box} className="menu tune-menu" style={style} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  );
}

function Picker(props: { s: Session; what: What; title: string; tip: string; label: string; current: string | null; choices: Choice[] }) {
  const { s, what } = props;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const busy = useStore((st) => !!st.busy[`${s.pid}:${what}`]);
  const why = blocked(s, what);
  const close = () => setAnchor(null);
  const pick = (id: string) => {
    close();
    if (id !== props.current) tune(s, what, id);
  };
  return (
    <>
      <button
        type="button"
        className={`foot-item foot-pick ${anchor ? "is-open" : ""} ${busy ? "is-busy" : ""}`}
        data-tip={anchor ? undefined : props.tip}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        onClick={(e) => {
          e.stopPropagation();
          setAnchor(anchor ? null : e.currentTarget);
        }}
      >
        {props.label}
        <ChevronDown size={11} className="foot-chev" />
      </button>
      {anchor && (
        <Popover anchor={anchor} onClose={close}>
          <div className="menu-title">{props.title}</div>
          {why && <div className="menu-note">{why}</div>}
          {props.choices.map((c) => (
            <button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === props.current} className="menu-item" disabled={!!why || busy} onClick={() => pick(c.id)}>
              <span className="tune-label">
                <Check size={13} className={c.id === props.current ? "" : "is-hidden"} />
                {c.label}
              </span>
              <span className="menu-meta">{c.hint}</span>
            </button>
          ))}
        </Popover>
      )}
    </>
  );
}

/** The Claude account it runs on. Picking another continues the same conversation there. */
export function AccountPick({ s, choices }: { s: Session; choices: Choice[] }) {
  const current = s.account?.dir ?? "";
  const label = choices.find((c) => c.id === current)?.label ?? s.account?.label ?? "—";
  return <Picker s={s} what="account" title="Claude account" tip="Claude account: click to continue this session on another one" label={label} current={current} choices={choices} />;
}

/** Model, effort and mode, in the order a card's footer shows them. */
export function TuneChips({ s }: { s: Session }) {
  const mode = s.mode === "default" ? "manual" : s.mode;
  return (
    <>
      <Picker s={s} what="model" title="Model" tip="Model: click to change" label={s.model ?? "—"} current={modelAlias(s.modelId)} choices={MODELS} />
      <span className="foot-dot">·</span>
      <Picker
        s={s}
        what="effort"
        title="Effort"
        tip={s.effortIsDefault ? "Effort (your default): click to change" : "Effort: click to change"}
        label={s.effort ?? "—"}
        current={s.effort}
        choices={EFFORTS}
      />
      <span className="foot-dot">·</span>
      <Picker s={s} what="mode" title="Permission mode" tip="Permission mode: click to change" label={modeName(mode) ?? "mode"} current={mode} choices={MODES} />
    </>
  );
}
