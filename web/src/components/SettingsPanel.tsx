import { Copy, X } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { IDES } from "../../../shared/ides.ts";
import type { Snapshot } from "../../../shared/types.ts";
import { playChime } from "../lib/alerts.ts";
import { gigabytes } from "../lib/format.ts";
import { native } from "../lib/native.ts";
import { act, api, setState, toast, useStore } from "../store.ts";
import { Toggle } from "./Primitives.tsx";
import { FolderField } from "./FolderField.tsx";
import { AccountsSection } from "./AccountsSection.tsx";
import { PromptsSection } from "./Prompts.tsx";
import { AgentsSection } from "./AgentsSection.tsx";
import { UpdateSection } from "./UpdateSection.tsx";

function Line(props: { title: string; text: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="set-line">
      <div className="set-text">
        <b>{props.title}</b>
        <span>{props.text}</span>
      </div>
      <div className="set-control">{props.children}</div>
    </div>
  );
}

function State({ ok, text }: { ok: boolean; text: string }) {
  return <span className={`state-dot ${ok ? "is-ok" : ""}`}>{text}</span>;
}

const SLEEP_AFTER = [30, 60, 120, 240, 480, 1440, 0];

/** What sessions may use of the Mac's memory: how long an idle one stays awake, and which MCP servers a new one starts. */
function MemorySettings({ snap }: { snap: Snapshot }) {
  const cfg = snap.settings;
  const save = (patch: object) => void api("/api/settings", patch);
  const { sessionsMb, serversMb, totalMb } = snap.memory;
  const servers = [...new Set([...snap.setup.mcpServers, ...cfg.skipMcpServers])];
  const toggle = (name: string, on: boolean) => save({ skipMcpServers: on ? cfg.skipMcpServers.filter((n) => n !== name) : [...cfg.skipMcpServers, name] });
  return (
    <>
      <Line
        title="Put a session to sleep after"
        text={`An idle session here still holds its memory${sessionsMb === null ? "" : ` (all sessions use ${gigabytes(sessionsMb)} of ${Math.round(totalMb / 1024)} GB now)`}. Asleep, its process ends, its tile and conversation stay, and opening it wakes it. One that waits on a timer, is on your phone, coordinates a folder or has a message you did not send stays awake; one with claims stays awake for 12 hours.`}
      >
        <select className="select" value={cfg.sleepAfterMinutes} onChange={(e) => save({ sleepAfterMinutes: Number(e.target.value) })}>
          {[...new Set([...SLEEP_AFTER, cfg.sleepAfterMinutes])].map((m) => (
            <option key={m} value={m}>
              {m === 0 ? "Never" : m < 60 ? `${m} min` : m === 1440 ? "1 day" : `${m / 60} h`}
            </option>
          ))}
        </select>
      </Line>
      {servers.length > 0 && (
        <div className="set-line set-line-stack">
          <div className="set-text">
            <b>MCP servers for sessions started here</b>
            <span>
              Each session starts its own copy of every MCP server that runs on this Mac
              {serversMb === null ? "" : `; in an average session they use ${gigabytes(serversMb)} now`}. A session you start or wake here leaves out the ones you click off. The
              others keep theirs until they start again.
            </span>
          </div>
          <div className="ctx-pills" role="group" aria-label="MCP servers">
            {servers.map((name) => {
              const on = !cfg.skipMcpServers.includes(name);
              return (
                <button key={name} type="button" role="checkbox" aria-checked={on} className={`ctx-pill ${on ? "is-on" : ""}`} onClick={() => toggle(name, !on)}>
                  {name}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export function SettingsPanel({ snap }: { snap: Snapshot }) {
  const busy = useStore((s) => s.busy);
  const [token, setToken] = useState("");
  const [sudoers, setSudoers] = useState<string | null>(null);
  const [atLogin, setAtLogin] = useState<boolean | null>(null);
  useEffect(() => {
    void native?.loginItem().then(setAtLogin);
  }, []);
  const cfg = snap.settings;
  const setup = snap.setup;
  const save = (patch: object) => void api("/api/settings", patch);
  const connected = setup.statusLine === "installed" && setup.hooks && setup.links && snap.otherAccounts.every((a) => a.connected);
  const close = () => setState({ panel: null });

  return (
    <div className="scrim" onClick={close}>
      <motion.div
        className="sheet sheet-narrow"
        role="dialog"
        aria-modal
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 420, damping: 36 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <div>
            <h2>Settings</h2>
            <p className="dialog-sub">Saved on this Mac in ~/.claude-control-room</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close" onClick={close}>
            <X size={16} />
          </button>
        </div>

        <div className="set-body">
          {snap.update && (
            <>
              <h4 className="set-section">Update</h4>
              <UpdateSection u={snap.update} />
            </>
          )}

          <h4 className="set-section">Alerts</h4>
          <Line title="Desktop notifications" text="When a session needs you, or finishes while you look elsewhere.">
            <Toggle label="Desktop notifications" on={cfg.notifications} onChange={(on) => save({ notifications: on })} />
          </Line>
          <Line title="Sounds" text={<>A soft chime on the same moments. <button type="button" className="link" onClick={() => playChime("attention")}>Play “needs you”</button> · <button type="button" className="link" onClick={() => playChime("done")}>Play “finished”</button></>}>
            <Toggle label="Sounds" on={cfg.sounds} onChange={(on) => save({ sounds: on })} />
          </Line>

          {native && atLogin !== null && (
            <>
              <h4 className="set-section">Menu bar</h4>
              <Line title="Open at login" text="Control Room starts when you log in, so its icon is always in the menu bar. Click the icon for a quick look; right-click it for more.">
                <Toggle label="Open at login" on={atLogin} onChange={(on) => void native!.setLoginItem(on).then(setAtLogin)} />
              </Line>
            </>
          )}

          <h4 className="set-section">Sessions</h4>
          <Line title="Plain-English summaries" text="A short Haiku call describes each session's task for anyone to read, and sees when its last reply waits for you. Uses your Claude plan, about 0.04¢ each.">
            <Toggle label="Plain-English summaries" on={cfg.aiSummaries} onChange={(on) => save({ aiSummaries: on })} />
          </Line>
          <Line title="Call a session inactive after" text="Idle sessions turn grey after this long.">
            <select className="select" value={cfg.inactiveAfterMinutes} onChange={(e) => save({ inactiveAfterMinutes: Number(e.target.value) })}>
              {[30, 60, 120, 240, 480, 1440].map((m) => (
                <option key={m} value={m}>
                  {m < 60 ? `${m} min` : m === 1440 ? "1 day" : `${m / 60} h`}
                </option>
              ))}
            </select>
          </Line>
          <MemorySettings snap={snap} />
          <Line title="Open other sessions in" text="A session in an IDE's terminal opens in that IDE. The others open their folder in the IDE you pick here.">
            <select className="select" value={cfg.ide} onChange={(e) => save({ ide: e.target.value })}>
              {/* Every IDE stays listed: macOS can still find one that is not in Applications. */}
              {IDES.map((i) => (
                <option key={i.id} value={i.id}>
                  {setup.ides.includes(i.id) ? i.name : `${i.name} (not in Applications)`}
                </option>
              ))}
            </select>
          </Line>
          <Line title="Start terminals in" text="Terminal at the top opens a terminal here, on a tile of its own, in this folder, unless the account you are on has a folder of its own (Claude accounts, below). ~ is your home folder.">
            <FolderField value={cfg.terminalFolder} label="Terminal folder" save={(terminalFolder) => ({ terminalFolder })} />
          </Line>
          <Line title="Show VS Code panel sessions" text="Sessions in the Claude Code side panel of VS Code, not only terminal ones.">
            <Toggle label="Show VS Code panel sessions" on={cfg.includeIdePanel} onChange={(on) => save({ includeIdePanel: on })} />
          </Line>

          <PromptsSection prompts={cfg.prompts} />

          <AgentsSection snap={snap} />

          <AccountsSection snap={snap} />

          <h4 className="set-section">Connections</h4>
          <Line
            title="Claude Code"
            text={
              connected
                ? `Connected: usage limits, model, effort, context and what each approval asks reach the dashboard${snap.otherAccounts.length ? ", from every account" : ""}. Links a session opens go to the Chrome profile signed in to its account.`
                : setup.statusLine === "installed" && setup.hooks && !setup.links
                  ? "Connected, but links still open in your default browser. Connect again so each session's links open in its account's Chrome profile; your settings are backed up first."
                  : setup.statusLine === "installed" && setup.hooks
                  ? "Connected, but not yet for every account. Connect again to add the new ones; their settings are backed up first."
                  : setup.statusLine === "foreign"
                    ? "You have your own status line. Connecting keeps it showing, adds a quiet permission hook and a link opener, and reads the data. Your settings are backed up first."
                    : `Adds a small status line, a quiet background permission hook and a link opener ($BROWSER) to ~/.claude/settings.json${snap.otherAccounts.length ? " and every other account's" : ""}, so usage, model, effort and each approval's details reach the dashboard, and links open in the Chrome profile of the session's account. Your settings are backed up first.`
            }
          >
            {connected ? (
              <button type="button" className="btn btn-ghost btn-sm" disabled={busy.statusline} onClick={() => void act("statusline", "/api/setup/statusline", { install: false })}>
                Disconnect
              </button>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy.statusline} onClick={() => void act("statusline", "/api/setup/statusline", { install: true })}>
                Connect
              </button>
            )}
          </Line>
          <Line
            title="VS Code helper"
            text={
              setup.vscodeHelper === "connected"
                ? `Connected to ${setup.vscodeWindows} VS Code window${setup.vscodeWindows === 1 ? "" : "s"}. Jump to a session's terminal, approve and rename from here.`
                : setup.vscodeHelper === "outdated"
                  ? "Connected, but this helper is too old to rename tabs. Update it, then run “Developer: Restart Extension Host” in VS Code."
                  : setup.vscodeHelper === "installed"
                    ? "Installed, waiting for VS Code. Run “Developer: Reload Window” in VS Code if it does not connect."
                    : "A tiny VS Code extension that finds the terminal of each session."
            }
          >
            {setup.vscodeHelper === "connected" ? (
              <State ok text="Connected" />
            ) : (
              <button type="button" className="btn btn-primary btn-sm" disabled={busy.vscode} onClick={() => void act("vscode", "/api/setup/vscode")}>
                {setup.vscodeHelper === "outdated" ? "Update" : setup.vscodeHelper === "installed" ? "Reinstall" : "Install"}
              </button>
            )}
          </Line>
          <Line title="GitHub" text="Pull requests and checks come from the GitHub CLI (gh).">
            <State ok={setup.ghReady} text={setup.ghReady ? "Signed in" : "Run gh auth login"} />
          </Line>
          <div className="set-line set-line-stack">
            <div className="set-text">
              <b>Shortcut</b>
              <span>
                Optional. Shows the story a session works on (found from <span className="mono">sc-12345</span> in the branch, notes or chat). Add one API token per
                workspace: Shortcut → Settings → API Tokens.
              </span>
            </div>
            <div className="token-list">
              {cfg.shortcutTokens.map((t, i) => (
                <span key={t + i} className="token">
                  <span className="mono">{t}</span>
                  <button type="button" className="icon-btn" aria-label="Remove token" onClick={() => save({ removeShortcutToken: i })}>
                    <X size={13} />
                  </button>
                </span>
              ))}
              <form
                className="token-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!token.trim()) return;
                  void act("shortcut", "/api/settings", { addShortcutToken: token.trim() }).then((r) => r.ok && setToken(""));
                }}
              >
                <input className="input" type="password" placeholder="Paste a Shortcut API token" value={token} onChange={(e) => setToken(e.target.value)} />
                <button type="submit" className="btn btn-ghost btn-sm" disabled={!token.trim() || busy.shortcut}>
                  Add
                </button>
              </form>
            </div>
          </div>

          <h4 className="set-section">Keep awake</h4>
          <div className="set-line set-line-stack">
            <div className="set-text">
              <b>No password prompt</b>
              <span>
                {snap.power.passwordless
                  ? "Set up: the keep-awake switch works without asking for your password."
                  : "The switch runs “pmset -a disablesleep”, so macOS asks for your password each time. To skip that, add one sudoers rule that allows only these two commands:"}
              </span>
            </div>
            {!snap.power.passwordless && (
              <div className="code-box">
                {sudoers ? (
                  <>
                    <code className="mono">{`echo '${sudoers}' | sudo tee /etc/sudoers.d/control-room-pmset && sudo chmod 440 /etc/sudoers.d/control-room-pmset`}</code>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Copy"
                      onClick={() =>
                        void navigator.clipboard
                          .writeText(`echo '${sudoers}' | sudo tee /etc/sudoers.d/control-room-pmset && sudo chmod 440 /etc/sudoers.d/control-room-pmset`)
                          .then(() => toast("Copied. Paste it in Terminal.", "ok"))
                      }
                    >
                      <Copy size={14} />
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void api<{ message: string }>("/api/power/sudoers", {}).then((r) => setSudoers(r.message))}>
                    Show the command
                  </button>
                )}
              </div>
            )}
          </div>

          <h4 className="set-section">Keyboard</h4>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setState({ panel: "keys" })}>
            Show all shortcuts <kbd className="kbd">⌘/</kbd>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
