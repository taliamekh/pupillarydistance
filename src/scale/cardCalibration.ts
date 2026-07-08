/**
 * Card calibration detector (spec §6.1–6.2).
 *
 * ISO/IEC 7810 ID-1 cards are 85.60 × 53.98 mm — the long edge is the largest
 * everyday reference most people own, which maximizes px and thus precision
 * (best held steady against the brow, facing the camera).
 *
 * Pipeline: downscale → Canny → contours → convex quads with the ID-1 aspect
 * (≈1.586) in the plausible size band → refine the corners at native
 * resolution with cornerSubPix → long edge = mean of the two long sides.
 * The long-edge parallelism serves as the tilt gate (axisRatio).
 */
import type { Pt } from "../engine/types";
import type { CvModule } from "../vision/opencvLoader";
import type { RefDetection } from "./coinCalibration";

const ID1_ASPECT = 85.6 / 53.98; // ≈ 1.586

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

    const scale = Math.min(1, 480 / img.width);
    const small = track(new cv.Mat());
    if (scale < 1) {
      cv.resize(gray, small, new cv.Size(Math.round(img.width * scale), Math.round(img.height * scale)));
    } else {
      gray.copyTo(small);
    }
    const blurred = track(new cv.Mat());
    cv.GaussianBlur(small, blurred, new cv.Size(3, 3), 0);
    const edges = track(new cv.Mat());
    cv.Canny(blurred, edges, 50, 130);
    const kernel = track(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3)));
    cv.dilate(edges, edges, kernel);

    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const expSmall = expectedLongPx * scale;
    let bestQuad: Pt[] | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      const approx = new cv.Mat();
      try {
        const peri = cv.arcLength(cnt, true);
        if (peri < expSmall * 1.5) continue; // perimeter of a card ≈ 3.26 × long edge
        cv.approxPolyDP(cnt, approx, 0.03 * peri, true);
        if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
        const pts: Pt[] = [];
        for (let p = 0; p < 4; p++) {
          pts.push({ x: approx.data32S[p * 2], y: approx.data32S[p * 2 + 1] });
        }
        const sides = quadSides(pts);
        const long = (sides[0].len + sides[2].len) / 2;
        const short = (sides[1].len + sides[3].len) / 2;
        const [lo, hi] = long >= short ? [short, long] : [long, short];
        const aspect = hi / lo;
        if (aspect < 1.4 || aspect > 1.8) continue; // ID-1 ≈ 1.586 with tilt slack
        if (hi < expSmall * 0.55 || hi > expSmall * 1.6) continue;
        const score = Math.abs(aspect - ID1_ASPECT) + Math.abs(hi - expSmall) / expSmall;
        if (score < bestScore) {
          bestScore = score;
          bestQuad = pts;
        }
      } finally {
        approx.delete();
        cnt.delete();
      }
    }
    if (!bestQuad) return null;

    // --- refine corners at native resolution ------------------------------
    const fullPts = bestQuad.map((p) => ({ x: p.x / scale, y: p.y / scale }));
    const cornerMat = track(
      cv.matFromArray(4, 1, cv.CV_32FC2, fullPts.flatMap((p) => [p.x, p.y])),
    );
    try {
      const criteria = new cv.TermCriteria(cv.TermCriteria_EPS + cv.TermCriteria_MAX_ITER, 30, 0.01);
      cv.cornerSubPix(gray, cornerMat, new cv.Size(9, 9), new cv.Size(-1, -1), criteria);
      for (let p = 0; p < 4; p++) {
        const rx = cornerMat.data32F[p * 2];
        const ry = cornerMat.data32F[p * 2 + 1];
        // cornerSubPix can wander on weak corners; accept only local moves.
        if (Math.hypot(rx - fullPts[p].x, ry - fullPts[p].y) < 12) {
          fullPts[p] = { x: rx, y: ry };
        }
      }
    } catch {
      /* keep the unrefined corners */
    }

    const sides = quadSides(fullPts);
    const pair =
      (sides[0].len + sides[2].len) / 2 >= (sides[1].len + sides[3].len) / 2
        ? [sides[0].len, sides[2].len]
        : [sides[1].len, sides[3].len];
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

function quadSides(pts: Pt[]): { len: number }[] {
  const out: { len: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    out.push({ len: Math.hypot(b.x - a.x, b.y - a.y) });
  }
  return out;
}
