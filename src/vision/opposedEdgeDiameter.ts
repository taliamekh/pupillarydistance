/**
 * Stable diameter measurement from two opposed visible rim sections.
 *
 * This deliberately does not reconstruct a free ellipse from a partial arc.
 * Each accepted observation is a direct edge-to-edge caliper measurement
 * through the Hough seed. Nearby angles must agree on diameter and centre;
 * fingertip boundaries therefore form isolated, rejected candidates.
 */
import type { Gray, Pt } from "../engine/types";

export interface OpposedEdgeDiameterFit {
  centerLocal: Pt;
  diameterPx: number;
  fitResidual: number;
  pairCount: number;
  axisAngleDeg: number;
}

interface RayHit {
  radius: number;
  strength: number;
}

interface PairCandidate {
  axis: number;
  angleDeg: number;
  diameter: number;
  midpoint: Pt;
  strength: number;
}

const AXES = 36;
const MIN_PAIRS = 3;
const MIN_AXIS_SPAN_DEG = 10;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function bilinear(gray: Gray, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x >= gray.width - 1 || y >= gray.height - 1) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const i = y0 * gray.width + x0;
  const a = gray.data[i] * (1 - fx) + gray.data[i + 1] * fx;
  const b = gray.data[i + gray.width] * (1 - fx) + gray.data[i + gray.width + 1] * fx;
  return a * (1 - fy) + b * fy;
}

/** Keep several peaks: a fingertip can be stronger than the outer rim. */
function rayHits(gray: Gray, cx: number, cy: number, theta: number, r0: number): RayHit[] {
  const step = Math.max(0.35, r0 / 55);
  const rMin = r0 * 0.72;
  const rMax = r0 * 1.28;
  const samples: number[] = [];
  const radii: number[] = [];
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  for (let r = rMin; r <= rMax; r += step) {
    const value = bilinear(gray, cx + r * ct, cy + r * st);
    if (value === null) return [];
    samples.push(value);
    radii.push(r);
  }
  if (samples.length < 10) return [];
  const contrast = Math.max(...samples) - Math.min(...samples);
  if (contrast < 8) return [];

  const smooth = (i: number) => {
    const i0 = Math.max(0, i - 2);
    const i1 = Math.max(0, i - 1);
    const i3 = Math.min(samples.length - 1, i + 1);
    const i4 = Math.min(samples.length - 1, i + 2);
    return (samples[i0] + 2 * samples[i1] + 3 * samples[i] + 2 * samples[i3] + samples[i4]) / 9;
  };
  const gradient = (i: number) => Math.abs(smooth(i + 1) - smooth(i - 1));
  const floor = Math.max(3.5, contrast * 0.07);
  const peaks: RayHit[] = [];
  for (let i = 3; i < samples.length - 3; i++) {
    const strength = gradient(i);
    if (strength < floor || strength < gradient(i - 1) || strength < gradient(i + 1)) continue;
    const dm = gradient(i - 1);
    const dp = gradient(i + 1);
    const denom = dm - 2 * strength + dp;
    const delta = Math.abs(denom) > 1e-9
      ? Math.max(-1, Math.min(1, (0.5 * (dm - dp)) / denom))
      : 0;
    const radius = radii[i] + delta * step;
    if (radius < r0 * 0.78 || radius > r0 * 1.22) continue;
    peaks.push({ radius, strength });
  }

  peaks.sort((a, b) => b.strength - a.strength);
  const selected: RayHit[] = [];
  for (const peak of peaks) {
    if (selected.every((other) => Math.abs(other.radius - peak.radius) > Math.max(1.5, r0 * 0.035))) {
      selected.push(peak);
    }
    if (selected.length === 3) break;
  }
  return selected;
}

function axisSpanDeg(pairs: PairCandidate[]): number {
  if (pairs.length < 2) return 0;
  const angles = pairs.map((pair) => pair.angleDeg).sort((a, b) => a - b);
  let largestGap = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 180;
    largestGap = Math.max(largestGap, next - angles[i]);
  }
  return 180 - largestGap;
}

function measureAt(gray: Gray, cx: number, cy: number, r0: number): OpposedEdgeDiameterFit | null {
  const candidates: PairCandidate[] = [];
  for (let axis = 0; axis < AXES; axis++) {
    const theta = (axis * Math.PI) / AXES;
    const plus = rayHits(gray, cx, cy, theta, r0);
    const minus = rayHits(gray, cx, cy, theta + Math.PI, r0);
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    for (const a of plus) {
      for (const b of minus) {
        const diameter = a.radius + b.radius;
        if (diameter < r0 * 1.6 || diameter > r0 * 2.4) continue;
        const halfOffset = (a.radius - b.radius) / 2;
        if (Math.abs(halfOffset) > r0 * 0.24) continue;
        candidates.push({
          axis,
          angleDeg: (axis * 180) / AXES,
          diameter,
          midpoint: { x: cx + halfOffset * ct, y: cy + halfOffset * st },
          strength: a.strength + b.strength,
        });
      }
    }
  }
  if (candidates.length < MIN_PAIRS) return null;

  const diameterTolerance = Math.max(1.5, r0 * 0.025);
  const centerTolerance = Math.max(2, r0 * 0.045);
  let best: PairCandidate[] = [];
  let bestScore = -Infinity;
  for (const seed of candidates) {
    const perAxis = new Map<number, PairCandidate>();
    for (const candidate of candidates) {
      const diameterError = Math.abs(candidate.diameter - seed.diameter);
      const centerError = Math.hypot(
        candidate.midpoint.x - seed.midpoint.x,
        candidate.midpoint.y - seed.midpoint.y,
      );
      if (diameterError > diameterTolerance || centerError > centerTolerance) continue;
      const current = perAxis.get(candidate.axis);
      const candidateCost = diameterError / diameterTolerance + centerError / centerTolerance;
      const currentCost = current
        ? Math.abs(current.diameter - seed.diameter) / diameterTolerance +
          Math.hypot(current.midpoint.x - seed.midpoint.x, current.midpoint.y - seed.midpoint.y) /
            centerTolerance
        : Infinity;
      if (!current || candidateCost < currentCost || (candidateCost === currentCost && candidate.strength > current.strength)) {
        perAxis.set(candidate.axis, candidate);
      }
    }
    const cluster = [...perAxis.values()];
    if (cluster.length < MIN_PAIRS || axisSpanDeg(cluster) < MIN_AXIS_SPAN_DEG) continue;
    const meanDiameterError =
      cluster.reduce((sum, pair) => sum + Math.abs(pair.diameter - seed.diameter), 0) / cluster.length;
    // Once a cluster has enough angular support, diameter dominates. A tilted
    // circle produces many shorter chords but its largest supported opposed
    // chord is the projection's tilt-stable major diameter.
    const score = seed.diameter * 10 + Math.min(cluster.length, 10) - meanDiameterError;
    if (score > bestScore) {
      bestScore = score;
      best = cluster;
    }
  }
  if (best.length < MIN_PAIRS) return null;

  const diameterPx = median(best.map((pair) => pair.diameter));
  // Each opposed pair constrains the centre only along its own axis:
  //   dot(axis, centre) = dot(axis, pair midpoint).
  // Solve all such 1-D constraints together. A small prior toward the Hough
  // centre keeps the unconstrained direction stable when visible axes cluster.
  const prior = 1.25;
  let a11 = prior;
  let a12 = 0;
  let a22 = prior;
  let b1 = prior * cx;
  let b2 = prior * cy;
  for (const pair of best) {
    const theta = (pair.angleDeg * Math.PI) / 180;
    const ux = Math.cos(theta);
    const uy = Math.sin(theta);
    const projection = pair.midpoint.x * ux + pair.midpoint.y * uy;
    a11 += ux * ux;
    a12 += ux * uy;
    a22 += uy * uy;
    b1 += projection * ux;
    b2 += projection * uy;
  }
  const determinant = a11 * a22 - a12 * a12;
  if (determinant < 1e-9) return null;
  const centerLocal = {
    x: (b1 * a22 - b2 * a12) / determinant,
    y: (a11 * b2 - a12 * b1) / determinant,
  };
  if (Math.hypot(centerLocal.x - cx, centerLocal.y - cy) > r0 * 0.2) return null;
  const diameterSpread = median(best.map((pair) => Math.abs(pair.diameter - diameterPx))) / diameterPx;
  const centerSpread =
    median(
      best.map((pair) => {
        const theta = (pair.angleDeg * Math.PI) / 180;
        return Math.abs(
          (pair.midpoint.x - centerLocal.x) * Math.cos(theta) +
            (pair.midpoint.y - centerLocal.y) * Math.sin(theta),
        );
      }),
    ) / r0;
  return {
    centerLocal,
    diameterPx,
    fitResidual: diameterSpread + centerSpread,
    pairCount: best.length,
    axisAngleDeg: best.reduce((largest, pair) => pair.diameter > largest.diameter ? pair : largest).angleDeg,
  };
}

export function fitOpposedEdgeDiameter(
  gray: Gray,
  seedCenter: Pt,
  seedRadiusPx: number,
): OpposedEdgeDiameterFit | null {
  if (seedRadiusPx < 6) return null;
  const first = measureAt(gray, seedCenter.x, seedCenter.y, seedRadiusPx);
  if (!first) return null;
  // A second pass from the measured midpoint removes small Hough-centre bias.
  return measureAt(gray, first.centerLocal.x, first.centerLocal.y, first.diameterPx / 2) ?? first;
}
