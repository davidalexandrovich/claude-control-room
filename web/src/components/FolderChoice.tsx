// The folder a session starts in, or a project on claude.ai may work in: picked from a list, typed, or chosen in the
// Mac's own dialog.
import { FolderOpen } from "lucide-react";
import { type KeyboardEvent, useState } from "react";
import type { Session, Snapshot } from "../../../shared/types.ts";
import { folderName } from "../lib/format.ts";
import { native } from "../lib/native.ts";
import { stored } from "../store.ts";

/** Folders worth offering: the last ones you started in, then the folders your sessions work in, newest first. */
export function folderChoices(snap: Snapshot, of: (s: Session) => string = (s) => s.git?.root ?? s.cwd): string[] {
  const recent = stored<string[]>("cr.recentFolders", []);
  const fromSessions = [...snap.sessions].sort((a, b) => b.lastActivityAt - a.lastActivityAt).map(of);
  return [...new Set([...recent, ...fromSessions])].slice(0, 20);
}

/** Without a list to pick from, it starts as a box to type in. The Mac app has its own dialog for that. */
export const typesFirst = (choices: string[]) => choices.length === 0 && !native;

export function FolderChoice(props: { choices: string[]; value: string; onPick: (folder: string) => void; onKeyDown?: (e: KeyboardEvent) => void }) {
  const { choices, value, onPick } = props;
  const [typed, setTyped] = useState(() => typesFirst(choices));
  const choose = async () => {
    const path = await native?.pickFolder();
    if (path) onPick(path);
  };
  return (
    <label className="field">
      <span className="field-label">Folder</span>
      <div className="field-row">
        {typed ? (
          <input className="input mono" placeholder="/Users/you/code/project" value={value} autoFocus onChange={(e) => onPick(e.target.value)} onKeyDown={props.onKeyDown} />
        ) : (
          <select className="select field-grow" value={value} onChange={(e) => onPick(e.target.value)}>
            {!choices.includes(value) && <option value={value}>{value ? `${folderName(value)} · ${value}` : "Choose a folder"}</option>}
            {choices.map((f) => (
              <option key={f} value={f}>
                {folderName(f)} · {f}
              </option>
            ))}
          </select>
        )}
        {native ? (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void choose()}>
            <FolderOpen size={14} /> Choose…
          </button>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setTyped((v) => !v)}>
            {typed ? "Pick from list" : "Type a path"}
          </button>
        )}
      </div>
    </label>
  );
}
