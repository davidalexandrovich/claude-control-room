import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join, sep } from "node:path";
import type { IdeId } from "../shared/ides.ts";
import type { AccountRef, Activity, ChatLine, OtherAccount, Session, Snapshot, StatusKind, Summary } from "../shared/types.ts";
import { currentAccount } from "./account.ts";
import { homeDir, homes, projectsDir } from "./homes.ts";
import { deriveActivity, lastReply, type Reading } from "./activity.ts";
import { asleepFiles, dropSleeper, sleeperOf, wakingIn } from "./asleep.ts";
import { claimsOf, repoClaims } from "./claims.ts";
import { connectionList, folderOfConnection, followConnections, type Served, servedSessions } from "./connections.ts";
import { publicSettings, settings } from "./config.ts";
import { gitInfo, workingGit } from "./git.ts";
import { ghReady, openSince, prByNumber, prForBranch, refreshRepo } from "./github.ts";
import { type HostedPane, hostedName, hostedPanes, isAgentName, isConnectionName, isTerminalName, screenLines, tmuxReady } from "./hosted.ts";
import { agentActivity, allAgents } from "../shared/agents.ts";
import { isSettled } from "../shared/state.ts";
import { agentChoices } from "./agents.ts";
import { agentUsages } from "./agent-usage.ts";
import { byFolder } from "../shared/folders.ts";
import { isDismissed } from "./dismissed.ts";
import { carryFolder, coordinates, coordinatorOf, folderNames, folderOf, moveCoordinator, setFolder } from "./folders.ts";
import { ideOf, installedIdes, noteConnectedIdes } from "./ide.ts";
import { mcpServers } from "./mcp.ts";
import { childrenOf, measureMemory, memoryOf, memoryState } from "./memory.ts";
import { pace } from "./pace.ts";
import { HOME, SUMMARIZER_CWD } from "./paths.ts";
import { powerState } from "./power.ts";
import { basename, isAlive, isClaudeComm, processTable, sleep, type ProcRow } from "./proc.ts";
import { nameOnPhone } from "./phone-names.ts";
import { madeUpName, phoneName, remoteUrl } from "./remote.ts";
import { oneProcessEach, readJobs, readSessionFiles, type SessionFile } from "./session-files.ts";
import { findStoryId, shortcutReady, story as storyFor } from "./shortcut.ts";
import { defaultEffort, latestUsages, readPermission, readTap, statusLineState } from "./statusline.ts";
import { maybeSummarize, storedSummary, storedVerdict, ticketName } from "./summaries.ts";
import { keepPlace, sortKey, usedAt } from "./order.ts";
import { newsState } from "./news.ts";
import { updateState } from "./update.ts";
import { pickName, savedName, saveName, tabName } from "./names.ts";
import { modelName, readTranscript, type TranscriptState } from "./transcript.ts";
import { withPrompt } from "./typing.ts";
import { bridgeConnected, helperState, terminalName, windowFor } from "./vscode.ts";

function encodeProjectDir(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

const transcriptPaths = new Map<string, { path: string | null; at: number }>();

/**
 * The conversation file, in the projects folder of the session's account. The first message writes it, in the folder
 * named after the session's own, so that one is looked at each time. The look through all the others runs now and then,
 * or at once with `fresh`.
 */
export async function findTranscript(sessionId: string, cwd: string, account: AccountRef | null, fresh = false): Promise<string | null> {
  const projects = projectsDir(homeDir(account));
  // One found in another account's folder is the copy the session left there when it changed accounts.
  const known = transcriptPaths.get(sessionId);
  const hit = known?.path && !known.path.startsWith(projects + sep) ? undefined : known;
  if (hit?.path && existsSync(hit.path)) return hit.path;
  const direct = join(projects, encodeProjectDir(cwd), `${sessionId}.jsonl`);
  let found: string | null = existsSync(direct) ? direct : null;
  if (!found) {
    if (hit && !fresh && Date.now() - hit.at < 20_000) return null;
    try {
      for (const dir of await readdir(projects)) {
        const p = join(projects, dir, `${sessionId}.jsonl`);
        if (existsSync(p)) {
          found = p;
          break;
        }
      }
    } catch {
      /* no projects dir */
    }
  }
  transcriptPaths.set(sessionId, { path: found, at: Date.now() });
  return found;
}

// A mode set from Control Room shows at once; the transcript only records a mode with the next message.
const setModes = new Map<string, { mode: string; at: number }>();

export function noteMode(sessionId: string, mode: string): void {
  setModes.set(sessionId, { mode, at: Date.now() });
}

function modeOf(sessionId: string, t: TranscriptState | null): string | null {
  const set = setModes.get(sessionId);
  if (set && set.at > (t?.modeAt ?? 0)) return set.mode;
  return t?.mode ?? null;
}

/** The IDE whose terminal runs the process; null when tmux, a terminal app or nothing known comes first. */
function hostIde(pid: number, procs: Map<number, ProcRow>): IdeId | null {
  let cur = procs.get(pid);
  for (let i = 0; i < 8 && cur; i++) {
    const comm = cur.comm;
    const ide = ideOf(comm);
    if (ide) return ide;
    if (/tmux/.test(basename(comm)) || /Terminal\.app|iTerm|Ghostty|WezTerm|kitty|Warp/i.test(comm)) return null;
    cur = procs.get(cur.ppid);
  }
  return null;
}

function fallbackSummary(input: { story: string | null; note: string | null; title: string | null; firstPrompt: string | null }): Summary {
  const firstSentence = (s: string) => {
    const t = s.replace(/\s+/g, " ").trim();
    const m = /^(.{20,160}?[.!?])(\s|$)/.exec(t);
    return m ? m[1] : t.length > 160 ? `${t.slice(0, 159)}…` : t;
  };
  if (input.story) return { headline: input.story, now: null, source: "story", updatedAt: null };
  if (input.note) return { headline: firstSentence(input.note), now: null, source: "claim", updatedAt: null };
  if (input.title) return { headline: input.title, now: null, source: "title", updatedAt: null };
  if (input.firstPrompt) return { headline: firstSentence(input.firstPrompt), now: null, source: "prompt", updatedAt: null };
  return { headline: "No task description yet", now: null, source: "none", updatedAt: null };
}

const PROCS_MS = 15_000; // the table of processes is read this often while the same sessions run
const CHECKING_MS = 20_000; // haiku has read a reply by then; after it, the words of the reply decide

/** A conversation that moved to the background goes on under a new id: its name, folder and place come along. */
async function carryOver(was: string, now: string): Promise<void> {
  const [name, taken] = await Promise.all([savedName(was), savedName(now)]);
  if (name && !taken) await saveName(now, name);
  await carryFolder(was, now);
  await moveCoordinator(was, now);
  keepPlace(was, now);
}

const PREVIEW_LINES = 8;
const SCREEN_LINES = 14; // of a terminal, for its tile

// A terminal at its prompt runs only the shell; anything else in front is a command you started.
const SHELLS = /^-?(zsh|bash|sh|fish|nu|login)$/;

/** The turn is over: its reply is there to read. */
const isOver = (kind: StatusKind) => kind === "idle" || kind === "inactive" || kind === "background";

/** The status in haiku's own question. What Control Room makes of the last reply stays out, or haiku would only agree. */
function statusForSummary(a: Activity): string {
  if (!isOver(a.kind)) return `${a.label}${a.detail ? ` — ${a.detail}` : ""}`;
  return a.kind === "background" ? "Its turn is over, but it goes on by itself" : "Its turn is over";
}

/** Which of its replies you can say doesn't need you: the last one, or what Claude Code itself says it needs. */
export function replyKey(f: SessionFile, t: TranscriptState | null): number {
  return lastReply(t)?.at ?? f.statusUpdatedAt ?? 0;
}

function sumOf(parts: (number | null)[]): number | null {
  const known = parts.filter((p) => p !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

export class Monitor {
  snapshot: Snapshot | null = null;
  private listeners = new Set<(s: Snapshot) => void>();
  private lastJson = "";
  private prevStatus = new Map<string, string>();
  private transcripts = new Map<number, TranscriptState>();
  private effortDefaults = new Map<string, string | null>(); // by config folder
  private effortReadAt = 0;
  private ticking = false;
  procs = new Map<number, ProcRow>();
  private procsFor = ""; // the processes of sessions that table was read for
  private procsAt = 0;
  files = new Map<number, SessionFile>();
  private carried = new Set<string>(); // session ids that got the name and folder of their terminal's old one
  private hosted: HostedPane[] = []; // tmux sessions on Control Room's own server
  private served = new Map<number, Served>(); // the sessions that claude.ai started here, by pid
  private placed = new Set<string>(); // the ones of those that were put in their connection's folder, or left out of it
  private startedAt = Date.now();
  private commands = new Map<string, { command: string | null; since: number }>(); // what each terminal runs, since when
  // What each agent's screen showed, when it last moved, since when it has been moving, and whether it has worked yet.
  private screens = new Map<string, { text: string; changedAt: number; movingSince: number; worked: boolean }>();

  subscribe(fn: (s: Snapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  transcriptOf(pid: number): TranscriptState | null {
    return this.transcripts.get(pid) ?? null;
  }

  isLiveClaude = (pid: number): boolean => {
    const p = this.procs.get(pid);
    return !!p && isClaudeComm(p.comm) && isAlive(pid);
  };

  /**
   * Every process. ps walks them all, so it runs only when a session came or went, and now and then besides. In
   * between, a session's own process id tells whether it still runs.
   */
  private async readProcs(files: SessionFile[]): Promise<Map<number, ProcRow>> {
    const key = [...new Set(files.flatMap((f) => [f.pid, f.workPid]))].sort((a, b) => a - b).join();
    if (key === this.procsFor && Date.now() - this.procsAt < PROCS_MS) return this.procs;
    const table = await processTable();
    // When ps can't answer, the last table stands, so the sessions don't all vanish for a tick and come back.
    if (!table) return this.procs;
    this.procsFor = key;
    this.procsAt = Date.now();
    await noteConnectedIdes(table, homes().map((h) => h.dir));
    return table;
  }

  /** A tick that starts after now. Every action ends with it: a tick that already runs may have read what was before. */
  async fresh(): Promise<void> {
    while (this.ticking) await sleep(50);
    await this.tick();
  }

  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      await this.collect();
    } finally {
      this.ticking = false;
    }
  }

  private async collect(): Promise<void> {
    const cfg = settings();
    // Asked every time: a terminal there has no session file to tell of it. When tmux can't answer, the last answer
    // stands, so a console stays open.
    const askedAt = Date.now();
    const [files, jobs, hosted] = await Promise.all([readSessionFiles(), readJobs(), hostedPanes()]);
    this.hosted = hosted ?? this.hosted;
    const procs = await this.readProcs(files);
    this.procs = procs;
    const all = homes();
    if (Date.now() - this.effortReadAt > 60_000) {
      this.effortDefaults = new Map(await Promise.all(all.map(async (h) => [h.dir, await defaultEffort(h.dir)] as const)));
      this.effortReadAt = Date.now();
    }
    await followConnections(hosted, askedAt);
    this.served = await servedSessions(files, procs, this.hosted);
    const running = oneProcessEach(
      files
        // The program that serves claude.ai runs in a tmux session here. Its sessions name that one, but have no
        // terminal: what is typed there goes to the program.
        .map((f) => (this.served.has(f.pid) ? { ...f, tmux: null } : f))
        .filter((f) => {
          const p = procs.get(f.pid);
          if (!p || !isClaudeComm(p.comm)) return false;
          if (f.cwd.startsWith(SUMMARIZER_CWD)) return false;
          if (this.served.has(f.pid)) return true;
          if (isConnectionName(f.tmux ?? "")) return false; // that program itself
          if (f.kind !== "interactive" && !(f.kind === "bg" && f.jobId)) return false;
          return f.entrypoint === "cli" || (cfg.includeIdePanel && f.entrypoint === "claude-vscode");
        }),
    );
    // One that sleeps has no process, but keeps its tile. Once it runs again, wherever you woke it, it is awake.
    for (const f of running) {
      const slept = sleeperOf(f.sessionId);
      if (slept && Math.max(f.startedAt, f.workStartedAt ?? 0) > slept.sleptAt) void dropSleeper(f.sessionId).catch(() => {});
    }
    const live = [...running, ...asleepFiles(running, jobs, Date.now())].map((f) => {
      // A session in the background has no terminal of its own; the console that shows it here is named after it. One
      // that wakes up has its console at once: Claude Code may ask how to go on before it starts.
      const shownIn = f.tmux ? null : f.jobId ? `cr-${f.jobId}` : wakingIn(f.sessionId);
      return shownIn && this.hosted.some((p) => p.name === shownIn) ? { ...f, tmux: shownIn } : f;
    });
    // /clear starts a new conversation in the same process: it stays in the folder it was in.
    for (const f of live) {
      const was = this.files.get(f.pid)?.sessionId;
      if (was && was !== f.sessionId) {
        void carryFolder(was, f.sessionId).catch(() => {});
        void moveCoordinator(was, f.sessionId).catch(() => {});
      }
      if (f.wasSessionId && !this.carried.has(f.sessionId)) {
        this.carried.add(f.sessionId);
        await carryOver(f.wasSessionId, f.sessionId).catch(() => {});
      }
    }
    // One that claude.ai started goes in its connection's folder, once: you may take it out again.
    for (const f of running) {
      const connection = this.served.get(f.pid)?.connection;
      if (!connection || this.placed.has(f.sessionId)) continue;
      this.placed.add(f.sessionId);
      const folder = folderOfConnection(connection);
      if (folder && !folderOf(f.sessionId) && f.startedAt > this.startedAt - 60_000) void setFolder(f.sessionId, folder).catch(() => {});
    }
    this.files = new Map(live.map((f) => [f.pid, f]));
    for (const pid of [...this.transcripts.keys()]) if (!this.files.has(pid)) this.transcripts.delete(pid);

    void measureMemory(running.map((f) => f.workPid)).catch(() => {});
    const children = childrenOf(procs);
    const terminals = this.hosted.filter((p) => isTerminalName(p.name));
    const agents = this.hosted.filter((p) => isAgentName(p.name));
    for (const name of [...this.commands.keys()]) if (!terminals.some((p) => p.name === name)) this.commands.delete(name);
    for (const name of [...this.screens.keys()]) if (!agents.some((p) => p.name === name)) this.screens.delete(name);
    const sessions = await Promise.all([
      ...live.map((f) => this.buildSession(f, procs, children).catch(() => null)),
      ...terminals.map((p) => this.buildTerminal(p).catch(() => null)),
      ...agents.map((p) => this.buildAgent(p).catch(() => null)),
    ]);
    // By folder; in each, the one you used last comes first, or where you dropped it. Claude's own work does not count,
    // so the order holds still while sessions run.
    const folders = folderNames();
    const list = sessions
      .filter((s): s is Session => s !== null)
      // Each connected folder has one ready for your first message. Before that there is nothing to see in it.
      .filter((s) => !(s.served && isSettled(s) && !s.chat.length && !s.firstPrompt && !this.files.get(s.pid)?.promptedAt))
      .sort(byFolder(folders));
    const byConnection = new Map<string, number[]>();
    for (const s of list) {
      const id = this.served.get(s.pid)?.connection;
      if (id) byConnection.set(id, [...(byConnection.get(id) ?? []), s.pid]);
    }
    const connections = connectionList(this.hosted, children, byConnection);
    // What a connection uses includes its sessions.
    const others = list.filter((s) => !connections.some((c) => c.sessions.includes(s.pid)));

    const [usages, statusLines] = await Promise.all([latestUsages(all), Promise.all(all.map((h) => statusLineState(h.dir)))]);
    const connection = statusLines[0];
    const otherAccounts: OtherAccount[] = all.slice(1).map((h, i) => ({
      ...currentAccount(h.dir),
      ...h.account!,
      usage: usages[i + 1],
      connected: statusLines[i + 1].statusLine === "installed" && statusLines[i + 1].hooks,
    }));
    const windows = bridgeConnected();
    const [agentList, agentUsage, servers] = await Promise.all([agentChoices(), agentUsages(), mcpServers(all.map((h) => h.dir))]);
    const snapshot: Snapshot = {
      at: Date.now(),
      sessions: list,
      usage: usages[0],
      agentUsage,
      account: currentAccount(),
      otherAccounts,
      folders,
      coordinated: folders.filter((f) => coordinatorOf(f)),
      connections,
      power: powerState(),
      memory: memoryState(sumOf([...others, ...connections].map((s) => s.memoryMb)), running.map((f) => f.workPid), children),
      setup: {
        statusLine: connection.statusLine,
        hooks: connection.hooks,
        links: connection.links,
        vscodeHelper: helperState(),
        vscodeWindows: windows,
        ides: installedIdes(),
        tmuxReady: tmuxReady(),
        ghReady: ghReady(),
        shortcutReady: shortcutReady(),
        agents: agentList,
        mcpServers: servers,
      },
      settings: publicSettings(),
      update: updateState(),
      news: newsState(),
    };
    this.snapshot = snapshot;
    const json = JSON.stringify({ ...snapshot, at: 0 });
    if (json !== this.lastJson) {
      this.lastJson = json;
      for (const fn of this.listeners) fn(snapshot);
    }
  }

  private async buildSession(f: SessionFile, procs: Map<number, ProcRow>, children: Map<number, number[]>): Promise<Session> {
    const cfg = settings();
    const proc = procs.get(f.pid);
    const tap = await readTap(f.sessionId);
    // The status line's note of it is from before, when the session changed accounts and has not drawn one since.
    const noted = tap?.transcriptPath?.startsWith(projectsDir(homeDir(f.account)) + sep) && existsSync(tap.transcriptPath) ? tap.transcriptPath : null;
    const path = noted ?? (await findTranscript(f.sessionId, f.cwd, f.account));
    const t = path ? await readTranscript(path) : null;
    if (t) this.transcripts.set(f.pid, t);
    const cwd = tap?.cwd ?? t?.cwd ?? f.cwd;
    // Its branch and changed files move while it works; while it rests, only by what you do in the folder yourself.
    const git = await workingGit(cwd, t?.recentFolders ?? [], f.asleep ? 5 * 60_000 : pace(f.status === "busy" ? 15_000 : 45_000));
    const shellPid = proc?.ppid ?? 0;
    const tab = tabName(terminalName(shellPid));
    const saved = await savedName(f.sessionId);
    const served = this.served.get(f.pid) ?? null;

    let pr = null;
    if (git?.remote) {
      const slug = `${git.remote.owner}/${git.remote.name}`;
      refreshRepo(slug, pace(60_000));
      const isMain = !git.branch || git.branch === "main" || git.branch === "master";
      // Sessions in one checkout share its branch, so its PR goes only to the session that made, committed or pushed
      // that branch. A worktree has one session; its PR counts unless it was done before the session started.
      const branchPr = isMain ? null : (prForBranch(slug, git.branch) ?? (tap?.pr ? prByNumber(slug, tap.pr.number) : null));
      const worked = !!git.branch && !!t?.workedBranches.includes(git.branch);
      pr = worked ? branchPr : git.isWorktree ? openSince(branchPr, f.startedAt) : null;
      if (!pr && t?.prLink && t.prLink.repo.toLowerCase() === slug.toLowerCase()) pr = prByNumber(slug, t.prLink.number);
    }
    // Work it did in another folder, the latest first: that folder's branch has its PR.
    for (const dir of [...(t?.workedFolders ?? [])].reverse()) {
      if (pr) break;
      const there = await gitInfo(dir, pace(60_000));
      if (!there?.remote || !there.branch || there.branch === "main" || there.branch === "master") continue;
      const slug = `${there.remote.owner}/${there.remote.name}`;
      refreshRepo(slug, pace(60_000));
      pr = prForBranch(slug, there.branch);
    }

    const reg = git ? await repoClaims(git.mainRoot, this.isLiveClaude) : null;
    const claims = claimsOf(reg, [f.pid, f.workPid], [f.sessionId, ...(f.wasSessionId ? [f.wasSessionId] : [])]);
    const userChat = t ? t.chat.filter((c) => c.role === "user").map((c) => c.text).join("\n") : null;
    const storyId = findStoryId([
      git?.branch,
      ...claims.map((c) => c.note),
      tab,
      saved,
      t?.agentName,
      t?.aiTitle,
      t?.firstPrompt,
      t?.lastPrompt,
      userChat,
    ]);
    const story = storyFor(storyId);

    const now = Date.now();
    const file = f.broken ? await withPrompt(f, t?.workedAt ?? 0) : f;
    const ask = file.status === "waiting" ? await readPermission(f.sessionId) : null;
    const reply = lastReply(t);
    const verdict = cfg.aiSummaries && reply ? await storedVerdict(f.sessionId, reply.at) : null;
    const read: Reading = {
      verdict,
      checking: cfg.aiSummaries && reply !== null && !reply.failed && verdict === null && now - reply.at < CHECKING_MS,
      dismissed: isDismissed(f.sessionId, replyKey(f, t)),
    };
    const activity = deriveActivity(file, t, now, cfg.inactiveAfterMinutes * 60_000, ask, read);
    const title = t?.agentName ?? tap?.sessionName ?? t?.aiTitle ?? null;
    const branch = git?.branch && !["main", "master"].includes(git.branch) ? git.branch : null;

    const fallback = fallbackSummary({ story: story?.name ?? null, note: claims[0]?.note ?? null, title, firstPrompt: t?.firstPrompt ?? null });
    const ai = cfg.aiSummaries ? await storedSummary(f.sessionId) : null;
    const summary = ai ?? fallback;
    // Only a story the session started on or is named after names it; one mentioned later in the chat may be a side note.
    const named = story && findStoryId([git?.branch, ...claims.map((c) => c.note), tab, saved, t?.agentName, t?.aiTitle, t?.firstPrompt]) === story.id;
    const ticket = named ? await ticketName(story, cfg.aiSummaries ? { account: f.account } : null) : null;
    const [name, nameSource] = pickName({
      tab,
      saved,
      // Its name on claude.ai, so you find it again there.
      custom: (served && !madeUpName(f.name) ? f.name : null) ?? t?.agentName ?? null,
      title,
      story: ticket,
      headline: ai?.headline ?? null,
      branch,
      folder: basename(cwd),
      prompted: Boolean(t?.firstPrompt),
    });

    const prev = this.prevStatus.get(f.sessionId);
    this.prevStatus.set(f.sessionId, activity.kind);
    const over = isOver(activity.kind);
    // A session at rest needs no new summary, but each last reply is read once: it may wait for you.
    if (cfg.aiSummaries && t && (activity.kind !== "inactive" || !ai || (reply && !verdict))) {
      void maybeSummarize(
        {
          sessionId: f.sessionId,
          account: f.account,
          basisAt: t.lastEntryAt ?? 0,
          status: statusForSummary(activity),
          title,
          story: story?.name ?? null,
          note: claims[0]?.note ?? null,
          firstPrompt: t.firstPrompt,
          recent: t.chat.slice(-14).map((c) => ({ role: c.role, text: c.text })),
          reply: over && reply && !reply.failed ? { text: reply.text, at: reply.at } : null,
        },
        { turnJustEnded: prev === "working" && over, working: activity.kind === "working" },
      ).catch(() => {});
    }

    const chat: ChatLine[] = t ? t.chat.slice(-PREVIEW_LINES) : [];
    const lastUsedAt = Math.max(f.startedAt, t?.lastPromptAt ?? 0, usedAt(f.sessionId));
    const effort = tap?.effort ?? ask?.effort ?? t?.effort ?? this.effortDefaults.get(homeDir(f.account)) ?? null;
    return {
      pid: f.pid,
      shellPid,
      sessionId: f.sessionId,
      name,
      nameSource,
      shortName: f.name ?? basename(cwd),
      cwd,
      startedAt: f.startedAt,
      lastActivityAt: Math.max(t?.lastEntryAt ?? 0, f.statusUpdatedAt ?? 0, f.updatedAt ?? 0) || f.startedAt,
      lastUsedAt,
      sortKey: sortKey(f.sessionId, lastUsedAt),
      folder: folderOf(f.sessionId),
      coordinates: coordinates(f.sessionId),
      activity,
      summary,
      firstPrompt: t?.firstPrompt ?? null,
      chat,
      git,
      pr,
      story,
      storyId,
      artifacts: [...(t?.artifacts ?? [])].reverse(),
      claims,
      model: tap?.model ?? modelName(t?.model ?? null),
      modelId: tap?.modelId ?? t?.model ?? null,
      effort,
      effortIsDefault: !tap?.effort && !ask?.effort && !t?.effort,
      mode: modeOf(f.sessionId, t),
      contextPercent: tap?.contextPercent ?? null,
      costUsd: tap?.costUsd ?? t?.costUsd ?? null,
      repoName: git ? basename(git.mainRoot) : basename(cwd),
      ide: f.tmux || served ? null : hostIde(f.pid, procs),
      vscodeLinked: windowFor(shellPid) !== null,
      transcriptPath: path,
      tmux: f.tmux,
      hosted: this.hosted.some((p) => p.name === hostedName(f.tmux)),
      remoteUrl: served?.url ?? remoteUrl(f.bridgeSessionId),
      remoteName: f.bridgeSessionId && !f.broken && !served ? phoneName(nameOnPhone(f.bridgeSessionId, f.name, t?.phone ?? null, Date.now() - f.startedAt), name, nameSource) : null,
      nameHeld: !served && t?.phone?.held === true,
      terminal: null,
      agent: null,
      account: f.account,
      asleep: f.asleep,
      jobId: f.jobId,
      served: served !== null,
      memoryMb: f.asleep ? null : memoryOf([f.pid, f.workPid], children),
    };
  }

  /**
   * Another coding agent, such as Codex: a terminal that runs it, with a status read off its screen. A screen that
   * moves is working; one that has stood still a few seconds is done for now, or waits for you.
   */
  private async buildAgent(p: HostedPane): Promise<Session> {
    const s = await this.buildTerminal(p);
    const now = Date.now();
    const text = s.terminal?.screen.join("\n") ?? "";
    const prev = this.screens.get(p.name);
    const moved = !prev || prev.text !== text;
    const changedAt = moved ? now : prev.changedAt;
    const movingSince = moved && prev && now - prev.changedAt < 4_000 ? prev.movingSince : moved ? now : prev.movingSince;
    // Drawing its first screen is not work: what it does after the first seconds is, or at once with a first message.
    const worked = (prev?.worked ?? false) || (moved && (now - p.createdAt > 8_000 || (!!p.prompt && !!prev)));
    this.screens.set(p.name, { text, changedAt, movingSince, worked });
    const a = agentActivity(changedAt, worked, now, settings().inactiveAfterMinutes * 60_000);
    const label = allAgents(settings().agents).find((t) => t.id === p.agent)?.label ?? (p.agent || "Agent");
    const folder = basename(p.cwd) || p.cwd;
    return {
      ...s,
      name: s.nameSource === "saved" ? s.name : `${label} · ${folder}`,
      lastActivityAt: changedAt,
      activity: { ...s.activity, kind: a.kind, label: a.label, since: a.kind === "working" ? movingSince : changedAt },
      summary: { ...s.summary, headline: p.prompt ? p.prompt.slice(0, 160) : s.summary.headline },
      firstPrompt: p.prompt || null,
      terminal: s.terminal && { ...s.terminal, command: label },
      agent: { id: p.agent, label },
    };
  }

  /** A terminal started here: a tile like a session's, with its screen in place of a conversation. */
  private async buildTerminal(p: HostedPane): Promise<Session> {
    const command = SHELLS.test(p.command) ? null : p.command || null;
    const prev = this.commands.get(p.name);
    const since = prev && prev.command === command ? prev.since : prev ? Date.now() : p.createdAt;
    this.commands.set(p.name, { command, since });
    const [git, saved, screen] = await Promise.all([gitInfo(p.cwd, 15_000), savedName(p.name), screenLines(p.name, SCREEN_LINES)]);
    const folder = p.cwd === HOME ? "~" : p.cwd.startsWith(`${HOME}/`) ? `~${p.cwd.slice(HOME.length)}` : p.cwd;
    const lastUsedAt = Math.max(p.createdAt, usedAt(p.name));
    return {
      pid: p.pid,
      shellPid: p.pid,
      sessionId: p.name,
      name: saved ?? (p.cwd === HOME ? "Terminal" : basename(p.cwd)),
      nameSource: saved ? "saved" : "folder",
      shortName: p.name,
      cwd: p.cwd,
      startedAt: p.createdAt,
      lastActivityAt: since,
      lastUsedAt,
      sortKey: sortKey(p.name, lastUsedAt),
      folder: folderOf(p.name),
      coordinates: null,
      activity: {
        kind: command ? "working" : "idle",
        since,
        label: command ? `Running ${command}` : "Ready",
        detail: null,
        tool: null,
        question: null,
        askedYou: false,
        ask: null,
        checking: false,
        resumes: false,
      },
      summary: { headline: folder, now: null, source: "none", updatedAt: null },
      firstPrompt: null,
      chat: [],
      git,
      pr: null,
      story: null,
      storyId: null,
      artifacts: [],
      claims: [],
      model: null,
      modelId: null,
      effort: null,
      effortIsDefault: true,
      mode: null,
      contextPercent: null,
      costUsd: null,
      repoName: git ? basename(git.mainRoot) : basename(p.cwd),
      ide: null,
      vscodeLinked: false,
      transcriptPath: null,
      tmux: p.name,
      hosted: true,
      remoteUrl: null,
      remoteName: null,
      nameHeld: false,
      terminal: { command, screen },
      agent: null,
      account: null,
      asleep: false,
      jobId: null,
      served: false,
      memoryMb: null,
    };
  }
}
