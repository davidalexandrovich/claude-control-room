import { AlertTriangle, CircleCheck, CircleHelp, ShieldAlert } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import type { ClosePlan, Session, WorktreeVerdict } from "../../../shared/types.ts";
import { folderName, plural } from "../lib/format.ts";
import { act, api, closeName, setState, useStore } from "../store.ts";
import { Spinner } from "./Primitives.tsx";

const ADVICE: Record<WorktreeVerdict, { label: string; tone: "good" | "maybe" | "keep" | "na" }> = {
  safe: { label: "Safe to delete", tone: "good" },
  "probably-safe": { label: "Probably safe", tone: "maybe" },
  keep: { label: "Keep it for now", tone: "keep" },
  "in-use": { label: "In use", tone: "keep" },
  main: { label: "Can't delete", tone: "na" },
  gone: { label: "Already gone", tone: "na" },
};

export function VerdictPill({ verdict }: { verdict: WorktreeVerdict }) {
  const a = ADVICE[verdict];
  const Icon = a.tone === "good" ? CircleCheck : a.tone === "maybe" ? CircleHelp : a.tone === "keep" ? ShieldAlert : AlertTriangle;
  return (
    <span className={`verdict verdict-${a.tone}`}>
      <Icon size={13} /> {a.label}
    </span>
  );
}

function Checkbox(props: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className={`check ${props.disabled ? "is-disabled" : ""}`}>
      <input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="check-box" aria-hidden />
      <span className="check-label">{props.children}</span>
    </label>
  );
}

export function CloseDialog({ s }: { s: Session }) {
  return s.terminal ? <CloseTerminal s={s} /> : <CloseSession s={s} />;
}

/** A terminal holds no claims or worktree of its own: closing it only ends its shell, and what runs in it. */
function CloseTerminal({ s }: { s: Session }) {
  const busy = useStore((st) => st.busy[`${s.pid}:close`] === true);
  const dismiss = () => setState({ closing: null });
  const submit = async () => {
    const out = await act(`${s.pid}:close`, `/api/sessions/${s.pid}/close`, { close: true, deleteWorktree: false, force: false });
    if (out.ok) setState({ closing: null, drawer: null });
  };
  const command = s.terminal?.command;
  return (
    <div className="scrim" onClick={dismiss}>
      <motion.div
        className="dialog"
        role="dialog"
        aria-modal
        aria-labelledby="close-title"
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && dismiss()}
      >
        <h2 id="close-title">{s.agent ? `Close ${s.agent.label}?` : "Close this terminal?"}</h2>
        <p className="dialog-sub">{s.summary.headline}</p>
        <p className="dialog-text">
          {s.agent ? `${s.agent.label} stops. What it changed in the folder stays.` : command ? `${command} still runs in it, and stops when it closes.` : "Its shell ends. Nothing else changes."}
        </p>
        <div className="dialog-buttons">
          <button type="button" className="btn btn-ghost" onClick={dismiss}>
            Cancel
          </button>
          <button type="button" className={`btn ${command ? "btn-danger" : "btn-primary"}`} disabled={busy} autoFocus onClick={() => void submit()}>
            {busy ? <Spinner /> : null}
            Close {closeName(s)}
          </button>
        </div>
      </motion.div>
    </div>
  );
}

function CloseSession({ s }: { s: Session }) {
  const [plan, setPlan] = useState<ClosePlan | null>(null);
  const [close, setClose] = useState(true);
  const [del, setDel] = useState(false);
  const [force, setForce] = useState(false);
  const busy = useStore((st) => st.busy[`${s.pid}:close`] === true);

  useEffect(() => {
    void api<ClosePlan | null>(`/api/sessions/${s.pid}/close-plan`).then(setPlan);
  }, [s.pid]);

  const wt = plan?.worktree ?? null;
  const paths = s.claims.reduce((n, c) => n + c.paths.length, 0);
  const leases = [...new Set(s.claims.flatMap((c) => c.leases))];
  const canDelete = !!wt && (wt.verdict === "safe" || wt.verdict === "probably-safe" || wt.verdict === "keep");
  const needsForce = !!wt && wt.verdict === "keep";
  const ready = close && (!del || (canDelete && (!needsForce || force)));
  const dismiss = () => setState({ closing: null });

  const submit = async () => {
    const out = await act(`${s.pid}:close`, `/api/sessions/${s.pid}/close`, { close, deleteWorktree: del, force: del && force });
    if (out.ok) setState({ closing: null, drawer: null });
  };

  return (
    <div className="scrim" onClick={dismiss}>
      <motion.div
        className="dialog"
        role="dialog"
        aria-modal
        aria-labelledby="close-title"
        initial={{ opacity: 0, y: 10, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && dismiss()}
      >
        <h2 id="close-title">Close this session?</h2>
        <p className="dialog-sub">{s.name}</p>

        <div className="close-option">
          <Checkbox
            checked={close}
            onChange={(v) => {
              setClose(v);
              if (!v) setDel(false);
            }}
          >
            <b>Close the session and release all claims</b>
            <span>
              {s.served
                ? "Stops Claude on this Mac. A new message on claude.ai can start it again."
                : s.asleep
                  ? "It sleeps, so nothing has to stop. Its conversation stays in Claude Code's /resume."
                  : `Stops Claude${s.jobId ? " in the background" : ""}${s.vscodeLinked ? " and closes its terminal tab" : ""}.`}{" "}
              {s.claims.length
                ? `Releases ${plural(paths, "claimed path")}${leases.length ? ` and the ${leases.join(", ")} lease${leases.length === 1 ? "" : "s"}` : ""}.`
                : "This session holds no claims."}
            </span>
          </Checkbox>
        </div>

        {/* Claude Code made the worktree of a session from claude.ai, and looks after it. */}
        {!s.served && (
          <div className={`close-option ${!wt ? "is-muted" : ""}`}>
            <Checkbox checked={del} disabled={!close || !canDelete} onChange={setDel}>
              <b>
                Delete the worktree{wt ? <span className="mono"> {folderName(wt.path)}</span> : null}
              </b>
              <span>{wt ? "Removes the folder. The branch stays, on GitHub and locally." : plan ? "This session does not run in a separate worktree." : "Checking the worktree…"}</span>
            </Checkbox>
            <div className="advice">
              {!plan ? (
                <Spinner />
              ) : wt ? (
                <>
                  <VerdictPill verdict={wt.verdict} />
                  <p className="advice-reason">{wt.reason}</p>
                  <div className="advice-facts">
                    <span className={wt.dirty ? "tone-bad" : ""}>{plural(wt.dirty, "uncommitted change")}</span>
                    <span className={wt.unpushed ? "tone-warn" : ""}>{plural(wt.unpushed, "unpushed commit")}</span>
                    {wt.pr && <span>PR #{wt.pr.number} {wt.pr.state.toLowerCase()}</span>}
                  </div>
                </>
              ) : null}
            </div>
            {del && needsForce && (
              <div className="force-confirm">
                <Checkbox checked={force} onChange={setForce}>
                  <b className="tone-bad">Delete anyway. I read the advice above{wt && (wt.dirty || wt.unpushed) ? " and accept losing that work" : ""}.</b>
                </Checkbox>
              </div>
            )}
          </div>
        )}

        <div className="dialog-buttons">
          <button type="button" className="btn btn-ghost" onClick={dismiss}>
            Cancel
          </button>
          <button type="button" className={`btn ${del ? "btn-danger" : "btn-primary"}`} disabled={!ready || busy} onClick={() => void submit()}>
            {busy ? <Spinner /> : null}
            {del ? "Close and delete worktree" : "Close session"}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
