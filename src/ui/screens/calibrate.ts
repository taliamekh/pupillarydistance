/**
 * Calibration-specific stage chrome (spec §7.3) — rendered inside the shared
 * camera stage (measure.ts) while cameraPhase === "calibrating".
 */
import type { AppState } from "../../orchestrator";
import { referenceById, type CalibProgress } from "../../scale/coinCalibration";
import { h } from "../dom";
import { icon } from "../icons";

export interface CalibPanel {
  el: HTMLElement;
  update(state: AppState): void;
}

export function calibPanel(actions: {
  onRestart: () => void;
  onBack: () => void;
  onAssist: () => void;
  onConfirmAssist: () => void;
  onRetakeAssist: () => void;
  onCopyDiagnostics: () => Promise<boolean>;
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
      h("button", { class: "btn btn--ghost btn--small", onclick: actions.onAssist }, "Mark two edges"),
      h("button", { class: "btn btn--ghost btn--small", onclick: actions.onBack }, "Back"),
    ),
  );

  const assistBtn = h(
    "button",
    { class: "btn btn--ghost btn--small calib-assist-btn", onclick: actions.onAssist },
    "Having trouble? Mark two edges",
  );
  const assistedActions = h(
    "div",
    { class: "action-row calib-assisted-actions", hidden: true },
    h("button", { class: "btn btn--primary btn--small", onclick: actions.onConfirmAssist }, "Use this circle"),
    h("button", { class: "btn btn--ghost btn--small", onclick: actions.onRetakeAssist }, "Mark again"),
  );
  const checkList = h("ul", { class: "calib-checks", "aria-label": "Calibration requirements" });
  const diagnosticStats = h("p", { class: "calib-diagnostic-stats" });
  const copyResult = h("span", { class: "micro", role: "status", "aria-live": "polite" });
  const copyButton = h(
    "button",
    {
      class: "btn btn--ghost btn--small",
      onclick: async () => {
        copyResult.textContent = (await actions.onCopyDiagnostics())
          ? "Copied — paste it into this chat."
          : "Copy failed. Open Settings and try again.";
      },
    },
    "Copy diagnostic report",
  );
  const checksPanel = h(
    "details",
    { class: "calib-check-panel" },
    h("summary", {}, "Why references are not saving"),
    checkList,
    diagnosticStats,
    h("div", { class: "calib-copy-row" }, copyButton, copyResult),
    h("p", { class: "micro" }, "Stored on this device: check results and numbers only — never camera images."),
  );

  const el = h(
    "div",
    { class: "calib-panel" },
    h("div", { class: "calib-head" }, refIcon, title),
    message,
    checksPanel,
    assistBtn,
    assistedActions,
    failPanel,
  );

  const renderProgress = (p: CalibProgress) => {
    checkList.replaceChildren(
      ...p.checks.map((check) =>
        h(
          "li",
          { class: `calib-check calib-check--${check.state}` },
          h("span", { class: "calib-check-mark", "aria-hidden": "true" }, check.state === "pass" ? "✓" : check.state === "wait" ? "…" : "!"),
          h(
            "span",
            {},
            h("strong", { text: check.label }),
            h("span", { class: "calib-check-detail", text: check.detail }),
          ),
        ),
      ),
    );
    const d = p.diagnostics;
    diagnosticStats.textContent =
      `This run: ${d.framesAnalyzed} frames checked · ${d.referenceDetections} coin outlines seen · ` +
      `${d.stableLocks} stable locks · strict eye samples L ${d.samplesLeft ?? d.samplesSaved} / R ${d.samplesRight ?? d.samplesSaved}.`;
  };

  let lastRefId = "";
  let initialPanelPositionApplied = false;
  return {
    el,
    update(state: AppState) {
      const p = state.calibProgress;
      const ref = referenceById(state.settings.referenceId);
      if (!initialPanelPositionApplied) {
        initialPanelPositionApplied = true;
        // Wide desktop: expanded in the side rail. Narrow/mobile: collapsed so
        // the diagnosis cannot cover the camera unless the user opens it.
        checksPanel.open = window.matchMedia("(min-width: 1000px)").matches;
      }
      if (ref.id !== lastRefId) {
        lastRefId = ref.id;
        refIcon.replaceChildren(icon(ref.kind === "card" ? "card" : "coin", 18));
        title.textContent =
          ref.kind === "card"
            ? `Press your card's long edge flat against your brow`
            : `Pinch the ${ref.label.split("—")[0].trim()} at its rim beside your eye`;
      }
      const failed = p?.phase === "failed";
      const assisted = p?.phase === "assisted";
      failPanel.hidden = !failed;
      message.hidden = failed;
      assistBtn.hidden = ref.kind !== "coin" || failed || assisted;
      assistedActions.hidden = !assisted || !p?.detection;
      if (failed) {
        failReason.textContent = p?.failureReason ?? "Something went wrong.";
        if (p) renderProgress(p);
      } else if (p) {
        const referenceLabel = ref.kind === "card" ? "Card" : "Coin";
        message.textContent = p.phase === "loading-cv"
          ? p.message
          : p.referenceState === "locked"
            ? `${referenceLabel} locked ✓ — ${p.message}`
            : p.referenceState === "stabilizing"
              ? `${referenceLabel} seen, not locked yet — ${p.message}`
              : p.message;

        renderProgress(p);
      } else {
        message.textContent = "Starting…";
        checkList.replaceChildren();
        diagnosticStats.textContent = "Preparing diagnostic counters…";
      }
    },
  };
}
