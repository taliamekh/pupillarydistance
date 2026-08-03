/**
 * MediaPipe Tasks Vision FaceLandmarker wrapper (spec §5.1).
 *
 * The `face_landmarker.task` model bundles iris refinement: it outputs the
 * full 478-point mesh (468 face + 10 iris). In the Tasks API there is no
 * separate `refineLandmarks` flag (that was legacy FaceMesh) — iris landmarks
 * are part of this model. We also request the facial transformation matrix
 * for head pose.
 *
 * The wasm bundle version is PINNED to the installed npm package version so
 * the JS ↔ wasm pair can never drift apart.
 */
import {
  FaceLandmarker,
  FilesetResolver,
  type FaceLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";

// Keep in lockstep with package.json's "@mediapipe/tasks-vision" version.
const TASKS_VISION_VERSION = "0.10.14";
const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
// Official model bundle (float16). TODO(scale): offer a self-hosted copy for
// fully-offline PWA installs.
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

// --- Canonical landmark indices (topology-stable) ---------------------------
// MediaPipe's left/right naming is the SUBJECT's anatomical side, assuming an
// unmirrored frame (we never mirror the data we feed the model — only the
// on-screen preview is CSS-mirrored).
export const RIGHT_IRIS_CENTER = 468;
export const RIGHT_IRIS_RING = [469, 470, 471, 472] as const;
export const LEFT_IRIS_CENTER = 473;
export const LEFT_IRIS_RING = [474, 475, 476, 477] as const;

/** 6-point EAR sets: [outer, up1, up2, inner, low2, low1]. */
export const RIGHT_EYE_EAR = [33, 160, 158, 133, 153, 144] as const;
export const LEFT_EYE_EAR = [362, 385, 387, 263, 373, 380] as const;

/** Landmarks whose bbox defines each eye ROI (corners + lids + iris ring). */
export const RIGHT_EYE_ROI = [33, 133, 159, 145, 160, 144, 158, 153, ...RIGHT_IRIS_RING] as const;
export const LEFT_EYE_ROI = [362, 263, 386, 374, 385, 380, 387, 373, ...LEFT_IRIS_RING] as const;

/** Stable vertical mid-face landmarks (forehead → nose) for the midline fit. */
export const MIDLINE = [10, 151, 9, 8, 168, 6, 197, 195, 5, 4] as const;

export interface DetectionResult {
  landmarks: NormalizedLandmark[];
  /** 16 floats of the facial transformation matrix, if available. */
  matrixData: number[] | null;
}

export class FaceTracker {
  private lastTs = -1;

  private constructor(
    private readonly landmarker: FaceLandmarker,
    readonly delegate: "GPU" | "CPU",
  ) {}

  static async create(): Promise<FaceTracker> {
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    const options = (delegate: "GPU" | "CPU") =>
      ({
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        // One face lets MediaPipe track the previous frame. Slightly stronger
        // thresholds reduce jumps from weak, partly occluded detections.
        minFaceDetectionConfidence: 0.6,
        minFacePresenceConfidence: 0.6,
        minTrackingConfidence: 0.65,
        outputFacialTransformationMatrixes: true,
        outputFaceBlendshapes: false,
      }) as const;
    try {
      const lm = await FaceLandmarker.createFromOptions(fileset, options("GPU"));
      return new FaceTracker(lm, "GPU");
    } catch {
      // Some WebViews/older GPUs fail WebGL delegate creation — CPU still
      // comfortably reaches interactive rates for a single face.
      const lm = await FaceLandmarker.createFromOptions(fileset, options("CPU"));
      return new FaceTracker(lm, "CPU");
    }
  }

  /** Detect on the current video frame. Returns null when no face is found. */
  detect(video: HTMLVideoElement, timestampMs: number): DetectionResult | null {
    // detectForVideo requires strictly monotonically increasing timestamps.
    const ts = Math.max(Math.floor(timestampMs), this.lastTs + 1);
    this.lastTs = ts;
    let result: FaceLandmarkerResult;
    try {
      result = this.landmarker.detectForVideo(video, ts);
    } catch {
      return null;
    }
    const landmarks = result.faceLandmarks?.[0];
    if (!landmarks || landmarks.length < 478) return null;
    const matrix = result.facialTransformationMatrixes?.[0]?.data;
    return {
      landmarks,
      matrixData: matrix && matrix.length === 16 ? Array.from(matrix) : null,
    };
  }

  close(): void {
    this.landmarker.close();
  }
}
