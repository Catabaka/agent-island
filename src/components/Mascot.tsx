import { useTicker } from "../hooks/useTicker";
import type { MascotState } from "../lib/appearance";

const INK = "#0B0B0C";
const CONFETTI = ["#FFB224", "#3DD68C", "#5EB1EF", "#FF6369", "#C084FC", "#F2F2F4"];

/**
 * A tiny code-drawn character (pure SVG, no image assets). Like the waveform it
 * is driven by the shared low-fps clock, so it costs about as much as the
 * waveform it replaces instead of animating at the display refresh rate.
 *
 *   typing   - head bobs, hands tap a keyboard
 *   thinking - eyes look up, a thought bubble fills dot by dot
 *   waiting  - amber, blinks, a bouncing "?"
 *   done     - happy eyes and a confetti burst
 *   error    - x x eyes, still
 */
export function Mascot({
  state,
  color,
  size = 22,
  animate = true,
}: {
  state: MascotState;
  color: string;
  size?: number;
  animate?: boolean;
}) {
  const live = animate && state !== "error";
  const t = useTicker(12, live);
  const head = state === "waiting" ? "#FFB224" : state === "error" ? "#FF6369" : color;
  // Blink for ~0.15 s every 3.2 s (not while celebrating or broken).
  const blink = live && state !== "done" && t % 3.2 < 0.15;
  const bob = state === "typing" ? (Math.floor(t * 8) % 2) * 0.7 : state === "waiting" ? Math.sin(t * 3) * 0.6 : 0;
  const w = (size * 32) / 22;

  return (
    <svg width={w} height={size} viewBox="0 0 32 22" overflow="visible" aria-hidden className="shrink-0">
      {/* Behind the head, so the pieces pop out from it. */}
      {state === "done" && <Confetti t={t} />}
      <g transform={`translate(0 ${bob.toFixed(2)})`}>
        <rect x={5} y={2.5} width={18} height={15} rx={6.5} fill={head} />
        <Eyes state={state} blink={blink} />
        <Mouth state={state} />
      </g>
      {state === "typing" && <Keyboard t={t} color={head} />}
      {state === "thinking" && <Bubble t={t} />}
      {state === "waiting" && (
        <text
          x={27.5}
          y={11 + Math.sin(t * 5) * 1.6}
          textAnchor="middle"
          fontSize={11}
          fontWeight={800}
          fill="#FFB224"
          fontFamily="system-ui, sans-serif"
        >
          ?
        </text>
      )}
    </svg>
  );
}

function Eyes({ state, blink }: { state: MascotState; blink: boolean }) {
  if (state === "done") {
    // ^ ^
    return (
      <g fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
        <path d="M9.6 10.2l1.5-1.6 1.5 1.6" />
        <path d="M15.4 10.2l1.5-1.6 1.5 1.6" />
      </g>
    );
  }
  if (state === "error") {
    return (
      <g stroke={INK} strokeWidth={1.4} strokeLinecap="round">
        <path d="M9.9 8.2l2.2 2.2M12.1 8.2l-2.2 2.2" />
        <path d="M15.9 8.2l2.2 2.2M18.1 8.2l-2.2 2.2" />
      </g>
    );
  }
  // Typing looks down at the keys, thinking looks up and to the side.
  const dx = state === "thinking" ? 1 : 0;
  const dy = state === "thinking" ? -1.4 : state === "typing" ? 0.8 : 0;
  const h = blink ? 0.5 : 3;
  return (
    <g fill={INK}>
      <rect x={10.2 + dx} y={9.3 + dy - h / 2} width={1.9} height={h} rx={0.95} />
      <rect x={15.9 + dx} y={9.3 + dy - h / 2} width={1.9} height={h} rx={0.95} />
    </g>
  );
}

function Mouth({ state }: { state: MascotState }) {
  const p = {
    typing: "M12.6 13.6h2.8",
    thinking: "M13.2 13.9h2",
    waiting: "M12.8 14.2q1.2-1 2.4 0",
    done: "M11.8 13q2.2 2.4 4.4 0",
    error: "M12.4 14.3q1.6-1.2 3.2 0",
  }[state];
  return <path d={p} fill="none" stroke={INK} strokeWidth={1.3} strokeLinecap="round" />;
}

function Keyboard({ t, color }: { t: number; color: string }) {
  const f = Math.floor(t * 8);
  const lit = f % 5;
  return (
    <g>
      <rect x={3} y={19} width={22} height={2.6} rx={1.3} fill="rgba(255,255,255,0.22)" />
      {[0, 1, 2, 3, 4].map((i) => (
        <rect
          key={i}
          x={5.2 + i * 3.9}
          y={19.7}
          width={2.4}
          height={1.2}
          rx={0.6}
          fill={i === lit ? "#fff" : "rgba(255,255,255,0.35)"}
        />
      ))}
      {/* Hands tap alternately. */}
      <circle cx={9} cy={f % 2 ? 18.2 : 17.2} r={1.7} fill={color} />
      <circle cx={19} cy={f % 2 ? 17.2 : 18.2} r={1.7} fill={color} />
    </g>
  );
}

function Bubble({ t }: { t: number }) {
  const n = Math.floor(t * 2.5) % 4; // 0..3 dots
  return (
    <g fill="#F2F2F4">
      <circle cx={24} cy={4.5} r={1} opacity={n >= 1 ? 0.9 : 0.25} />
      <circle cx={27} cy={3} r={1.3} opacity={n >= 2 ? 0.9 : 0.25} />
      <circle cx={30.4} cy={1.4} r={1.6} opacity={n >= 3 ? 0.9 : 0.25} />
    </g>
  );
}

function Confetti({ t }: { t: number }) {
  const period = 1.6;
  return (
    <g>
      {CONFETTI.map((c, i) => {
        // Each piece flies out from the head on its own phase, then fades.
        const p = ((t / period + i / CONFETTI.length) % 1 + 1) % 1;
        const a = -Math.PI / 2 + (i - (CONFETTI.length - 1) / 2) * 0.55;
        const r = 7 + p * 10;
        const x = 14 + Math.cos(a) * r * 1.25;
        const y = 9 + Math.sin(a) * r * 0.7 + p * p * 7;
        return (
          <rect
            key={i}
            x={x - 1.3}
            y={y - 0.8}
            width={2.6}
            height={1.6}
            rx={0.5}
            fill={c}
            opacity={(1 - p * p).toFixed(2)}
            transform={`rotate(${(p * 360 + i * 40).toFixed(0)} ${x.toFixed(2)} ${y.toFixed(2)})`}
          />
        );
      })}
    </g>
  );
}
