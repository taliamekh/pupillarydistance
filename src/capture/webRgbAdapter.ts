/**
 * WebRGBAdapter — the universal v1 capture path (spec §3, §5.1).
 *
 * getUserMedia front camera at the highest available resolution + MediaPipe
 * FaceLandmarker per frame → fully-populated VisionFrame. Works on every
 * device with a browser; depth-capable native adapters can replace it later
 * behind the same CaptureAdapter interface.
 */
import { CONFIG } from "../config";
import { QualityEvaluator, computeEar, toGray } from "../engine/qualityGates";
import type {
  CaptureAdapter,
  CaptureCapabilities,
  FaceLandmarks,
  GrayRoi,
  IrisEllipse,
  Pt,
  VisionFrame,
} from "../engine/types";
import {
  FaceTracker,
  LEFT_EYE_EAR,
  LEFT_EYE_ROI,
  LEFT_IRIS_CENTER,
  LEFT_IRIS_RING,
  RIGHT_EYE_EAR,
  RIGHT_EYE_ROI,
  RIGHT_IRIS_CENTER,
  RIGHT_IRIS_RING,
} from "../vision/faceLandmarker";
import { fitIris } from "../vision/irisFit";
import { OneEuroFilter } from "../vision/oneEuroFilter";
import { geometricPoseFallback, poseFromTransformMatrix, rollFromEyeLine } from "../vision/pose";

/** Camera errors mapped to actionable user guidance. */
export class CameraError extends Error {
  constructor(
    readonly kind: "denied" | "not-found" | "in-use" | "insecure" | "other",
    message: string,
  ) {
    super(message);
  }
}

const ROI_MAX_PX = 512; // faces bigger than this fail the too-close gate anyway

interface RoiCanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function makeRoiCanvas(): RoiCanvas {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("2D canvas unavailable");
  return { canvas, ctx };
}

/** Keeps one eye's marker steady without averaging away real head movement. */
class IrisStabilizer {
  private readonly x = new OneEuroFilter({ minCutoff: 1.2, beta: 0.012, derivativeCutoff: 1 });
  private readonly y = new OneEuroFilter({ minCutoff: 1.2, beta: 0.012, derivativeCutoff: 1 });
  private readonly major = new OneEuroFilter({ minCutoff: 0.9, beta: 0.01, derivativeCutoff: 1 });
  private readonly minor = new OneEuroFilter({ minCutoff: 0.9, beta: 0.01, derivativeCutoff: 1 });
  private lastTimestampMs = -1;

  filter(iris: IrisEllipse, timestampMs: number): IrisEllipse {
    if (this.lastTimestampMs > 0 && timestampMs - this.lastTimestampMs > 800) this.reset();
    this.lastTimestampMs = timestampMs;
    return {
      ...iris,
      centerPx: {
        x: this.x.filter(iris.centerPx.x, timestampMs),
        y: this.y.filter(iris.centerPx.y, timestampMs),
      },
      majorAxisPx: this.major.filter(iris.majorAxisPx, timestampMs),
      minorAxisPx: this.minor.filter(iris.minorAxisPx, timestampMs),
    };
  }

  reset(): void {
    this.x.reset();
    this.y.reset();
    this.major.reset();
    this.minor.reset();
    this.lastTimestampMs = -1;
  }
}

export class WebRgbAdapter implements CaptureAdapter {
  readonly id = "web-rgb";

  private tracker: FaceTracker | null = null;
  private trackerPromise: Promise<FaceTracker> | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private running = false;
  /**
   * Bumped by every stop()/start(). Async continuations of a superseded
   * start() check it and bail quietly instead of clobbering the new session
   * or surfacing stale errors (start → back → start races).
   */
  private startGen = 0;
  private rafId = 0;
  private lastVideoTime = -1;
  private roiL = { current: null as RoiCanvas | null };
  private roiR = { current: null as RoiCanvas | null };
  private irisLeftStabilizer = new IrisStabilizer();
  private irisRightStabilizer = new IrisStabilizer();

  private caps: CaptureCapabilities = {
    widthPx: 0,
    heightPx: 0,
    fps: 0,
    hasTorch: false,
    hasDepth: false,
    focusMode: null,
    deviceLabel: null,
  };

  constructor(
    private readonly deps: {
      evaluator: QualityEvaluator;
      /** Fires on every processed tick — false when no face was found. */
      onStatus?: (faceDetected: boolean) => void;
    },
  ) {}

  async isAvailable(): Promise<boolean> {
    return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia;
  }

  capabilities(): CaptureCapabilities {
    return { ...this.caps };
  }

  /**
   * Start (or reuse) the face-model download early — called at app boot so
   * the ~12 MB first-run fetch overlaps reading the welcome screen instead of
   * stalling the camera screen.
   */
  warmup(): void {
    void this.getTracker().catch(() => undefined); // surfaced properly in start()
  }

  private getTracker(): Promise<FaceTracker> {
    if (this.tracker) return Promise.resolve(this.tracker);
    if (!this.trackerPromise) {
      this.trackerPromise = FaceTracker.create()
        .then((t) => (this.tracker = t))
        .catch((e) => {
          this.trackerPromise = null; // a later attempt may succeed (network back)
          throw e;
        });
    }
    return this.trackerPromise;
  }

  async start(videoEl: HTMLVideoElement, onFrame: (f: VisionFrame) => void): Promise<void> {
    this.stop(); // also bumps startGen — any in-flight start is now stale
    const gen = this.startGen;
    if (!window.isSecureContext) {
      throw new CameraError("insecure", "Camera needs HTTPS (or localhost).");
    }

    // Model load and camera permission proceed in parallel. The empty catch
    // prevents an unhandledrejection while getUserMedia is still awaiting;
    // the real await below still observes the failure.
    const trackerPromise = this.getTracker();
    trackerPromise.catch(() => undefined);

    const stream = await this.acquireStream(gen);
    if (!stream) return; // superseded while acquiring
    if (gen !== this.startGen) {
      // Superseded while the permission prompt was up — release quietly.
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    this.stream = stream;
    this.video = videoEl;
    videoEl.srcObject = stream;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute("playsinline", ""); // iOS Safari inline playback
    await videoEl.play().catch(() => undefined);
    if (videoEl.readyState < 2 && gen === this.startGen) {
      await new Promise<void>((res) => {
        const done = () => {
          videoEl.removeEventListener("loadeddata", done);
          window.clearInterval(iv);
          res();
        };
        videoEl.addEventListener("loadeddata", done, { once: true });
        // A stopped session nulls srcObject — loadeddata would never fire.
        const iv = window.setInterval(() => {
          if (gen !== this.startGen) done();
        }, 250);
      });
    }
    if (gen !== this.startGen) return;

    const track = stream.getVideoTracks()[0];
    await this.applyFocusMode(track);
    this.readCapabilities(track);

    let tracker: FaceTracker;
    try {
      tracker = await trackerPromise;
    } catch (e) {
      console.error("[pd] face model load failed", e);
      if (gen !== this.startGen) return;
      this.stop();
      throw new Error(
        "The face-tracking model couldn't load. First use needs a network connection (it's cached afterwards) — check the connection and try again.",
      );
    }
    if (gen !== this.startGen) return;
    this.tracker = tracker;

    this.running = true;
    this.loop(onFrame);
  }

  stop(): void {
    this.startGen++;
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.lastVideoTime = -1;
    this.irisLeftStabilizer.reset();
    this.irisRightStabilizer.reset();
    // The FaceTracker is kept alive — model reload is expensive and the next
    // session reuses it.
  }

  /** Torch control (Chrome/Android mostly; rare on front cameras). */
  async setTorch(on: boolean): Promise<boolean> {
    const track = this.stream?.getVideoTracks()[0];
    if (!track || !this.caps.hasTorch) return false;
    try {
      // `torch` is not in the TS MediaTrackConstraintSet yet.
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      return true;
    } catch {
      return false;
    }
  }

  // -------------------------------------------------------------------------

  /**
   * getUserMedia with timeouts and retries — field-debugged: some USB webcams
   * (observed: "USB 2.0 Camera 0806:0806" on Windows/Chrome) leave the FIRST
   * request after a cold page load pending FOREVER, while an identical retry
   * resolves instantly. Never wait unboundedly:
   *
   *   - permission already granted → tight timeouts (6 s / 5 s / 5 s)
   *   - permission prompt may be showing → generous first timeout so a human
   *     reading the dialog isn't cut off
   *   - abandoned attempts that resolve late get their tracks stopped so they
   *     can't hold the device
   *   - NotAllowedError stops the retry chain (re-prompting is hostile)
   *
   * Returns null when this start was superseded mid-acquire.
   */
  private async acquireStream(gen: number): Promise<MediaStream | null> {
    const full: MediaStreamConstraints = {
      audio: false,
      video: {
        facingMode: "user",
        // Ask for the moon; browsers degrade ideals gracefully (spec §2).
        width: { ideal: 3840 },
        height: { ideal: 2160 },
        frameRate: { ideal: 30 },
      },
    };
    const bare: MediaStreamConstraints = { audio: false, video: { facingMode: "user" } };

    let granted = false;
    try {
      const st = await navigator.permissions.query({ name: "camera" as PermissionName });
      granted = st.state === "granted";
    } catch {
      /* Safari/older browsers — assume a prompt might appear */
    }

    const attempts: { constraints: MediaStreamConstraints; timeoutMs: number }[] = granted
      ? [
          { constraints: full, timeoutMs: 6000 },
          { constraints: full, timeoutMs: 5000 },
          { constraints: bare, timeoutMs: 5000 },
        ]
      : [
          { constraints: full, timeoutMs: 45000 }, // human may be reading the prompt
          { constraints: full, timeoutMs: 6000 },
          { constraints: bare, timeoutMs: 6000 },
        ];

    let lastError: unknown = null;
    let timedOut = false;
    for (const { constraints, timeoutMs } of attempts) {
      if (gen !== this.startGen) return null;
      const request = navigator.mediaDevices.getUserMedia(constraints);
      const outcome = await Promise.race([
        request.then(
          (s) => ({ kind: "ok" as const, s }),
          (e) => ({ kind: "err" as const, e }),
        ),
        new Promise<{ kind: "timeout" }>((r) =>
          window.setTimeout(() => r({ kind: "timeout" }), timeoutMs),
        ),
      ]);

      if (outcome.kind === "ok") {
        if (gen !== this.startGen) {
          outcome.s.getTracks().forEach((t) => t.stop());
          return null;
        }
        return outcome.s;
      }
      if (outcome.kind === "err") {
        lastError = outcome.e;
        const name = (outcome.e as DOMException)?.name;
        if (name === "NotAllowedError" || name === "PermissionDeniedError") break;
        continue;
      }
      // Timed out: abandon this request, but if the driver wakes up later,
      // release the stream immediately so it can't squat on the camera.
      timedOut = true;
      console.warn(`[pd] getUserMedia unresponsive after ${timeoutMs} ms — retrying`);
      request.then(
        (s) => s.getTracks().forEach((t) => t.stop()),
        () => undefined,
      );
    }

    if (lastError) throw mapGetUserMediaError(lastError);
    if (timedOut) {
      throw new CameraError(
        "in-use",
        "The camera isn't responding — it may still be waking up or held by another app. Close other apps/tabs that use it and try again.",
      );
    }
    return null; // superseded
  }

  private async applyFocusMode(track: MediaStreamTrack): Promise<void> {
    try {
      const caps = track.getCapabilities?.() as (MediaTrackCapabilities & { focusMode?: string[] }) | undefined;
      if (caps?.focusMode?.includes("continuous")) {
        await track.applyConstraints({
          advanced: [{ focusMode: "continuous" } as MediaTrackConstraintSet],
        });
      }
    } catch {
      /* focus stays at UA default */
    }
  }

  private readCapabilities(track: MediaStreamTrack): void {
    const settings = track.getSettings();
    const caps = track.getCapabilities?.() as
      | (MediaTrackCapabilities & { torch?: boolean; focusMode?: string[] })
      | undefined;
    this.caps = {
      widthPx: settings.width ?? this.video?.videoWidth ?? 0,
      heightPx: settings.height ?? this.video?.videoHeight ?? 0,
      fps: settings.frameRate ?? 0,
      hasTorch: !!caps?.torch,
      hasDepth: false,
      focusMode: (settings as MediaTrackSettings & { focusMode?: string }).focusMode ?? null,
      deviceLabel: track.label || null,
    };
  }

  private loop(onFrame: (f: VisionFrame) => void): void {
    const video = this.video;
    if (!video) return;

    const useVfc = "requestVideoFrameCallback" in HTMLVideoElement.prototype;
    const tick = () => {
      if (!this.running || !this.video) return;
      // With plain rAF (fallback), skip repeats of the same video frame.
      if (!useVfc) {
        if (video.currentTime === this.lastVideoTime) {
          this.rafId = requestAnimationFrame(tick);
          return;
        }
        this.lastVideoTime = video.currentTime;
      }
      this.processFrame(video, onFrame);
      schedule();
    };
    const schedule = () => {
      if (!this.running) return;
      if (useVfc) {
        (video as HTMLVideoElement & {
          requestVideoFrameCallback: (cb: () => void) => number;
        }).requestVideoFrameCallback(tick);
      } else {
        this.rafId = requestAnimationFrame(tick);
      }
    };
    schedule();
  }

  private processFrame(video: HTMLVideoElement, onFrame: (f: VisionFrame) => void): void {
    const tracker = this.tracker;
    if (!tracker) return;
    const W = video.videoWidth;
    const H = video.videoHeight;
    if (!W || !H) return;

    const frameTimestampMs = performance.now();
    const det = tracker.detect(video, frameTimestampMs);
    if (!det) {
      this.irisLeftStabilizer.reset();
      this.irisRightStabilizer.reset();
      this.deps.onStatus?.(false);
      return;
    }
    this.deps.onStatus?.(true);

    const px: Pt[] = det.landmarks.map((n) => ({ x: n.x * W, y: n.y * H }));
    const landmarks: FaceLandmarks = { normalized: det.landmarks, px };

    // Native-resolution eye crops feed both the subpixel iris refinement and
    // the blur/exposure gates.
    const roiRight = this.extractEyeRoi(video, px, RIGHT_EYE_ROI, this.roiR);
    const roiLeft = this.extractEyeRoi(video, px, LEFT_EYE_ROI, this.roiL);

    const irisRightRaw = fitIris({
      center: px[RIGHT_IRIS_CENTER],
      ring: RIGHT_IRIS_RING.map((i) => px[i]),
      roi: roiRight ?? undefined,
    });
    const irisLeftRaw = fitIris({
      center: px[LEFT_IRIS_CENTER],
      ring: LEFT_IRIS_RING.map((i) => px[i]),
      roi: roiLeft ?? undefined,
    });

    const earRight = computeEar(RIGHT_EYE_EAR.map((i) => px[i]));
    const earLeft = computeEar(LEFT_EYE_EAR.map((i) => px[i]));

    // Never let a closed lid or weak edge pull the remembered lock away from
    // the real iris. The next valid eye frame starts a clean lock.
    const stable = (
      iris: IrisEllipse | null,
      ear: number,
      stabilizer: IrisStabilizer,
    ): IrisEllipse | null => {
      if (!iris || ear < CONFIG.gates.minEar || iris.fitResidual > CONFIG.gates.maxFitResidual) {
        stabilizer.reset();
        return iris;
      }
      return stabilizer.filter(iris, frameTimestampMs);
    };
    const irisRight = stable(irisRightRaw, earRight, this.irisRightStabilizer);
    const irisLeft = stable(irisLeftRaw, earLeft, this.irisLeftStabilizer);

    // Pose: transformation matrix primary, geometric fallback, and the
    // unambiguous eye-line roll as a cross-check (spec §5.1).
    let pose = (det.matrixData && poseFromTransformMatrix(det.matrixData)) || geometricPoseFallback(px);
    if (irisLeft && irisRight) {
      const eyeRoll = rollFromEyeLine(irisLeft.centerPx, irisRight.centerPx);
      if (Math.abs(eyeRoll - pose.rollDeg) > 4) pose = { ...pose, rollDeg: eyeRoll };
    }

    const quality = this.deps.evaluator.evaluate({
      earLeft,
      earRight,
      pose,
      irisLeft,
      irisRight,
      grayLeft: roiLeft?.gray ?? null,
      grayRight: roiRight?.gray ?? null,
      imageWidthPx: W,
      imageHeightPx: H,
    });

    // Frames without both iris fits are unusable downstream — the gate result
    // already records the failure; skip emission only if landmarks were absent
    // entirely (handled above). Keep emitting so the UI can coach the user.
    if (!irisLeft || !irisRight) return;

    const frame: VisionFrame = {
      timestampMs: frameTimestampMs,
      imageWidthPx: W,
      imageHeightPx: H,
      landmarks,
      headPose: pose,
      irisLeftPx: irisLeft,
      irisRightPx: irisRight,
      quality,
      // depthMeta intentionally absent — this adapter has no depth source.
    };
    onFrame(frame);
  }

  private extractEyeRoi(
    video: HTMLVideoElement,
    px: Pt[],
    indices: readonly number[],
    slot: { current: RoiCanvas | null },
  ): GrayRoi | null {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const i of indices) {
      const p = px[i];
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    // Generous margins: the limbus rays search out to ~1.5× the iris radius,
    // and lids need vertical headroom.
    const w = Math.min(ROI_MAX_PX, Math.max(48, (maxX - minX) * 2.2));
    const h = Math.min(ROI_MAX_PX, Math.max(48, (maxY - minY) * 3.0, w * 0.62));
    const sx = Math.round(Math.max(0, Math.min(cx - w / 2, video.videoWidth - w)));
    const sy = Math.round(Math.max(0, Math.min(cy - h / 2, video.videoHeight - h)));
    const sw = Math.round(Math.min(w, video.videoWidth - sx));
    const sh = Math.round(Math.min(h, video.videoHeight - sy));
    if (sw < 24 || sh < 24) return null;

    if (!slot.current) slot.current = makeRoiCanvas();
    const { canvas, ctx } = slot.current;
    if (canvas.width !== sw) canvas.width = sw;
    if (canvas.height !== sh) canvas.height = sh;
    try {
      // 1:1 native pixels — no resampling, the subpixel fit needs them.
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
      const img = ctx.getImageData(0, 0, sw, sh);
      return { gray: toGray(img.data, sw, sh), originX: sx, originY: sy };
    } catch {
      return null;
    }
  }
}

function mapGetUserMediaError(e: unknown): CameraError {
  const name = (e as DOMException)?.name ?? "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
      return new CameraError(
        "denied",
        "Camera access was declined. Allow camera access for this site in your browser settings, then try again.",
      );
    case "NotFoundError":
    case "OverconstrainedError":
      return new CameraError("not-found", "No front camera was found on this device.");
    case "NotReadableError":
    case "AbortError":
      return new CameraError(
        "in-use",
        "The camera is busy — close other apps or tabs using it, then try again.",
      );
    default:
      return new CameraError("other", `Camera failed to start (${name || "unknown error"}).`);
  }
}
