import { alertsFor } from "../../../shared/alerts.ts";
import { needsYou } from "../../../shared/state.ts";
import type { Snapshot } from "../../../shared/types.ts";
import { isShell, setState } from "../store.ts";
import { native } from "./native.ts";

let audio: AudioContext | null = null;

function bell(ctx: AudioContext, freq: number, at: number, length: number, gain: number): void {
  // A sine with a quiet octave above it reads as a soft bell rather than a beep.
  for (const [mult, level] of [
    [1, gain],
    [2, gain * 0.18],
  ] as const) {
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * mult;
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(level, at + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(amp).connect(ctx.destination);
    osc.start(at);
    osc.stop(at + length + 0.05);
  }
}

export type Chime = "attention" | "done";

export function playChime(kind: Chime): void {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const t = audio.currentTime + 0.03;
    if (kind === "attention") {
      bell(audio, 659.25, t, 0.45, 0.16);
      bell(audio, 987.77, t + 0.16, 0.7, 0.14);
    } else {
      bell(audio, 783.99, t, 0.4, 0.1);
      bell(audio, 523.25, t + 0.13, 0.75, 0.1);
    }
  } catch {
    /* no audio device */
  }
}

/** Browsers only start audio after a click; this unlocks it on the first one. */
export function unlockAudioOnce(): void {
  const unlock = () => {
    audio ??= new AudioContext();
    void audio.resume();
    window.removeEventListener("pointerdown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
}

function showNotification(title: string, body: string, pid: number): void {
  if (typeof Notification === "undefined") return;
  const fire = () => {
    const n = new Notification(title, { body, silent: true, tag: `cr-${pid}` });
    n.onclick = () => {
      native?.focusWindow();
      window.focus();
      setState({ drawer: pid, selected: pid });
    };
  };
  if (Notification.permission === "granted") fire();
  else if (Notification.permission !== "denied") void Notification.requestPermission().then((p) => p === "granted" && fire());
}

const ended = new Set<string>(); // sessions whose turn just ended, until it is clear whether they need you

/** Compares two snapshots, and raises a desktop notice and a chime for what changed. */
export function alertOnChange(prev: Snapshot | null, next: Snapshot): void {
  const cfg = next.settings;
  const alerts = alertsFor(prev, next, ended);
  for (const a of alerts) if (cfg.notifications && (a.tone === "attention" || !document.hasFocus())) showNotification(a.title, a.body, a.pid);
  if (alerts.length && cfg.sounds) playChime(alerts.some((a) => a.tone === "attention") ? "attention" : "done");
  // The number on the app's icon is the one of the Needs you tab.
  const waiting = next.sessions.filter((s) => !isShell(s) && needsYou(s));
  native?.setBadge(waiting.length, waiting.map((s) => ({ pid: s.pid, name: s.name, label: s.activity.ask ?? s.activity.label })));
}
