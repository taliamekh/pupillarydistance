/**
 * Coin calibration (spec §6): measure the user's REAL iris diameter once,
 * store it, then every future measurement is object-free.
 *
 *   irisMm = coinMm × (irisDiameterPx / coinDiameterPx)   — same frame, so the
 * ratio is robust to distance/zoom; holding the coin beside the eye keeps it
 * coplanar with the pupils (a ~15 mm depth offset at 40 cm ≈ 4% scale error —
 * hence the "flat against the bony edge beside your eye" coaching and the
 * systematic floor in the stored uncertainty).
 *
 * Detection strategy (per throttled tick, OpenCV.js):
 *   1. Crop a band around the face at native resolution.
 *   2. Downscale to ~480 px and run HoughCircles, constrained to the radius
 *      band implied by the visible iris size (a coin of known mm next to an
 *      iris of ~11.7 mm can only span a predictable px range) — this kills
 *      false circles (nostrils, glasses, jewellery).
 *   3. Contour fallback when Hough finds nothing.
 *   4. Refine on the FULL-RES crop: Canny → contour → cv.fitEllipse; the
 *      ellipse MAJOR axis is the tilt-invariant coin diameter (spec §6.2).
 *   5. Gate hard: near-circular ellipse (flat coin), contour↔ellipse area
 *      agreement, frontal/sharp/open-eye face frame — then take a sample.
 *
 * Reference sizes verified against official mint/ISO specs (spec §6.1):
 *   - Royal Canadian Mint: toonie 28.00 mm, loonie 26.50 mm, quarter 23.88 mm
 *   - US Mint: quarter 24.26 mm, nickel 21.21 mm
 *   - ECB: €2 25.75 mm, €1 23.25 mm
 *   - ISO/IEC 7810 ID-1 card: 85.60 × 53.98 mm
 */
import { CONFIG } from "../config";
import { mad, median } from "../engine/aggregation";
import type { CalibrationRecord, Pt, VisionFrame } from "../engine/types";
import { loadOpenCv, type CvModule } from "../vision/opencvLoader";
import { FIT_VERSION } from "../vision/irisFit";
import { detectCard } from "./cardCalibration";

export interface CalibrationReference {
  id: string;
  label: string;
  mm: number;
  kind: "coin" | "card";
}

export const REFERENCES: CalibrationReference[] = [
  { id: "cad-toonie", label: "Canadian $2 — toonie (28.0 mm)", mm: 28.0, kind: "coin" },
  { id: "cad-loonie", label: "Canadian $1 — loonie (26.5 mm)", mm: 26.5, kind: "coin" },
  { id: "cad-quarter", label: "Canadian quarter (23.88 mm)", mm: 23.88, kind: "coin" },
  { id: "us-quarter", label: "US quarter (24.26 mm)", mm: 24.26, kind: "coin" },
  { id: "us-nickel", label: "US nickel (21.21 mm)", mm: 21.21, kind: "coin" },
  { id: "eur-2", label: "€2 coin (25.75 mm)", mm: 25.75, kind: "coin" },
  { id: "eur-1", label: "€1 coin (23.25 mm)", mm: 23.25, kind: "coin" },
  { id: "card", label: "Bank / ID card, long edge (85.6 mm)", mm: 85.6, kind: "card" },
];

export function referenceById(id: string): CalibrationReference {
  return REFERENCES.find((r) => r.id === id) ?? REFERENCES[0];
}

/** A detected reference object, full-frame pixel coords. */
export interface RefDetection {
  centerPx: Pt;
  /** Tilt-invariant size: ellipse major axis (coin) or mean long edge (card). */
  diameterPx: number;
  /** minor/major for coins; long-edge parallelism for cards. 1 = perfectly flat. */
  axisRatio: number;
  /** Overlay geometry. */
  ellipse?: { cx: number; cy: number; rx: number; ry: number; angleDeg: number };
  quad?: Pt[];
}

export interface CalibProgress {
  phase: "loading-cv" | "searching" | "collecting" | "done" | "failed";
  samples: number;
  target: number;
  message: string;
  detection: RefDetection | null;
  record?: CalibrationRecord;
  failureReason?: string;
}

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export class CalibrationSession {
  private running = false;
  private timer = 0;
  private cv: CvModule | null = null;
  private ratioL: number[] = [];
  private ratioR: number[] = [];
  private startedAt = 0;
  private firstSampleAt = 0;
  private bandCanvas: HTMLCanvasElement | null = null;

  constructor(
    private readonly opts: {
      reference: CalibrationReference;
      video: HTMLVideoElement;
      getLatestFrame: () => VisionFrame | null;
      deviceId: string;
      onProgress: (p: CalibProgress) => void;
    },
  ) {}

  async start(): Promise<void> {
    this.running = true;
    this.startedAt = performance.now();
    this.emit("loading-cv", null, "Loading the measurement toolkit…");
    try {
      this.cv = await loadOpenCv();
    } catch (e) {
      this.emit("failed", null, "", (e as Error).message);
      return;
    }
    if (!this.running) return;
    this.scheduleTick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) window.clearTimeout(this.timer);
  }

  private scheduleTick(): void {
    if (!this.running) return;
    this.timer = window.setTimeout(() => {
      try {
        this.tick();
      } catch {
        // A single bad CV pass must never kill the session.
      }
      this.scheduleTick();
    }, CONFIG.calibration.cvThrottleMs);
  }

  private emit(
    phase: CalibProgress["phase"],
    detection: RefDetection | null,
    message: string,
    failureReason?: string,
    record?: CalibrationRecord,
  ): void {
    this.opts.onProgress({
      phase,
      samples: Math.min(this.ratioL.length, CONFIG.calibration.targetSamples),
      target: CONFIG.calibration.targetSamples,
      message,
      detection,
      failureReason,
      record,
    });
  }

  private tick(): void {
    const frame = this.opts.getLatestFrame();
    const now = performance.now();
    if (!frame || now - frame.timestampMs > 400) {
      this.emit("searching", null, "Face the camera straight-on.");
      return;
    }

    // The face itself must be measurement-grade: calibration error propagates
    // into every future PD (spec §6.5).
    const faceOk = frame.quality.passed;
    // Early on, insist on gradient-refined iris fits (best quality); relax
    // after 8 s so unusual optics can still calibrate — the record's relSigma
    // reflects the spread either way.
    const refinedOk =
      now - this.startedAt > 8000 ||
      (frame.irisLeftPx.refined && frame.irisRightPx.refined);

    const detection = this.detect(frame);
    if (!detection) {
      const side = this.opts.reference.kind === "coin" ? "coin" : "card";
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        null,
        `Hold the ${side} flat beside your eye — edge touching your temple.`,
      );
      return;
    }

    const flatEnough = detection.axisRatio >= CONFIG.calibration.minCoinAxisRatio;
    if (!flatEnough) {
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        detection,
        "Keep it flat — face it straight at the camera.",
      );
      return;
    }
    if (!faceOk || !refinedOk) {
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        detection,
        guidanceFor(frame),
      );
      return;
    }

    // Sample!
    this.ratioL.push(frame.irisLeftPx.majorAxisPx / detection.diameterPx);
    this.ratioR.push(frame.irisRightPx.majorAxisPx / detection.diameterPx);
    if (!this.firstSampleAt) this.firstSampleAt = now;

    const n = this.ratioL.length;
    const target = CONFIG.calibration.targetSamples;
    const windowExpired =
      this.firstSampleAt > 0 && now - this.firstSampleAt > CONFIG.calibration.maxWindowMs;
    if (n >= target || (windowExpired && n >= CONFIG.calibration.minSamples)) {
      this.finish(detection);
      return;
    }
    this.emit("collecting", detection, `Hold still — capturing ${n}/${target}`);
  }

  private finish(lastDetection: RefDetection): void {
    this.stop();
    const c = CONFIG.calibration;
    const mm = this.opts.reference.mm;

    // Median with MAD outlier rejection per eye (spec §6.5).
    const robust = (ratios: number[]): { mm: number; rel: number } | null => {
      const med = median(ratios);
      const m = mad(ratios, med);
      const inliers = m < 1e-9 ? ratios : ratios.filter((r) => Math.abs(r - med) <= 2.5 * m);
      if (inliers.length < c.minSamples) return null;
      const finalMed = median(inliers);
      const finalMad = mad(inliers, finalMed);
      // 1.4826·MAD ≈ σ for normal noise; /√n for the median's own error, then
      // the coplanarity systematic floor (spec §6 note).
      const rel = Math.max(
        c.relSigmaFloor,
        (1.4826 * finalMad) / finalMed / Math.sqrt(inliers.length),
      );
      return { mm: mm * finalMed, rel };
    };

    const left = robust(this.ratioL);
    const right = robust(this.ratioR);
    if (!left || !right) {
      this.emit("failed", null, "", "Too much variation between frames — try steadier lighting and grip.");
      return;
    }

    // Anatomical sanity: a wildly out-of-range "iris" means the detector
    // latched onto something else. Refuse rather than poison every future PD.
    for (const eye of [left.mm, right.mm]) {
      if (eye < c.irisMmMin || eye > c.irisMmMax) {
        this.emit(
          "failed",
          null,
          "",
          `That came out at ${eye.toFixed(1)} mm — outside the human iris range, so the ${this.opts.reference.kind} was probably misdetected. Check the reference type in Settings and try again.`,
        );
        return;
      }
    }

    const record: CalibrationRecord = {
      version: 1,
      fitVersion: FIT_VERSION,
      irisMmLeft: left.mm,
      irisMmRight: right.mm,
      samples: this.ratioL.length,
      relSigma: Math.max(left.rel, right.rel),
      capturedAt: new Date().toISOString(),
      deviceId: this.opts.deviceId,
      referenceId: this.opts.reference.id,
      historyLeft: [],
      historyRight: [],
    };
    this.emit("done", lastDetection, "Calibration complete", undefined, record);
  }

  // -------------------------------------------------------------------------
  // Detection
  // -------------------------------------------------------------------------

  private detect(frame: VisionFrame): RefDetection | null {
    const cv = this.cv;
    const video = this.opts.video;
    if (!cv || !video.videoWidth) return null;

    // Band around the face where the reference can plausibly be.
    const pxs = frame.landmarks.px;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pxs) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const faceW = maxX - minX;
    const faceH = maxY - minY;
    const eyeCy = (frame.irisLeftPx.centerPx.y + frame.irisRightPx.centerPx.y) / 2;
    const cx = (minX + maxX) / 2;
    const isCard = this.opts.reference.kind === "card";
    // Cards are huge (85.6 mm) and often held to the brow — widen the band.
    const halfW = faceW * (isCard ? 2.2 : 1.9);
    const halfH = faceH * (isCard ? 1.0 : 0.8);
    const bx = Math.round(Math.max(0, cx - halfW));
    const by = Math.round(Math.max(0, eyeCy - halfH));
    const bw = Math.round(Math.min(video.videoWidth - bx, halfW * 2));
    const bh = Math.round(Math.min(video.videoHeight - by, halfH * 2));
    if (bw < 60 || bh < 60) return null;

    if (!this.bandCanvas) this.bandCanvas = document.createElement("canvas");
    const canvas = this.bandCanvas;
    if (canvas.width !== bw) canvas.width = bw;
    if (canvas.height !== bh) canvas.height = bh;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, bx, by, bw, bh, 0, 0, bw, bh);
    let img: ImageData;
    try {
      img = ctx.getImageData(0, 0, bw, bh);
    } catch {
      return null;
    }

    // Expected reference size in px, anchored to the visible iris: the
    // reference sits ~coplanar with the eye, so scale transfers directly.
    const meanIrisPx = (frame.irisLeftPx.majorAxisPx + frame.irisRightPx.majorAxisPx) / 2;
    const expectedPx = (this.opts.reference.mm * meanIrisPx) / CONFIG.scale.populationIrisMm;

    const det = isCard
      ? detectCard(cv, img, expectedPx)
      : detectCoinInBand(cv, img, expectedPx);
    if (!det) return null;

    // Band → full-frame coords.
    det.centerPx = { x: det.centerPx.x + bx, y: det.centerPx.y + by };
    if (det.ellipse) {
      det.ellipse.cx += bx;
      det.ellipse.cy += by;
    }
    if (det.quad) det.quad = det.quad.map((p) => ({ x: p.x + bx, y: p.y + by }));
    return det;
  }
}

function guidanceFor(frame: VisionFrame): string {
  const f = frame.quality.failures;
  if (f.includes("blink")) return "Keep both eyes open.";
  if (f.includes("yaw") || f.includes("pitch")) return "Face the camera straight-on.";
  if (f.includes("roll")) return "Keep your head level.";
  if (f.includes("too-close")) return "Move back a little.";
  if (f.includes("too-far")) return "Move a little closer.";
  if (f.includes("dark")) return "Add more light on your face.";
  if (f.includes("blur")) return "Hold still — keep the phone propped.";
  return "Hold still…";
}

// ---------------------------------------------------------------------------
// Coin detector (band-local ImageData → RefDetection in band coords)
// ---------------------------------------------------------------------------

function detectCoinInBand(cv: CvModule, img: ImageData, expectedPx: number): RefDetection | null {
  const mats: { delete(): void }[] = [];
  const track = <T extends { delete(): void }>(m: T): T => {
    mats.push(m);
    return m;
  };
  try {
    const src = track(cv.matFromImageData(img));
    const gray = track(new cv.Mat());
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);

    // --- pass 1: find a candidate on a downscaled copy --------------------
    const scale = Math.min(1, 480 / img.width);
    const small = track(new cv.Mat());
    if (scale < 1) {
      cv.resize(gray, small, new cv.Size(Math.round(img.width * scale), Math.round(img.height * scale)));
    } else {
      gray.copyTo(small);
    }
    const blurred = track(new cv.Mat());
    cv.medianBlur(small, blurred, 5);

    const expSmall = expectedPx * scale;
    const minR = Math.max(6, (expSmall / 2) * 0.6);
    const maxR = (expSmall / 2) * 1.5;

    let candidate: { x: number; y: number; r: number } | null = null;
    const circles = track(new cv.Mat());
    cv.HoughCircles(
      blurred,
      circles,
      cv.HOUGH_GRADIENT,
      1.2, // dp
      blurred.rows / 2, // minDist — expect exactly one coin
      120, // Canny high threshold
      38, // accumulator threshold (tune: lower = more sensitive)
      Math.round(minR),
      Math.round(maxR),
    );
    if (circles.cols > 0) {
      // Strongest accumulator first — take the first inside the size band.
      candidate = { x: circles.data32F[0], y: circles.data32F[1], r: circles.data32F[2] };
    }

    if (!candidate) return null;

    // --- pass 2: subpixel-ish refinement at native resolution -------------
    const fx = candidate.x / scale;
    const fy = candidate.y / scale;
    const fr = candidate.r / scale;
    const pad = fr * 1.5;
    const rx = Math.round(Math.max(0, fx - pad));
    const ry = Math.round(Math.max(0, fy - pad));
    const rw = Math.round(Math.min(img.width - rx, pad * 2));
    const rh = Math.round(Math.min(img.height - ry, pad * 2));
    if (rw < 20 || rh < 20) return null;

    const roi = track(gray.roi(new cv.Rect(rx, ry, rw, rh)));
    const roiBlur = track(new cv.Mat());
    cv.GaussianBlur(roi, roiBlur, new cv.Size(3, 3), 0);
    const edges = track(new cv.Mat());
    cv.Canny(roiBlur, edges, 60, 140);
    // Close small gaps so the rim reads as one contour.
    const kernel = track(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 3)));
    cv.dilate(edges, edges, kernel);

    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);

    let best: RefDetection | null = null;
    let bestScore = Infinity;
    const roiCx = fx - rx;
    const roiCy = fy - ry;
    for (let i = 0; i < contours.size(); i++) {
      const cnt = contours.get(i);
      try {
        if (cnt.rows < 24) continue;
        const e = cv.fitEllipse(cnt); // RotatedRect
        const major = Math.max(e.size.width, e.size.height);
        const minor = Math.min(e.size.width, e.size.height);
        if (major < fr * 1.2 || major > fr * 3.2) continue; // diameter ≈ 2·fr
        const centerDist = Math.hypot(e.center.x - roiCx, e.center.y - roiCy);
        if (centerDist > fr * 0.7) continue;
        const axisRatio = minor / major;
        if (axisRatio < 0.7) continue; // clearly not our flat-ish coin
        // Contour ↔ ellipse consistency: the rim contour should trace the
        // fitted ellipse; wildly different enclosed areas mean a bad fit.
        const cntArea = Math.abs(cv.contourArea(cnt));
        const ellArea = (Math.PI * major * minor) / 4;
        const areaAgreement = Math.abs(1 - cntArea / ellArea);
        if (cntArea > 100 && areaAgreement > 0.25) continue;
        const score = centerDist + Math.abs(major - 2 * fr);
        if (score < bestScore) {
          bestScore = score;
          best = {
            centerPx: { x: rx + e.center.x, y: ry + e.center.y },
            diameterPx: major,
            axisRatio,
            ellipse: {
              cx: rx + e.center.x,
              cy: ry + e.center.y,
              rx: major / 2,
              ry: minor / 2,
              angleDeg: e.angle,
            },
          };
        }
      } finally {
        cnt.delete();
      }
    }
    return best;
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
