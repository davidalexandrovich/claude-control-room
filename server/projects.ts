// A folder run as a project: one coordinator session splits the work into threads, each a session of its own in the
// folder, often on a branch of its own. Like Projects on claude.ai, but local. Coordinator and threads talk with Claude
// Code's own SendMessage, by the names ListAgents shows; Control Room only starts them and tells each who the other is.
import { chmod, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { coordinatorOf, coordinates } from "./folders.ts";
import type { StartOptions } from "./hosted.ts";
import { APP_DIR, BRIDGE_FILE } from "./paths.ts";

/** The script a coordinator starts threads with: the thread as JSON on stdin, Control Room's answer as JSON on stdout. */
export const THREAD_SCRIPT = join(APP_DIR, "start-thread.sh");

// The port is read each time from the file the server writes when it starts, so a coordinator outlives a restart.
const SCRIPT_TEXT = `#!/bin/sh
# Written by Control Room for project coordinators. Changes are overwritten.
# Starts a thread: the JSON body comes on stdin, Control Room's answer goes to stdout.
port=$(sed -n 's/.*"port": *\\([0-9][0-9]*\\).*/\\1/p' ${shellQuote(BRIDGE_FILE)})
if [ -z "$port" ]; then echo '{"ok":false,"message":"Control Room is not running."}'; exit 1; fi
exec curl -sS --max-time 60 -X POST -H 'X-Control-Room: 1' -H 'Content-Type: application/json' --data-binary @- "http://127.0.0.1:$port/api/sessions/new"
`;

function shellQuote(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

export async function writeThreadScript(): Promise<void> {
  await writeFile(THREAD_SCRIPT, SCRIPT_TEXT);
  await chmod(THREAD_SCRIPT, 0o755);
}

/** The one command a coordinator runs without asking you: its thread script. */
export function coordinatorTools(script = THREAD_SCRIPT): string[] {
  return [`Bash(${script}:*)`];
}

/** What a coordinator of the folder starts with. `promoted`: it had work of its own before it got the role. */
export function leadOptions(folder: string, promoted = false): Pick<StartOptions, "appendSystemPrompt" | "allowedTools"> {
  return { appendSystemPrompt: coordinatorPrompt(folder, THREAD_SCRIPT, promoted), allowedTools: coordinatorTools() };
}

/** The same for a session that continues: nothing, unless it is a coordinator. */
export function roleOf(sessionId: string): Pick<StartOptions, "appendSystemPrompt" | "allowedTools"> {
  const folder = coordinates(sessionId);
  return folder ? leadOptions(folder, coordinatorOf(folder)?.promoted) : {};
}

const thread = (folder: string, prompt: string) => JSON.stringify({ thread: folder, cwd: "/absolute/path/to/the/repo", prompt, worktree: "short-task-name" });

/**
 * Pure: the message that tells a session it is the coordinator from now on, since a system prompt is only read at the
 * start. One line, as you would type it: Claude Code takes several lines, or a long one, for text you pasted.
 */
export function promotion(folder: string, script = THREAD_SCRIPT): string {
  return [
    `I made you the coordinator of my Control Room folder "${folder}".`,
    "Your own work and what we agreed stay as they are, and there is nothing to do right now.",
    `New: for a task of its own, you can start a session in the folder. Give ${script} this JSON on stdin: ${thread(folder, "the whole task")}`,
    `In the answer, "shortName" is its name for SendMessage. It tells you when it is done or stuck.`,
  ].join(" ");
}

const COORDINATES = "You don't do the project's work yourself. You split it into tasks, start a thread for each task, follow the threads, and keep the user up to date.";
const PROMOTED =
  "The user gave you this role while you had work of your own. That work, and what the user told you before, stay as they are. For a task that fits a session of its own, start a thread, and follow it. Sessions that are in the folder but are no threads of yours keep their own work. You reach them with SendMessage too.";

/** Pure: what a coordinator is told on top of Claude Code's own system prompt. Static, so it never goes stale. */
export function coordinatorPrompt(folder: string, script = THREAD_SCRIPT, promoted = false): string {
  return [
    `You are the coordinator of the project "${folder}" in Control Room, an app that shows every Claude Code session on the user's Mac.`,
    `${promoted ? PROMOTED : COORDINATES} A thread is a Claude Code session of its own, in the same Control Room folder.`,
    "",
    "To start a thread, run this command, with the JSON on one line:",
    `${script} <<'JSON'`,
    thread(folder, "The task, complete and on its own."),
    "JSON",
    `- thread: always "${folder}".`,
    "- cwd: an absolute path to a folder that exists.",
    "- prompt: the whole task. A thread has none of your context, so say everything it needs: the goal, the files, what done means.",
    "- worktree: a short name. The thread then works in a git worktree and branch of its own, so threads don't overwrite each other's changes. Leave it out only for a task that changes no files, or a folder that is not a git repository.",
    '- Optional: model ("opus", "sonnet", "haiku"), effort ("low" to "max") and mode ("auto", "manual", "acceptEdits", "plan"). Left out, Claude Code\'s defaults apply.',
    'The answer is JSON. On success, "shortName" is the thread\'s name for SendMessage.',
    "",
    "Threads message you with SendMessage when they finish, get stuck or need a decision. Steer a thread with SendMessage to its name. ListAgents lists the sessions that run, with their names and status.",
    "If you were restarted, your name may have changed: send your current name to the threads that still run, so their reports reach you.",
    "The user sees every thread in Control Room, and approves its tools there. When a thread needs the user, say so in one line; don't repeat what the thread said.",
    "Keep one task per thread. Don't start two threads that change the same files. Don't merge pull requests unless the user asks.",
  ].join("\n");
}

/** Pure: what a thread is told on top of Claude Code's own system prompt. */
export function threadPrompt(folder: string, coordinator: string): string {
  return [
    `You are a thread of the project "${folder}" in Control Room. The project's coordinator is the Claude Code session named "${coordinator}".`,
    `When you finish your task, get stuck, or need a decision, tell the coordinator with SendMessage (to: "${coordinator}"): what you did, the branch and pull request if there is one, and what is still open. Keep it short.`,
    "If the coordinator is not listed by ListAgents any more, tell the user instead.",
  ].join("\n");
}
