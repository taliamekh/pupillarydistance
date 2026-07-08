/**
 * Rig setup guidance (spec §7.2): the physical setup is half the accuracy —
 * a propped, eye-level camera removes the tilt and motion blur that would
 * otherwise eat the error budget.
 */
import type { Orchestrator } from "../../orchestrator";
import { referenceById } from "../../scale/coinCalibration";
import { h } from "../dom";
import { icon } from "../icons";
import type { ScreenInstance } from "./types";

/** Minimal side-view line illustration: phone propped upright at eye level. */
function rigIllustration(desktop: boolean): HTMLElement {
  const wrap = h("div", { class: "rig-art", "aria-hidden": "true" });
  wrap.innerHTML = desktop
    ? `<svg viewBox="0 0 320 150" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 130h280" opacity="0.35"/>
        <rect x="52" y="38" width="64" height="44" rx="4"/>
        <circle cx="84" cy="34" r="3"/>
        <path d="M84 82v22M62 130l22-26 22 26" opacity="0.7"/>
        <circle cx="234" cy="52" r="17"/>
        <path d="M234 69c-13 0-21 9-23 24m46 0c-2-15-10-24-23-24" />
        <path d="M107 52h96" stroke-dasharray="3 6" opacity="0.7"/>
        <path d="M228 48h4M240 48h4" stroke-width="1.6"/>
      </svg>`
    : `<svg viewBox="0 0 320 150" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M20 130h280" opacity="0.35"/>
        <rect x="66" y="34" width="30" height="62" rx="5" transform="rotate(-6 81 65)"/>
        <circle cx="78" cy="42" r="2.4" transform="rotate(-6 81 65)"/>
        <path d="M96 96l16 34" opacity="0.7"/>
        <path d="M60 130l30-2" opacity="0.7"/>
        <circle cx="238" cy="50" r="17"/>
        <path d="M238 67c-13 0-21 9-23 24m46 0c-2-15-10-24-23-24"/>
        <path d="M92 50h110" stroke-dasharray="3 6" opacity="0.7"/>
        <path d="M232 46h4M244 46h4" stroke-width="1.6"/>
      </svg>`;
  return wrap;
}

export function setupScreen(orch: Orchestrator): ScreenInstance {
  const s = orch.state;
  const desktop = s.profile.formFactor === "desktop";
  const calibrating = s.cameraMode === "calibrate";
  const ref = referenceById(s.settings.referenceId);

  const steps: [string, string][] = desktop
    ? [
        ["Camera at eye level", "Sit so the webcam is level with your eyes — raise the laptop on books if needed."],
        ["Sit centred, 40–50 cm away", "About half an arm's length from the screen."],
        ["Light your face", "Face a window or lamp. Avoid bright light behind you."],
        ["Remove glasses", "Lenses shift where your pupils appear. Contact lenses are fine."],
      ]
    : [
        ["Prop your phone upright at eye level", "Lean it against something solid, near vertical. Flat on a desk it looks up your nose and skews the measurement — don't hold it in your hand either."],
        ["Sit 35–45 cm away", "A little less than arm's length."],
        ["Light your face", "Face a window or lamp. Avoid bright light behind you."],
        ["Remove glasses", "Lenses shift where your pupils appear. Contact lenses are fine."],
      ];
  if (calibrating) {
    steps.push([
      `Have your ${ref.kind === "card" ? "card" : "coin"} ready`,
      ref.kind === "card"
        ? `${ref.label}. You'll press its long edge flat against your brow, facing the camera.`
        : `${ref.label}. You'll hold it flat against the bony edge right beside one eye — same distance from the camera as your eyes, not on your forehead. (Wrong coin? Change it in Settings.)`,
    ]);
  }

  const el = h(
    "section",
    { class: "screen screen--setup" },
    h("p", { class: "eyebrow", text: calibrating ? "One-time calibration" : "Measurement" }),
    h("h2", { class: "screen-title", text: "Set up your camera" }),
    rigIllustration(desktop),
    h(
      "ol",
      { class: "setup-steps" },
      ...steps.map(([title, detail]) =>
        h("li", {}, h("strong", { text: title }), h("span", { class: "step-detail", text: detail })),
      ),
    ),
    h(
      "div",
      { class: "action-col" },
      h(
        "button",
        { class: "btn btn--primary", onclick: () => orch.goCamera() },
        icon("camera", 18),
        calibrating ? "Open camera & calibrate" : "Open camera",
      ),
      h("button", { class: "btn btn--ghost", onclick: () => orch.goWelcome() }, "Back"),
    ),
    h("p", { class: "micro", text: "Your browser will ask for camera permission — the feed stays on this device." }),
  );

  return { el };
}
