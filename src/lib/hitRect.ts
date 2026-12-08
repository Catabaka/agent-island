// Computes the interactive (non-click-through) region reported to Rust.
//
// Two invariants prevent hover feedback loops ("jitter"):
//  1. The region always starts at the window's top edge (y = 0). The capsule
//     sits 6 px below it, so a cursor slammed against the top of the screen
//     would otherwise be "outside" the expanded capsule -> collapse -> the
//     reveal strip catches it again -> expand -> ... forever.
//  2. With auto-hide on, the region always contains the reveal strip, so it
//     never shrinks out from under the cursor while the capsule animates
//     from the 6 px sliver to its expanded size.

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Strip at the top edge that reveals an auto-hidden island (CSS px). */
export const REVEAL_STRIP = { w: 260, h: 14 };

export function computeHitRect(shell: Rect, autoHide: boolean): Rect {
  let left = shell.x;
  let right = shell.x + shell.width;
  let bottom = shell.y + shell.height;
  if (autoHide) {
    const cx = shell.x + shell.width / 2;
    left = Math.min(left, cx - REVEAL_STRIP.w / 2);
    right = Math.max(right, cx + REVEAL_STRIP.w / 2);
    bottom = Math.max(bottom, REVEAL_STRIP.h);
  }
  return { x: left, y: 0, width: right - left, height: bottom };
}
