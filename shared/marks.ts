// Sessions marked to close together: which marks still count, and what the toast says once they are closed.

/** The marked sessions still running, in the list's order. A session that ended drops its mark. */
export function liveMarks(marked: readonly number[], pids: readonly number[]): number[] {
  return pids.filter((pid) => marked.includes(pid));
}

/**
 * The marks after a ⇧-click, as a file list takes one: every session from the anchor to the clicked one is marked, in
 * place of the stretch the last ⇧-click marked, so a second ⇧-click moves the far end. Marks made one by one stay.
 * `order` is the sessions as they show. No anchor on show: the clicked one alone.
 */
export function rangeMarks(
  order: readonly number[],
  marked: readonly number[],
  span: readonly number[],
  anchor: number | null,
  to: number,
): { marked: number[]; span: number[] } {
  const a = anchor === null ? -1 : order.indexOf(anchor);
  const b = order.indexOf(to);
  const next = a < 0 || b < 0 ? [to] : order.slice(Math.min(a, b), Math.max(a, b) + 1);
  return { marked: [...marked.filter((p) => !span.includes(p) && !next.includes(p)), ...next], span: next };
}

/** One line for all the closes: how many closed, and the first that did not, with why. */
export function closedSummary(total: number, failed: readonly string[]): string {
  if (failed.length === 0) return `Closed ${total} ${total === 1 ? "session" : "sessions"}`;
  const more = failed.length > 1 ? ` (and ${failed.length - 1} more)` : "";
  return `Closed ${total - failed.length} of ${total}. ${failed[0]}${more}`;
}
