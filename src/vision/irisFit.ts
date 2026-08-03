/**
 * Subpixel iris ellipse fit (spec §5.2).
 *
 * Why not just cv.fitEllipse on the 5 MediaPipe iris landmarks? The 4 ring
 * points come in near-symmetric opposite pairs, and for a CENTERED conic
 * (A·u² + B·uv + C·v² = 1) opposite points produce identical equations — the
 * system is effectively rank-2 for 3 unknowns, i.e. an unconstrained tilt.
 * A naive 5-parameter conic through 4 points is even worse (5 DOF).
 *
 * So we do it properly, in two tiers:
 *
 *  1. REFINED (preferred): scan horizontal rows through a native-resolution
 *     eye crop and locate the left/right iris→sclera (limbus) edges as positive
 *     gradients with subpixel interpolation. Paired side-edge chords recover
 *     the full horizontal diameter with a quadratic fit. The top and bottom
 *     of the iris may be hidden by normal eyelids; a complete circle is never
 *     required. This also sidesteps the dark-iris problem because the limbus
 *     is high contrast regardless of iris colour.
 *
 *  2. FALLBACK: conjugate-diameter estimate straight from the 4 ring
 *     landmarks (major = the longer of the two measured diameters), flagged
 *     with a higher residual so the confidence model down-weights it.
 *
 * IMPORTANT: calibration (iris_mm from a coin) and measurement use THIS SAME
 * fit, so any small systematic bias of the edge locator cancels in the
 * iris_mm × (px-ratio) product. If the algorithm materially changes, bump
 * FIT_VERSION — stored calibrations from older versions trigger a
 * recalibration prompt instead of silently mixing methods.
 */
import type { Gray, GrayRoi, IrisEllipse, Pt } from "../engine/types";

// Version 2 replaces the fragile full-ellipse iris refinement with an
// opposed-side arc measurement. Stored v1 calibrations are deliberately
// invalidated because calibration and measurement must use the same fitter.
export const FIT_VERSION = 2;

// Tunables (validated against synthetic fixtures in irisFit.test.ts).
const RAY_HALF_SECTOR_DEG = 48; // side arcs only; eyelids may cover the rest
const RAYS_PER_SECTOR = 17;
const MIN_EDGE_POINTS = 16;
const R_SEARCH_MIN = 0.62; // × r0
const R_SEARCH_MAX = 1.5; // × r0
const EDGE_ACCEPT_MIN = 0.72; // × r0 — edge must land in a plausible band
const EDGE_ACCEPT_MAX = 1.38; // × r0
const MIN_EDGE_CONTRAST_FRAC = 0.1; // of the ray's own min→max contrast
const FALLBACK_RESIDUAL_FLOOR = 0.02;

export interface IrisFitInput {
  /** Landmark iris centre, full-frame px. */
  center: Pt;
  /** The 4 iris ring landmarks, full-frame px. */
  ring: Pt[];
  /** Native-resolution grayscale eye crop; omit to use the landmark fallback. */
  roi?: GrayRoi;
}

/** Bilinear sample with edge clamping. */
function bilinear(g: Gray, x: number, y: number): number {
  const xc = Math.min(Math.max(x, 0), g.width - 1.001);
  const yc = Math.min(Math.max(y, 0), g.height - 1.001);
  const x0 = Math.floor(xc);
  const y0 = Math.floor(yc);
  const fx = xc - x0;
  const fy = yc - y0;
  const i = y0 * g.width + x0;
  const a = g.data[i] * (1 - fx) + g.data[i + 1] * fx;
  const b = g.data[i + g.width] * (1 - fx) + g.data[i + g.width + 1] * fx;
  return a * (1 - fy) + b * fy;
}

/** Gaussian-elimination solve (partial pivoting). Returns null when singular. */
function solveLinear(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    }
    if (Math.abs(m[pivot][col]) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const f = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / m[i][i]);
}

interface ConicEllipse {
  center: Pt; // relative to the fit origin
  semiMajor: number;
  semiMinor: number;
  angleDeg: number;
}

/**
 * Extract ellipse geometry from conic A·u² + B·uv + C·v² + D·u + E·v = 1.
 * Returns null unless it's a genuine ellipse.
 */
function conicToEllipse(A: number, B: number, C: number, D: number, E: number): ConicEllipse | null {
  // Centre: ∇Q = 0 → [2A B; B 2C]·c = [−D; −E]
  const det = 4 * A * C - B * B;
  if (det <= 1e-12) return null; // not an ellipse (or degenerate)
  const u0 = (-2 * C * D + B * E) / det;
  const v0 = (-2 * A * E + B * D) / det;
  // Centered form: A p² + B pq + C q² = G
  const G = 1 - (A * u0 * u0 + B * u0 * v0 + C * v0 * v0 + D * u0 + E * v0);
  if (G <= 0) return null;
  // Eigen-decompose S = [[A, B/2], [B/2, C]] (closed form, symmetric 2×2).
  const tr = A + C;
  const disc = Math.sqrt(Math.max(0, ((A - C) / 2) ** 2 + (B / 2) ** 2));
  const lMin = tr / 2 - disc; // → major axis
  const lMax = tr / 2 + disc; // → minor axis
  if (lMin <= 0) return null;
  const semiMajor = Math.sqrt(G / lMin);
  const semiMinor = Math.sqrt(G / lMax);
  // Eigenvector for lMin: (S − λI)v = 0 → v ∝ (B/2, λ − A); degenerate when B≈0.
  let vx: number;
  let vy: number;
  if (Math.abs(B) > 1e-12) {
    vx = B / 2;
    vy = lMin - A;
  } else {
    // Axis-aligned: major axis follows the smaller of A, C.
    vx = A <= C ? 1 : 0;
    vy = A <= C ? 0 : 1;
  }
  const angleDeg = (Math.atan2(vy, vx) * 180) / Math.PI;
  return { center: { x: u0, y: v0 }, semiMajor, semiMinor, angleDeg };
}

/** Conjugate-diameter fallback from the 4 ring landmarks. */
function fallbackFit(center: Pt, ring: Pt[]): IrisEllipse | null {
  if (ring.length !== 4) return null;
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  // MediaPipe ring order is [right, top, left, bottom] of the iris — but we
  // only rely on opposite pairing (0↔2, 1↔3).
  const dA = d(ring[0], ring[2]);
  const dB = d(ring[1], ring[3]);
  if (dA < 2 || dB < 2) return null;
  const major = Math.max(dA, dB);
  const minor = Math.min(dA, dB);
  const majorPair: [Pt, Pt] = dA >= dB ? [ring[0], ring[2]] : [ring[1], ring[3]];
  const angleDeg =
    (Math.atan2(majorPair[1].y - majorPair[0].y, majorPair[1].x - majorPair[0].x) * 180) / Math.PI;
  // Residual proxy: how far the pair midpoints stray from the landmark centre,
  // as a fraction of the radius. Perfectly consistent landmarks → ~0.
  const midA = { x: (ring[0].x + ring[2].x) / 2, y: (ring[0].y + ring[2].y) / 2 };
  const midB = { x: (ring[1].x + ring[3].x) / 2, y: (ring[1].y + ring[3].y) / 2 };
  const r0 = (dA + dB) / 4;
  const midErr = (d(midA, center) + d(midB, center)) / 2 / r0;
  return {
    centerPx: center,
    majorAxisPx: major,
    minorAxisPx: minor,
    angleDeg,
    fitResidual: Math.max(FALLBACK_RESIDUAL_FLOOR, midErr),
    refined: false,
  };
}

/**
 * Main entry. Returns the best available ellipse, or null when even the
 * landmark geometry is degenerate (frame will fail the fit gate).
 */
export function fitIris(input: IrisFitInput): IrisEllipse | null {
  const fallback = fallbackFit(input.center, input.ring);
  if (!fallback) return null;
  if (!input.roi) return fallback;

  const refined = refineFromImage(input.center, fallback, input.roi);
  return refined ?? fallback;
}

// Node-only debug switch for validation work: DEBUG_IRIS_FIT=1 npm test
// (browser bundles have no `process`; the lookup degrades to false).
const DEBUG_FIT =
  (globalThis as { process?: { env?: Record<string, string> } }).process?.env?.DEBUG_IRIS_FIT ===
  "1";
function dbg(...args: unknown[]) {
  if (DEBUG_FIT) console.log("[irisFit]", ...args);
}

// ---------------------------------------------------------------------------
// Generalized subpixel radial edge → ellipse fit
//
// Shared by the iris (horizontal sectors, signed dark→light limbus) and the
// coin calibration (full circle, unsigned polarity — coins can be darker or
// shinier than skin). Using the SAME gradient-peak edge definition on both
// sides of the calibration ratio means any residual sub-pixel bias of the
// edge locator cancels in irisMm = coinMm · (irisPx / coinPx).
// ---------------------------------------------------------------------------

export interface RadialEdgeOpts {
  /** Angular sectors (degrees) to cast rays into. */
  sectorsDeg: [number, number][];
  /** Total ray count, distributed across sectors by angular span. */
  rays: number;
  /** true → only dark→light transitions count (limbus); false → |gradient|. */
  signedDarkToLight: boolean;
  /** Radial search range as multiples of r0. */
  rSearch: [number, number];
  /** Accept edges only within this band (× r0). */
  rAccept: [number, number];
  minPoints: number;
  /** Per-ray floors; a metal coin rim can be lower-contrast than an iris. */
  minRayContrast?: number;
  minGradient?: number;
  minGradientFrac?: number;
  /** Experimental only. Do not enable for partial coins: short arcs warp a free ellipse. */
  robustFit?: boolean;
  /** Minimum angular span represented by accepted edge arcs. */
  minAngularCoverageDeg?: number;
}

export const IRIS_EDGE_OPTS: RadialEdgeOpts = {
  // Horizontal-ish sectors on both sides; eyelids live in the vertical ones.
  sectorsDeg: [
    [-RAY_HALF_SECTOR_DEG, RAY_HALF_SECTOR_DEG],
    [180 - RAY_HALF_SECTOR_DEG, 180 + RAY_HALF_SECTOR_DEG],
  ],
  rays: RAYS_PER_SECTOR * 2,
  signedDarkToLight: true,
  rSearch: [R_SEARCH_MIN, R_SEARCH_MAX],
  rAccept: [EDGE_ACCEPT_MIN, EDGE_ACCEPT_MAX],
  minPoints: MIN_EDGE_POINTS,
};

export const COIN_EDGE_OPTS: RadialEdgeOpts = {
  sectorsDeg: [[0, 360]],
  rays: 48,
  signedDarkToLight: false,
  rSearch: [0.72, 1.32],
  rAccept: [0.8, 1.24],
  // This generic full-rim fitter is retained for controlled validation only.
  // Live coin calibration uses opposedEdgeDiameter.ts instead.
  minPoints: 22,
  minRayContrast: 8,
  minGradient: 3.5,
  minGradientFrac: 0.07,
};

export interface RadialEdgeFit {
  centerLocal: Pt; // in the Gray's coordinate frame
  majorAxisPx: number;
  minorAxisPx: number;
  angleDeg: number;
  fitResidual: number;
  points: number;
}

/**
 * Locate a roughly-circular edge around (cx, cy) with expected radius r0 by
 * sampling radial intensity profiles and finding gradient peaks with
 * parabolic subpixel interpolation, then least-squares fit a general conic.
 */
export function fitRadialEdgeEllipse(
  g: Gray,
  cx: number,
  cy: number,
  r0: number,
  opts: RadialEdgeOpts,
): RadialEdgeFit | null {
  if (r0 < 4) return dbg("r0 too small", r0), null; // resolution floor
  if (cx < 2 || cy < 2 || cx > g.width - 3 || cy > g.height - 3) return dbg("border", cx, cy), null;

  const step = Math.max(0.35, r0 / 45);
  const rMin = opts.rSearch[0] * r0;
  const rMax = opts.rSearch[1] * r0;
  const nSamples = Math.floor((rMax - rMin) / step);
  if (nSamples < 8) return dbg("nSamples", nSamples), null;

  // Distribute rays across sectors proportionally to angular span.
  const spans = opts.sectorsDeg.map(([a, b]) => b - a);
  const totalSpan = spans.reduce((a, b) => a + b, 0);
  const angles: number[] = [];
  for (let s = 0; s < opts.sectorsDeg.length; s++) {
    const [a0, a1] = opts.sectorsDeg[s];
    const n = Math.max(2, Math.round((opts.rays * spans[s]) / totalSpan));
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * (i + 0.5)) / n;
      angles.push((a * Math.PI) / 180);
    }
  }

  const edges: Pt[] = [];
  const profile = new Float32Array(nSamples);
  for (const theta of angles) {
    const ct = Math.cos(theta);
    const st = Math.sin(theta);
    let rayMin = Infinity;
    let rayMax = -Infinity;
    for (let i = 0; i < nSamples; i++) {
      const r = rMin + i * step;
      const v = bilinear(g, cx + r * ct, cy + r * st);
      profile[i] = v;
      if (v < rayMin) rayMin = v;
      if (v > rayMax) rayMax = v;
    }
    // Contrast is judged per ray — the ray crosses the edge, so its own
    // min/max IS the relevant dynamic range (a global patch statistic would
    // be dominated by skin/background). Flat rays carry no edge information.
    const rayContrast = rayMax - rayMin;
    if (rayContrast < (opts.minRayContrast ?? 12)) continue;
    // Light smoothing ([1 2 3 2 1]/9) tames sensor noise and specular glints.
    let bestI = -1;
    let bestD = Math.max(
      opts.minGradient ?? 6,
      rayContrast * (opts.minGradientFrac ?? MIN_EDGE_CONTRAST_FRAC),
    );
    const sm = (i: number) => {
      const i0 = Math.max(0, i - 2);
      const i1 = Math.max(0, i - 1);
      const i3 = Math.min(nSamples - 1, i + 1);
      const i4 = Math.min(nSamples - 1, i + 2);
      return (profile[i0] + 2 * profile[i1] + 3 * profile[i] + 2 * profile[i3] + profile[i4]) / 9;
    };
    const grad = (i: number) => {
      const d = sm(i + 1) - sm(i - 1); // central difference
      return opts.signedDarkToLight ? d : Math.abs(d);
    };
    for (let i = 2; i < nSamples - 2; i++) {
      const d = grad(i);
      if (d > bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestI < 3 || bestI > nSamples - 4) continue;
    // Parabolic subpixel refinement on the gradient peak.
    const dm = grad(bestI - 1);
    const d0 = grad(bestI);
    const dp = grad(bestI + 1);
    const denom = dm - 2 * d0 + dp;
    let delta = 0;
    if (Math.abs(denom) > 1e-9) delta = Math.max(-1, Math.min(1, (0.5 * (dm - dp)) / denom));
    const rEdge = rMin + (bestI + delta) * step;
    if (rEdge < opts.rAccept[0] * r0 || rEdge > opts.rAccept[1] * r0) continue;
    edges.push({ x: cx + rEdge * ct, y: cy + rEdge * st });
  }

  if (edges.length < opts.minPoints) return dbg("edges", edges.length), null;

  return opts.robustFit
    ? robustConicFromEdges(edges, cx, cy, r0, opts.minPoints, opts.minAngularCoverageDeg ?? 135)
    : conicFromEdges(edges, cx, cy, r0);
}

function medianValue(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
}

/** Find one dark-to-light limbus edge along a horizontal scanline. */
function horizontalIrisEdge(
  g: Gray,
  cx: number,
  y: number,
  direction: -1 | 1,
  r0: number,
): number | null {
  const step = Math.max(0.3, r0 / 50);
  const rMin = R_SEARCH_MIN * r0;
  const rMax = R_SEARCH_MAX * r0;
  const n = Math.floor((rMax - rMin) / step);
  if (n < 8) return null;

  const profile = new Float32Array(n);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const r = rMin + i * step;
    const value = bilinear(g, cx + direction * r, y);
    profile[i] = value;
    if (value < min) min = value;
    if (value > max) max = value;
  }
  const contrast = max - min;
  if (contrast < 12) return null;

  const smooth = (i: number) => {
    const i0 = Math.max(0, i - 2);
    const i1 = Math.max(0, i - 1);
    const i3 = Math.min(n - 1, i + 1);
    const i4 = Math.min(n - 1, i + 2);
    return (profile[i0] + 2 * profile[i1] + 3 * profile[i] + 2 * profile[i3] + profile[i4]) / 9;
  };
  const gradient = (i: number) => smooth(i + 1) - smooth(i - 1);

  let bestI = -1;
  let bestGradient = Math.max(6, contrast * MIN_EDGE_CONTRAST_FRAC);
  for (let i = 2; i < n - 2; i++) {
    const value = gradient(i);
    if (value > bestGradient) {
      bestGradient = value;
      bestI = i;
    }
  }
  if (bestI < 3 || bestI > n - 4) return null;

  const gm = gradient(bestI - 1);
  const g0 = gradient(bestI);
  const gp = gradient(bestI + 1);
  const denom = gm - 2 * g0 + gp;
  const delta = Math.abs(denom) > 1e-9
    ? Math.max(-1, Math.min(1, (0.5 * (gm - gp)) / denom))
    : 0;
  const radius = rMin + (bestI + delta) * step;
  if (radius < EDGE_ACCEPT_MIN * r0 || radius > EDGE_ACCEPT_MAX * r0) return null;
  return cx + direction * radius;
}

/**
 * Measure the visible left/right iris arcs. It does not need the top or bottom
 * of the iris: paired scanline chords determine the full horizontal diameter.
 */
function refineVisibleIrisSides(
  g: Gray,
  cx: number,
  cy: number,
  r0: number,
  seed: IrisEllipse,
): IrisEllipse | null {
  const rows = 15;
  const halfSpan = 0.38 * r0;
  const chords: { y: number; diameter: number; midX: number }[] = [];
  for (let i = 0; i < rows; i++) {
    const yOffset = -halfSpan + (2 * halfSpan * i) / (rows - 1);
    const y = cy + yOffset;
    const left = horizontalIrisEdge(g, cx, y, -1, r0);
    const right = horizontalIrisEdge(g, cx, y, 1, r0);
    if (left === null || right === null) continue;
    const diameter = right - left;
    if (diameter < 1.35 * r0 || diameter > 2.5 * r0) continue;
    chords.push({ y: yOffset, diameter, midX: (left + right) / 2 });
  }
  if (chords.length < 6) return dbg("visible side chords", chords.length), null;

  const matrix = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const rhs = [0, 0, 0];
  for (const chord of chords) {
    const row = [chord.y * chord.y, chord.y, 1];
    const q = chord.diameter * chord.diameter;
    for (let i = 0; i < 3; i++) {
      rhs[i] += row[i] * q;
      for (let j = 0; j < 3; j++) matrix[i][j] += row[i] * row[j];
    }
  }
  const coefficients = solveLinear(matrix, rhs);
  if (!coefficients) return dbg("side quadratic singular"), null;
  const [a, b, c] = coefficients;
  if (!(a < -1e-5)) return dbg("side quadratic curvature", a), null;
  const yShift = -b / (2 * a);
  if (Math.abs(yShift) > 0.35 * r0) return dbg("side y shift", yShift, r0), null;
  const diameterSq = a * yShift * yShift + b * yShift + c;
  if (!(diameterSq > 0)) return null;
  const majorAxisPx = Math.sqrt(diameterSq);
  if (majorAxisPx < 1.4 * r0 || majorAxisPx > 2.5 * r0) return null;

  let residual = 0;
  for (const chord of chords) {
    const predictedSq = a * chord.y * chord.y + b * chord.y + c;
    if (predictedSq > 0) {
      residual += Math.abs(Math.sqrt(predictedSq) - chord.diameter) / majorAxisPx;
    }
  }
  residual /= chords.length;

  const seedRatio = seed.minorAxisPx / seed.majorAxisPx;
  return {
    centerPx: {
      x: medianValue(chords.map((chord) => chord.midX)),
      y: cy + yShift,
    },
    majorAxisPx,
    minorAxisPx: majorAxisPx * Math.max(0.65, Math.min(1, seedRatio)),
    angleDeg: 0,
    fitResidual: residual,
    refined: true,
  };
}

function refineFromImage(centerFrame: Pt, seed: IrisEllipse, roi: GrayRoi): IrisEllipse | null {
  const g = roi.gray;
  const r0 = (seed.majorAxisPx + seed.minorAxisPx) / 4; // seed mean radius

  // Work in ROI-local coords.
  const cx = centerFrame.x - roi.originX;
  const cy = centerFrame.y - roi.originY;

  const fit = refineVisibleIrisSides(g, cx, cy, r0, seed);
  if (!fit) return null;

  // Sanity vs the landmark seed — refinement must agree with the topology.
  const centerShift = Math.hypot(fit.centerPx.x - cx, fit.centerPx.y - cy);
  if (centerShift > 0.3 * r0) return dbg("centerShift", centerShift, r0), null;
  if (fit.majorAxisPx / 2 < 0.7 * r0 || fit.majorAxisPx / 2 > 1.4 * r0)
    return dbg("axis band", fit.majorAxisPx / 2, r0), null;
  return {
    centerPx: {
      x: roi.originX + fit.centerPx.x,
      y: roi.originY + fit.centerPx.y,
    },
    majorAxisPx: fit.majorAxisPx,
    minorAxisPx: fit.minorAxisPx,
    angleDeg: fit.angleDeg,
    fitResidual: fit.fitResidual,
    refined: true,
  };
}

/** LS conic through the edge points (centered at the seed for conditioning). */
function conicFromEdges(edges: Pt[], cx: number, cy: number, r0: number): RadialEdgeFit | null {
  const M = [
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0],
  ];
  const rhs = [0, 0, 0, 0, 0];
  for (const e of edges) {
    const u = e.x - cx;
    const v = e.y - cy;
    const row = [u * u, u * v, v * v, u, v];
    for (let i = 0; i < 5; i++) {
      rhs[i] += row[i];
      for (let j = 0; j < 5; j++) M[i][j] += row[i] * row[j];
    }
  }
  const sol = solveLinear(M, rhs);
  if (!sol) return dbg("singular"), null;
  const ellipse = conicToEllipse(sol[0], sol[1], sol[2], sol[3], sol[4]);
  if (!ellipse) return dbg("not ellipse", sol), null;
  // Basic shape sanity relative to the search seed (callers add their own).
  if (ellipse.semiMajor < 0.55 * r0 || ellipse.semiMajor > 1.6 * r0)
    return dbg("axis band", ellipse.semiMajor, r0), null;

  // Geometric residual ≈ |Q(p)| / |∇Q(p)|, normalized by the semi-major axis.
  const [A, B, C, D, E] = sol;
  let residSum = 0;
  for (const e of edges) {
    const u = e.x - cx;
    const v = e.y - cy;
    const q = A * u * u + B * u * v + C * v * v + D * u + E * v - 1;
    const gx = 2 * A * u + B * v + D;
    const gy = B * u + 2 * C * v + E;
    const grad = Math.hypot(gx, gy);
    if (grad > 1e-9) residSum += Math.abs(q) / grad;
  }
  const fitResidual = residSum / edges.length / ellipse.semiMajor;

  return {
    centerLocal: { x: cx + ellipse.center.x, y: cy + ellipse.center.y },
    majorAxisPx: 2 * ellipse.semiMajor,
    minorAxisPx: 2 * ellipse.semiMinor,
    angleDeg: ellipse.angleDeg,
    fitResidual,
    points: edges.length,
  };
}

function ellipsePointError(point: Pt, fit: RadialEdgeFit): number {
  const a = fit.majorAxisPx / 2;
  const b = fit.minorAxisPx / 2;
  if (!(a > 0 && b > 0)) return Infinity;
  const angle = (-fit.angleDeg * Math.PI) / 180;
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const dx = point.x - fit.centerLocal.x;
  const dy = point.y - fit.centerLocal.y;
  const u = dx * ca - dy * sa;
  const v = dx * sa + dy * ca;
  return Math.abs(Math.hypot(u / a, v / b) - 1) * Math.min(a, b);
}

function angularCoverageDeg(points: Pt[], center: Pt): number {
  if (points.length < 2) return 0;
  const angles = points
    .map((p) => {
      const deg = (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;
      return deg < 0 ? deg + 360 : deg;
    })
    .sort((a, b) => a - b);
  let largestGap = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = i + 1 < angles.length ? angles[i + 1] : angles[0] + 360;
    largestGap = Math.max(largestGap, next - angles[i]);
  }
  return 360 - largestGap;
}

/**
 * Rejected RANSAC-style ellipse prototype, retained only as research code.
 * Five clean arc points propose an ellipse; all radial points then vote. This
 * rejects outliers but is still underconstrained by short arcs. Live coin
 * calibration MUST use opposedEdgeDiameter.ts instead.
 */
function robustConicFromEdges(
  edges: Pt[],
  cx: number,
  cy: number,
  r0: number,
  minPoints: number,
  minCoverageDeg: number,
): RadialEdgeFit | null {
  if (edges.length < minPoints) return null;
  const thresholdPx = Math.max(1.6, r0 * 0.035);
  let bestInliers: Pt[] = [];
  let bestMeanError = Infinity;

  const plausible = (fit: RadialEdgeFit): boolean => {
    const a = fit.majorAxisPx / 2;
    const b = fit.minorAxisPx / 2;
    const centerShift = Math.hypot(fit.centerLocal.x - cx, fit.centerLocal.y - cy);
    return (
      a >= r0 * 0.72 &&
      a <= r0 * 1.32 &&
      b >= r0 * 0.62 &&
      b <= a &&
      b / a >= 0.7 &&
      centerShift <= r0 * 0.32
    );
  };

  const consider = (candidate: RadialEdgeFit | null) => {
    if (!candidate || !plausible(candidate)) return;
    const inliers = edges.filter((point) => ellipsePointError(point, candidate) <= thresholdPx);
    if (inliers.length < minPoints) return;
    if (angularCoverageDeg(inliers, candidate.centerLocal) < minCoverageDeg) return;
    const meanError =
      inliers.reduce((sum, point) => sum + ellipsePointError(point, candidate), 0) / inliers.length;
    if (inliers.length > bestInliers.length || (inliers.length === bestInliers.length && meanError < bestMeanError)) {
      bestInliers = inliers;
      bestMeanError = meanError;
    }
  };

  // The ordinary fit is a useful first proposal when occlusion is mild.
  consider(conicFromEdges(edges, cx, cy, r0));

  // Fixed seed keeps tests and measurements reproducible.
  let randomState = (0x9e3779b9 ^ edges.length) >>> 0;
  const nextIndex = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState % edges.length;
  };
  for (let trial = 0; trial < 180; trial++) {
    const indices = new Set<number>();
    while (indices.size < 5) indices.add(nextIndex());
    const sample = [...indices].map((index) => edges[index]);
    // A tiny local arc cannot constrain an ellipse even if it has five points.
    if (angularCoverageDeg(sample, { x: cx, y: cy }) < 110) continue;
    consider(conicFromEdges(sample, cx, cy, r0));
  }

  if (bestInliers.length < minPoints) return dbg("robust coin inliers", bestInliers.length), null;
  let fit = conicFromEdges(bestInliers, cx, cy, r0);
  if (!fit || !plausible(fit)) return null;
  // One refinement pass after re-fitting all inliers.
  const refinedInliers = edges.filter((point) => ellipsePointError(point, fit!) <= thresholdPx);
  if (
    refinedInliers.length < minPoints ||
    angularCoverageDeg(refinedInliers, fit.centerLocal) < minCoverageDeg
  ) {
    return null;
  }
  fit = conicFromEdges(refinedInliers, cx, cy, r0);
  return fit && plausible(fit) ? fit : null;
}
