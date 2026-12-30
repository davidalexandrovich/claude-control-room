// The IDEs "Open in …" can use. The server finds each app and tells which IDE a terminal runs in; the UI shows the name.

export interface Ide {
  id: string;
  name: string;
  apps: readonly string[]; // app bundle names, looked up in /Applications and ~/Applications
  bundleIds: readonly string[]; // let macOS find the app when it is installed somewhere else
  process: RegExp; // matches the IDE process that hosts its terminals
  project?: true; // opens a folder as a project and writes .idea/ into it
}

export const IDES = [
  { id: "vscode", name: "VS Code", apps: ["Visual Studio Code.app"], bundleIds: ["com.microsoft.VSCode"], process: /Code Helper|Visual Studio Code/ },
  { id: "cursor", name: "Cursor", apps: ["Cursor.app"], bundleIds: ["com.todesktop.230313mzl4w4u92"], process: /Cursor Helper|\/Cursor\.app\// },
  {
    id: "pycharm",
    name: "PyCharm",
    apps: ["PyCharm.app", "PyCharm Professional Edition.app", "PyCharm CE.app", "PyCharm Community Edition.app"],
    bundleIds: ["com.jetbrains.pycharm", "com.jetbrains.pycharm.ce"],
    process: /\/PyCharm[^/]*\.app\//,
    project: true,
  },
  {
    id: "intellij",
    name: "IntelliJ IDEA",
    apps: ["IntelliJ IDEA.app", "IntelliJ IDEA Ultimate.app", "IntelliJ IDEA CE.app", "IntelliJ IDEA Community Edition.app"],
    bundleIds: ["com.jetbrains.intellij", "com.jetbrains.intellij.ce"],
    process: /\/IntelliJ IDEA[^/]*\.app\//,
    project: true,
  },
  { id: "webstorm", name: "WebStorm", apps: ["WebStorm.app"], bundleIds: ["com.jetbrains.WebStorm"], process: /\/WebStorm\.app\//, project: true },
  { id: "zed", name: "Zed", apps: ["Zed.app"], bundleIds: ["dev.zed.Zed"], process: /\/Zed\.app\// },
] as const satisfies readonly Ide[];

export type IdeId = (typeof IDES)[number]["id"];

export function isIdeId(v: unknown): v is IdeId {
  return IDES.some((i) => i.id === v);
}

export function ideById(id: IdeId): Ide | null {
  return IDES.find((i) => i.id === id) ?? null;
}

export function ideName(id: IdeId): string {
  return IDES.find((i) => i.id === id)?.name ?? id;
}

/**
 * Where "Open in …" takes a session: a session that runs in Control Room to its console, tmux to Terminal, a session
 * in an IDE's terminal to that IDE, the rest to the Settings choice. One that sleeps, or runs in the background, has no
 * terminal: it gets a console here. One that claude.ai started has none either, and opens there.
 */
export type OpenTarget = { kind: "console" } | { kind: "tmux" } | { kind: "web" } | { kind: "ide"; ide: IdeId };

type Openable = { tmux: string | null; ide: IdeId | null; hosted?: boolean; asleep?: boolean; jobId?: string | null; served?: boolean };

export function openTarget(s: Openable, chosen: IdeId): OpenTarget {
  if (s.served) return { kind: "web" };
  if (s.hosted || s.asleep || (s.jobId && !s.tmux && !s.ide)) return { kind: "console" };
  if (s.tmux) return { kind: "tmux" };
  return { kind: "ide", ide: s.ide ?? chosen };
}

/** The words after "Open", "Answer" and "Reply": "in PyCharm", "in console", "on claude.ai". */
export function targetPlace(t: OpenTarget): string {
  if (t.kind === "web") return "on claude.ai";
  return `in ${t.kind === "console" ? "console" : t.kind === "tmux" ? "Terminal" : ideName(t.ide)}`;
}
