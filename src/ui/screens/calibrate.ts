/**
 * Calibration-specific stage chrome (spec §7.3) — rendered inside the shared
 * camera stage (measure.ts) while cameraPhase === "calibrating".
 */
import type { AppState } from "../../orchestrator";
import { referenceById } from "../../scale/coinCalibration";
import { h } from "../dom";
import { icon } from "../icons";

export interface CalibPanel {
  el: HTMLElement;
  update(state: AppState): void;
}

export function calibPanel(actions: {
  onRestart: () => void;
  onBack: () => void;
}): CalibPanel {
  const refIcon = h("span", { class: "calib-ref-icon" });
  const title = h("p", { class: "calib-title" });
  const message = h("p", { class: "calib-message", role: "status" });
  const failReason = h("p", { class: "calib-fail-reason" });
  const failPanel = h(
    "div",
    { class: "calib-fail", hidden: true },
    h("p", { class: "calib-fail-title" }, icon("alert", 16), "Calibration didn't stick"),
    failReason,
    h(
      "div",
      { class: "action-row" },
      h("button", { class: "btn btn--primary btn--small", onclick: actions.onRestart }, "Try again"),
      h("button", { class: "btn btn--ghost btn--small", onclick: actions.onBack }, "Back"),
    ),
  );

  const el = h("div", { class: "calib-panel" }, h("div", { class: "calib-head" }, refIcon, title), message, failPanel);

  let lastRefId = "";
  return {
    el,
    update(state: AppState) {
      const p = state.calibProgress;
      const ref = referenceById(state.settings.referenceId);
      if (ref.id !== lastRefId) {
        lastRefId = ref.id;
        refIcon.replaceChildren(icon(ref.kind === "card" ? "card" : "coin", 18));
        title.textContent =
          ref.kind === "card"
            ? `Press your card's long edge flat against your brow`
            : `Hold the ${ref.label.split("—")[0].trim()} flat beside your eye`;
      }
      const failed = p?.phase === "failed";
      failPanel.hidden = !failed;
      message.hidden = failed;
      if (failed) {
        failReason.textContent = p?.failureReason ?? "Something went wrong.";
      } else if (p) {
        message.textContent =
          p.phase === "loading-cv"
            ? p.message
            : p.detection
              ? `${ref.kind === "card" ? "Card" : "Coin"} detected ✓ — ${p.message}`
              : p.message;
      } else {
        message.textContent = "Starting…";
      }
    },
  };
}
