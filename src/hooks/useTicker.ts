import { useEffect, useState } from "react";

// One shared interval per frame rate. Ambient animations (waveform, idle
// dots) are driven from here at a low fps instead of running at the display
// refresh rate: an always-on overlay must not keep the GPU busy at 144 Hz.

type Sub = (t: number) => void;
const clocks = new Map<number, { id: number; subs: Set<Sub> }>();

/** Calls `sub` with the performance clock in seconds, `fps` times per second; returns the unsubscribe. */
export function subscribeTicker(fps: number, sub: Sub) {
  let c = clocks.get(fps);
  if (!c) {
    const subs = new Set<Sub>();
    const id = window.setInterval(() => {
      const t = performance.now() / 1000;
      subs.forEach((s) => s(t));
    }, 1000 / fps);
    c = { id, subs };
    clocks.set(fps, c);
  }
  c.subs.add(sub);
  return () => {
    c!.subs.delete(sub);
    if (c!.subs.size === 0) {
      window.clearInterval(c!.id);
      clocks.delete(fps);
    }
  };
}

/** Seconds (performance clock), updated `fps` times per second while `active`. */
export function useTicker(fps: number, active = true) {
  const [t, setT] = useState(() => performance.now() / 1000);
  useEffect(() => (active ? subscribeTicker(fps, setT) : undefined), [fps, active]);
  return t;
}
