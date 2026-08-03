/**
 * Welcome (spec §7.1): what it does, the privacy promise, one primary action.
 */
import type { AppState, Orchestrator } from "../../orchestrator";
import { h } from "../dom";
import { icon } from "../icons";
import type { ScreenInstance } from "./types";

export function welcomeScreen(orch: Orchestrator): ScreenInstance {
  const s = orch.state;
  const cal = s.calibration;
  const noCamera = s.plan === null;

  const calStatus = cal
    ? h(
        "div",
        { class: "status-pill status-pill--ok", role: "status" },
        icon("check", 15),
        h("span", {
          text: `Calibrated · iris L ${cal.irisMmLeft.toFixed(1)} / R ${cal.irisMmRight.toFixed(1)} mm · ${new Date(cal.capturedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
        }),
      )
    : h(
        "div",
        { class: "status-pill", role: "status" },
        icon("coin", 15),
        h("span", { text: "Not yet calibrated — requires a supported Canadian or U.S. coin" }),
      );

  const actions = cal
    ? [
        h("button", { class: "btn btn--primary", onclick: () => orch.goSetup("measure") }, "Start measuring"),
        h("button", { class: "btn btn--ghost", onclick: () => orch.goSetup("calibrate") }, "Recalibrate"),
      ]
    : [
        h(
          "button",
          { class: "btn btn--primary", onclick: () => orch.goSetup("calibrate") },
          "Calibrate once & measure",
        ),
        h(
          "button",
          { class: "btn btn--ghost", onclick: () => orch.goSetup("measure") },
          "Measure without calibrating",
        ),
      ];

  const el = h(
    "section",
    { class: "screen screen--welcome" },
    h(
      "div",
      { class: "welcome-hero" },
      h("p", { class: "eyebrow", text: "Pupillary distance" }),
      h("h1", { class: "welcome-title" }, "Measure your PD.", h("br"), "Skip the extra appointment."),
      h("p", {
        class: "lede",
        text: "Glasses ordered online need your pupillary distance — and it's rarely on the prescription. Measure it here with your front camera: sub-millimetre class in good conditions once calibrated.",
      }),
    ),
    h(
      "div",
      { class: "privacy-note" },
      icon("shield", 18),
      h("p", {
        text: "Runs entirely in this browser. No photo or video ever leaves your device — there is no server to send it to.",
      }),
    ),
    calStatus,
    noCamera
      ? h(
          "div",
          { class: "note note--warn" },
          icon("alert", 16),
          h("span", { text: "This browser can't access a camera. Open the page in Chrome or Safari on a device with a front camera." }),
        )
      : h("div", { class: "action-col" }, ...actions),
    !cal && !noCamera
      ? h("p", {
          class: "micro",
          text: "Calibration measures your true iris size against a supported Canadian or U.S. coin held beside your eye. Other countries' coins and cards are not supported. You can skip calibration, but the result will be a ±2.5 mm estimate.",
        })
      : null,
    h("p", {
      class: "disclaimer",
      text: "Not a medical device. For prism corrections or strong progressive prescriptions, have an optician confirm your PD.",
    }),
  );

  return {
    el,
    update(_state: AppState) {
      /* welcome re-renders on screen change only */
    },
  };
}
