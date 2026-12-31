// Projects on claude.ai: a conversation where Claude plans the work and gives each task to a thread. Here you connect
// the folders on this Mac where those threads can work, and see how each connection does (server/connections.ts).
import { ArrowUpRight, Globe, SquareTerminal, X } from "lucide-react";
import { motion } from "motion/react";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Connection, Session, Snapshot } from "../../../shared/types.ts";
import { duration, folderName, gigabytes, plural } from "../lib/format.ts";
import { act, getState, setState, startAccount, useStore } from "../store.ts";
import { FolderChoice, folderChoices } from "./FolderChoice.tsx";
import { openUrl } from "./Monitor.tsx";
import { Since, Spinner, StateMark, Toggle, useNow } from "./Primitives.tsx";

const Console = lazy(() => import("./Console.tsx"));

const PROJECTS = "https://claude.ai/code/projects/browse";
const GUIDE = "https://code.claude.com/docs/en/claude-projects";

/** It can't go on without you, or it stopped. */
const wantsYou = (c: Connection) => c.state === "asks" || c.state === "stopped";

export function ProjectsButton({ snap }: { snap: Snapshot }) {
  const on = snap.connections.filter((c) => c.state !== "off");
  const asks = on.find(wantsYou);
  const tip = asks
    ? `The connection to ${folderName(asks.cwd)} needs a look`
    : on.length
      ? `Projects on claude.ai can work in ${plural(on.length, "folder")} on this Mac`
      : "Let a project on claude.ai work in a folder on this Mac";
  return (
    <button type="button" className={`news-btn ${asks ? "is-asking" : ""}`} data-tip={tip} data-tip-side="bottom" onClick={() => setState({ panel: "projects" })}>
      <Globe size={12} />
      claude.ai projects
      {on.length > 0 && <span className="projects-count">{on.length}</span>}
    </button>
  );
}

function StateWord({ c }: { c: Connection }) {
  const now = useNow();
  if (c.state === "off") return <span className="state-dot is-off">Not connected</span>;
  if (c.state === "connected")
    return (
      <span className="state-dot is-ok">
        <span>
          Connected · <Since at={c.since} />
        </span>
      </span>
    );
  const words = {
    starting: "Connecting…",
    reconnecting: "Reconnecting…",
    asks: "Asks you something",
    stopped: c.retryAt === null ? "Stopped" : c.retryAt > now ? `Stopped · tries again in ${duration(c.retryAt - now)}` : "Trying again…",
  };
  return <span className="state-dot">{words[c.state]}</span>;
}

function ConnectionRow({ c, sessions }: { c: Connection; sessions: Session[] }) {
  const busy = useStore((st) => !!st.busy[`connection:${c.id}`]);
  const [showsConsole, setShowsConsole] = useState(false);
  const [asking, setAsking] = useState<"disconnect" | null>(null);
  const change = (what: { on: boolean } | { remove: true }) => act(`connection:${c.id}`, "/api/connections", { id: c.id, ...what }, "on" in what && what.on);
  const off = c.state === "off";
  // What it asks shows only on its screen.
  const withConsole = !off && (showsConsole || c.state === "asks");
  const disconnect = () => {
    if (sessions.length && !asking) return setAsking("disconnect");
    setAsking(null);
    setShowsConsole(false);
    void change({ on: false });
  };
  return (
    <li className="link-row">
      <div className="link-head">
        <div className="link-name">
          <b>{folderName(c.cwd)}</b>
          {c.account && <span className="chip">{c.account.label}</span>}
          <StateWord c={c} />
        </div>
        <div className="link-buttons">
          {off ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void change({ remove: true })}>
                Remove
              </button>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void change({ on: true })}>
                {busy && <Spinner />} Connect
              </button>
            </>
          ) : (
            <>
              {c.state === "stopped" && (
                <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void change({ on: true })}>
                  Try now
                </button>
              )}
              {c.state !== "asks" && (
                <button type="button" className="btn btn-ghost btn-sm" data-tip="The program that keeps the connection: claude remote-control" onClick={() => setShowsConsole(!showsConsole)}>
                  <SquareTerminal size={13} /> {showsConsole ? "Hide console" : "Console"}
                </button>
              )}
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={disconnect}>
                {busy && <Spinner />} Disconnect
              </button>
            </>
          )}
        </div>
      </div>
      <p className="link-facts">
        <span className="mono">{c.cwd}</span>
        {c.worktrees && " · a worktree for each session"}
        {c.folder && ` · its sessions go in “${c.folder}”`}
        {c.memoryMb !== null && ` · uses ${gigabytes(c.memoryMb)}`}
      </p>
      {c.state === "stopped" && c.detail && <p className="link-why">{c.detail}</p>}
      {c.state === "asks" && <p className="link-why">Answer it here. Your answer connects the folder, or shows what is missing.</p>}
      {asking && (
        <div className="link-ask">
          <span>
            {sessions.length === 1 ? "Its session stops" : `Its ${sessions.length} sessions stop`} too. Connect it again within about 4 hours, and claude.ai can go on with{" "}
            {sessions.length === 1 ? "it" : "them"}.
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(null)}>
            Cancel
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      )}
      {sessions.length > 0 && (
        <ul className="link-sessions">
          {sessions.map((s) => (
            <li key={s.pid}>
              <button type="button" onClick={() => setState({ panel: null, drawer: s.pid, selected: s.pid })}>
                <StateMark s={s} size={8} />
                <span className="link-session">{s.name}</span>
                <span className="muted">{s.activity.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {withConsole && (
        <div className="new-console">
          <Suspense fallback={null}>
            <Console name={c.console} account={c.account?.dir ?? ""} autoFocus />
          </Suspense>
        </div>
      )}
    </li>
  );
}

function ConnectForm({ snap }: { snap: Snapshot }) {
  // Opened from the menu of a project here, the sessions go in that one. Read once; it is cleared when the panel closes.
  const opener = useMemo(() => getState().projectsFor, []);
  const home = (s: Session) => s.git?.mainRoot ?? s.cwd;
  const connected = snap.connections.map((c) => c.cwd);
  const choices = useMemo(() => folderChoices(snap, home), []).filter((f) => !connected.includes(f));
  const [picked, setPicked] = useState<string | null>(() => {
    const inFolder = opener ? snap.sessions.find((s) => s.folder === opener && !s.terminal) : null;
    return inFolder ? home(inFolder) : null;
  });
  const cwd = picked ?? choices[0] ?? "";
  const [account, setAccount] = useState(() => startAccount(getState()));
  const [worktrees, setWorktrees] = useState(true);
  const [folder, setFolder] = useState(opener ?? "");
  const busy = useStore((st) => !!st.busy.connect);
  const ready = !!cwd.trim() && !busy && snap.setup.tmuxReady;
  const connect = async () => {
    if (!ready) return;
    const r = await act("connect", "/api/connections/new", { cwd: cwd.trim(), account: account || undefined, worktrees, folder: folder || undefined }, true);
    if (r.ok) setPicked(null);
  };
  return (
    <>
      <FolderChoice choices={choices} value={cwd} onPick={setPicked} onKeyDown={(e) => e.key === "Enter" && void connect()} />
      {(snap.otherAccounts.length > 0 || snap.folders.length > 0) && (
        <div className="field-pair">
          {snap.otherAccounts.length > 0 && (
            <label className="field">
              <span className="field-label">The project is on</span>
              <select className="select" value={account} onChange={(e) => setAccount(e.target.value)}>
                <option value="">
                  {snap.settings.defaultAccountLabel} · {snap.account.email ?? "not signed in"}
                </option>
                {snap.otherAccounts.map((a) => (
                  <option key={a.dir} value={a.dir}>
                    {a.label} · {a.email ?? "not signed in"}
                  </option>
                ))}
              </select>
            </label>
          )}
          {snap.folders.length > 0 && (
            <label className="field">
              <span className="field-label">Its sessions go in, here</span>
              <select className="select" value={folder} onChange={(e) => setFolder(e.target.value)}>
                <option value="">No project</option>
                {snap.folders.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="set-line link-option">
        <div className="set-text">
          <b>A git worktree for each session</b>
          <span>Then two threads never change the same files. A folder outside git goes without.</span>
        </div>
        <div className="set-control">
          <Toggle on={worktrees} onChange={setWorktrees} label="A git worktree for each session" />
        </div>
      </div>
      <div className="link-go">
        <p>
          {snap.setup.tmuxReady
            ? "Threads work here with your files, tools and MCP servers. They run in auto mode, so Claude edits files and runs commands without asking you each time."
            : "Control Room needs tmux for this. Install it: brew install tmux"}
        </p>
        <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void connect()}>
          {busy && <Spinner />} Connect
        </button>
      </div>
    </>
  );
}

export function ProjectsPanel({ snap }: { snap: Snapshot }) {
  const close = () => setState({ panel: null });
  useEffect(() => () => setState({ projectsFor: null }), []);
  const open = (url: string) => openUrl(url, { account: startAccount(getState()) });
  return (
    <div className="scrim" onClick={close}>
      <motion.div
        className="sheet sheet-narrow news-sheet"
        role="dialog"
        aria-modal
        aria-labelledby="projects-title"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <h2 id="projects-title">
              <Globe size={17} /> Projects on claude.ai
            </h2>
            <p className="dialog-sub">
              There, Claude plans the work and gives each task to a thread. Connect a folder, and the threads can run on this Mac. They show here with your other sessions. The projects you
              sort your sessions into are Control Room's own, and don't show on claude.ai.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(PROJECTS)}>
            Open claude.ai <ArrowUpRight size={13} />
          </button>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </div>
        <div className="set-body">
          {snap.connections.length > 0 && (
            <ul className="link-list">
              {snap.connections.map((c) => (
                <ConnectionRow key={c.id} c={c} sessions={snap.sessions.filter((s) => c.sessions.includes(s.pid))} />
              ))}
            </ul>
          )}
          <h3 className="set-section">Connect a folder</h3>
          <ConnectForm snap={snap} />
          <h3 className="set-section">Then, on claude.ai</h3>
          <ol className="link-steps">
            <li>Open a project, or make a new one.</li>
            <li>
              Pick <b>Work locally</b> from the <b>+</b> menu, and write what you want done.
            </li>
            <li>
              Claude asks to use the folder. Click <b>Allow once</b>. The thread starts, and shows here.
            </li>
          </ol>
          <p className="link-notes">
            Your phone can start a session in a connected folder too: in the Claude app, under Code. Threads that run in the cloud show only on claude.ai. No Projects there? On a Team or
            Enterprise plan, an Owner turns it on first.{" "}
            <button type="button" className="link" onClick={() => open(GUIDE)}>
              Read how
            </button>
          </p>
        </div>
      </motion.div>
    </div>
  );
}
