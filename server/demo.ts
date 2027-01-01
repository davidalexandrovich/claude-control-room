// The demo: the real UI with sample sessions (server/demo-data.ts). It reads nothing from this Mac and changes
// nothing; actions only move the sample sessions along. Run: npm run demo
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { isEffort, isMode, modeName, MODELS } from "../shared/claude.ts";
import { keyBetween } from "./order.ts";
import { byFolder, leadRefusal, movedFolder } from "../shared/folders.ts";
import { cleanFolder } from "./folders.ts";
import { ideName, isIdeId, openTarget, targetPlace } from "../shared/ides.ts";
import { withPrompt } from "../shared/prompts.ts";
import { withAgent } from "../shared/agents.ts";
import type { ActionResult, Connection, Session, Settings, Snapshot, WorktreeReport } from "../shared/types.ts";
import { phoneButton } from "../shared/phone.ts";
import { sleepRefusal, switchRefusal } from "../shared/state.ts";
import { demoClosePlan, DEMO_DEFAULT_COUNT, demoMemory, demoSnapshot, demoWorktrees } from "./demo-data.ts";
import { body, refusal, send, serveStatic } from "./http.ts";
import { cleanName } from "./names.ts";
import { sudoersLine } from "./power.ts";

export interface DemoRunning {
  port: number;
  url: string;
  stop: () => Promise<void>;
}

const NOT_HERE = "This is the demo. In the app, this button works for real.";

export async function startDemo(opts: { port?: number; sessions?: number } = {}): Promise<DemoRunning> {
  let snap: Snapshot = demoSnapshot(Date.now(), opts.sessions ?? DEMO_DEFAULT_COUNT);
  const scans = new Map<string, { reports: WorktreeReport[]; finishedAt: number }>();
  const listeners = new Set<(s: Snapshot) => void>();

  const publish = () => {
    snap = { ...snap, at: Date.now() };
    listeners.forEach((l) => l(snap));
  };
  const find = (pid: number) => snap.sessions.find((s) => s.pid === pid) ?? null;
  const update = (pid: number, change: (s: Session) => Partial<Session>) => {
    const sessions = snap.sessions.map((s) => (s.pid === pid ? { ...s, ...change(s) } : s));
    snap = { ...snap, sessions, memory: demoMemory(sessions) };
    publish();
  };
  const working = (detail: string) => (s: Session) => ({
    activity: { ...s.activity, kind: "working" as const, label: "Working", detail, tool: null, question: null, since: Date.now() },
  });
  const scanOf = (repo: string) => {
    let scan = scans.get(repo);
    if (!scan) scans.set(repo, (scan = { reports: demoWorktrees(repo, snap.sessions, Date.now()), finishedAt: Date.now() }));
    return scan;
  };
  const link = (id: string, change: Partial<Connection> | null) => {
    snap = { ...snap, connections: snap.connections.flatMap((c) => (c.id !== id ? [c] : change ? [{ ...c, ...change }] : [])) };
    publish();
  };
  /** A moment later it is connected, as in the app, unless you turned it off meanwhile. */
  const connects = (id: string) => {
    link(id, { state: "starting", since: Date.now(), detail: null, retryAt: null });
    setTimeout(() => {
      if (snap.connections.some((c) => c.id === id && c.state === "starting")) link(id, { state: "connected", since: Date.now(), memoryMb: 640 });
    }, 1500).unref();
  };
  const known = (repo: unknown) => typeof repo === "string" && snap.sessions.some((s) => s.git?.mainRoot === repo);

  async function sessionAction(pid: number, action: string, req: IncomingMessage): Promise<ActionResult | null> {
    const s = find(pid);
    if (!s) return { ok: false, message: "That session has ended" };
    switch (action) {
      case "approve":
        if (s.activity.kind !== "approval") return { ok: false, message: "Nothing to approve" };
        update(pid, working(s.activity.tool?.tool === "ExitPlanMode" ? "Starting step 1 of the plan" : (s.activity.detail ?? "Thinking…")));
        return { ok: true, message: "Approved" };
      case "reject":
        if (s.activity.kind !== "approval") return { ok: false, message: "Nothing to reject" };
        update(pid, (x) => ({ activity: { ...x.activity, kind: "idle", label: "Idle", detail: "You said no, so it stopped", tool: null, since: Date.now() } }));
        return { ok: true, message: "Rejected" };
      case "answer": {
        const option = s.activity.question?.options[(await body<{ option: number }>(req)).option];
        if (!option) return { ok: false, message: "Unknown answer" };
        update(pid, working("Thinking…"));
        return { ok: true, message: `Answered “${option.label}”` };
      }
      case "focus":
        return { ok: true, message: `In the app, this opens the session ${targetPlace(openTarget(s, snap.settings.ide))}.` };
      case "ide":
        return { ok: true, message: `In the app, this opens its folder in ${ideName(snap.settings.ide)}.` };
      case "close":
        snap = { ...snap, sessions: snap.sessions.filter((x) => x.pid !== pid) };
        publish();
        return { ok: true, message: `Closed “${s.name}”` };
      case "remote": {
        const phone = phoneButton(s);
        if (phone.does === "open") return { ok: true, message: "It is already on your phone." };
        if (phone.does === null) return { ok: false, message: phone.tip };
        update(pid, () => ({ remoteUrl: `https://claude.ai/code/session_demo${pid}`, remoteName: null, asleep: false }));
        return { ok: true, message: `On your phone now as “${s.name}”. Open the Claude app and tap Code.` };
      }
      case "dismiss":
        if (!s.activity.askedYou) return { ok: false, message: "It is not waiting for you now." };
        update(pid, (x) => ({ activity: { ...x.activity, askedYou: false, ask: null, label: "Idle", detail: "Done — ready for the next step" } }));
        return { ok: true, message: `“${s.name}” doesn't count as waiting for you now. Its next reply counts again.` };
      case "sleep": {
        const why = sleepRefusal(s);
        return { ok: false, message: why ?? NOT_HERE };
      }
      case "wake":
        update(pid, (x) => ({ asleep: false, memoryMb: 1180, activity: { ...x.activity, kind: "idle", label: "Idle", detail: "Done — ready for the next step", since: Date.now() } }));
        return { ok: true, message: "It is awake again." };
      case "rename": {
        const name = cleanName((await body<{ name?: unknown }>(req)).name);
        if (!name) return { ok: false, message: "Type a name first." };
        update(pid, () => ({ name, nameSource: "tab" as const }));
        return { ok: true, message: `Renamed to “${name}”` };
      }
      case "move":
        return { ok: false, message: "In the app, this continues the session in a console in Control Room." };
      case "account": {
        const dir = (await body<{ account?: unknown }>(req)).account;
        const to = snap.otherAccounts.find((a) => a.dir === dir) ?? null;
        if (dir !== "" && !to) return { ok: false, message: "That account is not in Settings any more." };
        const why = switchRefusal(s);
        if (why) return { ok: false, message: why };
        update(pid, () => ({ account: to && { label: to.label, dir: to.dir } }));
        const label = to?.label ?? snap.settings.defaultAccountLabel;
        return { ok: true, message: s.asleep ? `“${s.name}” is on ${label} now, and wakes up there.` : `“${s.name}” continues on ${label}.` };
      }
      case "place": {
        const b = await body<{ above?: unknown; below?: unknown }>(req);
        const keyOf = (other: unknown) => (typeof other === "number" && other !== pid ? (find(other)?.sortKey ?? null) : null);
        const sortKey = keyBetween(keyOf(b.above), keyOf(b.below), Date.now());
        snap = { ...snap, sessions: snap.sessions.map((x) => (x.pid === pid ? { ...x, sortKey } : x)).sort(byFolder(snap.folders)) };
        publish();
        return { ok: true, message: "Moved" };
      }
      case "folder": {
        const raw = (await body<{ folder?: unknown }>(req)).folder ?? null;
        const folder = raw === null ? null : cleanFolder(raw);
        if (raw !== null && !folder) return { ok: false, message: "Type a project name first." };
        const folders = folder && !snap.folders.includes(folder) ? [...snap.folders, folder] : snap.folders;
        snap = { ...snap, folders, sessions: snap.sessions.map((x) => (x.pid === pid ? { ...x, folder } : x)).sort(byFolder(folders)) };
        publish();
        return { ok: true, message: folder ? `Moved to “${folder}”` : `Taken out of “${s.folder}”` };
      }
      case "coordinate": {
        const on = (await body<{ on?: unknown }>(req)).on === true;
        const why = on ? leadRefusal(s, snap.sessions) : s.coordinates ? null : "It is not a coordinator.";
        if (why) return { ok: false, message: why };
        const sessions = snap.sessions.map((x) => (x.pid === pid ? { ...x, coordinates: on ? s.folder : null } : x)).sort(byFolder(snap.folders));
        snap = { ...snap, sessions, coordinated: snap.folders.filter((f) => sessions.some((x) => x.coordinates === f)) };
        publish();
        return { ok: true, message: on ? `“${s.name}” coordinates “${s.folder}” now.` : `“${s.name}” is not the coordinator of “${s.coordinates}” any more.` };
      }
      case "model": {
        const model = (await body<{ model?: unknown }>(req)).model;
        const m = MODELS.find((x) => x.id === model);
        if (!m) return { ok: false, message: "That is not a model name." };
        update(pid, () => ({ model: m.label, modelId: m.id }));
        return { ok: true, message: `Now on ${m.label}` };
      }
      case "effort": {
        const effort = (await body<{ effort?: unknown }>(req)).effort;
        if (!isEffort(effort)) return { ok: false, message: "That is not an effort level." };
        update(pid, () => ({ effort, effortIsDefault: false }));
        return { ok: true, message: `Effort set to ${effort}` };
      }
      case "mode": {
        const mode = (await body<{ mode?: unknown }>(req)).mode;
        if (!isMode(mode)) return { ok: false, message: "That is not a permission mode." };
        update(pid, () => ({ mode }));
        return { ok: true, message: `Mode set to ${modeName(mode)}` };
      }
    }
    return null;
  }

  async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const p = url.pathname;
    if (req.method === "GET" && p === "/api/snapshot") return send(res, 200, snap);
    if (req.method === "GET" && p === "/api/stream") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      const push = (s: Snapshot) => res.write(`event: snapshot\ndata: ${JSON.stringify(s)}\n\n`);
      push(snap);
      listeners.add(push);
      const ping = setInterval(() => res.write(": ping\n\n"), 15_000);
      req.on("close", () => {
        listeners.delete(push);
        clearInterval(ping);
      });
      return;
    }
    let m = /^\/api\/sessions\/(\d+)\/(chat|close-plan)$/.exec(p);
    if (req.method === "GET" && m) {
      const s = find(Number(m[1]));
      if (m[2] === "chat") return send(res, 200, { chat: s?.chat ?? [] });
      return send(res, 200, s ? demoClosePlan(s, snap.sessions, Date.now()) : null);
    }
    if (req.method === "GET" && p === "/api/worktrees") {
      const repo = url.searchParams.get("repo");
      if (!known(repo)) return send(res, 404, { ok: false, message: "Unknown repo" });
      const scan = scanOf(repo!);
      return send(res, 200, { repo, running: false, done: scan.reports.length, total: scan.reports.length, reports: scan.reports, startedAt: scan.finishedAt, finishedAt: scan.finishedAt });
    }
    if (req.method !== "POST") return send(res, 404, { ok: false, message: "Not found" });

    m = /^\/api\/sessions\/(\d+)\/(approve|reject|answer|focus|ide|close|remote|rename|move|account|model|effort|mode|place|folder|coordinate|sleep|wake|dismiss)$/.exec(p);
    if (m) {
      const out = await sessionAction(Number(m[1]), m[2], req);
      return send(res, out ? 200 : 404, out ?? { ok: false, message: "Unknown action" });
    }
    switch (p) {
      case "/api/visible":
        return send(res, 200, { ok: true, message: "Seen" });
      case "/api/memory/free":
        return send(res, 200, { ok: true, message: "In the app, this puts every idle session to sleep and says how much memory that frees." });
      case "/api/update/check":
        return send(res, 200, snap.update);
      case "/api/update/run":
        return send(res, 200, { ok: false, message: "In the app, this pulls the new commits, builds Control Room again and restarts it." });
      case "/api/sessions/new": {
        const { folder } = await body<{ folder?: unknown }>(req);
        const into = typeof folder === "string" ? `, in your project “${folder}”` : "";
        return send(res, 200, { ok: false, message: `In the app, this starts Claude Code in the folder you pick${into}, with a console here.` });
      }
      case "/api/connections/new": {
        const b = await body<{ cwd?: unknown; account?: unknown; worktrees?: unknown; folder?: unknown }>(req);
        const cwd = typeof b.cwd === "string" ? b.cwd.trim().replace(/\/+$/, "") : "";
        if (!cwd.startsWith("/") && !cwd.startsWith("~")) return send(res, 200, { ok: false, message: "Pick a folder that exists." });
        const name = cwd.split("/").at(-1);
        const had = snap.connections.find((c) => c.cwd === cwd);
        if (had && had.state !== "off") return send(res, 200, { ok: false, message: `${name} is connected already.`, id: had.id });
        const id = had?.id ?? randomUUID().slice(0, 8);
        const account = snap.otherAccounts.find((a) => a.dir === b.account);
        const c: Connection = {
          id,
          console: `crp-${id}`,
          cwd,
          account: account ? { label: account.label, dir: account.dir } : null,
          worktrees: b.worktrees !== false,
          folder: typeof b.folder === "string" && snap.folders.includes(b.folder) ? b.folder : null,
          state: "starting",
          since: Date.now(),
          detail: null,
          retryAt: null,
          sessions: [],
          memoryMb: null,
        };
        snap = { ...snap, connections: [...snap.connections.filter((x) => x.id !== id), c] };
        connects(id);
        return send(res, 200, { ok: true, message: `Connecting ${name}…`, id });
      }
      case "/api/connections": {
        const b = await body<{ id?: unknown; on?: unknown; remove?: unknown }>(req);
        const c = snap.connections.find((x) => x.id === b.id);
        if (!c) return send(res, 200, { ok: false, message: "That folder is not in the list any more." });
        const name = c.cwd.split("/").at(-1);
        if (b.on === true) {
          connects(c.id);
          return send(res, 200, { ok: true, message: `Connecting ${name}…` });
        }
        // Its sessions stop with it.
        snap = { ...snap, sessions: snap.sessions.filter((s) => !c.sessions.includes(s.pid)) };
        link(c.id, b.remove === true ? null : { state: "off", since: Date.now(), sessions: [], memoryMb: null });
        return send(res, 200, { ok: true, message: b.remove === true ? `Took ${name} off the list` : `Disconnected ${name}` });
      }
      case "/api/news/refresh":
        // A short pretend run: the sample picks stay.
        snap = { ...snap, news: { ...snap.news, running: true } };
        publish();
        setTimeout(() => {
          snap = { ...snap, news: { ...snap.news, running: false, issue: snap.news.issue && { ...snap.news.issue, at: Date.now() } } };
          publish();
        }, 3000);
        return send(res, 200, { ok: true, message: "Reading today's AI news. It takes a few minutes." });
      case "/api/folders/new": {
        const name = cleanFolder((await body<{ name?: unknown }>(req)).name);
        if (!name) return send(res, 200, { ok: false, message: "Type a project name first." });
        if (snap.folders.includes(name)) return send(res, 200, { ok: false, message: `There is a “${name}” already.` });
        snap = { ...snap, folders: [...snap.folders, name] };
        publish();
        return send(res, 200, { ok: true, message: `Made “${name}”` });
      }
      case "/api/folders": {
        const b = await body<{ name?: unknown; rename?: unknown; remove?: unknown; shift?: unknown; before?: unknown }>(req);
        const name = typeof b.name === "string" && snap.folders.includes(b.name) ? b.name : null;
        if (!name) return send(res, 200, { ok: false, message: "That project is gone." });
        let folders = snap.folders;
        let to: string | null = name;
        if (b.rename !== undefined) {
          to = cleanFolder(b.rename);
          if (!to) return send(res, 200, { ok: false, message: "Type a project name first." });
          folders = folders.includes(to) ? folders.filter((f) => f !== name) : folders.map((f) => (f === name ? to! : f));
        } else if (b.remove === true) {
          [folders, to] = [folders.filter((f) => f !== name), null];
        } else if (b.shift === -1 || b.shift === 1) {
          const at = folders.indexOf(name);
          const next = at + b.shift;
          if (next >= 0 && next < folders.length) {
            folders = [...folders];
            [folders[at], folders[next]] = [folders[next], folders[at]];
          }
        } else if (b.before === null || typeof b.before === "string") {
          folders = movedFolder(folders, name, b.before);
        }
        // Its coordinator goes along, unless it joins a project that has one.
        const lead = to !== name && snap.sessions.some((x) => x.coordinates === to) ? null : to;
        const moved = snap.sessions.map((x) => ({ ...x, folder: x.folder === name ? to : x.folder, coordinates: x.coordinates === name ? lead : x.coordinates }));
        snap = { ...snap, folders, coordinated: folders.filter((f) => moved.some((x) => x.coordinates === f)), sessions: moved.sort(byFolder(folders)) };
        publish();
        return send(res, 200, { ok: true, message: "Done" });
      }
      case "/api/terminal": {
        const { account } = await body<{ account?: unknown }>(req);
        const folder = (typeof account === "string" && snap.settings.accountFolders[account]) || snap.settings.terminalFolder;
        return send(res, 200, { ok: true, message: `In the app, this opens a terminal here, in ${folder}.` });
      }
      case "/api/settings": {
        const b = await body<Partial<Settings> & { savePrompt?: { id?: unknown; title?: unknown; text?: unknown; model?: unknown; effort?: unknown; mode?: unknown }; removePrompt?: unknown; addAgent?: { label?: unknown; command?: unknown }; removeAgent?: unknown; accountFolder?: { account?: unknown; folder?: unknown } }>(req);
        const patch: Partial<Settings> = {};
        for (const key of ["notifications", "sounds", "aiSummaries", "includeIdePanel", "news"] as const) {
          if (typeof b[key] === "boolean") patch[key] = b[key];
        }
        if (typeof b.inactiveAfterMinutes === "number" && b.inactiveAfterMinutes >= 5) patch.inactiveAfterMinutes = b.inactiveAfterMinutes;
        if (typeof b.sleepAfterMinutes === "number") patch.sleepAfterMinutes = b.sleepAfterMinutes;
        if (Array.isArray(b.skipMcpServers)) patch.skipMcpServers = b.skipMcpServers.filter((n) => typeof n === "string");
        if (typeof b.newsAccount === "string") patch.newsAccount = b.newsAccount;
        if (b.layout === "fit" || b.layout === "comfortable" || b.layout === "focus") patch.layout = b.layout;
        if (isIdeId(b.ide)) patch.ide = b.ide;
        if (typeof b.terminalFolder === "string" && b.terminalFolder.trim()) patch.terminalFolder = b.terminalFolder.trim();
        if (b.accountFolder && typeof b.accountFolder.account === "string") {
          const { [b.accountFolder.account]: _, ...rest } = snap.settings.accountFolders;
          const folder = typeof b.accountFolder.folder === "string" ? b.accountFolder.folder.trim() : "";
          patch.accountFolders = folder ? { ...rest, [b.accountFolder.account]: folder } : rest;
        }
        let message = "Saved";
        if (b.savePrompt) {
          const r = withPrompt(snap.settings.prompts, b.savePrompt, () => randomUUID().slice(0, 8));
          if ("error" in r) return send(res, 200, { ok: false, message: r.error });
          patch.prompts = r.prompts;
          message = `Saved “${r.saved.title}”`;
        }
        if (typeof b.removePrompt === "string") {
          patch.prompts = snap.settings.prompts.filter((p) => p.id !== b.removePrompt);
          message = "Prompt deleted";
        }
        if (b.addAgent) {
          const r = withAgent(snap.settings.agents, b.addAgent, () => randomUUID().replaceAll("-", "").slice(0, 8));
          if ("error" in r) return send(res, 200, { ok: false, message: r.error });
          patch.agents = r.agents;
          message = `Added ${r.agents[r.agents.length - 1].label}`;
          const a = r.agents[r.agents.length - 1];
          snap = { ...snap, setup: { ...snap.setup, agents: [...snap.setup.agents, { id: a.id, label: a.label, installed: true, takesPrompt: a.command.includes("{prompt}") }] } };
        }
        if (typeof b.removeAgent === "string") {
          patch.agents = snap.settings.agents.filter((a) => a.id !== b.removeAgent);
          snap = { ...snap, setup: { ...snap.setup, agents: snap.setup.agents.filter((a) => a.id !== b.removeAgent) } };
          message = "Agent removed";
        }
        snap = { ...snap, settings: { ...snap.settings, ...patch } };
        publish();
        return send(res, 200, { ok: true, message });
      }
      case "/api/power": {
        const on = (await body<{ on: boolean }>(req)).on === true;
        snap = { ...snap, power: { ...snap.power, sleepDisabled: on } };
        publish();
        return send(res, 200, { ok: true, message: on ? "This Mac stays awake" : "This Mac sleeps normally again" });
      }
      case "/api/power/sudoers":
        return send(res, 200, { ok: true, message: sudoersLine("you") });
      case "/api/worktrees/scan": {
        const repo = (await body<{ repo: string }>(req)).repo;
        if (!known(repo)) return send(res, 404, { ok: false, message: "Unknown repo" });
        scanOf(repo).finishedAt = Date.now();
        return send(res, 200, { ok: true, message: "Scanning" });
      }
      case "/api/worktrees/remove":
      case "/api/worktrees/prune": {
        const b = await body<{ repo: string; paths?: string[] }>(req);
        if (!known(b.repo)) return send(res, 404, { ok: false, message: "Unknown repo" });
        const scan = scanOf(b.repo);
        const gone = (r: WorktreeReport) => (p.endsWith("prune") ? r.verdict === "gone" : (b.paths ?? []).includes(r.path));
        const n = scan.reports.filter(gone).length;
        scan.reports = scan.reports.filter((r) => !gone(r));
        return send(res, 200, { ok: true, message: `${p.endsWith("prune") ? "Pruned" : "Deleted"} ${n} (only in the demo)` });
      }
    }
    return send(res, 200, { ok: true, message: NOT_HERE });
  }

  let port = 0;
  const server = createServer((req, res) => {
    const refused = refusal(req, port);
    if (refused) return send(res, 403, { ok: false, message: refused });
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
    const work = url.pathname.startsWith("/api/") ? handleApi(req, res, url) : serveStatic(res, url.pathname);
    work.catch((err: Error) => {
      if (!res.headersSent) send(res, 500, { ok: false, message: err.message });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(opts.port ?? Number(process.env.CONTROL_ROOM_DEMO_PORT ?? 4318), "127.0.0.1", () => resolve());
  });
  port = (server.address() as AddressInfo).port;
  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    stop: async () => {
      server.closeAllConnections();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const running = await startDemo({ sessions: Number(process.env.CONTROL_ROOM_DEMO_SESSIONS) || undefined });
  console.log(`The Control Room demo runs at ${running.url} (sample sessions only; Ctrl+C stops it)`);
}
