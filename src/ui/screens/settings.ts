/**
 * Settings (spec §7.6): calibration reference, reading distance, torch, debug,
 * data controls, and full device/method transparency.
 */
import { CONFIG } from "../../config";
import type { Orchestrator } from "../../orchestrator";
import { REFERENCES } from "../../scale/coinCalibration";
import {
  calibrationDiagnosticsCount,
  clearCalibrationDiagnostics,
  copyCalibrationDiagnostics,
} from "../../store/calibrationDiagnostics";
import { h } from "../dom";
import { icon } from "../icons";
import type { ScreenInstance } from "./types";

export function settingsScreen(orch: Orchestrator): ScreenInstance {
  const s = orch.state;

  const refSelect = h(
    "select",
    {
      class: "field-input",
      id: "ref-select",
      onchange: () => orch.updateSettings({ referenceId: refSelect.value }),
    },
    ...(["Canada", "United States"] as const).map((country) =>
      h(
        "optgroup",
        { label: country },
        ...REFERENCES.filter((r) => r.country === country).map((r) =>
          h("option", { value: r.id, selected: r.id === s.settings.referenceId, text: r.label }),
        ),
      ),
    ),
  ) as HTMLSelectElement;

  const readingInput = h("input", {
    class: "field-input field-input--narrow",
    id: "reading-distance",
    type: "number",
    min: "250",
    max: "600",
    step: "10",
    value: String(s.settings.readingDistanceMm),
    onchange: () => {
      const v = Math.min(600, Math.max(250, Number(readingInput.value) || 400));
      readingInput.value = String(v);
      orch.updateSettings({ readingDistanceMm: v });
    },
  }) as HTMLInputElement;

  const toggle = (id: string, checked: boolean, onchange: (v: boolean) => void) => {
    const input = h("input", {
      type: "checkbox",
      id,
      class: "switch-input",
      checked,
      onchange: () => onchange(input.checked),
    }) as HTMLInputElement;
    return { input, el: h("span", { class: "switch" }, input, h("span", { class: "switch-track" })) };
  };

  const torch = toggle("torch-toggle", s.settings.torchEnabled, (v) => orch.updateSettings({ torchEnabled: v }));
  const debug = toggle("debug-toggle", s.settings.debugOverlay, (v) => orch.updateSettings({ debugOverlay: v }));

  // Two-step inline confirm for the destructive action.
  const clearBtn = h("button", { class: "btn btn--danger btn--small" }, "Clear calibration");
  const confirmRow = h(
    "div",
    { class: "action-row", hidden: true },
    h("span", { class: "micro", text: "Deletes your stored iris size." }),
    h(
      "button",
      {
        class: "btn btn--danger btn--small",
        onclick: () => {
          orch.clearCalibrationData();
          calValue.textContent = "None";
          confirmRow.hidden = true;
          clearBtn.hidden = true;
        },
      },
      "Yes, clear it",
    ),
    h("button", { class: "btn btn--ghost btn--small", onclick: () => (confirmRow.hidden = true) }, "Keep"),
  );
  clearBtn.addEventListener("click", () => (confirmRow.hidden = false));

  const cal = s.calibration;
  const calValue = h("span", {
    text: cal
      ? `L ${cal.irisMmLeft.toFixed(2)} / R ${cal.irisMmRight.toFixed(2)} mm · ${cal.samples} frames · ${new Date(cal.capturedAt).toLocaleDateString()}`
      : "None",
  });
  const diagnosticValue = h("span", { text: `${calibrationDiagnosticsCount()} recent run(s)` });
  const diagnosticFeedback = h("span", { class: "micro", role: "status", "aria-live": "polite" });
  const copyDiagnosticsBtn = h(
    "button",
    {
      class: "btn btn--ghost btn--small",
      onclick: async () => {
        diagnosticFeedback.textContent = (await copyCalibrationDiagnostics())
          ? "Copied — paste the report into the chat."
          : "Could not copy the report.";
      },
    },
    "Copy diagnostic report",
  );
  const clearDiagnosticsBtn = h(
    "button",
    {
      class: "btn btn--ghost btn--small",
      onclick: () => {
        clearCalibrationDiagnostics();
        diagnosticValue.textContent = "0 recent runs";
        diagnosticFeedback.textContent = "Diagnostic history cleared.";
      },
    },
    "Clear diagnostics",
  );

  const field = (labelText: string, forId: string, control: HTMLElement, hint?: string) =>
    h(
      "div",
      { class: "field" },
      h("label", { class: "field-label", for: forId, text: labelText }),
      control,
      hint ? h("p", { class: "micro", text: hint }) : null,
    );

  const caps = s.capabilities;
  const deviceRows: [string, string][] = [
    ["Profile", `${s.profile.label} (${s.profile.id})`],
    ["Accuracy class", s.profile.accuracyClass],
    ["Adapter", s.plan?.adapter.id ?? "—"],
    [
      "Stream",
      caps ? `${caps.widthPx}×${caps.heightPx} @ ${caps.fps.toFixed(0)} fps${caps.hasTorch ? " · torch" : ""}` : "known after first camera start",
    ],
    ["App version", CONFIG.appVersion],
  ];

  const el = h(
    "section",
    { class: "screen screen--settings" },
    h(
      "div",
      { class: "settings-head" },
      h(
        "button",
        { class: "btn btn--ghost btn--small", onclick: () => orch.closeSettings(), "aria-label": "Back" },
        icon("back", 16),
        "Back",
      ),
      h("h2", { class: "screen-title screen-title--sm", text: "Settings" }),
    ),

    h(
      "section",
      { class: "settings-group", "aria-label": "Measurement" },
      h("h3", { class: "settings-group-title", text: "Measurement" }),
      field("Calibration coin", "ref-select", refSelect, "Only the listed Canadian and U.S. coins are supported."),
      field("Reading distance (mm)", "reading-distance", readingInput, "Used for the near/reading PD conversion. 400 mm is typical."),
    ),

    h(
      "section",
      { class: "settings-group", "aria-label": "Camera" },
      h("h3", { class: "settings-group-title", text: "Camera" }),
      h(
        "div",
        { class: "field field--inline" },
        h("label", { class: "field-label", for: "torch-toggle", text: "Torch in low light" }),
        torch.el,
      ),
      h("p", { class: "micro", text: caps?.hasTorch ? "Applies while the camera is running." : "Applies when the camera supports it (most front cameras don't have one)." }),
      h(
        "div",
        { class: "field field--inline" },
        h("label", { class: "field-label", for: "debug-toggle", text: "Live debug metrics" }),
        debug.el,
      ),
      h("p", { class: "micro", text: "Overlays pose/distance/fit numbers during capture — used by VALIDATION.md tuning." }),
    ),

    h(
      "section",
      { class: "settings-group", "aria-label": "Data" },
      h("h3", { class: "settings-group-title", text: "Data" }),
      h("div", { class: "field field--inline" }, h("span", { class: "field-label", text: "Stored calibration" }), calValue),
      cal ? clearBtn : h("p", { class: "micro", text: "Nothing stored yet." }),
      cal ? confirmRow : null,
      h("p", { class: "micro", text: "Only these few numbers are ever stored — never any image." }),
      h("div", { class: "field field--inline" }, h("span", { class: "field-label", text: "Calibration diagnostics" }), diagnosticValue),
      h("div", { class: "action-row" }, copyDiagnosticsBtn, clearDiagnosticsBtn),
      diagnosticFeedback,
      h("p", { class: "micro", text: "Diagnostics contain pass/fail reasons and camera measurements, never photos. Copy them when you want help improving calibration." }),
    ),

    h(
      "section",
      { class: "settings-group", "aria-label": "Device" },
      h("h3", { class: "settings-group-title", text: "This device" }),
      h(
        "dl",
        { class: "result-grid result-grid--dense" },
        ...deviceRows.map(([k, v]) =>
          h("div", { class: "result-row" }, h("dt", { text: k }), h("dd", { text: v })),
        ),
      ),
      s.plan
        ? h(
            "details",
            { class: "method-details" },
            h("summary", { text: "Why this method?" }),
            h("ul", {}, ...s.plan.reasons.map((r) => h("li", { class: "micro", text: r }))),
          )
        : null,
    ),
  );

  return { el };
}
