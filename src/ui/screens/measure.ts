/**
 * The camera stage (spec §7.2/§7.4): live video hero, guidance overlay,
 * alignment chips, auto-capture countdown, progress ring. Serves both the
 * measurement and calibration modes — the orchestrator's phase drives what
 * chrome is visible.
 */
import { CONFIG } from "../../config";
import type { AlignChips, AppState, Orchestrator } from "../../orchestrator";
import { copyCalibrationDiagnostics } from "../../store/calibrationDiagnostics";
import { h } from "../dom";
import { icon } from "../icons";
import { CameraOverlay } from "../overlay";
import { calibPanel } from "./calibrate";
import type { ScreenInstance } from "./types";

interface Chip {
  el: HTMLElement;
  label: HTMLElement;
}

function chip(iconName: string): Chip {
  const label = h("span", { class: "chip-label" });
  const el = h("div", { class: "chip" }, icon(iconName, 15), label, icon("check", 13));
  return { el, label };
}

const RING_R = 30;
const RING_C = 2 * Math.PI * RING_R;

export function measureScreen(orch: Orchestrator): ScreenInstance {
  // --- stage skeleton -------------------------------------------------------
  const video = h("video", { class: "stage-video", autoplay: "", muted: "", playsinline: "" });
  const canvas = h("canvas", { class: "stage-overlay" });

  const chips: Record<keyof Omit<AlignChips, "allOk">, Chip> = {
    face: chip("face"),
    distance: chip("ruler"),
    centered: chip("target"),
    level: chip("level"),
    still: chip("hand"),
    lit: chip("sun"),
  };
  const chipRow = h("div", { class: "chip-row" }, ...Object.values(chips).map((c) => c.el));

  const countdownNum = h("div", { class: "countdown-num" });
  const countdown = h(
    "div",
    { class: "countdown", hidden: true },
    countdownNum,
    h("p", { class: "countdown-hint" }, "Look into the camera lens"),
  );

  const ringArc = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  const ringLabel = h("div", { class: "ring-label" });
  const ringWrap = h("div", { class: "ring", hidden: true });
  {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 72 72");
    svg.setAttribute("class", "ring-svg");
    const track = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    for (const [c, cls] of [
      [track, "ring-track"],
      [ringArc, "ring-arc"],
    ] as const) {
      c.setAttribute("cx", "36");
      c.setAttribute("cy", "36");
      c.setAttribute("r", String(RING_R));
      c.setAttribute("class", cls);
    }
    ringArc.setAttribute("stroke-dasharray", String(RING_C));
    ringArc.setAttribute("stroke-dashoffset", String(RING_C));
    svg.append(track, ringArc);
    ringWrap.append(svg, ringLabel);
  }

  const calibratedFlash = h("div", { class: "calib-flash", hidden: true });

  const statusLine = h("p", { class: "visually-hidden", role: "status", "aria-live": "polite" });

  const torchBtn = h(
    "button",
    {
      class: "stage-btn stage-btn--torch",
      hidden: true,
      "aria-label": "Toggle torch",
      onclick: () => orch.updateSettings({ torchEnabled: !orch.state.settings.torchEnabled }),
    },
    icon("zap", 17),
  );

  const errMessage = h("p", { class: "stage-error-message" });
  const errPanel = h(
    "div",
    { class: "stage-error", hidden: true },
    icon("camera", 26),
    errMessage,
    h(
      "div",
      { class: "action-col" },
      h("button", { class: "btn btn--primary", onclick: () => void orch.startCamera(video) }, "Try again"),
      h("button", { class: "btn btn--ghost", onclick: () => orch.goWelcome() }, "Back"),
    ),
  );

  const startingNote = h(
    "div",
    { class: "stage-starting" },
    h("div", { class: "spinner" }),
    h("p", { class: "stage-starting-title", text: "Starting camera…" }),
    h("p", {
      class: "micro",
      text: "First run downloads the face model (~12 MB) — it's cached after that.",
    }),
  );

  const calib = calibPanel({
    onRestart: () => orch.restartCalibration(),
    onBack: () => orch.goWelcome(),
    onAssist: () => orch.startAssistedCalibration(),
    onConfirmAssist: () => orch.confirmAssistedCalibration(),
    onRetakeAssist: () => orch.resetAssistedCalibration(),
    onCopyDiagnostics: () => copyCalibrationDiagnostics(),
  });
  calib.el.hidden = true;

  const debugHud = h("pre", { class: "debug-hud", hidden: true });

  const modeTitle = h("span", { class: "stage-mode" });
  const phaseTimer = h("span", { class: "stage-timer", hidden: true, "aria-live": "polite" });
  const stageTools = h("div", { class: "stage-tools" }, phaseTimer, torchBtn);
  const stage = h(
    "div",
    { class: "stage" },
    video,
    canvas,
    h(
      "div",
      { class: "stage-top" },
      h(
        "button",
        { class: "stage-btn", "aria-label": "Cancel and go back", onclick: () => orch.goWelcome() },
        icon("back", 17),
      ),
      modeTitle,
      stageTools,
    ),
    countdown,
    startingNote,
    h("div", { class: "stage-bottom" }, calibratedFlash, calib.el, chipRow, ringWrap),
    errPanel,
    debugHud,
    statusLine,
  );

  const el = h("section", { class: "screen screen--camera" }, stage);

  const overlay = new CameraOverlay(canvas, video, orch);
  overlay.start();
  // Start on a microtask, NOT requestAnimationFrame: rAF is suspended in
  // hidden/occluded tabs (Windows Chrome marks fully-occluded windows hidden),
  // which left the camera permanently "starting" — field-debugged. Nothing
  // here needs layout; the overlay sizes itself via ResizeObserver.
  queueMicrotask(() => void orch.startCamera(video));

  // --- fine-grained updates -------------------------------------------------
  const setChip = (c: Chip, ok: boolean, okText: string, badText: string, warn = false) => {
    c.el.classList.toggle("chip--ok", ok);
    c.el.classList.toggle("chip--warn", !ok && warn);
    c.label.textContent = ok ? okText : badText;
  };

  function update(state: AppState): void {
    const phase = state.cameraPhase;
    const calibrating = phase === "calibrating";
    el.classList.toggle("screen--calibration-layout", calibrating);
    modeTitle.textContent = state.cameraMode === "calibrate" ? "Calibrate" : "Measure";

    // Camera error
    const err = state.cameraError;
    errPanel.hidden = !err;
    if (err) {
      errMessage.textContent =
        err.message || "The camera couldn't start. Close other apps or tabs that use it, then try again.";
    }
    startingNote.hidden = phase !== "starting" || !!err;

    // Torch
    torchBtn.hidden = !(state.capabilities?.hasTorch ?? false);
    torchBtn.classList.toggle("stage-btn--active", state.torchOn);

    // Every multi-second action gets an obvious clock in the top-right.
    let timerText = "";
    if (calibrating) {
      const p = state.calibProgress;
      if (!p || p.phase === "loading-cv") timerText = "Loading…";
      else if (p.paused) timerText = "Paused";
      else if (p.secondsRemaining !== null && p.phase !== "failed" && p.phase !== "done") {
        timerText = `${p.phase === "searching" ? "Find" : "Save"} ${p.secondsRemaining}s`;
      }
    } else if (phase === "countdown" && state.countdownValue !== null) {
      timerText = `${state.countdownValue}s`;
    } else if (phase === "capturing" && state.captureProgress) {
      timerText = `${state.captureProgress.secondsRemaining}s`;
    }
    phaseTimer.hidden = !timerText;
    phaseTimer.textContent = timerText;

    // Chips — only during measurement alignment.
    chipRow.hidden = phase !== "align";
    if (phase === "align") {
      const c = state.chips;
      setChip(chips.face, c.face, "Face visible", "Show your face", true);
      setChip(
        chips.distance,
        c.distance === "ok",
        "Good distance",
        c.distance === "closer" ? "Move closer" : c.distance === "back" ? "Move back" : "Checking distance…",
      );
      setChip(chips.centered, c.centered, "Centred", "Centre your face");
      setChip(chips.level, c.level, "Level", "Level your head");
      setChip(chips.still, c.still, "Steady", "Hold still");
      setChip(chips.lit, c.lit, "Good light", "More light", true);
    }

    // Countdown
    countdown.hidden = state.countdownValue === null;
    if (state.countdownValue !== null) {
      const v = String(state.countdownValue);
      if (countdownNum.textContent !== v) {
        countdownNum.textContent = v;
        countdownNum.classList.remove("countdown-num--pop");
        void countdownNum.offsetWidth; // restart the pop animation
        countdownNum.classList.add("countdown-num--pop");
      }
    }

    // Progress ring — capture (n/60) or calibration collection (n/30).
    let ringFrac: number | null = null;
    let ringText = "";
    if (phase === "capturing" && state.captureProgress) {
      const p = state.captureProgress;
      ringFrac = p.valid / p.target;
      ringText = "Measuring — hold still";
    } else if (
      calibrating &&
      state.calibProgress &&
      state.calibProgress.phase !== "loading-cv" &&
      state.calibProgress.phase !== "failed" &&
      state.calibProgress.phase !== "done"
    ) {
      const p = state.calibProgress;
      ringFrac = p.samples / p.target;
      ringText =
        p.phase === "assisted"
          ? `Manual pictures ${p.samples}/${p.target}`
          : p.paused
          ? "Paused for blink — reopen naturally"
          : p.samplesLeft > 0 || p.samplesRight > 0
          ? `Saving strict views · L ${p.samplesLeft}/${p.target} · R ${p.samplesRight}/${p.target}`
          : `Finding reference · ${p.secondsRemaining ?? "—"}s`;
    }
    ringWrap.hidden = ringFrac === null;
    if (ringFrac !== null) {
      ringArc.setAttribute("stroke-dashoffset", String(RING_C * (1 - Math.min(1, ringFrac))));
      ringLabel.textContent = ringText;
    }

    // Calibration panel (never underneath a camera-error panel)
    calib.el.hidden = !calibrating || !!err;
    if (calibrating && !err) calib.update(state);

    // Post-calibration flash (calibration just rolled into measure-align).
    const flash = state.justCalibrated && phase === "align" && state.calibration;
    calibratedFlash.hidden = !flash;
    if (flash && state.calibration) {
      calibratedFlash.replaceChildren(
        icon("check", 15),
        h("span", {
          text: `Calibrated — iris L ${state.calibration.irisMmLeft.toFixed(2)} / R ${state.calibration.irisMmRight.toFixed(2)} mm. Now the measurement:`,
        }),
      );
    }

    // Screen-reader narration: one instruction at a time.
    statusLine.textContent = narration(state);

    // Debug HUD (validation aid, Settings → debug)
    debugHud.hidden = !state.settings.debugOverlay;
    if (state.settings.debugOverlay) {
      const f = orch.lastFrame;
      if (f) {
        const q = f.quality;
        debugHud.textContent =
          `yaw ${q.yawDeg.toFixed(2)}°  pitch ${q.pitchDeg.toFixed(2)}°  roll ${q.rollDeg.toFixed(2)}°\n` +
          `D ${q.distanceMm?.toFixed(0) ?? "—"} mm  EAR ${q.earLeft.toFixed(2)}/${q.earRight.toFixed(2)}\n` +
          `iris px L ${f.irisLeftPx.majorAxisPx.toFixed(2)}${f.irisLeftPx.refined ? "*" : ""} R ${f.irisRightPx.majorAxisPx.toFixed(2)}${f.irisRightPx.refined ? "*" : ""}\n` +
          `sharp ${q.sharpnessLeft.toFixed(0)}/${q.sharpnessRight.toFixed(0)}  luma ${q.lumaLeft.toFixed(0)}/${q.lumaRight.toFixed(0)}\n` +
          `resid ${q.fitResidualLeft.toFixed(3)}/${q.fitResidualRight.toFixed(3)}  ${q.passed ? "PASS" : q.failures.join(",")}`;
      }
    }
  }

  function narration(state: AppState): string {
    if (state.cameraError) return state.cameraError.message;
    switch (state.cameraPhase) {
      case "starting":
        return "Starting camera";
      case "countdown":
        return `Capturing in ${state.countdownValue} — look into the camera lens`;
      case "capturing":
        return "Measuring, hold still";
      case "calibrating":
        return state.calibProgress?.message ?? "Calibrating";
      case "align": {
        const c = state.chips;
        if (!c.face) return "Show your face to the camera";
        if (c.distance === "closer") return "Move closer";
        if (c.distance === "back") return "Move back";
        if (!c.centered) return "Centre your face in the oval";
        if (!c.level) return "Keep your head level";
        if (!c.lit) return "Add more light";
        if (!c.still) return "Hold still";
        return "Perfect — hold that";
      }
    }
  }

  update(orch.state);

  return {
    el,
    update,
    destroy() {
      overlay.destroy();
      orch.stopCameraFlow();
    },
  };
}
