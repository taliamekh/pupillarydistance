/**
 * Card calibration detector (spec §6.1–6.2).
 *
 * ISO/IEC 7810 ID-1 cards are 85.60 × 53.98 mm — the long edge is the largest
 * everyday reference most people own, which maximizes px and thus precision
 * (best held steady against the brow, facing the camera).
 *
 * Pipeline: quad search on a downscaled copy (fast), then a second quad
 * search on the native-resolution crop around the hit for full precision.
 * (cv.cornerSubPix is NOT exported by the official opencv.js build, so
 * refinement re-detects at native res instead — same primitives, ~1 px
 * corners.) The long-edge parallelism serves as the tilt gate (axisRatio).
 */
import type { Pt } from "../engine/types";
import type { CvModule } from "../vision/opencvLoader";
import type { RefDetection } from "./coinCalibration";

const ID1_ASPECT = 85.6 / 53.98; // ≈ 1.586

interface QuadHit {
  pts: Pt[];
  longEdge: number;
  score: number;
}

/** Find the best card-like convex quad in a grayscale mat. */
function findQuad(cv: CvModule, gray: unknown, expectedLongPx: number): QuadHit | null {
  const mats: { delete(): void }[] = [];
  const track = <T extends { delete(): void }>(m: T): T => {
    mats.push(m);
    return m;
  };
  try {
    const blurred = track(new cv.Mat());
    cv.GaussianBlur(gray, blurred, new cv.Size(3, 3), 0);
    const edges = track(new cv.Mat());
    cv.Canny(blurred, edges, 50, 130);
    const kernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    cv.dilate(edges, edges, kernel);

    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    let best: QuadHit | null = null;
    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      const approx = new cv.Mat();
      try {
        const peri = cv.arcLength(cnt, true);
        if (peri < expectedLongPx * 1.5) continue; // card perimeter ≈ 3.26 × long edge
        cv.approxPolyDP(cnt, approx, 0.03 * peri, true);
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        const pts: Pt[] = [];
        for (let p = 0; p < 4; p++) {
          pts.push({ x: approx.data32S[p * 2], y: approx.data32S[p * 2 + 1] });
        }
        const sides = quadSides(pts);
        const a = (sides[0] + sides[2]) / 2;
        const b = (sides[1] + sides[3]) / 2;
        const [short, long] = a >= b ? [b, a] : [a, b];
        const aspect = long / short;
        if (aspect < 1.4 || aspect > 1.8) continue; // ID-1 ≈ 1.586 with tilt slack
        if (long < expectedLongPx * 0.55 || long > expectedLongPx * 1.6) continue;
        const score = Math.abs(aspect - ID1_ASPECT) + Math.abs(long - expectedLongPx) / expectedLongPx;
        if (!best || score < best.score) {
          best = { pts, longEdge: long, score };
        }
      } finally {
        approx.delete();
        cnt.delete();
      }
    }
    return best;
  } finally {
    for (const m of mats) {
      try {
        m.delete();
      } catch {
        /* already deleted */
      }
    }
  }
}

export function detectCard(cv: CvModule, img: ImageData, expectedLongPx: number): RefDetection | null {
  const mats: { delete(): void }[] = [];
  const track = <T extends { delete(): void }>(m: T): T => {
    mats.push(m);
    return m;
  };
  try {
    const src = track(cv.matFromImageData(img));
    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // --- pass 1: find a candidate on a downscaled copy ---------------------
    const scale = Math.min(1, 480 / img.width);
    const small = track(new cv.Mat());
    if (scale < 1) {
      cv.resize(gray, small, new cv.Size(Math.round(img.width * scale), Math.round(img.height * scale)));
    } else {
      gray.copyTo(small);
    }
    const rough = findQuad(cv, small, expectedLongPx * scale);
    if (!rough) return null;

    // --- pass 2: re-detect at native resolution around the hit -------------
    let fullPts = rough.pts.map((p) => ({ x: p.x / scale, y: p.y / scale }));
    if (scale < 1) {
      const xs = fullPts.map((p) => p.x);
      const ys = fullPts.map((p) => p.y);
      const pad = expectedLongPx * 0.08;
      const rx = Math.round(Math.max(0, Math.min(...xs) - pad));
      const ry = Math.round(Math.max(0, Math.min(...ys) - pad));
      const rw = Math.round(Math.min(img.width - rx, Math.max(...xs) - Math.min(...xs) + pad * 2));
      const rh = Math.round(Math.min(img.height - ry, Math.max(...ys) - Math.min(...ys) + pad * 2));
      if (rw > 40 && rh > 40) {
        const roi = track(gray.roi(new cv.Rect(rx, ry, rw, rh)));
        const fine = findQuad(cv, roi, expectedLongPx);
        if (fine) {
          fullPts = fine.pts.map((p) => ({ x: p.x + rx, y: p.y + ry }));
        }
        // No fine hit → keep the scaled rough corners (graceful degradation).
      }
    }

    const sides = quadSides(fullPts);
    const pair =
      (sides[0] + sides[2]) / 2 >= (sides[1] + sides[3]) / 2
        ? [sides[0], sides[2]]
        : [sides[1], sides[3]];
    const longEdge = (pair[0] + pair[1]) / 2;
    // Parallelism of the two long edges doubles as the tilt gate: a card
    // pitched toward/away from the camera foreshortens one of them.
    const parallelism = Math.min(pair[0], pair[1]) / Math.max(pair[0], pair[1]);

    const cx = fullPts.reduce((a, p) => a + p.x, 0) / 4;
    const cy = fullPts.reduce((a, p) => a + p.y, 0) / 4;
    return {
      centerPx: { x: cx, y: cy },
      diameterPx: longEdge,
      // Map parallelism onto the same 0..1 "flatness" scale the coin gate
      // uses (threshold 0.85): amplify ×10 so 1.5% long-edge disagreement
      // sits right at the gate. tune
      axisRatio: Math.max(0, 1 - (1 - parallelism) * 10),
      quad: fullPts,
    };
  } catch {
    return null;
  } finally {
    for (const m of mats) {
      try {
        m.delete();
      } catch {
        /* already deleted */
      }
    }
  }
}

function quadSides(pts: Pt[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    out.push(Math.hypot(b.x - a.x, b.y - a.y));
  }
  return out;
}
