import { useEffect, useRef } from "react";
import { subscribeTicker } from "../hooks/useTicker";

const SPEED = [5.1, 6.7, 4.3, 7.4, 5.8, 6.2];
const PHASE = [0.0, 1.7, 3.1, 0.9, 2.4, 4.0];

/** Height (0..1) of bar `i` at time `t` seconds: two summed sines, irregular but smooth. */
export function barLevel(i: number, t: number): number {
  return (
    0.28 +
    0.72 *
      Math.abs(
        0.6 * Math.sin(t * SPEED[i % 6] + PHASE[i % 6]) +
          0.4 * Math.sin(t * SPEED[(i + 3) % 6] * 0.53 + PHASE[(i + 2) % 6]),
      )
  );
}

/**
 * "Voice" bars. Driven by the shared 20 fps clock (see useTicker), writing
 * the bar transforms directly instead of re-rendering through React.
 * Flat and calm when the agent is waiting.
 */
export function Waveform({
  color,
  active = true,
  height = 14,
  bars = 5,
}: {
  color: string;
  active?: boolean;
  height?: number;
  bars?: number;
}) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) return;
    const spans = Array.from(root.current?.children ?? []) as HTMLElement[];
    return subscribeTicker(20, (t) => {
      spans.forEach((s, i) => (s.style.transform = `scaleY(${barLevel(i, t).toFixed(3)})`));
    });
  }, [active, bars]);
  const t0 = performance.now() / 1000;
  return (
    <div ref={root} className="flex items-center gap-[2.5px]" style={{ height }} aria-hidden>
      {Array.from({ length: bars }).map((_, i) => (
        <span
          key={i}
          className="block w-[3px] rounded-full"
          style={{
            background: color,
            height,
            transform: `scaleY(${(active ? barLevel(i, t0) : 0.22).toFixed(3)})`,
            opacity: active ? 1 : 0.55,
          }}
        />
      ))}
    </div>
  );
}
