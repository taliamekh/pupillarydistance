/**
 * Central tunables. Every empirically-tunable constant lives here so the
 * validation plan (VALIDATION.md) can adjust gates/N/d in one place.
 *
 * Values marked "tune" have sensible defaults from the spec's error budget but
 * are expected to be refined against repeatability data (spec §12).
 */
export const CONFIG = {
  appVersion: "0.1.0",

  capture: {
    /** Spec §5.8: collect N valid frames, or the time window, whichever first. */
    targetFrames: 60,
    maxWindowMs: 3000,
    /** Below this many valid frames we refuse to report a number. */
    minFrames: 20,
    countdownSteps: 3,
    countdownStepMs: 800,
    /** All alignment chips must be green this long before the countdown starts. */
    alignHoldMs: 700,
  },

  /** Per-frame hard gates (spec §5.7) — reject, don't average garbage. */
  gates: {
    maxYawDeg: 2,
    maxPitchDeg: 2,
    maxRollDeg: 5,
    /** Eye-aspect-ratio below this = blink. Natural open-eye shape varies
     * widely; the iris side-arc fitter no longer needs a fully exposed circle. */
    minEar: 0.16,
    minDistanceMm: 250,
    maxDistanceMm: 700,
    /** Variance-of-Laplacian on the eye ROI (downscaled to a fixed 96 px height
     *  so the threshold is resolution-independent). tune */
    minSharpness: 24,
    /** Mean eye-ROI luminance band (8-bit). tune */
    lumaMin: 40,
    lumaMax: 215,
    /** Iris ellipse fit residual (fraction of semi-major). tune */
    maxFitResidual: 0.06,
    /** |L−R| iris px diameter mismatch / mean — catches one-eye landmark failures. */
    maxIrisMismatch: 0.08,
  },

  /** Softer live-guidance thresholds (chips), tighter than the hard gates. */
  align: {
    minDistanceMm: 290,
    maxDistanceMm: 560,
    maxRollDeg: 3.5,
    /** Face centre must sit within this fraction of frame around centre. */
    centerFrac: 0.16,
    /** Mean iris motion per frame, as a fraction of frame width. */
    stillFracPerFrame: 0.0016,
    stillWindowFrames: 8,
    /** If no VisionFrame arrived for this long, show "no face". */
    /** Keep guidance stable on slower phones where face inference may be only
     * a few frames per second. */
    faceTimeoutMs: 800,
  },

  calibration: {
    targetSamples: 30,
    minSamples: 15,
    /** Stop an unproductive search instead of leaving the user waiting forever. */
    acquireTimeoutMs: 30000,
    /** Consecutive, spatially consistent detections required before sampling. */
    lockDetections: 3,
    /** Clean open-eye frames required after a blink before sampling resumes. */
    openEyeRecoveryFrames: 2,
    maxWindowMs: 20000,
    /** If both eyes are within this many strict samples of the minimum, keep
     * collecting briefly instead of discarding a nearly complete run. */
    recoveryWindowMs: 10000,
    recoveryMaxShortfall: 5,
    /** Reject an edge-on coin; the ellipse major axis remains its diameter. */
    minCoinAxisRatio: 0.72,
    /** Sanity band for a human iris (horizontal visible iris diameter). */
    irisMmMin: 9.5,
    irisMmMax: 13.5,
    /**
     * Systematic floor on calibration uncertainty: the coin can sit a few mm
     * off the eye plane (≈15 mm offset at 40 cm ≈ 4% — spec §6 note). With the
     * "flat against the bony edge beside your eye" placement the typical
     * residual offset is ~4–8 mm → ~1–2%. tune against ground truth.
     */
    relSigmaFloor: 0.01,
    /** OpenCV pass throttle during calibration (ms between attempts). */
    cvThrottleMs: 130,
    /** Max calibration history kept for the running median (spec §6.6). */
    historyMax: 5,
  },

  scale: {
    /** Population mean horizontal visible iris diameter (Caucasian/Asian pooled
     *  meta values cluster at 11.6–11.8 mm; MediaPipe Iris uses 11.7). */
    populationIrisMm: 11.7,
    /** Population σ ≈ 0.5 mm → 0.5/11.7 relative. Drives the honest CI when
     *  the user skipped calibration. */
    populationRelSigma: 0.043,
    calibratedConfidence: 0.92,
    populationConfidence: 0.35,
  },

  defaults: {
    /** Eye rotation-centre depth `d` for convergence correction (spec §5.5). */
    eyeRotationCenterMm: 12,
    readingDistanceMm: 400,
    /** Default horizontal FOV when no device profile knows better (spec §5.4). */
    hfovPhoneDeg: 60,
    hfovDesktopDeg: 65,
  },

  confidence: {
    /** Weighted contributions to the 0..1 confidence score (spec §5.8). */
    weights: {
      scale: 0.3,
      frames: 0.2,
      pose: 0.15,
      fit: 0.15,
      refined: 0.1,
      device: 0.1,
    },
    highMin: 0.72,
    mediumMin: 0.45,
    /** Absolute CI floor — a quarter-pixel of typical scale (mm). */
    ciFloorMm: 0.05,
  },
} as const;

export type AppConfig = typeof CONFIG;
