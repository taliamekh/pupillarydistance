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
 * Detection strategy (per throttled tick):
 *   1. Use the visible iris to set an independent expected coin-size band.
 *   2. Ask OpenCV HoughCircles only for coarse candidate centres.
 *   3. At native resolution, sample 120 radial directions and retain gradient
 *      hits whose edge normals point toward the candidate centre.
 *   4. Require long connected outer-rim arcs (separate arcs may be divided by
 *      fingertips), then robustly fit radius, a small centre correction, and
 *      mild perspective tilt. Never reward the largest possible circle or use
 *      a fitted result to widen its own next search band.
 *   5. Gate on a frontal, sharp, open-eye face frame before collecting a
 *      sample. Blinks pause collection without discarding prior samples.
 *   6. If automatic arc evidence remains insufficient, freeze three good
 *      frames and let the user mark two opposite outside edges in each one.
 *
 * Supported reference sizes verified against official mint specs (spec §6.1):
 *   - Royal Canadian Mint: toonie 28.00 mm, loonie 26.50 mm, quarter 23.88 mm
 *   - US Mint: quarter 24.26 mm, nickel 21.21 mm
 */
import { CONFIG } from "../config";
import { mad, median } from "../engine/aggregation";
import { toGray } from "../engine/qualityGates";
import type { CalibrationRecord, Pt, VisionFrame } from "../engine/types";
import {
  CalibrationDiagnosticsRecorder,
  type CalibrationBlocker,
  type CalibrationDiagnosticSummary,
} from "../store/calibrationDiagnostics";
import { loadOpenCv, type CvModule } from "../vision/opencvLoader";
import { FIT_VERSION } from "../vision/irisFit";
import { detectCard } from "./cardCalibration";
import { fitPartialCircleArcs } from "../vision/partialCircleFit";

export interface CalibrationReference {
  id: string;
  label: string;
  mm: number;
  kind: "coin" | "card";
  country: "Canada" | "United States";
}

export const REFERENCES: CalibrationReference[] = [
  { id: "cad-toonie", label: "Canadian $2 — toonie (28.0 mm)", mm: 28.0, kind: "coin", country: "Canada" },
  { id: "cad-loonie", label: "Canadian $1 — loonie (26.5 mm)", mm: 26.5, kind: "coin", country: "Canada" },
  { id: "cad-quarter", label: "Canadian quarter (23.88 mm)", mm: 23.88, kind: "coin", country: "Canada" },
  { id: "us-quarter", label: "U.S. quarter (24.26 mm)", mm: 24.26, kind: "coin", country: "United States" },
  { id: "us-nickel", label: "U.S. nickel (21.21 mm)", mm: 21.21, kind: "coin", country: "United States" },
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
  phase: "loading-cv" | "searching" | "collecting" | "assisted" | "done" | "failed";
  /** Completed samples available for both eyes (the limiting side). */
  samples: number;
  samplesLeft: number;
  samplesRight: number;
  target: number;
  message: string;
  detection: RefDetection | null;
  /** Visible deadline for the current stage; null when there is no timed wait. */
  secondsRemaining: number | null;
  /** True while a blink/reopening frame has frozen the active countdown. */
  paused: boolean;
  /** A temporary outline is not a lock. Only "locked" can save samples. */
  referenceState: "missing" | "stabilizing" | "locked";
  checks: CalibCheck[];
  diagnostics: CalibrationDiagnosticSummary;
  record?: CalibrationRecord;
  failureReason?: string;
}

export interface CalibCheck {
  id: "camera" | "eyes" | "reference" | "flatness" | "face" | "samples";
  label: string;
  state: "pass" | "wait" | "fail";
  detail: string;
}

export interface AssistedCalibrationView {
  snapshot: HTMLCanvasElement;
  points: Pt[];
}

const ASSISTED_SAMPLES = 3;

/** Remaining active time; paused milliseconds do not consume the deadline. */
export function calibrationSecondsRemaining(
  durationMs: number,
  startedAtMs: number,
  pausedMs: number,
  nowMs: number,
): number {
  return Math.max(0, Math.ceil((durationMs - (nowMs - startedAtMs - pausedMs)) / 1000));
}

export function shouldExtendCalibration(
  leftSamples: number,
  rightSamples: number,
  extensionAlreadyUsed: boolean,
): boolean {
  const minimumNearComplete =
    CONFIG.calibration.minSamples - CONFIG.calibration.recoveryMaxShortfall;
  return !extensionAlreadyUsed && leftSamples >= minimumNearComplete && rightSamples >= minimumNearComplete;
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
  private lastDetection: RefDetection | null = null;
  private lastDetectionAt = 0;
  private detectionStreak = 0;
  private lastSampleFrameTimestamp = -1;
  private lastTickAt = 0;
  private lastEyeFrameTimestamp = -1;
  private openEyeStreak = 0;
  private searchBlinkPauseMs = 0;
  private collectionBlinkPauseMs = 0;
  private collectionExtensionMs = 0;
  private everReferenceLocked = false;
  private lastBlockReason = "";
  private pausedForBlink = false;
  private assisted = false;
  private assistedSnapshot: HTMLCanvasElement | null = null;
  private assistedFrame: VisionFrame | null = null;
  private assistedPoints: Pt[] = [];
  private assistedDetection: RefDetection | null = null;
  private referenceState: CalibProgress["referenceState"] = "missing";
  private checks: CalibCheck[] = initialChecks();
  private readonly diagnostics: CalibrationDiagnosticsRecorder;

  constructor(
    private readonly opts: {
      reference: CalibrationReference;
      video: HTMLVideoElement;
      getLatestFrame: () => VisionFrame | null;
      deviceId: string;
      onProgress: (p: CalibProgress) => void;
    },
  ) {
    this.diagnostics = new CalibrationDiagnosticsRecorder(opts.reference.id);
  }

  async start(): Promise<void> {
    this.running = true;
    this.observe(null, null, "missing", ["loading"]);
    this.emit("loading-cv", null, "Loading the measurement toolkit…");
    try {
      this.cv = await loadOpenCv();
    } catch (e) {
      console.error("[pd] OpenCV load failed", e);
      const message =
        e instanceof Error && e.message ? e.message : "The measurement toolkit couldn't load — try again.";
      this.emit("failed", null, "", message);
      return;
    }
    if (!this.running) return;
    if (this.assisted) return;
    this.startedAt = performance.now();
    this.lastTickAt = this.startedAt;
    this.observe(null, null, "missing", ["no-fresh-frame", "reference-not-found"]);
    this.emit("searching", null, "Show the reference to the camera now.");
    this.scheduleTick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) window.clearTimeout(this.timer);
    this.diagnostics.finish("stopped");
  }

  /** Switch to a deterministic three-picture, two-edge fallback. */
  startAssisted(): void {
    if (this.opts.reference.kind !== "coin") return;
    if (this.timer) window.clearTimeout(this.timer);
    this.running = true;
    this.assisted = true;
    this.assistedSnapshot = null;
    this.assistedFrame = null;
    this.assistedPoints = [];
    this.assistedDetection = null;
    this.ratioL = [];
    this.ratioR = [];
    this.observe(this.opts.getLatestFrame(), null, "missing", ["reference-not-found"]);
    this.emit("assisted", null, "Hold still — taking a clear picture of your coin and eyes.");
    this.scheduleTick();
  }

  getAssistedView(): AssistedCalibrationView | null {
    return this.assistedSnapshot
      ? { snapshot: this.assistedSnapshot, points: [...this.assistedPoints] }
      : null;
  }

  addAssistedPoint(point: Pt): void {
    if (!this.assistedSnapshot || !this.assistedFrame || this.assistedDetection) return;
    if (
      point.x < 0 ||
      point.y < 0 ||
      point.x >= this.assistedSnapshot.width ||
      point.y >= this.assistedSnapshot.height
    ) {
      return;
    }
    this.assistedPoints.push(point);
    if (this.assistedPoints.length < 2) {
      this.referenceState = "stabilizing";
      this.emit("assisted", null, "Now tap the opposite outside edge — choose the widest visible line.");
      return;
    }
    const snapped = snapAssistedDiameter(this.assistedSnapshot, this.assistedPoints[0], this.assistedPoints[1]);
    if (!snapped) {
      this.assistedPoints = [];
      this.emit("assisted", null, "Those points were too close. Tap two opposite outside edges again.");
      return;
    }
    const meanIrisPx =
      (this.assistedFrame.irisLeftPx.majorAxisPx + this.assistedFrame.irisRightPx.majorAxisPx) / 2;
    const expectedPx = (this.opts.reference.mm * meanIrisPx) / CONFIG.scale.populationIrisMm;
    if (snapped.diameterPx < expectedPx * 0.72 || snapped.diameterPx > expectedPx * 1.3) {
      this.assistedPoints = [];
      this.emit(
        "assisted",
        null,
        "Those do not look like opposite coin edges. Tap the two farthest visible outside edges.",
      );
      return;
    }
    this.assistedPoints = snapped.points;
    this.assistedDetection = {
      centerPx: snapped.centerPx,
      diameterPx: snapped.diameterPx,
      axisRatio: 1,
      ellipse: {
        cx: snapped.centerPx.x,
        cy: snapped.centerPx.y,
        rx: snapped.diameterPx / 2,
        ry: snapped.diameterPx / 2,
        angleDeg: 0,
      },
    };
    this.observe(this.assistedFrame, this.assistedDetection, "locked", []);
    this.emit("assisted", this.assistedDetection, "Check the turquoise circle. Use it if it follows the outside rim.");
  }

  resetAssistedPoints(): void {
    if (!this.assistedSnapshot) return;
    this.assistedPoints = [];
    this.assistedDetection = null;
    this.observe(this.assistedFrame, null, "stabilizing", ["reference-stabilizing"]);
    this.emit("assisted", null, "Tap two opposite outside edges of the coin.");
  }

  confirmAssisted(): void {
    const frame = this.assistedFrame;
    const detection = this.assistedDetection;
    if (!frame || !detection) return;
    this.ratioL.push(frame.irisLeftPx.majorAxisPx / detection.diameterPx);
    this.ratioR.push(frame.irisRightPx.majorAxisPx / detection.diameterPx);
    this.observe(frame, detection, "locked", ["accepted"]);
    this.lastDetection = detection;
    if (this.ratioL.length >= ASSISTED_SAMPLES) {
      this.finish(detection, ASSISTED_SAMPLES, 0.02);
      return;
    }
    this.assistedSnapshot = null;
    this.assistedFrame = null;
    this.assistedPoints = [];
    this.assistedDetection = null;
    this.emit(
      "assisted",
      null,
      `Picture ${this.ratioL.length}/${ASSISTED_SAMPLES} saved. Hold still for the next picture.`,
    );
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
    if (phase === "done") this.diagnostics.finish("complete");
    else if (phase === "failed") this.diagnostics.finish("failed");
    const now = performance.now();
    const secondsRemaining =
      phase === "loading-cv" || phase === "assisted" || phase === "done" || phase === "failed"
        ? null
        : this.firstSampleAt > 0
          ? calibrationSecondsRemaining(
              CONFIG.calibration.maxWindowMs + this.collectionExtensionMs,
              this.firstSampleAt,
              this.collectionBlinkPauseMs,
              now,
            )
          : calibrationSecondsRemaining(
              CONFIG.calibration.acquireTimeoutMs,
              this.startedAt,
              this.searchBlinkPauseMs,
              now,
            );
    this.opts.onProgress({
      phase,
      samples: Math.min(this.ratioL.length, this.ratioR.length, CONFIG.calibration.targetSamples),
      samplesLeft: Math.min(this.ratioL.length, CONFIG.calibration.targetSamples),
      samplesRight: Math.min(this.ratioR.length, CONFIG.calibration.targetSamples),
      target: phase === "assisted" ? ASSISTED_SAMPLES : CONFIG.calibration.targetSamples,
      message,
      detection,
      secondsRemaining,
      paused: this.pausedForBlink,
      referenceState: this.referenceState,
      checks: this.checks.map((check) => ({ ...check })),
      diagnostics: this.diagnostics.summary(),
      failureReason,
      record,
    });
  }

  private observe(
    frame: VisionFrame | null,
    detection: RefDetection | null,
    referenceState: CalibProgress["referenceState"],
    blockers: CalibrationBlocker[],
    freshReferenceSeen = detection !== null,
  ): void {
    this.referenceState = referenceState;
    this.checks = calibrationChecks(
      frame,
      detection,
      referenceState,
      this.ratioL.length,
      this.ratioR.length,
      this.assisted ? ASSISTED_SAMPLES : CONFIG.calibration.targetSamples,
      blockers,
    );
    this.diagnostics.record({
      nowMs: performance.now(),
      frameTimestampMs: frame?.timestampMs ?? null,
      blockers,
      samples: Math.min(this.ratioL.length, this.ratioR.length),
      samplesLeft: this.ratioL.length,
      samplesRight: this.ratioR.length,
      referenceSeen: freshReferenceSeen,
      referenceLocked: referenceState === "locked",
      referenceDiameterPx: detection?.diameterPx,
      referenceAxisRatio: detection?.axisRatio,
      eyeRefined: frame ? frame.irisLeftPx.refined && frame.irisRightPx.refined : undefined,
      irisLeftPx: frame?.irisLeftPx.majorAxisPx,
      irisRightPx: frame?.irisRightPx.majorAxisPx,
      quality: frame?.quality,
    });
  }

  private tick(): void {
    const frame = this.opts.getLatestFrame();
    const now = performance.now();
    if (this.assisted) {
      this.tickAssisted(frame, now);
      return;
    }
    const n = Math.min(this.ratioL.length, this.ratioR.length);
    const tickDelta = this.lastTickAt > 0 ? Math.min(500, now - this.lastTickAt) : 0;
    this.lastTickAt = now;

    const frameFresh = !!frame && now - frame.timestampMs <= 900;
    if (frameFresh && frame) {
      const blinking = frame.quality.failures.includes("blink");
      if (frame.timestampMs !== this.lastEyeFrameTimestamp) {
        this.lastEyeFrameTimestamp = frame.timestampMs;
        this.openEyeStreak = blinking ? 0 : this.openEyeStreak + 1;
      }
      if (blinking || this.openEyeStreak < CONFIG.calibration.openEyeRecoveryFrames) {
        this.pausedForBlink = true;
        if (this.firstSampleAt) this.collectionBlinkPauseMs += tickDelta;
        else this.searchBlinkPauseMs += tickDelta;
        const recentDetection = now - this.lastDetectionAt < 800 ? this.lastDetection : null;
        this.observe(
          frame,
          recentDetection,
          recentDetection ? "stabilizing" : "missing",
          blinking ? ["blink"] : ["eyes-not-refined"],
          false,
        );
        this.emit(
          this.ratioL.length ? "collecting" : "searching",
          recentDetection,
          blinking
            ? "Blinking is okay — calibration is paused until your eyes reopen."
            : "Eyes open again — resuming calibration.",
        );
        return;
      }
    }
    this.pausedForBlink = false;

    const searchElapsed = now - this.startedAt - this.searchBlinkPauseMs;
    const collectionElapsed = now - this.firstSampleAt - this.collectionBlinkPauseMs;
    if (!this.firstSampleAt && searchElapsed >= CONFIG.calibration.acquireTimeoutMs) {
      this.stop();
      this.emit(
        "failed",
        null,
        "",
        this.everReferenceLocked
          ? `The ${this.opts.reference.kind} was found, but sampling stayed paused. ${this.lastBlockReason || "Keep your face forward and hold still between blinks."}`
          : `No ${this.opts.reference.kind} lock after 30 active seconds. Show two clear parts of the outside rim, reduce glare, and hold it beside either eye.`,
      );
      return;
    }
    const collectionDuration = CONFIG.calibration.maxWindowMs + this.collectionExtensionMs;
    if (this.firstSampleAt && collectionElapsed >= collectionDuration) {
      if (n >= CONFIG.calibration.minSamples && this.lastDetection) {
        this.finish(this.lastDetection);
      } else if (shouldExtendCalibration(this.ratioL.length, this.ratioR.length, this.collectionExtensionMs > 0)) {
        this.collectionExtensionMs = CONFIG.calibration.recoveryWindowMs;
        this.emit(
          "collecting",
          this.lastDetection,
          `Almost complete — adding ${Math.round(CONFIG.calibration.recoveryWindowMs / 1000)} seconds for strict frames. Left ${this.ratioL.length}, right ${this.ratioR.length}.`,
        );
      } else {
        this.stop();
        this.emit(
          "failed",
          null,
          "",
          `Not enough strict samples were captured: left ${this.ratioL.length}, right ${this.ratioR.length}; each needs at least ${CONFIG.calibration.minSamples}. Blinking is fine; keep the coin still and face forward between blinks.`,
        );
      }
      return;
    }
    if (!frameFresh || !frame) {
      this.observe(null, null, "missing", ["no-fresh-frame", "reference-not-found"]);
      this.emit("searching", null, "Face the camera straight-on.");
      return;
    }

    const detection = this.detect(frame);
    if (detection) {
      const previous = this.lastDetection;
      const stableCenter =
        previous !== null &&
        Math.hypot(
          detection.centerPx.x - previous.centerPx.x,
          detection.centerPx.y - previous.centerPx.y,
        ) <= Math.max(6, detection.diameterPx * 0.2);
      const stableSize =
        previous !== null &&
        Math.abs(detection.diameterPx - previous.diameterPx) / previous.diameterPx <= 0.15;
      this.detectionStreak = stableCenter && stableSize ? this.detectionStreak + 1 : 1;
      this.lastDetection = detection;
      this.lastDetectionAt = now;
    } else if (now - this.lastDetectionAt >= 650) {
      this.detectionStreak = 0;
    }
    // Keep a recently valid outline visible through a few weak/glare frames.
    // It is display/tracking state only: samples still require a fresh hit.
    const hasCoinLock = !!detection && this.detectionStreak >= CONFIG.calibration.lockDetections;
    const displayDetection =
      this.detectionStreak >= 2
        ? detection ?? (now - this.lastDetectionAt < 650 ? this.lastDetection : null)
        : null;
    if (!hasCoinLock) {
      const side = this.opts.reference.kind === "coin" ? "coin" : "card";
      const referenceState = detection ? "stabilizing" : "missing";
      this.observe(
        frame,
        displayDetection ?? detection,
        referenceState,
        [detection ? "reference-stabilizing" : "reference-not-found", ...qualityBlockers(frame)],
        !!detection,
      );
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        displayDetection,
        detection
          ? `Checking the ${side} — hold it still for a moment.`
          : `Hold the ${side} flat beside your eye — two clear outside-rim sections are enough.`,
      );
      return;
    }
    this.everReferenceLocked = true;

    const flatEnough = detection.axisRatio >= CONFIG.calibration.minCoinAxisRatio;
    if (!flatEnough) {
      this.lastBlockReason = "Turn the coin a little more toward the camera.";
      this.observe(frame, detection, "locked", ["reference-tilted", ...qualityBlockers(frame)]);
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        detection,
        `Turn it toward the camera — ${Math.round(detection.axisRatio * 100)}% round, need ${Math.round(CONFIG.calibration.minCoinAxisRatio * 100)}%.`,
      );
      return;
    }
    const globalBlockers = calibrationGlobalBlockers(frame);
    const leftEye = calibrationEyeReadiness(frame, "left");
    const rightEye = calibrationEyeReadiness(frame, "right");
    if (globalBlockers.length > 0 || (!leftEye.ok && !rightEye.ok)) {
      this.lastBlockReason = guidanceFor(frame);
      const blockers = [
        ...new Set([...globalBlockers, ...leftEye.blockers, ...rightEye.blockers]),
      ];
      this.observe(frame, detection, "locked", blockers);
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        detection,
        guidanceFor(frame),
      );
      return;
    }
    this.lastBlockReason = "";

    // The calibration timer can run several times between face-inference
    // frames. Never count the same iris observation more than once.
    if (frame.timestampMs === this.lastSampleFrameTimestamp) {
      this.observe(frame, detection, "locked", ["waiting-new-frame"]);
      this.emit(
        this.ratioL.length ? "collecting" : "searching",
        detection,
        this.ratioL.length
          ? `Hold still — capturing ${this.ratioL.length}/${CONFIG.calibration.targetSamples}`
          : "Hold still…",
      );
      return;
    }
    this.lastSampleFrameTimestamp = frame.timestampMs;

    // Save each eye independently. A poor eyelid/iris edge on one side must
    // not discard the other eye's strict, same-frame coin ratio.
    let acceptedLeft = false;
    let acceptedRight = false;
    if (leftEye.ok && this.ratioL.length < CONFIG.calibration.targetSamples) {
      this.ratioL.push(frame.irisLeftPx.majorAxisPx / detection.diameterPx);
      acceptedLeft = true;
    }
    if (rightEye.ok && this.ratioR.length < CONFIG.calibration.targetSamples) {
      this.ratioR.push(frame.irisRightPx.majorAxisPx / detection.diameterPx);
      acceptedRight = true;
    }
    const anyAccepted = acceptedLeft || acceptedRight;
    const observationBlockers: CalibrationBlocker[] = anyAccepted ? ["accepted"] : [];
    if (!leftEye.ok) observationBlockers.push(...leftEye.blockers);
    if (!rightEye.ok) observationBlockers.push(...rightEye.blockers);
    this.observe(frame, detection, "locked", [...new Set(observationBlockers)]);
    if (!this.firstSampleAt && anyAccepted) {
      this.firstSampleAt = now;
      this.collectionBlinkPauseMs = 0;
    }

    const target = CONFIG.calibration.targetSamples;
    if (this.ratioL.length >= target && this.ratioR.length >= target) {
      this.finish(detection);
      return;
    }
    const savedSide = acceptedLeft && acceptedRight
      ? "both eyes"
      : acceptedLeft
        ? "left eye"
        : acceptedRight
          ? "right eye"
          : "no new eye on this frame";
    this.emit(
      "collecting",
      detection,
      `Saved ${savedSide} — left ${this.ratioL.length}/${target}, right ${this.ratioR.length}/${target}.`,
    );
  }

  private tickAssisted(frame: VisionFrame | null, now: number): void {
    if (this.assistedSnapshot) return;
    const frameFresh = !!frame && now - frame.timestampMs <= 900;
    if (!frameFresh || !frame) {
      this.observe(null, null, "missing", ["no-fresh-frame"]);
      this.emit("assisted", null, "Show your face and coin to the camera.");
      return;
    }
    if (!frame.quality.passed || !frame.irisLeftPx.refined || !frame.irisRightPx.refined) {
      const blockers = qualityBlockers(frame);
      if ((!frame.irisLeftPx.refined || !frame.irisRightPx.refined) && !blockers.includes("eyes-not-refined")) {
        blockers.push("eyes-not-refined");
      }
      this.observe(frame, null, "missing", blockers);
      this.emit("assisted", null, guidanceFor(frame));
      return;
    }
    const video = this.opts.video;
    if (!video.videoWidth || !video.videoHeight) return;
    const snapshot = document.createElement("canvas");
    snapshot.width = video.videoWidth;
    snapshot.height = video.videoHeight;
    const context = snapshot.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    context.drawImage(video, 0, 0, snapshot.width, snapshot.height);
    this.assistedSnapshot = snapshot;
    this.assistedFrame = frame;
    this.observe(frame, null, "stabilizing", ["reference-stabilizing"]);
    this.emit(
      "assisted",
      null,
      `Picture ${this.ratioL.length + 1}/${ASSISTED_SAMPLES}: tap two opposite outside edges of the coin.`,
    );
  }

  private finish(
    lastDetection: RefDetection,
    minSamples: number = CONFIG.calibration.minSamples,
    relSigmaFloor: number = CONFIG.calibration.relSigmaFloor,
  ): void {
    this.stop();
    const c = CONFIG.calibration;
    const mm = this.opts.reference.mm;

    // Median with MAD outlier rejection per eye (spec §6.5).
    const robust = (ratios: number[]): { mm: number; rel: number } | null => {
      const med = median(ratios);
      const m = mad(ratios, med);
      const inliers = m < 1e-9 ? ratios : ratios.filter((r) => Math.abs(r - med) <= 2.5 * m);
      if (inliers.length < minSamples) return null;
      const finalMed = median(inliers);
      const finalMad = mad(inliers, finalMed);
      // 1.4826·MAD ≈ σ for normal noise; /√n for the median's own error, then
      // the coplanarity systematic floor (spec §6 note).
      const rel = Math.max(
        relSigmaFloor,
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

    const eyeMeanMm = (left.mm + right.mm) / 2;
    const eyeDifference = Math.abs(left.mm - right.mm) / eyeMeanMm;
    if (eyeDifference > CONFIG.gates.maxIrisMismatch) {
      this.emit(
        "failed",
        null,
        "",
        `The final left and right iris calibrations differ by ${Math.round(eyeDifference * 100)}%. The strict limit is ${Math.round(CONFIG.gates.maxIrisMismatch * 100)}%, so the run was rejected instead of storing a doubtful scale.`,
      );
      return;
    }

    const record: CalibrationRecord = {
      version: 1,
      fitVersion: FIT_VERSION,
      irisMmLeft: left.mm,
      irisMmRight: right.mm,
      samples: Math.min(this.ratioL.length, this.ratioR.length),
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

    const previousCenter =
      this.lastDetection && performance.now() - this.lastDetectionAt < 1000
        ? {
            x: this.lastDetection.centerPx.x - bx,
            y: this.lastDetection.centerPx.y - by,
          }
        : undefined;
    const acceptCoinCenter = (point: Pt): boolean => {
      const full = { x: point.x + bx, y: point.y + by };
      // A real reference held at the temple is beside the landmarked face and
      // roughly at eye height. This rejects eyes, glasses and mouth shapes.
      const besideFace = full.x <= minX + faceW * 0.15 || full.x >= maxX - faceW * 0.15;
      const nearEyeHeight = Math.abs(full.y - eyeCy) <= faceH * 0.58;
      return besideFace && nearEyeHeight;
    };
    const det = isCard
      ? detectCard(cv, img, expectedPx)
      : detectCoinInBand(
          cv,
          img,
          expectedPx,
          previousCenter,
          acceptCoinCenter,
          this.lastDetection?.diameterPx,
        );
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

function initialChecks(): CalibCheck[] {
  return [
    { id: "camera", label: "Camera frame", state: "wait", detail: "Waiting for the camera." },
    { id: "eyes", label: "Eyes", state: "wait", detail: "Waiting for both eyes." },
    { id: "reference", label: "Coin", state: "wait", detail: "Waiting for the outside rim." },
    { id: "flatness", label: "Coin angle", state: "wait", detail: "Waiting for a coin outline." },
    { id: "face", label: "Face quality", state: "wait", detail: "Waiting for measurements." },
    { id: "samples", label: "Saved references", state: "wait", detail: "0 saved." },
  ];
}

export interface EyeReadiness {
  ok: boolean;
  blockers: CalibrationBlocker[];
  messages: string[];
}

export function calibrationGlobalBlockers(frame: VisionFrame): CalibrationBlocker[] {
  const q = frame.quality;
  const blockers: CalibrationBlocker[] = [];
  if (Math.abs(q.yawDeg) > CONFIG.gates.maxYawDeg || Math.abs(q.pitchDeg) > CONFIG.gates.maxPitchDeg) blockers.push("head-turned");
  if (Math.abs(q.rollDeg) > CONFIG.gates.maxRollDeg) blockers.push("head-tilted");
  if (q.distanceMm !== null && q.distanceMm < CONFIG.gates.minDistanceMm) blockers.push("too-close");
  if (q.distanceMm !== null && q.distanceMm > CONFIG.gates.maxDistanceMm) blockers.push("too-far");
  return blockers;
}

export function calibrationEyeReadiness(frame: VisionFrame, side: "left" | "right"): EyeReadiness {
  const q = frame.quality;
  const g = CONFIG.gates;
  const iris = side === "left" ? frame.irisLeftPx : frame.irisRightPx;
  const ear = side === "left" ? q.earLeft : q.earRight;
  const sharpness = side === "left" ? q.sharpnessLeft : q.sharpnessRight;
  const luma = side === "left" ? q.lumaLeft : q.lumaRight;
  const residual = side === "left" ? q.fitResidualLeft : q.fitResidualRight;
  const blockers: CalibrationBlocker[] = [];
  const messages: string[] = [];
  if (ear < g.minEar) {
    blockers.push("blink");
    messages.push("blink/closed eyelid");
  }
  if (!iris.refined) {
    blockers.push("eyes-not-refined");
    messages.push("iris edge not refined");
  }
  if (sharpness < g.minSharpness) {
    blockers.push("blur");
    messages.push(`focus ${Math.round(sharpness)} < ${g.minSharpness}`);
  }
  if (luma < g.lumaMin) {
    blockers.push("dark");
    messages.push(`light ${Math.round(luma)} < ${g.lumaMin}`);
  } else if (luma > g.lumaMax) {
    blockers.push("bright");
    messages.push(`light ${Math.round(luma)} > ${g.lumaMax}`);
  }
  if (residual > g.maxFitResidual) {
    blockers.push("iris-fit");
    messages.push(`fit error ${residual.toFixed(3)} > ${g.maxFitResidual.toFixed(3)}`);
  }
  return { ok: blockers.length === 0, blockers: [...new Set(blockers)], messages };
}

function qualityBlockers(frame: VisionFrame): CalibrationBlocker[] {
  const blockers: CalibrationBlocker[] = [
    ...new Set([
      ...calibrationGlobalBlockers(frame),
      ...calibrationEyeReadiness(frame, "left").blockers,
      ...calibrationEyeReadiness(frame, "right").blockers,
    ]),
  ];
  if (frame.quality.failures.includes("iris-mismatch")) blockers.push("iris-mismatch");
  return [...new Set(blockers)];
}

function calibrationChecks(
  frame: VisionFrame | null,
  detection: RefDetection | null,
  referenceState: CalibProgress["referenceState"],
  samplesLeft: number,
  samplesRight: number,
  target: number,
  blockers: CalibrationBlocker[],
): CalibCheck[] {
  const blinking = blockers.includes("blink");
  const leftEye = frame ? calibrationEyeReadiness(frame, "left") : null;
  const rightEye = frame ? calibrationEyeReadiness(frame, "right") : null;
  const readyEyes = Number(leftEye?.ok ?? false) + Number(rightEye?.ok ?? false);
  const faceProblems = frame ? globalGuidance(frame) : [];
  const flatEnough = !!detection && detection.axisRatio >= CONFIG.calibration.minCoinAxisRatio;
  const completed = Math.min(samplesLeft, samplesRight);

  return [
    {
      id: "camera",
      label: "Camera frame",
      state: frame ? "pass" : "fail",
      detail: frame ? "A current camera frame is being analyzed." : "No fresh face frame. Keep this tab visible and put your face in view.",
    },
    {
      id: "eyes",
      label: "Eyes",
      state: blinking ? "wait" : readyEyes === 2 ? "pass" : readyEyes === 1 ? "wait" : "fail",
      detail: blinking
        ? "Blink detected. This is okay; saving pauses and resumes after your eyes reopen."
        : !frame
          ? "Waiting for both eyes."
          : `Left: ${leftEye?.ok ? "ready" : leftEye?.messages.join(", ") || "not ready"}. Right: ${rightEye?.ok ? "ready" : rightEye?.messages.join(", ") || "not ready"}.`,
    },
    {
      id: "reference",
      label: "Reference coin",
      state: referenceState === "locked" ? "pass" : referenceState === "stabilizing" ? "wait" : "fail",
      detail: referenceState === "locked"
        ? "The outside rim is locked and may be used for a sample."
        : referenceState === "stabilizing"
          ? "A possible outline is visible, but it is not locked yet. Keep the coin and camera still for three checks."
          : "No trustworthy outside rim is visible. Hold the coin beside one eye, face-on, with two separated rim sections clear.",
    },
    {
      id: "flatness",
      label: "Coin angle",
      state: !detection ? "wait" : flatEnough ? "pass" : "fail",
      detail: !detection
        ? "Waiting until the coin outline is found."
        : flatEnough
          ? `Roundness ${Math.round(detection.axisRatio * 100)}% — angle is acceptable.`
          : `Roundness ${Math.round(detection.axisRatio * 100)}%; at least ${Math.round(CONFIG.calibration.minCoinAxisRatio * 100)}% is required. Turn the coin face toward the camera.`,
    },
    {
      id: "face",
      label: "Face and lighting",
      state: !frame ? "wait" : faceProblems.length === 0 ? "pass" : "fail",
      detail: !frame
        ? "Waiting for face measurements."
        : faceProblems.length === 0
          ? "Strict head angle and distance checks pass. Each eye's focus and lighting are checked separately above."
          : faceProblems.join(" "),
    },
    {
      id: "samples",
      label: "Saved references",
      state: completed >= target ? "pass" : samplesLeft > 0 || samplesRight > 0 ? "wait" : "fail",
      detail: `Left ${samplesLeft}/${target} · Right ${samplesRight}/${target}. Each eye keeps its own strict, good frames instead of discarding both when one eye is unclear.`,
    },
  ];
}

function globalGuidance(frame: VisionFrame): string[] {
  const q = frame.quality;
  const g = CONFIG.gates;
  const messages: string[] = [];
  if (Math.abs(q.yawDeg) > g.maxYawDeg) messages.push(`Point your nose directly at the camera: side turn is ${Math.abs(q.yawDeg).toFixed(1)}°, maximum ${g.maxYawDeg}°.`);
  if (Math.abs(q.pitchDeg) > g.maxPitchDeg) messages.push(`Raise or lower your chin toward level: vertical turn is ${Math.abs(q.pitchDeg).toFixed(1)}°, maximum ${g.maxPitchDeg}°.`);
  if (Math.abs(q.rollDeg) > g.maxRollDeg) messages.push(`Level your head: tilt is ${Math.abs(q.rollDeg).toFixed(1)}°, maximum ${g.maxRollDeg}°.`);
  if (q.distanceMm !== null && q.distanceMm < g.minDistanceMm) messages.push(`Move back: estimated distance is ${q.distanceMm.toFixed(0)} mm; minimum ${g.minDistanceMm} mm.`);
  if (q.distanceMm !== null && q.distanceMm > g.maxDistanceMm) messages.push(`Move closer: estimated distance is ${q.distanceMm.toFixed(0)} mm; maximum ${g.maxDistanceMm} mm.`);
  return messages;
}

function detailedGuidance(frame: VisionFrame): string[] {
  const messages = globalGuidance(frame);
  const left = calibrationEyeReadiness(frame, "left");
  const right = calibrationEyeReadiness(frame, "right");
  if (!left.ok) messages.push(`Left eye: ${left.messages.join(", ")}.`);
  if (!right.ok) messages.push(`Right eye: ${right.messages.join(", ")}.`);
  const irisMean = (frame.irisLeftPx.majorAxisPx + frame.irisRightPx.majorAxisPx) / 2;
  const irisMismatch = irisMean > 0
    ? Math.abs(frame.irisLeftPx.majorAxisPx - frame.irisRightPx.majorAxisPx) / irisMean
    : 1;
  if (irisMismatch > CONFIG.gates.maxIrisMismatch) {
    messages.push(`The two iris fits differ by ${Math.round(irisMismatch * 100)}%; the strict limit is ${Math.round(CONFIG.gates.maxIrisMismatch * 100)}%.`);
  }
  return messages;
}

function guidanceFor(frame: VisionFrame): string {
  return detailedGuidance(frame)[0] ?? "All face checks pass — keep still while the coin locks.";
}

function snapAssistedDiameter(
  snapshot: HTMLCanvasElement,
  first: Pt,
  second: Pt,
): { points: Pt[]; centerPx: Pt; diameterPx: number } | null {
  const initialDistance = Math.hypot(second.x - first.x, second.y - first.y);
  if (initialDistance < 20) return null;
  const ux = (second.x - first.x) / initialDistance;
  const uy = (second.y - first.y) / initialDistance;
  const context = snapshot.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  let image: ImageData;
  try {
    image = context.getImageData(0, 0, snapshot.width, snapshot.height);
  } catch {
    return null;
  }
  const gray = toGray(image.data, image.width, image.height);
  const sample = (x: number, y: number): number | null => {
    if (x < 1 || y < 1 || x >= gray.width - 2 || y >= gray.height - 2) return null;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const i = y0 * gray.width + x0;
    const a = gray.data[i] * (1 - fx) + gray.data[i + 1] * fx;
    const b = gray.data[i + gray.width] * (1 - fx) + gray.data[i + gray.width + 1] * fx;
    return a * (1 - fy) + b * fy;
  };
  const snap = (point: Pt): Pt => {
    let best = point;
    let bestScore = -Infinity;
    for (let offset = -14; offset <= 14; offset += 0.5) {
      const x = point.x + ux * offset;
      const y = point.y + uy * offset;
      const before = sample(x - ux * 1.25, y - uy * 1.25);
      const after = sample(x + ux * 1.25, y + uy * 1.25);
      if (before === null || after === null) continue;
      const score = Math.abs(after - before) - Math.abs(offset) * 0.35;
      if (score > bestScore) {
        bestScore = score;
        best = { x, y };
      }
    }
    return best;
  };
  const points = [snap(first), snap(second)];
  const diameterPx = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
  return {
    points,
    diameterPx,
    centerPx: {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    },
  };
}

// ---------------------------------------------------------------------------
// Coin detector (band-local ImageData → RefDetection in band coords)
// ---------------------------------------------------------------------------

/** Exported for the OpenCV integration test (npm run test:cv). */
export function detectCoinInBand(
  cv: CvModule,
  img: ImageData,
  expectedPx: number,
  previousCenter?: Pt,
  acceptCenter: (center: Pt) => boolean = () => true,
  previousDiameterPx?: number,
): RefDetection | null {
  const gray = toGray(img.data, img.width, img.height);
  const expectedRadius = expectedPx / 2;

  const refineAt = (center: Pt, seedRadius: number, stabilize = false): RefDetection | null => {
    if (center.x < 3 || center.y < 3 || center.x > img.width - 4 || center.y > img.height - 4) {
      return null;
    }
    // Measure connected, geometrically coherent outer-rim arcs. The final
    // search stays anchored to expectedRadius, never to its own last answer.
    const fit = fitPartialCircleArcs(gray, center, expectedRadius);
    if (!fit || fit.fitResidual > 0.032) return null;
    const diameter = fit.diameterPx;
    if (diameter < expectedPx * 0.7 || diameter > expectedPx * 1.35) return null;
    const stableCenter = stabilize
      ? {
          x: center.x + (fit.centerLocal.x - center.x) * 0.35,
          y: center.y + (fit.centerLocal.y - center.y) * 0.35,
        }
      : { x: fit.centerLocal.x, y: fit.centerLocal.y };
    const stableDiameter = stabilize && previousDiameterPx
      ? previousDiameterPx + (diameter - previousDiameterPx) * 0.25
      : diameter;
    return {
      centerPx: stableCenter,
      diameterPx: stableDiameter,
      axisRatio: fit.axisRatio,
      ellipse: {
        cx: stableCenter.x,
        cy: stableCenter.y,
        rx: stableDiameter / 2,
        ry: (stableDiameter * fit.axisRatio) / 2,
        angleDeg: fit.angleDeg,
      },
    };
  };

  if (previousCenter) {
    const tracked = acceptCenter(previousCenter)
      ? refineAt(previousCenter, (previousDiameterPx ?? expectedPx) / 2, true)
      : null;
    if (tracked) return tracked;
  }

  const candidates = houghCoinCandidates(cv, img, expectedPx);
  for (const candidate of candidates) {
    if (!acceptCenter(candidate)) continue;
    const refined = refineAt(candidate, candidate.r);
    if (refined) return refined;
  }
  return null;
}

/** Pass 1: find a coin-sized circle candidate on a downscaled copy (OpenCV). */
function houghCoinCandidates(
  cv: CvModule,
  img: ImageData,
  expectedPx: number,
): { x: number; y: number; r: number }[] {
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
    cv.medianBlur(small, blurred, 5);

    const expSmall = expectedPx * scale;
    const minR = Math.max(6, (expSmall / 2) * 0.78);
    const maxR = (expSmall / 2) * 1.3;

    const circles = track(new cv.Mat());
    cv.HoughCircles(
      blurred,
      circles,
      cv.HOUGH_GRADIENT,
      1.2, // dp
      Math.max(expSmall * 0.9, blurred.rows / 5), // allow side candidate after a facial false positive
      120, // Canny high threshold
      30, // tolerate reflective/bimetallic rims; native refinement rejects false hits
      Math.round(minR),
      Math.round(maxR),
    );
    if (circles.cols < 1) return [];
    // OpenCV returns candidates strongest-first. Try each plausible side of
    // the face instead of letting a strong facial circle hide the real coin.
    return Array.from({ length: circles.cols }, (_, i) => ({
      x: circles.data32F[i * 3] / scale,
      y: circles.data32F[i * 3 + 1] / scale,
      r: circles.data32F[i * 3 + 2] / scale,
    }));
  } catch {
    return [];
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
