import { detectBrowserCapabilities } from "../../capture/browserCapabilities";
import { element, jsonBlob, labelledField, nullableNumber } from "../../ui/dom";
import {
  ORACLE_SCHEMA_VERSION,
  type GazeTarget,
  type GroundTruthMethod,
  type OracleClipManifest,
  type OracleDeviceClass,
  type OracleSessionManifest,
} from "../contracts";
import { ORACLE_REFERENCES, type OracleReferenceId } from "../referenceCatalog";

const RECORDING_DURATION_MS = 8000;

function generatedId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function selectControl(options: readonly { value: string; label: string }[]): HTMLSelectElement {
  const select = element("select", "v2-input");
  for (const option of options) {
    const node = element("option", undefined, option.label);
    node.value = option.value;
    select.append(node);
  }
  return select;
}

function numberControl(options: { placeholder: string; min?: number; max?: number; step?: number }): HTMLInputElement {
  const input = element("input", "v2-input");
  input.type = "number";
  input.placeholder = options.placeholder;
  if (options.min !== undefined) input.min = String(options.min);
  if (options.max !== undefined) input.max = String(options.max);
  if (options.step !== undefined) input.step = String(options.step);
  return input;
}

function preferredRecordingMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4",
  ];
  return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate)) ?? "";
}

function extensionForMimeType(mimeType: string): string {
  return mimeType.includes("mp4") ? "mp4" : "webm";
}

export function mountOracleCapture(root: HTMLElement): () => void {
  const createdAtIso = new Date().toISOString();
  const sessionId = generatedId("session");
  const participantId = generatedId("participant");
  const capabilities = detectBrowserCapabilities();
  const clips: OracleClipManifest[] = [];
  const clipUrls: string[] = [];
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let recordingTimer = 0;
  let recordingStopTimer = 0;

  const page = element("main", "v2-shell v2-oracle-shell");
  const header = element("header", "v2-header");
  const back = element("a", "v2-back", "← Back to v2 status");
  back.href = "#";
  header.append(back, element("span", "v2-version", "Phase 1 · local-only"));

  const intro = element("section", "v2-panel");
  intro.append(
    element("p", "v2-eyebrow", "Private oracle capture"),
    element("h1", undefined, "Record evidence, not a measurement."),
    element(
      "p",
      "v2-lede",
      "This tool records short original camera clips for manual research. It does not detect your eyes, calculate PD, upload footage, or use the failed calibration.",
    ),
  );
  const privacy = element("div", "v2-status");
  privacy.append(
    element("span", "v2-status__dot"),
    element("strong", undefined, "Local-only session"),
    element(
      "p",
      undefined,
      "You must manually download each clip. Nothing is automatically sent to GitHub, Roboflow, CVAT, or any server.",
    ),
  );
  intro.append(privacy);

  const formPanel = element("section", "v2-panel");
  formPanel.append(
    element("h2", undefined, "Session facts"),
    element("p", "v2-small", `Anonymous participant ID: ${participantId}`),
  );
  const form = element("div", "v2-form-grid");
  const deviceClass = selectControl([
    { value: "desktop-webcam", label: "Desktop or laptop webcam" },
    { value: "phone-browser", label: "Phone browser" },
    { value: "tablet-browser", label: "Tablet browser" },
  ]);
  if (window.matchMedia("(max-width: 700px)").matches) deviceClass.value = "phone-browser";
  const reference = selectControl(
    ORACLE_REFERENCES.map((item) => ({
      value: item.id,
      label: `${item.country}: ${item.denomination} ${item.commonName} (${item.diameterMm.toFixed(2)} mm)`,
    })),
  );
  const gazeTarget = selectControl([
    { value: "camera-lens", label: "Looking at the camera lens" },
    { value: "screen-target", label: "Looking at the screen" },
  ]);
  const cameraDistance = numberControl({ placeholder: "Example: 400", min: 200, max: 1200, step: 1 });
  const coinOffset = numberControl({ placeholder: "0 when aligned", min: -100, max: 100, step: 1 });
  const groundTruthPd = numberControl({ placeholder: "Leave blank if unknown", min: 40, max: 90, step: 0.1 });
  const groundTruthMethod = selectControl([
    { value: "unknown", label: "No trustworthy PD yet" },
    { value: "optician-prescription", label: "Optician prescription" },
    { value: "pupillometer", label: "Pupillometer" },
    { value: "manual-ruler", label: "Manual ruler measurement" },
  ]);
  const notes = element("textarea", "v2-input v2-textarea");
  notes.placeholder = "Optional: lighting, glasses, unusual camera behaviour";

  form.append(
    labelledField("Device type", deviceClass),
    labelledField("Supported coin", reference, "Only these Canadian and U.S. coins are accepted."),
    labelledField("Where you will look", gazeTarget),
    labelledField("Lens-to-eye distance (mm)", cameraDistance, "Needed for convergence analysis. Measure as carefully as practical."),
    labelledField(
      "Coin position relative to eye plane (mm)",
      coinOffset,
      "Positive means the coin is closer to the camera. Use 0 only when a guide keeps it aligned with the eyes.",
    ),
    labelledField("Known distance PD (mm)", groundTruthPd),
    labelledField("Ground-truth source", groundTruthMethod),
    labelledField("Session notes", notes),
  );
  const consentLabel = element("label", "v2-consent");
  const consent = element("input") as HTMLInputElement;
  consent.type = "checkbox";
  consentLabel.append(
    consent,
    element(
      "span",
      undefined,
      "I understand that this records identifiable face and eye video locally, and I consent to creating it for this private feasibility test.",
    ),
  );
  formPanel.append(form, consentLabel);

  const cameraPanel = element("section", "v2-panel");
  cameraPanel.append(
    element("h2", undefined, "Camera and three natural grips"),
    element(
      "p",
      undefined,
      "Record three 8-second clips. Between clips, fully release and re-grip the coin. Hold it beside your eye plane without covering either iris, look at the selected target, and blink normally.",
    ),
  );
  const timer = element("div", "v2-oracle-timer");
  timer.hidden = true;
  const videoStage = element("div", "v2-video-stage");
  const video = element("video", "v2-capture-video") as HTMLVideoElement;
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  videoStage.append(video, timer);
  const status = element("p", "v2-tool-status", "Camera has not started.");
  status.setAttribute("role", "status");
  const errors = element("div", "v2-tool-error");
  errors.hidden = true;
  const actions = element("div", "v2-actions");
  const startCameraButton = element("button", "v2-button v2-button--primary", "Start camera") as HTMLButtonElement;
  const recordButton = element("button", "v2-button", "Record grip 1 of 3") as HTMLButtonElement;
  recordButton.disabled = true;
  actions.append(startCameraButton, recordButton);
  const downloads = element("div", "v2-download-list");
  const exportManifestButton = element("button", "v2-button", "Download session manifest") as HTMLButtonElement;
  exportManifestButton.disabled = true;
  cameraPanel.append(videoStage, status, errors, actions, downloads, exportManifestButton);

  function showError(message: string): void {
    errors.hidden = false;
    errors.textContent = message;
  }

  function clearError(): void {
    errors.hidden = true;
    errors.textContent = "";
  }

  function buildManifest(): OracleSessionManifest {
    const pd = nullableNumber(groundTruthPd);
    const method = groundTruthMethod.value as GroundTruthMethod;
    return {
      schemaVersion: ORACLE_SCHEMA_VERSION,
      kind: "pd-oracle-session",
      sessionId,
      participantId,
      createdAtIso,
      consent: {
        class: "local-only",
        faceAndEyeMedia: true,
        productionUploadAllowed: false,
        publicUploadAllowed: false,
        capturedByParticipantOrOwner: true,
        consentRecordedAtIso: createdAtIso,
      },
      deviceClass: deviceClass.value as OracleDeviceClass,
      capabilities,
      groundTruth: {
        distancePdMm: pd,
        monocularLeftMm: null,
        monocularRightMm: null,
        method,
        estimatedUncertaintyMm: method === "pupillometer" ? 0.25 : method === "optician-prescription" ? 0.5 : null,
        measuredAtIso: pd === null ? null : createdAtIso,
      },
      clips: [...clips],
    };
  }

  startCameraButton.addEventListener("click", async () => {
    clearError();
    if (!consent.checked) {
      showError("Check the consent box before starting the camera. No recording begins until you do.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      showError("This browser can show the camera but cannot create the required local video recording. Try current Chrome or Safari.");
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
      });
      video.srcObject = stream;
      await video.play();
      status.textContent = "Camera ready. The preview is mirrored; the saved video keeps original camera coordinates.";
      startCameraButton.disabled = true;
      recordButton.disabled = false;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown camera error";
      showError(`The camera could not start: ${detail}. Check Chrome camera permission and close other camera apps.`);
    }
  });

  recordButton.addEventListener("click", () => {
    clearError();
    if (!stream || recorder?.state === "recording") return;
    const distanceMm = nullableNumber(cameraDistance);
    const offsetMm = nullableNumber(coinOffset);
    if (distanceMm === null) {
      showError("Enter the measured lens-to-eye distance before recording. The oracle needs it for convergence analysis.");
      return;
    }
    if (offsetMm === null) {
      showError("Enter the coin-to-eye-plane offset. Use 0 only when you have deliberately aligned the coin with the eyes.");
      return;
    }

    const gripIndex = clips.length + 1;
    const mimeType = preferredRecordingMimeType();
    const chunks: BlobPart[] = [];
    const startedAt = performance.now();
    recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    recorder.addEventListener("stop", () => {
      window.clearInterval(recordingTimer);
      window.clearTimeout(recordingStopTimer);
      timer.hidden = true;
      const durationMs = performance.now() - startedAt;
      const actualMimeType = recorder?.mimeType || mimeType || "video/webm";
      const extension = extensionForMimeType(actualMimeType);
      const clipId = generatedId("clip");
      const fileName = `${sessionId}-grip-${gripIndex}.${extension}`;
      const blob = new Blob(chunks, { type: actualMimeType });
      const url = URL.createObjectURL(blob);
      clipUrls.push(url);
      const settings = stream?.getVideoTracks()[0]?.getSettings() as
        | (MediaTrackSettings & { resizeMode?: string })
        | undefined;
      clips.push({
        clipId,
        fileName,
        mimeType: actualMimeType,
        recordedAtIso: new Date().toISOString(),
        durationMs,
        gripIndex,
        referenceId: reference.value as OracleReferenceId,
        gazeTarget: gazeTarget.value as GazeTarget,
        cameraDistanceMm: distanceMm,
        coinTowardCameraOffsetMm: offsetMm,
        camera: {
          widthPx: settings?.width ?? video.videoWidth,
          heightPx: settings?.height ?? video.videoHeight,
          frameRate: settings?.frameRate ?? null,
          facingMode: settings?.facingMode ?? null,
          resizeMode: settings?.resizeMode ?? null,
          deviceIdRecorded: false,
        },
        notes: notes.value.trim(),
      });

      const row = element("div", "v2-download-row");
      row.append(element("strong", undefined, `Grip ${gripIndex} recorded`));
      const link = element("a", "v2-button v2-button--small", `Download ${fileName}`);
      link.href = url;
      link.download = fileName;
      row.append(link);
      downloads.append(row);
      status.textContent = `Grip ${gripIndex} is ready to download. Save the clip now, then re-grip before the next recording.`;
      exportManifestButton.disabled = false;
      recordButton.disabled = false;
      recordButton.textContent =
        clips.length < 3 ? `Record grip ${clips.length + 1} of 3` : "Record an additional grip";
    });

    recordButton.disabled = true;
    status.textContent = `Recording grip ${gripIndex}. Blink normally and keep looking at the selected target.`;
    timer.hidden = false;
    const updateTimer = () => {
      const remaining = Math.max(0, RECORDING_DURATION_MS - (performance.now() - startedAt));
      timer.textContent = `Recording · ${(remaining / 1000).toFixed(1)} s`;
    };
    updateTimer();
    recordingTimer = window.setInterval(updateTimer, 100);
    recordingStopTimer = window.setTimeout(() => {
      if (recorder?.state === "recording") recorder.stop();
    }, RECORDING_DURATION_MS);
    recorder.start(250);
  });

  exportManifestButton.addEventListener("click", () => {
    const manifest = buildManifest();
    const url = URL.createObjectURL(jsonBlob(manifest));
    clipUrls.push(url);
    const anchor = element("a");
    anchor.href = url;
    anchor.download = `${sessionId}-manifest.json`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    status.textContent =
      clips.length >= 3
        ? "Manifest downloaded. Keep it beside all three clip files. The session is ready for manual marking."
        : `Manifest downloaded, but only ${clips.length} of 3 required grips exist.`;
  });

  page.append(header, intro, formPanel, cameraPanel);
  root.replaceChildren(page);
  document.title = "PD Measure v2 - private oracle capture";

  return () => {
    window.clearInterval(recordingTimer);
    window.clearTimeout(recordingStopTimer);
    if (recorder?.state === "recording") recorder.stop();
    stream?.getTracks().forEach((track) => track.stop());
    for (const url of clipUrls) URL.revokeObjectURL(url);
  };
}
