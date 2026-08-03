/**
 * Orchestrator (spec §3, §7): owns the state machine
 *
 *   welcome → setup → align → countdown → capture → results
 *                    ↘ calibrate (supported Canadian/U.S. coin) ↗
 *
 * runs the measurement pipeline over VisionFrames, and exposes a small
 * observable AppState for the UI layer. No DOM knowledge beyond the video
 * element handed in by the camera screen.
 */
import { CONFIG } from "./config";
import { aggregateMeasurement } from "./engine/aggregation";
import { convergenceToFarMm } from "./engine/corrections";
import { monocularSplitPx, pdPx } from "./engine/pdCore";
import { QualityEvaluator } from "./engine/qualityGates";
import type {
  CalibrationRecord,
  CaptureCapabilities,
  DeviceProfile,
  FramePd,
  GateFailure,
  MeasurementOutcome,
  ScaleContext,
  VisionFrame,
} from "./engine/types";
import { detectRuntime, planMethod, type MethodPlan } from "./capture/capability";
import { AndroidNativeAdapter } from "./capture/androidNativeAdapter";
import { IosAppClipDepthAdapter } from "./capture/iosAppClipDepthAdapter";
import { WebRgbAdapter, CameraError } from "./capture/webRgbAdapter";
import { matchProfile } from "./capture/deviceProfiles";
import {
  CalibrationSession,
  referenceById,
  type CalibProgress,
} from "./scale/coinCalibration";
import { IrisScaleProvider } from "./scale/irisScaleProvider";
import { DepthScaleProvider } from "./scale/depthScaleProvider";
import {
  clearCalibration,
  loadCalibration,
  mergeCalibration,
  saveCalibration,
} from "./store/calibrationStore";
import {
  DEFAULT_SETTINGS,
  getDeviceId,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./store/settingsStore";
import { MIDLINE } from "./vision/faceLandmarker";

export type Screen = "welcome" | "setup" | "camera" | "results" | "settings";
export type CameraMode = "measure" | "calibrate";
export type CameraPhase = "starting" | "align" | "countdown" | "capturing" | "calibrating";

export interface AlignChips {
  face: boolean;
  distance: "closer" | "back" | "ok" | "unknown";
  centered: boolean;
  level: boolean;
  still: boolean;
  lit: boolean;
  allOk: boolean;
}

const IDLE_CHIPS: AlignChips = {
  face: false,
  distance: "unknown",
  centered: false,
  level: false,
  still: false,
  lit: false,
  allOk: false,
};

export interface AppState {
  screen: Screen;
  returnScreen: Screen;
  cameraMode: CameraMode;
  cameraPhase: CameraPhase;
  chips: AlignChips;
  countdownValue: number | null;
  captureProgress: { valid: number; target: number; secondsRemaining: number } | null;
  calibProgress: CalibProgress | null;
  outcome: MeasurementOutcome | null;
  calibration: CalibrationRecord | null;
  justCalibrated: boolean;
  settings: AppSettings;
  plan: MethodPlan | null;
  profile: DeviceProfile;
  capabilities: CaptureCapabilities | null;
  torchOn: boolean;
  cameraError: { kind: string; message: string } | null;
}

export type StateListener = (state: AppState, kind: "screen" | "tick") => void;

export class Orchestrator {
  readonly state: AppState;
  /** Latest processed frame — read by the overlay/debug HUD, not part of state. */
  lastFrame: VisionFrame | null = null;

  private listeners = new Set<StateListener>();
  private webAdapter: WebRgbAdapter;
  private adapters;
  private irisProvider = new IrisScaleProvider();
  private depthProvider = new DepthScaleProvider();
  private videoEl: HTMLVideoElement | null = null;

  /** Bumped by stopCameraFlow/startCamera — stale async starts bail on mismatch. */
  private camGen = 0;

  // Alignment / capture bookkeeping
  private lastFaceAt = 0;
  private alignOkSince = 0;
  private motionHistory: { x: number; y: number; t: number }[] = [];
  private countdownTimer = 0;
  private samples: FramePd[] = [];
  private failureCounts: Partial<Record<GateFailure, number>> = {};
  private framesCaptured = 0;
  private captureStartedAt = 0;
  private calibSession: CalibrationSession | null = null;

  constructor() {
    const runtime = detectRuntime();
    const profile = matchProfile(runtime.ua);
    const evaluator = new QualityEvaluator({
      profile,
      getIrisMm: () => {
        const cal = this.state.calibration;
        return cal ? (cal.irisMmLeft + cal.irisMmRight) / 2 : CONFIG.scale.populationIrisMm;
      },
    });
    this.webAdapter = new WebRgbAdapter({
      evaluator,
      onStatus: (faceDetected) => {
        if (faceDetected) this.lastFaceAt = performance.now();
      },
    });
    // Preference order per spec §3.2 — depth-capable adapters first.
    this.adapters = [new IosAppClipDepthAdapter(), new AndroidNativeAdapter(), this.webAdapter];

    this.state = {
      screen: "welcome",
      returnScreen: "welcome",
      cameraMode: "measure",
      cameraPhase: "starting",
      chips: { ...IDLE_CHIPS },
      countdownValue: null,
      captureProgress: null,
      calibProgress: null,
      outcome: null,
      calibration: loadCalibration(),
      justCalibrated: false,
      settings: loadSettings(),
      plan: null,
      profile,
      capabilities: null,
      torchOn: false,
      cameraError: null,
    };
  }

  // --------------------------------------------------------------------- UI

  subscribe(fn: StateListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(kind: "screen" | "tick"): void {
    for (const fn of this.listeners) fn(this.state, kind);
  }

  async boot(): Promise<void> {
    try {
      this.state.plan = await planMethod({
        adapters: this.adapters,
        calibration: this.state.calibration,
        profile: this.state.profile,
      });
    } catch {
      this.state.plan = null; // no camera at all — welcome screen explains
    }
    // Overlap the ~12 MB first-run model download with the welcome screen.
    this.webAdapter.warmup();
    this.emit("screen");
  }

  private scaleCtx(): ScaleContext {
    return { calibration: this.state.calibration, profile: this.state.profile };
  }

  // ------------------------------------------------------------ navigation

  goWelcome(): void {
    this.stopCameraFlow();
    this.state.screen = "welcome";
    this.state.outcome = null;
    this.emit("screen");
  }

  goSetup(mode: CameraMode): void {
    this.state.cameraMode = mode;
    this.state.screen = "setup";
    this.state.cameraError = null;
    this.emit("screen");
  }

  goCamera(): void {
    this.state.screen = "camera";
    this.state.cameraPhase = "starting";
    this.state.chips = { ...IDLE_CHIPS };
    this.state.countdownValue = null;
    this.state.captureProgress = null;
    this.state.calibProgress = null;
    this.state.justCalibrated = false;
    this.emit("screen");
  }

  openSettings(): void {
    if (this.state.screen === "camera") this.stopCameraFlow();
    this.state.returnScreen = this.state.screen === "settings" ? this.state.returnScreen : this.state.screen;
    this.state.screen = "settings";
    this.emit("screen");
  }

  closeSettings(): void {
    this.state.screen = this.state.returnScreen === "camera" ? "welcome" : this.state.returnScreen;
    this.emit("screen");
  }

  retry(): void {
    this.state.outcome = null;
    this.goSetup("measure");
  }

  // -------------------------------------------------------------- settings

  updateSettings(patch: Partial<AppSettings>): void {
    this.state.settings = { ...this.state.settings, ...patch };
    saveSettings(this.state.settings);
    if (patch.torchEnabled !== undefined && this.videoEl) {
      void this.webAdapter.setTorch(patch.torchEnabled).then((ok) => {
        this.state.torchOn = ok && patch.torchEnabled === true;
        this.emit("tick");
      });
    }
    this.emit("tick");
  }

  resetSettings(): void {
    this.updateSettings({ ...DEFAULT_SETTINGS });
  }

  clearCalibrationData(): void {
    clearCalibration();
    this.state.calibration = null;
    void this.boot(); // re-plan: back to "needs calibration"
  }

  // ---------------------------------------------------------------- camera

  async startCamera(videoEl: HTMLVideoElement): Promise<void> {
    const gen = ++this.camGen;
    const adapter = this.state.plan?.adapter ?? this.webAdapter;
    this.videoEl = videoEl;
    this.state.cameraError = null;
    this.state.cameraPhase = "starting";
    this.emit("tick");
    try {
      await adapter.start(videoEl, (f) => this.onFrame(f));
    } catch (e) {
      if (gen !== this.camGen) return; // superseded start — never surface a stale error
      console.error("[pd] camera start failed", e);
      const message =
        e instanceof Error && e.message
          ? e.message
          : "The camera couldn't start. Close other apps or tabs that use it, then try again.";
      this.state.cameraError = { kind: e instanceof CameraError ? e.kind : "other", message };
      this.emit("tick");
      return;
    }
    if (gen !== this.camGen) return; // user navigated away while starting
    this.state.capabilities = adapter.capabilities();
    if (this.state.settings.torchEnabled) {
      this.state.torchOn = await this.webAdapter.setTorch(true);
      if (gen !== this.camGen) return;
    }
    this.state.cameraPhase = this.state.cameraMode === "calibrate" ? "calibrating" : "align";
    if (this.state.cameraMode === "calibrate") this.startCalibration();
    this.emit("tick");
  }

  stopCameraFlow(): void {
    this.camGen++;
    this.calibSession?.stop();
    this.calibSession = null;
    if (this.countdownTimer) window.clearTimeout(this.countdownTimer);
    this.countdownTimer = 0;
    this.webAdapter.stop();
    this.videoEl = null;
    this.lastFrame = null;
    this.motionHistory = [];
    this.alignOkSince = 0;
    this.state.torchOn = false;
  }

  // ------------------------------------------------------------ frame flow

  private onFrame(frame: VisionFrame): void {
    this.lastFrame = frame;
    this.trackMotion(frame);
    this.updateChips(frame);

    switch (this.state.cameraPhase) {
      case "align":
        this.maybeStartCountdown();
        break;
      case "capturing":
        this.collectSample(frame);
        break;
      // countdown ticks on a timer; calibrating pulls frames itself
    }
    this.emit("tick");
  }

  private trackMotion(frame: VisionFrame): void {
    const mid = {
      x: (frame.irisLeftPx.centerPx.x + frame.irisRightPx.centerPx.x) / 2,
      y: (frame.irisLeftPx.centerPx.y + frame.irisRightPx.centerPx.y) / 2,
      t: frame.timestampMs,
    };
    this.motionHistory.push(mid);
    if (this.motionHistory.length > CONFIG.align.stillWindowFrames) this.motionHistory.shift();
  }

  private isStill(frameWidth: number): boolean {
    const h = this.motionHistory;
    if (h.length < CONFIG.align.stillWindowFrames) return false;
    let total = 0;
    for (let i = 1; i < h.length; i++) {
      total += Math.hypot(h[i].x - h[i - 1].x, h[i].y - h[i - 1].y);
    }
    return total / (h.length - 1) < CONFIG.align.stillFracPerFrame * frameWidth;
  }

  private updateChips(frame: VisionFrame): void {
    const a = CONFIG.align;
    const q = frame.quality;
    const face = performance.now() - this.lastFaceAt < a.faceTimeoutMs;

    let distance: AlignChips["distance"] = "unknown";
    if (q.distanceMm !== null) {
      distance =
        q.distanceMm < a.minDistanceMm ? "back" : q.distanceMm > a.maxDistanceMm ? "closer" : "ok";
    }

    // Face centred: iris midpoint within the central band of the frame.
    const midX = (frame.irisLeftPx.centerPx.x + frame.irisRightPx.centerPx.x) / 2;
    const midY = (frame.irisLeftPx.centerPx.y + frame.irisRightPx.centerPx.y) / 2;
    const centered =
      Math.abs(midX / frame.imageWidthPx - 0.5) < a.centerFrac &&
      Math.abs(midY / frame.imageHeightPx - 0.45) < a.centerFrac * 1.4;

    const level = Math.abs(q.rollDeg) <= a.maxRollDeg;
    const still = this.isStill(frame.imageWidthPx);
    const lit =
      q.lumaLeft >= CONFIG.gates.lumaMin &&
      q.lumaRight >= CONFIG.gates.lumaMin &&
      q.lumaLeft <= CONFIG.gates.lumaMax &&
      q.lumaRight <= CONFIG.gates.lumaMax;

    // The countdown/capture additionally needs head pose within gate range —
    // fold it into "centered" guidance? No: pose has its own hard gates; for
    // chips we surface it through "level" + the countdown pose check.
    const poseOk = Math.abs(q.yawDeg) <= CONFIG.gates.maxYawDeg + 1 && Math.abs(q.pitchDeg) <= CONFIG.gates.maxPitchDeg + 1;

    const allOk = face && distance === "ok" && centered && level && still && lit && poseOk;
    this.state.chips = { face, distance, centered, level, still, lit, allOk };
  }

  private maybeStartCountdown(): void {
    if (!this.state.chips.allOk) {
      this.alignOkSince = 0;
      return;
    }
    const now = performance.now();
    if (!this.alignOkSince) this.alignOkSince = now;
    if (now - this.alignOkSince < CONFIG.capture.alignHoldMs) return;

    this.state.cameraPhase = "countdown";
    this.state.countdownValue = CONFIG.capture.countdownSteps;
    const step = () => {
      // Abort if alignment fell apart mid-countdown.
      if (!this.state.chips.allOk || this.state.cameraPhase !== "countdown") {
        this.state.cameraPhase = "align";
        this.state.countdownValue = null;
        this.alignOkSince = 0;
        this.emit("tick");
        return;
      }
      const next = (this.state.countdownValue ?? 1) - 1;
      if (next <= 0) {
        this.beginCapture();
      } else {
        this.state.countdownValue = next;
        this.countdownTimer = window.setTimeout(step, CONFIG.capture.countdownStepMs);
      }
      this.emit("tick");
    };
    this.countdownTimer = window.setTimeout(step, CONFIG.capture.countdownStepMs);
    this.emit("tick");
  }

  private beginCapture(): void {
    this.state.cameraPhase = "capturing";
    this.state.countdownValue = null;
    this.samples = [];
    this.failureCounts = {};
    this.framesCaptured = 0;
    this.captureStartedAt = performance.now();
    this.state.captureProgress = {
      valid: 0,
      target: CONFIG.capture.targetFrames,
      secondsRemaining: Math.ceil(CONFIG.capture.maxWindowMs / 1000),
    };
  }

  private collectSample(frame: VisionFrame): void {
    this.framesCaptured++;
    const q = frame.quality;

    if (!q.passed) {
      for (const f of q.failures) {
        this.failureCounts[f] = (this.failureCounts[f] ?? 0) + 1;
      }
    } else {
      const sample = this.buildFramePd(frame);
      if (sample) this.samples.push(sample);
      else this.failureCounts.fit = (this.failureCounts.fit ?? 0) + 1;
    }

    const elapsed = performance.now() - this.captureStartedAt;
    this.state.captureProgress = {
      valid: this.samples.length,
      target: CONFIG.capture.targetFrames,
      secondsRemaining: Math.max(0, Math.ceil((CONFIG.capture.maxWindowMs - elapsed) / 1000)),
    };
    if (
      this.samples.length >= CONFIG.capture.targetFrames ||
      elapsed >= CONFIG.capture.maxWindowMs
    ) {
      this.finishCapture();
    }
  }

  private buildFramePd(frame: VisionFrame): FramePd | null {
    const ctx = this.scaleCtx();
    // Depth first when a future adapter provides it (spec §3.2.1), else iris.
    const scale = this.depthProvider.getScale(frame, ctx) ?? this.irisProvider.getScale(frame, ctx);
    if (!scale) return null;
    const D = frame.quality.distanceMm;
    if (D === null) return null;

    const L = frame.irisLeftPx;
    const R = frame.irisRightPx;
    const d = this.state.profile.eyeRotationCenterMm ?? CONFIG.defaults.eyeRotationCenterMm;

    const pdNearMm = pdPx(L.centerPx, R.centerPx) * scale.mmPerPx;
    const pdFarMm = convergenceToFarMm(pdNearMm, D, d);
    // The convergence factor applies equally to each half (symmetric fixation).
    const farFactor = pdNearMm > 0 ? pdFarMm / pdNearMm : 1;

    const midlinePts = MIDLINE.map((i) => frame.landmarks.px[i]);
    const split = monocularSplitPx(L.centerPx, R.centerPx, midlinePts);

    return {
      pdNearMm,
      pdFarMm,
      distanceMm: D,
      mmPerPx: scale.mmPerPx,
      halfLeftMm: split ? split.leftPx * scale.mmPerPx * farFactor : null,
      halfRightMm: split ? split.rightPx * scale.mmPerPx * farFactor : null,
      irisPxLeft: L.majorAxisPx,
      irisPxRight: R.majorAxisPx,
      scaleConfidence: scale.confidence,
      refined: L.refined && R.refined,
      yawDeg: frame.quality.yawDeg,
      pitchDeg: frame.quality.pitchDeg,
      fitResidual: (L.fitResidual + R.fitResidual) / 2,
    };
  }

  private finishCapture(): void {
    const ctx = this.scaleCtx();
    const usedDepth = this.samples.length > 0 && this.state.plan?.scaleMode === "depth";
    const outcome: MeasurementOutcome = aggregateMeasurement(this.samples, {
      scaleProviderId: usedDepth ? "depth" : "iris",
      methodLabel: usedDepth ? "depth (metric)" : IrisScaleProvider.methodLabel(ctx),
      scaleRelSigma: usedDepth ? 0.005 : IrisScaleProvider.relSigma(ctx),
      accuracyClass: this.state.profile.accuracyClass,
      readingDistanceMm: this.state.settings.readingDistanceMm,
      failureCounts: this.failureCounts,
      framesCaptured: this.framesCaptured,
    });
    this.state.outcome = outcome;
    this.stopCameraFlow();
    this.state.screen = "results";
    this.emit("screen");
  }

  // ------------------------------------------------------------ calibration

  private startCalibration(): void {
    const video = this.videoEl;
    if (!video) return;
    const reference = referenceById(this.state.settings.referenceId);
    this.calibSession = new CalibrationSession({
      reference,
      video,
      getLatestFrame: () => this.lastFrame,
      deviceId: getDeviceId(),
      onProgress: (p) => this.onCalibProgress(p),
    });
    void this.calibSession.start();
  }

  private onCalibProgress(p: CalibProgress): void {
    this.state.calibProgress = p;
    if (p.phase === "done" && p.record) {
      const merged = mergeCalibration(p.record, this.state.calibration);
      saveCalibration(merged);
      this.state.calibration = merged;
      this.state.justCalibrated = true;
      // Seamlessly roll into a measurement with the fresh calibration: the
      // camera is already running and aligned-ish.
      this.state.cameraMode = "measure";
      this.state.cameraPhase = "align";
      this.state.calibProgress = null;
      this.alignOkSince = 0;
      void this.boot(); // refresh the method plan shown in settings
    }
    this.emit("tick");
  }

  restartCalibration(): void {
    this.calibSession?.stop();
    this.state.calibProgress = null;
    if (this.state.cameraPhase === "calibrating") this.startCalibration();
  }

  startAssistedCalibration(): void {
    this.calibSession?.startAssisted();
  }

  calibrationTap(point: { x: number; y: number }): void {
    this.calibSession?.addAssistedPoint(point);
  }

  confirmAssistedCalibration(): void {
    this.calibSession?.confirmAssisted();
  }

  resetAssistedCalibration(): void {
    this.calibSession?.resetAssistedPoints();
  }

  assistedCalibrationView() {
    return this.calibSession?.getAssistedView() ?? null;
  }

  // ---------------------------------------------------------------- export

  resultText(): string {
    const o = this.state.outcome;
    if (!o?.ok) return "";
    const r = o.result;
    const line = (label: string, v: string) => `${label}: ${v}`;
    return [
      line("Pupillary distance (distance vision)", `${r.pdFarMm.toFixed(1)} mm ± ${r.ciMm.toFixed(1)} (${r.confidence} confidence)`),
      line(`Near PD (${(r.readingDistanceMm / 10).toFixed(0)} cm)`, `${r.pdNearMm.toFixed(1)} mm`),
      r.monocularRightMm !== null && r.monocularLeftMm !== null
        ? line("Monocular (right / left)", `${r.monocularRightMm.toFixed(1)} / ${r.monocularLeftMm.toFixed(1)} mm`)
        : "",
      line("Method", r.method),
      line("Measured", new Date(r.capturedAt).toLocaleString()),
      "Measured with PD Measure — processed entirely on this device.",
    ]
      .filter(Boolean)
      .join("\n");
  }

  resultJson(): string {
    const o = this.state.outcome;
    if (!o?.ok) return "{}";
    return JSON.stringify(
      {
        app: "pd-measure",
        version: CONFIG.appVersion,
        ...o.result,
        deviceProfile: this.state.profile.id,
        resolution: this.state.capabilities
          ? `${this.state.capabilities.widthPx}x${this.state.capabilities.heightPx}`
          : null,
        disclaimer:
          "Not a medical device. For prism corrections or strong progressive lenses, confirm with an optician.",
      },
      null,
      2,
    );
  }
}
