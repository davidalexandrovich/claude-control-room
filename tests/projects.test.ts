// Projects, which the code calls folders: a project's coordinator, kept through renames and /clear, what a coordinator
// and the other sessions of a project are told when they start, and who started a session there.
import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { Session } from "../shared/types.ts";

const home = mkdtempSync(join(tmpdir(), "cr-home-"));
process.env.HOME = home;

describe("projects", () => {
  it("keeps a folder's coordinator through /clear, a rename and a merge, and drops it with the folder", async () => {
    const f = await import("../server/folders.ts");
    await f.setFolder("lead", "Bugs");
    await f.setFolder("other", "Docs");
    await f.setCoordinator("Bugs", { sessionId: "lead", cwd: "/repo", account: null });
    expect([f.coordinates("lead"), f.coordinates("other")]).toEqual(["Bugs", null]);
    // Only a folder that exists gets one.
    await f.setCoordinator("Nowhere", { sessionId: "x", cwd: "/repo", account: null });
    expect(f.coordinatorOf("Nowhere")).toBeNull();

    await f.moveCoordinator("lead", "lead2");
    expect(f.coordinatorOf("Bugs")?.sessionId).toBe("lead2");
    await f.renameFolder("Bugs", "Bug sweep");
    expect([f.coordinatorOf("Bugs"), f.coordinates("lead2")]).toEqual([null, "Bug sweep"]);
    const saved = JSON.parse(readFileSync(join(home, ".claude-control-room", "folders.json"), "utf8"));
    expect(saved.coordinators).toEqual({ "Bug sweep": { sessionId: "lead2", cwd: "/repo", account: null, formerly: ["Bugs"] } });

    // It was told the first name, and still starts its threads with it.
    await f.renameFolder("Bug sweep", "Bug hunt");
    vi.resetModules();
    const again = await import("../server/folders.ts");
    expect(["Bugs", "Bug sweep", "Bug hunt", "Docs", "Nowhere"].map(again.folderNamed)).toEqual(["Bug hunt", "Bug hunt", "Bug hunt", "Docs", null]);
    // A project that has the name now comes first.
    await again.addFolder("Bugs");
    expect(again.folderNamed("Bugs")).toBe("Bugs");
    await again.removeFolder("Bugs");
    await again.renameFolder("Bug hunt", "Bug sweep");
    expect(again.coordinatorOf("Bug sweep")?.formerly).toEqual(["Bugs", "Bug hunt"]);

    // Joined to a folder with a coordinator of its own, that one stays.
    await again.setCoordinator("Docs", { sessionId: "other", cwd: "/docs", account: "/acct" });
    await again.renameFolder("Bug sweep", "Docs");
    expect(again.coordinatorOf("Docs")?.sessionId).toBe("other");
    await again.removeFolder("Docs");
    expect(again.coordinatorOf("Docs")).toBeNull();
  });

  it("remembers who started a session in its project, until you move it", async () => {
    let f = await import("../server/folders.ts");
    await f.setFolder("mine", "Shop", "you");
    await f.setFolder("task", "Shop", "coordinator");
    await f.setFolder("later", "Shop");
    vi.resetModules();
    f = await import("../server/folders.ts");
    const by = (...ids: string[]) => ids.map((id) => f.startedBy(id));
    expect(by("mine", "task", "later", "unknown")).toEqual(["you", "coordinator", null, null]);

    // It goes on under a new id, as after /clear: that one is in the project the same way. One in a project already stays there.
    await f.carryFolder("mine", "mine2");
    await f.setFolder("free", "Docs");
    await f.carryFolder("task", "free");
    expect([f.folderOf("mine2"), f.startedBy("mine2"), f.folderOf("free"), f.startedBy("free")]).toEqual(["Shop", "you", "Docs", null]);
    await f.carryFolder("unknown", "nowhere");
    expect(f.folderOf("nowhere")).toBeNull();

    await f.renameFolder("Shop", "Store");
    expect(by("mine", "task")).toEqual(["you", "coordinator"]);
    await f.setFolder("mine", "Docs");
    await f.removeFolder("Store");
    expect(by("mine", "task", "mine2")).toEqual([null, null, null]);
    await f.removeFolder("Docs");
  });

  it("lists a coordinator first in its folder", async () => {
    const { byFolder } = await import("../shared/folders.ts");
    const s = (pid: number, folder: string | null, sortKey: number, coordinates: string | null = null) => ({ pid, folder, sortKey, startedAt: 0, coordinates }) as Session;
    const sorted = [s(1, "A", 900), s(2, "A", 10, "A"), s(3, null, 50), s(4, "B", 5, "A")].sort(byFolder(["A", "B"]));
    expect(sorted.map((x) => x.pid)).toEqual([2, 1, 4, 3]);
  });

  it("starts a coordinator with its prompt and its one allowed command, and a thread in a worktree", async () => {
    const hosted = await import("../server/hosted.ts");
    const p = await import("../server/projects.ts");
    const tools = p.coordinatorTools("/app/start-thread.sh");
    expect(tools).toEqual(["Bash(/app/start-thread.sh:*)"]);
    const prompt = p.coordinatorPrompt("Bugs", "/app/start-thread.sh");
    expect(prompt).toContain(`/app/start-thread.sh <<'JSON'`);
    expect(prompt).toContain(`"thread":"Bugs"`);
    const args = hosted.newSessionArgs("cr-0a1b2c3d", { cwd: "/repo", prompt: "fix the bugs", appendSystemPrompt: prompt, allowedTools: tools });
    const claude = args.slice(args.indexOf("claude", args.indexOf("-lic") + 2));
    expect(claude).toEqual(["claude", "--append-system-prompt", prompt, "--allowed-tools", tools.join(","), "--", "fix the bugs"]);

    const thread = hosted.newSessionArgs("cr-0a1b2c3d", { cwd: "/repo", prompt: "-fix", worktree: "checkout-flake", appendSystemPrompt: p.threadPrompt("Bugs", "storefront-2a") });
    expect(thread.slice(-4)).toEqual(["--worktree", "checkout-flake", "--", "-fix"]);
    expect(p.threadPrompt("Bugs", "storefront-2a")).toContain(`SendMessage (to: "storefront-2a")`);
    // One you start yourself talks with you, and reports what it finished.
    const yours = p.memberPrompt("Bugs", "storefront-2a");
    expect(yours).toContain(`When you finish a task, tell the coordinator with SendMessage (to: "storefront-2a")`);
    expect(yours).toContain("ask the user when you need a decision");

    for (const ok of ["checkout-flake", "fix_1.2"]) expect(hosted.isWorktreeName(ok)).toBe(true);
    for (const bad of ["", "-x", "a b", "../up", "a/b", "x".repeat(61), 7]) expect(hosted.isWorktreeName(bad)).toBe(false);
    expect((await hosted.startSession({ cwd: home, worktree: "a b" })).message).toMatch(/worktree name/);
  });

  it("lets a session that has work of its own become the coordinator, and keep that work", async () => {
    const p = await import("../server/projects.ts");
    // One line and not long, or Claude Code takes it for text you pasted.
    const told = p.promotion('My "big" folder', "/app/start-thread.sh");
    expect(told).not.toContain("\n");
    expect(told.length).toBeLessThan(700);
    expect(told).toContain(String.raw`/app/start-thread.sh this JSON on stdin: {"thread":"My \"big\" folder","cwd":`);
    const own = /That work, and what the user told you before, stay as they are/;
    const handsOver = /You don't do the project's work yourself/;
    const [usual, promoted] = [p.coordinatorPrompt("Bugs", "/s"), p.coordinatorPrompt("Bugs", "/s", true)];
    expect([own.test(usual), handsOver.test(usual), own.test(promoted), handsOver.test(promoted)]).toEqual([false, true, true, false]);

    // Its next start, also after a restart of Control Room, still knows that.
    let f = await import("../server/folders.ts");
    await f.setFolder("busy", "Shop");
    await f.setCoordinator("Shop", { sessionId: "busy", cwd: "/repo", account: null, promoted: true });
    vi.resetModules();
    f = await import("../server/folders.ts");
    expect(f.coordinatorOf("Shop")).toEqual({ sessionId: "busy", cwd: "/repo", account: null, promoted: true });
    const again = await import("../server/projects.ts");
    expect(await again.roleOf("busy", null)).toEqual({ appendSystemPrompt: again.coordinatorPrompt("Shop", again.THREAD_SCRIPT, true), allowedTools: again.coordinatorTools() });
    expect(await again.roleOf("another", null)).toEqual({});
  });

  it("says why a session can't become the coordinator", async () => {
    const { leadRefusal } = await import("../shared/folders.ts");
    const s = (more: Partial<Session>) => ({ name: "Cart", folder: "Shop", coordinates: null, terminal: null, served: false, asleep: false, ...more }) as Session;
    const why = (more: Partial<Session>, others: Session[] = []) => leadRefusal(s(more), others);
    expect(why({})).toBeNull();
    expect(why({ folder: null })).toBe("Put it in a project first.");
    expect(why({ asleep: true })).toBe("It sleeps. Wake it first.");
    expect(why({ coordinates: "Shop" })).toBe("It coordinates “Shop” already.");
    for (const other of [{ terminal: {} as Session["terminal"] }, { served: true }]) expect(why(other)).toMatch(/^Only a Claude Code session/);
    const lead = s({ name: "Lead", coordinates: "Shop" });
    expect(why({}, [lead])).toBe("“Lead” is the coordinator of “Shop” already.");
    expect(why({ folder: "Docs" }, [lead])).toBeNull();
  });

  it("writes a thread script that reads Control Room's port each time", async () => {
    const p = await import("../server/projects.ts");
    const { mkdir } = await import("node:fs/promises");
    await mkdir(join(home, ".claude-control-room"), { recursive: true });
    await p.writeThreadScript();
    const text = readFileSync(p.THREAD_SCRIPT, "utf8");
    expect(text).toContain(join(home, ".claude-control-room", "bridge.json"));
    expect(text).toContain("/api/sessions/new");
    expect(statSync(p.THREAD_SCRIPT).mode & 0o111).toBeTruthy();
  });
});
