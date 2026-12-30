// The MCP servers in your own Claude Code settings that run on this Mac. Claude Code starts each of them again in every
// session, and that is most of the memory a session uses. Settings can leave some out of the sessions started here.
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { CLAUDE_DIR, HOME } from "./paths.ts";

const READ_MS = 5 * 60_000;
const read = new Map<string, { at: number; mtime: number; names: string[] }>(); // by file

/** Pure: the names of the servers with a command to run, from ~/.claude.json. One with only a URL runs elsewhere. */
export function localServers(text: string): string[] {
  try {
    const servers = (JSON.parse(text) as { mcpServers?: Record<string, { command?: unknown }> }).mcpServers;
    return Object.entries(servers ?? {})
      .filter(([, s]) => typeof s?.command === "string")
      .map(([name]) => name);
  } catch {
    return [];
  }
}

/** By config folder: the usual account keeps the list next to ~/.claude, any other one in its folder. */
export async function mcpServers(dirs: string[]): Promise<string[]> {
  const all = await Promise.all(dirs.map((dir) => namesIn(dir === CLAUDE_DIR ? join(HOME, ".claude.json") : join(dir, ".claude.json"))));
  return [...new Set(all.flat())].sort((a, b) => a.localeCompare(b));
}

async function namesIn(file: string): Promise<string[]> {
  const hit = read.get(file);
  if (hit && Date.now() - hit.at < READ_MS) return hit.names;
  try {
    const mtime = (await stat(file)).mtimeMs;
    const names = hit?.mtime === mtime ? hit.names : localServers(await readFile(file, "utf8"));
    read.set(file, { at: Date.now(), mtime, names });
    return names;
  } catch {
    // No such file, or it is being written: what it said last still holds.
    read.set(file, { at: Date.now(), mtime: 0, names: hit?.names ?? [] });
    return hit?.names ?? [];
  }
}
