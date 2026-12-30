import { readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * A small map kept in a JSON file of ~/.claude-control-room. It is read on first use, so a process that never asks
 * (the demo) reads nothing from this Mac. Writes go one after another, each to a file of its own that then takes the
 * place of the old one, so a crash can't leave half a file.
 */
export class MapFile<T> {
  private map: Map<string, T> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private path: string;
  private valid: (value: unknown) => value is T;
  private keep: number;

  /** `keep` is how many entries stay, the newest. */
  constructor(path: string, valid: (value: unknown) => value is T, keep = 500) {
    this.path = path;
    this.valid = valid;
    this.keep = keep;
  }

  private load(): Map<string, T> {
    if (this.map) return this.map;
    this.map = new Map();
    try {
      const raw = JSON.parse(readFileSync(this.path, "utf8")) as Record<string, unknown>;
      for (const [id, v] of Object.entries(raw ?? {})) if (this.valid(v)) this.map.set(id, v);
    } catch {
      /* none yet */
    }
    return this.map;
  }

  get(id: string): T | undefined {
    return this.load().get(id);
  }

  entries(): [string, T][] {
    return [...this.load()];
  }

  /** Sets an entry, or removes it with null. Resolves once it is on disk. */
  set(id: string, value: T | null): Promise<void> {
    const map = this.load();
    const had = map.delete(id);
    if (value === null && !had) return Promise.resolve();
    if (value !== null) map.set(id, value);
    for (const old of map.keys()) {
      if (map.size <= this.keep) break;
      map.delete(old);
    }
    const write = async () => {
      await mkdir(dirname(this.path), { recursive: true });
      const tmp = `${this.path}.tmp`;
      await writeFile(tmp, JSON.stringify(Object.fromEntries(map), null, 2) + "\n");
      await rename(tmp, this.path);
    };
    this.writing = this.writing.then(write, write);
    return this.writing;
  }
}
