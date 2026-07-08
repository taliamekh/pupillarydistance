/**
 * PD core math (spec §5.3, §5.6) — pure geometry, no device knowledge.
 *
 * Roll handling: the Euclidean distance between iris centres is inherently
 * roll-correct (measuring along the true inter-ocular axis), so no explicit
 * de-rotation is needed for binocular PD. Monocular halves are measured along
 * that same axis from the facial midline.
 */
import type { Pt } from "./types";

/** Euclidean distance between the two iris centres, pixels. */
export function pdPx(left: Pt, right: Pt): number {
  return Math.hypot(right.x - left.x, right.y - left.y);
}

export function pdMm(left: Pt, right: Pt, mmPerPx: number): number {
  return pdPx(left, right) * mmPerPx;
}

/**
 * Least-squares fit of the (roughly vertical) facial midline as x = a + b·y.
 * Regressing x on y keeps the fit well-conditioned for near-vertical lines.
 * Returns null when the points don't span enough vertical range.
 */
export function fitMidline(points: Pt[]): { a: number; b: number } | null {
  const n = points.length;
  if (n < 2) return null;
  let sy = 0;
  let sx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of points) {
    sy += p.y;
    sx += p.x;
    syy += p.y * p.y;
    sxy += p.x * p.y;
  }
  const det = n * syy - sy * sy;
  // Degenerate when all points share ~the same y (should never happen for a
  // forehead→nose landmark set, but guard anyway).
  if (Math.abs(det) < 1e-6) return null;
  const b = (n * sxy - sx * sy) / det;
  const a = (sx - b * sy) / n;
  return { a, b };
}

export interface MonocularSplitPx {
  /** Distance from midline to the LEFT iris centre along the inter-ocular axis, px. */
  leftPx: number;
  rightPx: number;
}

/**
 * Monocular PD split (spec §5.6). Faces are asymmetric, so we measure each
 * eye's distance from the facial midline separately:
 *
 *  1. Fit the midline line through the vertical mid-face landmarks.
 *  2. Intersect it with the inter-ocular line (through both iris centres).
 *  3. Half-PDs are the distances from that intersection to each iris centre.
 *
 * This is fully roll-invariant: everything is measured along the actual
 * inter-ocular axis, not the image x-axis.
 */
export function monocularSplitPx(
  irisLeft: Pt,
  irisRight: Pt,
  midlinePoints: Pt[],
): MonocularSplitPx | null {
  const line = fitMidline(midlinePoints);
  if (!line) return null;

  // Inter-ocular line: P(t) = L + t·(R − L). Midline: x = a + b·y.
  const dx = irisRight.x - irisLeft.x;
  const dy = irisRight.y - irisLeft.y;
  // Solve L.x + t·dx = a + b·(L.y + t·dy)  →  t·(dx − b·dy) = a + b·L.y − L.x
  const denom = dx - line.b * dy;
  if (Math.abs(denom) < 1e-9) return null; // midline parallel to eye line — bogus frame
  const t = (line.a + line.b * irisLeft.y - irisLeft.x) / denom;

  // The intersection should sit between the eyes; allow a little slack for
  // genuinely asymmetric faces, reject nonsense fits.
  if (t < 0.15 || t > 0.85) return null;

  const span = Math.hypot(dx, dy);
  return { leftPx: t * span, rightPx: (1 - t) * span };
}
