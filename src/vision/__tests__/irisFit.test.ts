import { describe, expect, it } from "vitest";
import type { Gray, Pt } from "../../engine/types";
import { COIN_EDGE_OPTS, fitIris, fitRadialEdgeEllipse } from "../irisFit";

// --- synthetic eye patches ----------------------------------------------------

/** Dark disc (iris) on a bright background (sclera) with a soft ~3 px edge. */
function discPatch(
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
  opts: { inner?: number; outer?: number; edge?: number; rx?: number; ry?: number } = {},
): Gray {
  const { inner = 42, outer = 205, edge = 3, rx = radius, ry = radius } = opts;
  const data = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Elliptical radius so we can render slightly squashed "irises" too.
      const r = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2) * ((rx + ry) / 2);
      const R = (rx + ry) / 2;
      const t = Math.min(1, Math.max(0, (r - (R - edge / 2)) / edge));
      const s = t * t * (3 - 2 * t); // smoothstep
      data[y * width + x] = inner + (outer - inner) * s;
    }
  }
  return { data, width, height };
}

/** Hide most of the iris behind synthetic upper/lower eyelids. */
function eyelidOccludedPatch(
  width: number,
  height: number,
  cx: number,
  cy: number,
  radius: number,
): Gray {
  const patch = discPatch(width, height, cx, cy, radius);
  const openingHalfHeight = radius * 0.22; // only ~44% of the iris height is visible
  for (let y = 0; y < height; y++) {
    if (Math.abs(y - cy) <= openingHalfHeight) continue;
    for (let x = 0; x < width; x++) patch.data[y * width + x] = 145;
  }
  return patch;
}

function ringAround(c: Pt, r: number): Pt[] {
  return [
    { x: c.x + r, y: c.y },
    { x: c.x, y: c.y + r },
    { x: c.x - r, y: c.y },
    { x: c.x, y: c.y - r },
  ];
}

// --- fallback (landmark-only) fit ----------------------------------------------

describe("fitIris fallback (no ROI)", () => {
  it("recovers a circle from the 4 ring landmarks", () => {
    const c = { x: 60, y: 60 };
    const out = fitIris({ center: c, ring: ringAround(c, 15) })!;
    expect(out.refined).toBe(false);
    expect(out.majorAxisPx).toBeCloseTo(30, 6);
    expect(out.minorAxisPx).toBeCloseTo(30, 6);
    expect(out.centerPx).toEqual(c);
  });

  it("takes the larger conjugate diameter as the major axis", () => {
    const c = { x: 60, y: 60 };
    const ring = [
      { x: 80, y: 60 },
      { x: 60, y: 72 },
      { x: 40, y: 60 },
      { x: 60, y: 48 },
    ];
    const out = fitIris({ center: c, ring })!;
    expect(out.majorAxisPx).toBeCloseTo(40, 6);
    expect(out.minorAxisPx).toBeCloseTo(24, 6);
    // Major axis is horizontal (angle ≈ 0 or 180).
    expect(Math.abs(Math.cos((out.angleDeg * Math.PI) / 180))).toBeCloseTo(1, 6);
  });

  it("flags inconsistent landmark geometry through the residual", () => {
    const c = { x: 60, y: 60 };
    const skewed = [
      { x: 78, y: 63 }, // midpoints displaced from the centre
      { x: 63, y: 75 },
      { x: 46, y: 63 },
      { x: 63, y: 45 },
    ];
    const out = fitIris({ center: c, ring: skewed })!;
    expect(out.fitResidual).toBeGreaterThan(0.1);
  });

  it("returns null on degenerate landmarks", () => {
    const c = { x: 60, y: 60 };
    expect(fitIris({ center: c, ring: [c, c, c, c] })).toBeNull();
  });
});

// --- refined (image-gradient) fit ----------------------------------------------

describe("fitIris refined (subpixel limbus, spec §5.2)", () => {
  it("locates the limbus to sub-half-pixel accuracy from an offset seed", () => {
    const trueC = { x: 70.3, y: 69.6 };
    const trueR = 15.4;
    const roi = { gray: discPatch(140, 140, trueC.x, trueC.y, trueR), originX: 0, originY: 0 };
    // Seed deliberately off: centre by ~0.6 px, radius by ~0.8 px.
    const seedC = { x: 70.9, y: 69.1 };
    const out = fitIris({ center: seedC, ring: ringAround(seedC, 14.6), roi })!;

    expect(out.refined).toBe(true);
    expect(out.majorAxisPx / 2).toBeGreaterThan(trueR - 0.3);
    expect(out.majorAxisPx / 2).toBeLessThan(trueR + 0.3);
    expect(out.centerPx.x).toBeCloseTo(trueC.x, 0);
    expect(Math.hypot(out.centerPx.x - trueC.x, out.centerPx.y - trueC.y)).toBeLessThan(0.35);
    expect(out.fitResidual).toBeLessThan(0.03);
    expect(out.minorAxisPx / out.majorAxisPx).toBeGreaterThan(0.9);
  });

  it("respects the ROI origin offset", () => {
    const trueC = { x: 470.3, y: 269.6 }; // full-frame coords
    const roi = {
      gray: discPatch(140, 140, 70.3, 69.6, 15.4),
      originX: 400,
      originY: 200,
    };
    const out = fitIris({ center: trueC, ring: ringAround(trueC, 14.8), roi })!;
    expect(out.refined).toBe(true);
    expect(out.centerPx.x).toBeCloseTo(470.3, 0);
    expect(out.centerPx.y).toBeCloseTo(269.6, 0);
  });

  it("recovers the tilt-invariant major axis of a squashed projection", () => {
    // Slightly elliptical "iris" (as if pitched a few degrees): rx > ry.
    const roi = {
      gray: discPatch(140, 140, 70, 70, 15, { rx: 15.2, ry: 14.4 }),
      originX: 0,
      originY: 0,
    };
    const c = { x: 70, y: 70 };
    const out = fitIris({ center: c, ring: ringAround(c, 14.8), roi })!;
    expect(out.refined).toBe(true);
    // Major axis should track the LONG (horizontal) direction.
    expect(out.majorAxisPx / 2).toBeGreaterThan(14.9);
    expect(out.majorAxisPx / 2).toBeLessThan(15.6);
  });

  it("measures side arcs when eyelids hide most of the iris circle", () => {
    const trueC = { x: 70.4, y: 69.7 };
    const trueR = 15.2;
    const roi = {
      gray: eyelidOccludedPatch(140, 140, trueC.x, trueC.y, trueR),
      originX: 0,
      originY: 0,
    };
    const seed = { x: 70.9, y: 69.2 };
    const out = fitIris({ center: seed, ring: ringAround(seed, 14.7), roi })!;
    expect(out.refined).toBe(true);
    expect(out.majorAxisPx / 2).toBeGreaterThan(trueR - 0.4);
    expect(out.majorAxisPx / 2).toBeLessThan(trueR + 0.4);
    expect(Math.abs(out.centerPx.x - trueC.x)).toBeLessThan(0.4);
  });

  it("falls back to landmarks when the patch has no usable contrast", () => {
    const flat: Gray = { data: new Float32Array(140 * 140).fill(128), width: 140, height: 140 };
    const c = { x: 70, y: 70 };
    const out = fitIris({ center: c, ring: ringAround(c, 15), roi: { gray: flat, originX: 0, originY: 0 } })!;
    expect(out.refined).toBe(false);
    expect(out.majorAxisPx).toBeCloseTo(30, 6);
  });

  it("falls back when the seed is too close to the ROI border", () => {
    const roi = { gray: discPatch(60, 40, 58, 35, 15), originX: 0, originY: 0 };
    const c = { x: 58, y: 35 };
    const out = fitIris({ center: c, ring: ringAround(c, 15), roi })!;
    expect(out.refined).toBe(false);
  });
});

describe("fitRadialEdgeEllipse with COIN_EDGE_OPTS (shared by coin calibration)", () => {
  it("measures a dark-on-light disc (coin darker than skin)", () => {
    const g = discPatch(240, 240, 120.4, 119.7, 45.3); // dark disc, light bg
    const fit = fitRadialEdgeEllipse(g, 121, 119, 44, COIN_EDGE_OPTS)!;
    expect(fit).not.toBeNull();
    expect(fit.majorAxisPx / 2).toBeGreaterThan(45.0);
    expect(fit.majorAxisPx / 2).toBeLessThan(45.6);
    expect(fit.fitResidual).toBeLessThan(0.02);
  });

  it("measures a light-on-dark disc (shiny coin) — polarity-agnostic", () => {
    const g = discPatch(240, 240, 120, 120, 45.3, { inner: 210, outer: 55 }); // inverted
    const fit = fitRadialEdgeEllipse(g, 120, 120, 44, COIN_EDGE_OPTS)!;
    expect(fit).not.toBeNull();
    expect(fit.majorAxisPx / 2).toBeGreaterThan(45.0);
    expect(fit.majorAxisPx / 2).toBeLessThan(45.6);
  });

  it("returns null on a featureless patch", () => {
    const flat: Gray = { data: new Float32Array(240 * 240).fill(140), width: 240, height: 240 };
    expect(fitRadialEdgeEllipse(flat, 120, 120, 44, COIN_EDGE_OPTS)).toBeNull();
  });
});
