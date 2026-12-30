/** "14:05", or "Fri 14:05" on another day, the way this Mac writes times. */
export function timeOfDay(at: number, now: number): string {
  const day = new Date(at);
  const time = day.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return day.toDateString() === new Date(now).toDateString() ? time : `${day.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** "640 MB", "1.4 GB" */
export function gigabytes(mb: number): string {
  return mb < 1000 ? `${Math.round(mb)} MB` : `${(mb / 1024).toFixed(1)} GB`;
}
