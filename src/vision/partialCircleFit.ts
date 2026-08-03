/**
 * Fit a circle from visible, connected outer-rim arcs.
 *
 * Unlike the rejected opposed-ray detector, this never rewards a larger
 * diameter and never grows its own search window. The search band always
 * stays anchored to the independently estimated reference size.
 */
import type { Gray, Pt } from "../engine/types";

export interface PartialCircleFit {
  centerLocal: Pt;
  diameterPx: number;
  axisRatio: number;
  angleDeg: number;
  fitResidual: number;
  supportArcDeg: number;
  arcCount: number;
}

interface EdgeHit extends Pt {
  angleIndex: number;
  radius: number;
  strength: number;
  polarity: -1 | 1;
}

interface ArcCandidate {
  hits: EdgeHit[];
  supportArcDeg: number;
  arcCount: number;
  score: number;
}

const ANGLES = 120;
const ANGLE_STEP_DEG = 360 / ANGLES;
const MIN_RUN_SAMPLES = 5;
const MIN_TOTAL_SUPPORT_DEG = 135;
const MIN_SINGLE_ARC_DEG = 170;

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

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function collectHitsAtAngle(
  gray: Gray,
  center: Pt,
  expectedRadius: number,
  angleIndex: number,
): EdgeHit[] {
  const theta = (angleIndex * Math.PI * 2) / ANGLES;
  const ct = Math.cos(theta);
  const st = Math.sin(theta);
  const step = Math.max(0.45, expectedRadius / 120);
  const rMin = expectedRadius * 0.72;
  const rMax = expectedRadius * 1.3;
  const samples: number[] = [];
  const radii: number[] = [];
  for (let radius = rMin; radius <= rMax; radius += step) {
    const value = bilinear(gray, center.x + radius * ct, center.y + radius * st);
    if (value === null) return [];
    samples.push(value);
    radii.push(radius);
  }
  if (samples.length < 12) return [];
  const contrast = Math.max(...samples) - Math.min(...samples);
  if (contrast < 9) return [];

  const smooth = (i: number): number => {
    const a = samples[Math.max(0, i - 1)];
    const b = samples[i];
    const c = samples[Math.min(samples.length - 1, i + 1)];
    return (a + 2 * b + c) / 4;
  };
  const signedGradient = (i: number): number => smooth(i + 1) - smooth(i - 1);
  const floor = Math.max(3.2, contrast * 0.055);
  const peaks: EdgeHit[] = [];
  for (let i = 3; i < samples.length - 3; i++) {
    const signed = signedGradient(i);
    const strength = Math.abs(signed);
    if (
      strength < floor ||
      strength < Math.abs(signedGradient(i - 1)) ||
      strength < Math.abs(signedGradient(i + 1))
    ) {
      continue;
    }
    const radius = radii[i];
    const x = center.x + radius * ct;
    const y = center.y + radius * st;
    const gxA = bilinear(gray, x + 1, y);
    const gxB = bilinear(gray, x - 1, y);
    const gyA = bilinear(gray, x, y + 1);
    const gyB = bilinear(gray, x, y - 1);
    if (gxA === null || gxB === null || gyA === null || gyB === null) continue;
    const gx = gxA - gxB;
    const gy = gyA - gyB;
    const magnitude = Math.hypot(gx, gy);
    if (magnitude < floor) continue;
    // A true rim's edge normal points toward or away from the same centre.
    const radialAlignment = Math.abs(gx * ct + gy * st) / magnitude;
    if (radialAlignment < 0.78) continue;
    peaks.push({
      x,
      y,
      angleIndex,
      radius,
      strength,
      polarity: signed < 0 ? -1 : 1,
    });
  }

  peaks.sort((a, b) => b.strength - a.strength);
  const distinct: EdgeHit[] = [];
  for (const peak of peaks) {
    if (distinct.every((other) => Math.abs(other.radius - peak.radius) > Math.max(1.5, expectedRadius * 0.025))) {
      distinct.push(peak);
    }
    if (distinct.length === 4) break;
  }
  return distinct;
}

function circularRuns(selected: Array<EdgeHit | null>, smoothTolerance: number): EdgeHit[][] {
  const runs: EdgeHit[][] = [];
  let current: EdgeHit[] = [];
  const flush = () => {
    if (current.length) runs.push(current);
    current = [];
  };
  for (const hit of selected) {
    const previous = current[current.length - 1];
    if (!hit || (previous && Math.abs(hit.radius - previous.radius) > smoothTolerance)) {
      flush();
      if (!hit) continue;
    }
    current.push(hit);
  }
  flush();

  // Angles wrap at 360 degrees, so the first and last runs may be one arc.
  if (runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (Math.abs(first[0].radius - last[last.length - 1].radius) <= smoothTolerance) {
      runs[0] = [...last, ...first];
      runs.pop();
    }
  }
  return runs;
}

function candidateForRadius(
  hitsByAngle: EdgeHit[][],
  radius: number,
  expectedRadius: number,
): ArcCandidate | null {
  // A front-facing coin may still project as a mild ellipse. Allow the real
  // rim to move smoothly with angle, then estimate that constrained tilt only
  // after broad arc support has been established.
  const radiusTolerance = Math.max(3, expectedRadius * 0.1);
  const smoothTolerance = Math.max(2.5, expectedRadius * 0.055);
  const selected = hitsByAngle.map((hits) => {
    const nearby = hits.filter((hit) => Math.abs(hit.radius - radius) <= radiusTolerance);
    if (!nearby.length) return null;
    return nearby.reduce((best, hit) => {
      const cost = Math.abs(hit.radius - radius) / radiusTolerance - Math.min(hit.strength, 30) / 100;
      const bestCost = Math.abs(best.radius - radius) / radiusTolerance - Math.min(best.strength, 30) / 100;
      return cost < bestCost ? hit : best;
    });
  });
  const runs = circularRuns(selected, smoothTolerance).filter((run) => run.length >= MIN_RUN_SAMPLES);
  const coherentRuns = runs.filter((run) => {
    const positive = run.filter((hit) => hit.polarity > 0).length;
    const polarityAgreement = Math.max(positive, run.length - positive) / run.length;
    return polarityAgreement >= 0.65;
  });
  const supportSamples = coherentRuns.reduce((sum, run) => sum + run.length, 0);
  const supportArcDeg = supportSamples * ANGLE_STEP_DEG;
  const longestArcDeg = Math.max(0, ...coherentRuns.map((run) => run.length * ANGLE_STEP_DEG));
  if (
    supportArcDeg < MIN_TOTAL_SUPPORT_DEG ||
    (coherentRuns.length < 2 && longestArcDeg < MIN_SINGLE_ARC_DEG)
  ) {
    return null;
  }
  const hits = coherentRuns.flat();
  const radialSpread = median(hits.map((hit) => Math.abs(hit.radius - radius))) / expectedRadius;
  return {
    hits,
    supportArcDeg,
    arcCount: coherentRuns.length,
    // Evidence and smoothness decide the winner. Diameter is deliberately
    // absent so an outside fingertip/background edge gets no size advantage.
    score: supportArcDeg + Math.min(coherentRuns.length, 4) * 6 - radialSpread * 200,
  };
}

function solveLinear(a: number[][], b: number[]): number[] | null {
  const size = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < size; col++) {
    let pivot = col;
    for (let row = col + 1; row < size; row++) {
      if (Math.abs(m[row][col]) > Math.abs(m[pivot][col])) pivot = row;
    }
    if (Math.abs(m[pivot][col]) < 1e-9) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    const divisor = m[col][col];
    for (let j = col; j <= size; j++) m[col][j] /= divisor;
    for (let row = 0; row < size; row++) {
      if (row === col) continue;
      const factor = m[row][col];
      for (let j = col; j <= size; j++) m[row][j] -= factor * m[col][j];
    }
  }
  return m.map((row) => row[size]);
}

interface RadialFit {
  center: Pt;
  majorRadius: number;
  minorRadius: number;
  angleDeg: number;
  residualPx: number;
}

/**
 * A near-circle viewed at a mild tilt has a smooth two-cycle radius pattern.
 * Fitting only those five harmonics is much safer than a free five-parameter
 * conic: first harmonics adjust a small centre error, second harmonics capture
 * tilt, and no higher-frequency fingertip shape can be invented.
 */
function robustRadialFit(points: EdgeHit[], seedCenter: Pt, seedRadius: number): RadialFit | null {
  let coefficients = [seedRadius, 0, 0, 0, 0];
  for (let iteration = 0; iteration < 7; iteration++) {
    const normal = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0]);
    const rhs = [0, 0, 0, 0, 0];
    const rows = points.map((point) => {
      const theta = (point.angleIndex * Math.PI * 2) / ANGLES;
      return [1, Math.cos(theta), Math.sin(theta), Math.cos(2 * theta), Math.sin(2 * theta)];
    });
    const residuals = points.map((point, i) => {
      const predicted = rows[i].reduce((sum, value, column) => sum + value * coefficients[column], 0);
      return point.radius - predicted;
    });
    const scale = Math.max(0.8, median(residuals.map(Math.abs)) * 1.4826);
    for (let i = 0; i < points.length; i++) {
      const point = points[i];
      const residual = residuals[i];
      const huber = Math.abs(residual) <= 1.5 * scale ? 1 : (1.5 * scale) / Math.abs(residual);
      const weight = huber * Math.min(2, Math.max(0.5, point.strength / 10));
      for (let row = 0; row < 5; row++) {
        rhs[row] += weight * rows[i][row] * point.radius;
        for (let col = 0; col < 5; col++) normal[row][col] += weight * rows[i][row] * rows[i][col];
      }
    }
    // Keep centre and tilt conservative when support is uneven.
    for (let i = 1; i < 5; i++) normal[i][i] += i <= 2 ? 1.5 : 0.8;
    const next = solveLinear(normal, rhs);
    if (!next) return null;
    const change = next.reduce((sum, value, i) => sum + Math.abs(value - coefficients[i]), 0);
    coefficients = next;
    if (change < 0.01) break;
  }
  const center = { x: seedCenter.x + coefficients[1], y: seedCenter.y + coefficients[2] };
  const ellipticity = Math.hypot(coefficients[3], coefficients[4]);
  const majorRadius = coefficients[0] + ellipticity;
  const minorRadius = coefficients[0] - ellipticity;
  const angleDeg = (Math.atan2(coefficients[4], coefficients[3]) * 90) / Math.PI;
  const residualPx = median(
    points.map((point) => {
      const theta = (point.angleIndex * Math.PI * 2) / ANGLES;
      const predicted =
        coefficients[0] +
        coefficients[1] * Math.cos(theta) +
        coefficients[2] * Math.sin(theta) +
        coefficients[3] * Math.cos(2 * theta) +
        coefficients[4] * Math.sin(2 * theta);
      return Math.abs(point.radius - predicted);
    }),
  );
  return { center, majorRadius, minorRadius, angleDeg, residualPx };
}

function measureAt(gray: Gray, seedCenter: Pt, expectedRadius: number): PartialCircleFit | null {
  const hitsByAngle = Array.from({ length: ANGLES }, (_, angleIndex) =>
    collectHitsAtAngle(gray, seedCenter, expectedRadius, angleIndex),
  );
  const seedRadii = new Set<number>();
  for (const hit of hitsByAngle.flat()) seedRadii.add(Math.round(hit.radius * 2) / 2);
  let best: ArcCandidate | null = null;
  for (const radius of seedRadii) {
    const candidate = candidateForRadius(hitsByAngle, radius, expectedRadius);
    if (candidate && (!best || candidate.score > best.score)) best = candidate;
  }
  if (!best) return null;
  const initialRadius = median(best.hits.map((hit) => hit.radius));
  const fit = robustRadialFit(best.hits, seedCenter, initialRadius);
  if (!fit) return null;
  const axisRatio = fit.minorRadius / fit.majorRadius;
  if (
    Math.hypot(fit.center.x - seedCenter.x, fit.center.y - seedCenter.y) > expectedRadius * 0.2 ||
    fit.majorRadius < expectedRadius * 0.74 ||
    fit.majorRadius > expectedRadius * 1.27 ||
    axisRatio < 0.7 ||
    axisRatio > 1.01
  ) {
    return null;
  }
  const fitResidual = fit.residualPx / fit.majorRadius;
  if (fitResidual > 0.032) return null;
  return {
    centerLocal: fit.center,
    diameterPx: fit.majorRadius * 2,
    axisRatio,
    angleDeg: fit.angleDeg,
    fitResidual,
    supportArcDeg: best.supportArcDeg,
    arcCount: best.arcCount,
  };
}

export function fitPartialCircleArcs(
  gray: Gray,
  seedCenter: Pt,
  expectedRadiusPx: number,
): PartialCircleFit | null {
  if (expectedRadiusPx < 7) return null;
  const first = measureAt(gray, seedCenter, expectedRadiusPx);
  if (!first) return null;
  // Refine the centre once, but keep the radius search anchored to the
  // independent expected size. This prevents the old self-expanding loop.
  return measureAt(gray, first.centerLocal, expectedRadiusPx) ?? first;
}
