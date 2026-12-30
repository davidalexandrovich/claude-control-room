// Replies you said don't need you. Kept by session id with the time of the reply, in
// ~/.claude-control-room/dismissed.json: the session's next reply counts again.
import { join } from "node:path";
import { APP_DIR } from "./paths.ts";
import { MapFile } from "./store-file.ts";

const file = new MapFile<number>(join(APP_DIR, "dismissed.json"), (v): v is number => typeof v === "number" && Number.isFinite(v));

export function isDismissed(sessionId: string, replyAt: number): boolean {
  return file.get(sessionId) === replyAt;
}

export function dismiss(sessionId: string, replyAt: number): Promise<void> {
  return file.set(sessionId, replyAt);
}
