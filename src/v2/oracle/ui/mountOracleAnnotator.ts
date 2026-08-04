import type { Point2D } from "../../shared/contracts";
import {
  downloadLocalBlob,
  element,
  jsonBlob,
  labelledField,
} from "../../ui/dom";
import {
  ORACLE_SCHEMA_VERSION,
  type BlinkState,
  type EyelidCoverage,
  type OracleEllipse,
  type OracleFrameAnnotation,
  type OracleSessionManifest,
} from "../contracts";
import { ellipseFromHandles, ellipsePoint } from "../geometry";
import { validateOracleAnnotation, validateOracleSession } from "../validation";

type EllipseTool = "coin" | "subject-left" | "subject-right";
type AnnotationTool = EllipseTool | "visible-rim";

function selectControl(options: readonly { value: string; label: string }[]): HTMLSelectElement {
  const select = element("select", "v2-input");
  for (const option of options) {
    const node = element("option", undefined, option.label);
    node.value = option.value;
    select.append(node);
  }
  return select;
}

function ellipseHandles(ellipse: OracleEllipse): Point2D[] {
  return [ellipse.center, ellipsePoint(ellipse, 0), ellipsePoint(ellipse, Math.PI / 2)];
}

function readJsonFile(file: File): Promise<unknown> {
  return file.text().then((text) => JSON.parse(text) as unknown);
}

export function mountOracleAnnotator(root: HTMLElement): () => void {
  let manifest: OracleSessionManifest | null = null;
  let currentClip: OracleSessionManifest["clips"][number] | null = null;
  let videoUrl: string | null = null;
  let capturedTimestampMs: number | null = null;
  let frameId: string | null = null;
  let activeTool: AnnotationTool = "coin";
  const handles: Record<EllipseTool, Point2D[]> = {
    coin: [],
    "subject-left": [],
    "subject-right": [],
  };
  let visibleRimPoints: Point2D[] = [];

  const page = element("main", "v2-shell v2-oracle-shell");
  const header = element("header", "v2-header");
  const back = element("a", "v2-back", "← Back to v2 status");
  back.href = "#";
  header.append(back, element("span", "v2-version", "Phase 1 · manual labels"));

  const intro = element("section", "v2-panel");
  intro.append(
    element("p", "v2-eyebrow", "Local replay and annotation"),
    element("h1", undefined, "Mark what is really in the frame."),
    element(
      "p",
      "v2-lede",
      "Load files from your computer, pause on a useful frame, and mark the true geometry. Files are read inside this browser and are not uploaded.",
    ),
  );

  const loadPanel = element("section", "v2-panel");
  loadPanel.append(element("h2", undefined, "1. Load the matching local files"));
  const loadGrid = element("div", "v2-form-grid");
  const manifestInput = element("input", "v2-input") as HTMLInputElement;
  manifestInput.type = "file";
  manifestInput.accept = ".json,application/json";
  const videoInput = element("input", "v2-input") as HTMLInputElement;
  videoInput.type = "file";
  videoInput.accept = "video/webm,video/mp4,video/*";
  const existingAnnotationInput = element("input", "v2-input") as HTMLInputElement;
  existingAnnotationInput.type = "file";
  existingAnnotationInput.accept = ".json,application/json";
  loadGrid.append(
    labelledField("Session manifest", manifestInput, "The JSON downloaded after recording."),
    labelledField("One matching grip video", videoInput),
    labelledField(
      "Existing annotation (optional)",
      existingAnnotationInput,
      "Reloads a saved label at its exact video timestamp for review.",
    ),
  );
  const loadStatus = element("p", "v2-tool-status", "Load a manifest first, then its matching video.");
  loadStatus.setAttribute("role", "status");
  const errors = element("div", "v2-tool-error");
  errors.hidden = true;
  loadPanel.append(loadGrid, loadStatus, errors);

  const replayPanel = element("section", "v2-panel");
  replayPanel.append(
    element("h2", undefined, "2. Pause on a useful frame"),
    element(
      "p",
      undefined,
      "Choose a clear frame where both iris centres and at least two separated parts of the coin's outer edge can be judged. Normal eyelid coverage is allowed; do not choose a blink.",
    ),
  );
  const video = element("video", "v2-replay-video") as HTMLVideoElement;
  video.controls = true;
  video.playsInline = true;
  const captureFrameButton = element("button", "v2-button v2-button--primary", "Capture this paused frame") as HTMLButtonElement;
  captureFrameButton.disabled = true;
  replayPanel.append(video, captureFrameButton);

  const annotationPanel = element("section", "v2-panel");
  annotationPanel.append(
    element("h2", undefined, "3. Place the manual geometry"),
    element(
      "p",
      undefined,
      "For each ellipse click its centre, then the end of its longest radius, then the end of its shortest radius. You are marking the complete shape, including the portion hidden by eyelids or fingertips.",
    ),
  );
  const toolButtons = element("div", "v2-tool-tabs");
  const toolDefinitions: readonly { tool: AnnotationTool; label: string }[] = [
    { tool: "coin", label: "Coin outer ellipse" },
    { tool: "subject-left", label: "Subject-left iris" },
    { tool: "subject-right", label: "Subject-right iris" },
    { tool: "visible-rim", label: "Visible coin edge points" },
  ];
  const toolButtonMap = new Map<AnnotationTool, HTMLButtonElement>();
  for (const definition of toolDefinitions) {
    const button = element("button", "v2-tool-tab", definition.label) as HTMLButtonElement;
    button.type = "button";
    button.addEventListener("click", () => {
      activeTool = definition.tool;
      for (const [tool, item] of toolButtonMap) item.classList.toggle("is-active", tool === activeTool);
      updateInstruction();
    });
    toolButtonMap.set(definition.tool, button);
    toolButtons.append(button);
  }
  toolButtonMap.get("coin")?.classList.add("is-active");
  const instruction = element("p", "v2-annotation-instruction");
  const canvasWrap = element("div", "v2-canvas-wrap");
  const canvas = element("canvas", "v2-annotation-canvas") as HTMLCanvasElement;
  canvasWrap.append(canvas);
  const baseCanvas = document.createElement("canvas");
  const annotationActions = element("div", "v2-actions");
  const undoButton = element("button", "v2-button v2-button--small", "Undo last point") as HTMLButtonElement;
  const resetToolButton = element("button", "v2-button v2-button--small", "Reset selected tool") as HTMLButtonElement;
  const resetAllButton = element("button", "v2-button v2-button--small", "Reset all marks") as HTMLButtonElement;
  annotationActions.append(undoButton, resetToolButton, resetAllButton);
  annotationPanel.append(toolButtons, instruction, canvasWrap, annotationActions);

  const detailsPanel = element("section", "v2-panel");
  detailsPanel.append(element("h2", undefined, "4. Describe the frame and save"));
  const detailsGrid = element("div", "v2-form-grid");
  const leftBlink = selectControl([
    { value: "open", label: "Open" },
    { value: "partial-blink", label: "Partial blink" },
    { value: "closed", label: "Closed" },
  ]);
  const rightBlink = leftBlink.cloneNode(true) as HTMLSelectElement;
  const leftCoverage = selectControl([
    { value: "normal", label: "Normal eyelid coverage" },
    { value: "low", label: "Little iris coverage" },
    { value: "high", label: "Heavy eyelid coverage" },
  ]);
  const rightCoverage = leftCoverage.cloneNode(true) as HTMLSelectElement;
  const reflection = selectControl([
    { value: "none", label: "No strong reflection" },
    { value: "minor", label: "Minor reflection" },
    { value: "strong", label: "Strong reflection" },
  ]);
  const rightReflection = reflection.cloneNode(true) as HTMLSelectElement;
  const occlusion = selectControl([
    { value: "two-edges", label: "Two coin edges partly covered" },
    { value: "one-edge", label: "One edge partly covered" },
    { value: "none", label: "No fingertip coverage" },
    { value: "more-than-two-edges", label: "More than two edges covered" },
  ]);
  const tilt = selectControl([
    { value: "front-facing", label: "Coin looks front-facing" },
    { value: "mild", label: "Mild coin tilt" },
    { value: "strong", label: "Strong coin tilt" },
  ]);
  const blur = selectControl([
    { value: "clear", label: "Clear" },
    { value: "mild", label: "Mild blur" },
    { value: "strong", label: "Strong blur" },
  ]);
  const exposure = selectControl([
    { value: "good", label: "Good exposure" },
    { value: "dark", label: "Too dark" },
    { value: "bright", label: "Too bright" },
  ]);
  const headPose = selectControl([
    { value: "front-facing", label: "Front-facing" },
    { value: "mild", label: "Mild turn/tilt" },
    { value: "strong", label: "Strong turn/tilt" },
  ]);
  const glasses = element("input") as HTMLInputElement;
  glasses.type = "checkbox";
  const annotatorId = element("input", "v2-input") as HTMLInputElement;
  annotatorId.value = "annotator-owner";
  annotatorId.pattern = "annotator-[a-zA-Z0-9-]+";
  const reviewPass = element("input", "v2-input") as HTMLInputElement;
  reviewPass.type = "number";
  reviewPass.min = "1";
  reviewPass.step = "1";
  reviewPass.value = "1";
  const notes = element("textarea", "v2-input v2-textarea");
  notes.placeholder = "Why was this frame easy or difficult to mark?";
  detailsGrid.append(
    labelledField("Subject-left eye state", leftBlink),
    labelledField("Subject-right eye state", rightBlink),
    labelledField("Subject-left eyelid coverage", leftCoverage),
    labelledField("Subject-right eyelid coverage", rightCoverage),
    labelledField("Subject-left reflection", reflection),
    labelledField("Subject-right reflection", rightReflection),
    labelledField("Fingertip coverage", occlusion),
    labelledField("Coin tilt", tilt),
    labelledField("Image sharpness", blur),
    labelledField("Exposure", exposure),
    labelledField("Head pose", headPose),
    labelledField("Glasses visible", glasses),
    labelledField("Anonymous annotator ID", annotatorId, "Do not enter a personal name."),
    labelledField("Independent review pass", reviewPass),
    labelledField("Notes", notes),
  );
  const identityExplanation = element(
    "p",
    "v2-small",
    "Subject-left means the person's own left eye. In an unmirrored camera frame it usually appears on the right side of the image.",
  );
  const saveActions = element("div", "v2-actions");
  const saveAnnotationButton = element("button", "v2-button v2-button--primary", "Download annotation JSON") as HTMLButtonElement;
  const saveFrameButton = element("button", "v2-button", "Download this frame PNG") as HTMLButtonElement;
  saveAnnotationButton.disabled = true;
  saveFrameButton.disabled = true;
  saveActions.append(saveAnnotationButton, saveFrameButton);
  const saveStatus = element("p", "v2-tool-status", "Capture and mark a frame before saving.");
  saveStatus.setAttribute("role", "status");
  detailsPanel.append(detailsGrid, identityExplanation, saveActions, saveStatus);

  function showError(message: string): void {
    errors.hidden = false;
    errors.textContent = message;
  }

  function clearError(): void {
    errors.hidden = true;
    errors.textContent = "";
  }

  function ellipseFor(tool: EllipseTool): OracleEllipse | null {
    const points = handles[tool];
    if (points.length !== 3) return null;
    try {
      return ellipseFromHandles(points[0], points[1], points[2]);
    } catch {
      return null;
    }
  }

  function updateInstruction(): void {
    if (activeTool === "visible-rim") {
      instruction.textContent = `Click separated points that are genuinely visible on the coin's outer edge. Current points: ${visibleRimPoints.length}. At least two are required; more points around different free edges are better.`;
      return;
    }
    const count = handles[activeTool].length;
    const labels = ["centre", "longest-radius edge", "shortest-radius edge"];
    instruction.textContent =
      count >= 3
        ? "This ellipse is complete. Click again to restart it, or choose another tool."
        : `Next click: ${labels[count]} (${count + 1} of 3).`;
  }

  function drawEllipse(context: CanvasRenderingContext2D, ellipse: OracleEllipse, color: string, label: string): void {
    context.save();
    context.translate(ellipse.center.x, ellipse.center.y);
    context.rotate(ellipse.rotationRadians);
    context.beginPath();
    context.ellipse(0, 0, ellipse.majorRadiusPx, ellipse.minorRadiusPx, 0, 0, Math.PI * 2);
    context.strokeStyle = color;
    context.lineWidth = Math.max(2, canvas.width / 600);
    context.stroke();
    context.restore();
    context.fillStyle = color;
    context.font = `${Math.max(14, canvas.width / 70)}px system-ui`;
    context.fillText(label, ellipse.center.x + 8, ellipse.center.y - 8);
  }

  function renderCanvas(): void {
    const context = canvas.getContext("2d");
    if (!context || !canvas.width || !baseCanvas.width) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(baseCanvas, 0, 0);
    const definitions: readonly [EllipseTool, string, string][] = [
      ["coin", "#50e0d2", "coin"],
      ["subject-left", "#ffcf70", "subject-left"],
      ["subject-right", "#ff8eb6", "subject-right"],
    ];
    for (const [tool, color, label] of definitions) {
      const ellipse = ellipseFor(tool);
      if (ellipse) drawEllipse(context, ellipse, color, label);
      context.fillStyle = color;
      for (const point of handles[tool]) {
        context.beginPath();
        context.arc(point.x, point.y, Math.max(4, canvas.width / 250), 0, Math.PI * 2);
        context.fill();
      }
    }
    context.fillStyle = "#6da8ff";
    for (const point of visibleRimPoints) {
      context.beginPath();
      context.arc(point.x, point.y, Math.max(4, canvas.width / 250), 0, Math.PI * 2);
      context.fill();
    }
    updateInstruction();
    const complete =
      capturedTimestampMs !== null &&
      ellipseFor("coin") !== null &&
      ellipseFor("subject-left") !== null &&
      ellipseFor("subject-right") !== null &&
      visibleRimPoints.length >= 2;
    saveAnnotationButton.disabled = !complete;
    saveFrameButton.disabled = capturedTimestampMs === null;
  }

  function captureCurrentFrame(): void {
    if (!video.videoWidth || !video.videoHeight || !currentClip) return;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    baseCanvas.width = video.videoWidth;
    baseCanvas.height = video.videoHeight;
    baseCanvas.getContext("2d")?.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);
    capturedTimestampMs = Math.round(video.currentTime * 1000);
    frameId = `${currentClip.clipId}-t${capturedTimestampMs}`;
    for (const tool of ["coin", "subject-left", "subject-right"] as const) handles[tool] = [];
    visibleRimPoints = [];
    saveStatus.textContent = `Captured ${frameId}. Place all three ellipses and visible-rim points.`;
    renderCanvas();
  }

  canvas.addEventListener("pointerdown", (event) => {
    if (capturedTimestampMs === null) return;
    const rect = canvas.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
    if (activeTool === "visible-rim") visibleRimPoints.push(point);
    else {
      if (handles[activeTool].length >= 3) handles[activeTool] = [];
      handles[activeTool].push(point);
    }
    renderCanvas();
  });

  undoButton.addEventListener("click", () => {
    if (activeTool === "visible-rim") visibleRimPoints.pop();
    else handles[activeTool].pop();
    renderCanvas();
  });
  resetToolButton.addEventListener("click", () => {
    if (activeTool === "visible-rim") visibleRimPoints = [];
    else handles[activeTool] = [];
    renderCanvas();
  });
  resetAllButton.addEventListener("click", () => {
    for (const tool of ["coin", "subject-left", "subject-right"] as const) handles[tool] = [];
    visibleRimPoints = [];
    renderCanvas();
  });

  manifestInput.addEventListener("change", async () => {
    clearError();
    const file = manifestInput.files?.[0];
    if (!file) return;
    try {
      const value = await readJsonFile(file);
      const validation = validateOracleSession(value);
      if (!validation.ok) throw new Error(validation.errors.join(" "));
      manifest = value as OracleSessionManifest;
      loadStatus.textContent = `Manifest loaded: ${manifest.sessionId}, ${manifest.clips.length} recorded clips.`;
    } catch (error) {
      manifest = null;
      showError(`The manifest could not be used: ${error instanceof Error ? error.message : "invalid JSON"}`);
    }
  });

  videoInput.addEventListener("change", () => {
    clearError();
    const file = videoInput.files?.[0];
    if (!file || !manifest) {
      showError("Load the session manifest before choosing a grip video.");
      return;
    }
    const clip = manifest.clips.find((candidate) => candidate.fileName === file.name);
    if (!clip) {
      showError("This video's file name is not listed in the loaded manifest. Keep each manifest with its original clips.");
      return;
    }
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = URL.createObjectURL(file);
    currentClip = clip;
    video.src = videoUrl;
    video.load();
    captureFrameButton.disabled = false;
    loadStatus.textContent = `Loaded grip ${clip.gripIndex}: ${clip.fileName}. Pause on a clear frame.`;
  });

  captureFrameButton.addEventListener("click", captureCurrentFrame);

  existingAnnotationInput.addEventListener("change", async () => {
    clearError();
    const file = existingAnnotationInput.files?.[0];
    if (!file || !manifest || !currentClip) {
      showError("Load the manifest and matching video before loading an annotation.");
      return;
    }
    try {
      const value = await readJsonFile(file);
      const validation = validateOracleAnnotation(value);
      if (!validation.ok) throw new Error(validation.errors.join(" "));
      const annotation = value as OracleFrameAnnotation;
      if (annotation.sessionId !== manifest.sessionId || annotation.clipId !== currentClip.clipId) {
        throw new Error("The annotation belongs to a different session or clip.");
      }
      video.addEventListener(
        "seeked",
        () => {
          captureCurrentFrame();
          handles.coin = ellipseHandles(annotation.coin.fullOuterRim);
          handles["subject-left"] = ellipseHandles(annotation.subjectLeftEye.fullIris);
          handles["subject-right"] = ellipseHandles(annotation.subjectRightEye.fullIris);
          visibleRimPoints = [...annotation.coin.visibleRimPoints];
          leftBlink.value = annotation.subjectLeftEye.blinkState;
          rightBlink.value = annotation.subjectRightEye.blinkState;
          leftCoverage.value = annotation.subjectLeftEye.eyelidCoverage;
          rightCoverage.value = annotation.subjectRightEye.eyelidCoverage;
          reflection.value = annotation.subjectLeftEye.reflection;
          rightReflection.value = annotation.subjectRightEye.reflection;
          occlusion.value = annotation.coin.fingertipOcclusion;
          tilt.value = annotation.coin.tiltAssessment;
          blur.value = annotation.quality.blur;
          exposure.value = annotation.quality.exposure;
          headPose.value = annotation.quality.headPose;
          glasses.checked = annotation.quality.glasses;
          annotatorId.value = annotation.annotatorId;
          reviewPass.value = String(annotation.reviewPass + 1);
          notes.value = annotation.notes;
          renderCanvas();
          saveStatus.textContent = "Existing annotation loaded for an independent review pass.";
        },
        { once: true },
      );
      video.currentTime = annotation.timestampMs / 1000;
    } catch (error) {
      showError(`The annotation could not be loaded: ${error instanceof Error ? error.message : "invalid JSON"}`);
    }
  });

  function buildAnnotation(): OracleFrameAnnotation | null {
    if (!manifest || !currentClip || capturedTimestampMs === null || !frameId) return null;
    const coinEllipse = ellipseFor("coin");
    const leftEllipse = ellipseFor("subject-left");
    const rightEllipse = ellipseFor("subject-right");
    if (!coinEllipse || !leftEllipse || !rightEllipse || visibleRimPoints.length < 2) return null;
    const annotationId = `${frameId}-pass-${reviewPass.value}`;
    return {
      schemaVersion: ORACLE_SCHEMA_VERSION,
      kind: "pd-oracle-frame-annotation",
      annotationId,
      sessionId: manifest.sessionId,
      clipId: currentClip.clipId,
      sourceVideoFileName: currentClip.fileName,
      frameId,
      timestampMs: capturedTimestampMs,
      originalSize: { width: canvas.width, height: canvas.height },
      annotatorId: annotatorId.value.trim(),
      reviewPass: Number(reviewPass.value),
      referenceId: currentClip.referenceId,
      coin: {
        fullOuterRim: coinEllipse,
        visibleRimPoints: [...visibleRimPoints],
        fingertipOcclusion: occlusion.value as OracleFrameAnnotation["coin"]["fingertipOcclusion"],
        tiltAssessment: tilt.value as OracleFrameAnnotation["coin"]["tiltAssessment"],
      },
      subjectLeftEye: {
        fullIris: leftEllipse,
        blinkState: leftBlink.value as BlinkState,
        eyelidCoverage: leftCoverage.value as EyelidCoverage,
        reflection: reflection.value as OracleFrameAnnotation["subjectLeftEye"]["reflection"],
      },
      subjectRightEye: {
        fullIris: rightEllipse,
        blinkState: rightBlink.value as BlinkState,
        eyelidCoverage: rightCoverage.value as EyelidCoverage,
        reflection: rightReflection.value as OracleFrameAnnotation["subjectRightEye"]["reflection"],
      },
      quality: {
        blur: blur.value as OracleFrameAnnotation["quality"]["blur"],
        exposure: exposure.value as OracleFrameAnnotation["quality"]["exposure"],
        glasses: glasses.checked,
        headPose: headPose.value as OracleFrameAnnotation["quality"]["headPose"],
      },
      notes: notes.value.trim(),
    };
  }

  saveAnnotationButton.addEventListener("click", () => {
    clearError();
    const annotation = buildAnnotation();
    if (!annotation) {
      showError("Complete all three ellipses and add at least two visible outer-rim points.");
      return;
    }
    const validation = validateOracleAnnotation(annotation);
    if (!validation.ok) {
      showError(`The annotation is incomplete: ${validation.errors.join(" ")}`);
      return;
    }
    downloadLocalBlob(jsonBlob(annotation), `${annotation.annotationId}.json`);
    saveStatus.textContent = "Annotation downloaded. Keep it with the manifest and clip. Choose another frame until this grip has five labels.";
  });

  saveFrameButton.addEventListener("click", () => {
    if (!frameId) return;
    baseCanvas.toBlob((blob) => {
      if (blob) downloadLocalBlob(blob, `${frameId}.png`);
    }, "image/png");
  });

  updateInstruction();
  page.append(header, intro, loadPanel, replayPanel, annotationPanel, detailsPanel);
  root.replaceChildren(page);
  document.title = "PD Measure v2 - local oracle annotation";

  return () => {
    video.pause();
    video.removeAttribute("src");
    if (videoUrl) URL.revokeObjectURL(videoUrl);
  };
}
