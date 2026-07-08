/**
 * WebRGBAdapter — the universal v1 capture path (spec §3, §5.1).
 *
 * getUserMedia front camera at the highest available resolution + MediaPipe
 * FaceLandmarker per frame → fully-populated VisionFrame. Works on every
 * device with a browser; depth-capable native adapters can replace it later
 * behind the same CaptureAdapter interface.
 */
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

export class WebRgbAdapter implements CaptureAdapter {
  readonly id = "web-rgb";

  private tracker: FaceTracker | null = null;
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private running = false;
  private rafId = 0;
  private lastVideoTime = -1;
  private roiL = { current: null as RoiCanvas | null };
  private roiR = { current: null as RoiCanvas | null };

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

  async start(videoEl: HTMLVideoElement, onFrame: (f: VisionFrame) => void): Promise<void> {
    if (this.running) this.stop();
    if (!window.isSecureContext) {
      throw new CameraError("insecure", "Camera needs HTTPS (or localhost).");
    }

    // Model load and camera permission can proceed in parallel.
    const trackerPromise = this.tracker
      ? Promise.resolve(this.tracker)
      : FaceTracker.create().then((t) => (this.tracker = t));

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          // Ask for the moon; browsers degrade ideals gracefully (spec §2).
          width: { ideal: 3840 },
          height: { ideal: 2160 },
          frameRate: { ideal: 30 },
        },
      });
    } catch (e) {
      throw mapGetUserMediaError(e);
    }

    this.stream = stream;
    this.video = videoEl;
    videoEl.srcObject = stream;
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.setAttribute("playsinline", ""); // iOS Safari inline playback
    await videoEl.play().catch(() => undefined);
    if (videoEl.readyState < 2) {
      await new Promise<void>((res) => {
        videoEl.addEventListener("loadeddata", () => res(), { once: true });
      });
    }

    const track = stream.getVideoTracks()[0];
    await this.applyFocusMode(track);
    this.readCapabilities(track);

    try {
      await trackerPromise;
    } catch (e) {
      this.stop();
      throw new Error(
        "Face-tracking model failed to load. First use needs a network connection (the model is cached afterwards).",
      );
    }

    this.running = true;
    this.loop(onFrame);
  }

  stop(): void {
    this.running = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    if (this.video) this.video.srcObject = null;
    this.video = null;
    this.lastVideoTime = -1;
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

    const det = tracker.detect(video, performance.now());
    if (!det) {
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

    const irisRight = fitIris({
      center: px[RIGHT_IRIS_CENTER],
      ring: RIGHT_IRIS_RING.map((i) => px[i]),
      roi: roiRight ?? undefined,
    });
    const irisLeft = fitIris({
      center: px[LEFT_IRIS_CENTER],
      ring: LEFT_IRIS_RING.map((i) => px[i]),
      roi: roiLeft ?? undefined,
    });

    // Pose: transformation matrix primary, geometric fallback, and the
    // unambiguous eye-line roll as a cross-check (spec §5.1).
    let pose = (det.matrixData && poseFromTransformMatrix(det.matrixData)) || geometricPoseFallback(px);
    if (irisLeft && irisRight) {
      const eyeRoll = rollFromEyeLine(irisLeft.centerPx, irisRight.centerPx);
      if (Math.abs(eyeRoll - pose.rollDeg) > 4) pose = { ...pose, rollDeg: eyeRoll };
    }

    const earRight = computeEar(RIGHT_EYE_EAR.map((i) => px[i]));
    const earLeft = computeEar(LEFT_EYE_EAR.map((i) => px[i]));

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
      timestampMs: performance.now(),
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
