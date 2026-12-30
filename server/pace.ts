// How often Control Room looks at things. Its windows say when they are on screen. While none is, nobody sees a branch
// or a pull request change, so those are read less often. The state of the sessions keeps its pace for the alerts.
const visible = new Map<string, boolean>(); // by window

export function setVisible(window: string, on: boolean): void {
  if (visible.has(window)) visible.set(window, on);
}

export function windowOpened(window: string, on: boolean): void {
  visible.set(window, on);
}

export function windowClosed(window: string): void {
  visible.delete(window);
}

export function isWatched(): boolean {
  return [...visible.values()].some(Boolean);
}

/** How old something may be before it is read again: `ms` while a window is on screen, four times that otherwise. */
export function pace(ms: number): number {
  return isWatched() ? ms : ms * 4;
}
