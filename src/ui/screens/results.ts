/**
 * Results (spec §7.5): the distance PD is the hero; everything else is quiet
 * supporting evidence. Rejections get honest guidance, not a shaky number.
 */
import type { GateFailure } from "../../engine/types";
import type { Orchestrator } from "../../orchestrator";
import { h } from "../dom";
import { icon } from "../icons";
import type { ScreenInstance } from "./types";

const FAILURE_GUIDANCE: Record<GateFailure, string> = {
  "no-face": "The camera kept losing your face — sit centred and remove obstructions.",
  blink: "Your eyes kept closing — keep them open through the capture.",
  yaw: "Your head was turned sideways — face the camera dead-on.",
  pitch: "The camera looked up/down at you — prop it at eye level.",
  roll: "Your head was tilted — keep it level.",
  "too-close": "You were too close — sit about 40 cm away.",
  "too-far": "You were too far — move to about 40 cm.",
  blur: "Frames were blurry — prop the device instead of holding it, and add light.",
  dark: "Too dark — face a window or lamp.",
  bright: "The image was blown out — avoid direct light into the camera.",
  fit: "Couldn't lock onto your irises — remove glasses and avoid strong reflections.",
  "iris-mismatch": "One eye tracked poorly — even out the lighting on both sides of your face.",
};

export function resultsScreen(orch: Orchestrator): ScreenInstance {
  const outcome = orch.state.outcome;

  if (!outcome) {
    // Deep-linked here without a measurement — bounce home.
    queueMicrotask(() => orch.goWelcome());
    return { el: h("section", { class: "screen" }) };
  }

  if (!outcome.ok) {
    const rej = outcome.rejection;
    const reasons = rej.reasons.slice(0, 3);
    const el = h(
      "section",
      { class: "screen screen--results" },
      h("p", { class: "eyebrow", text: "No result" }),
      h("h2", { class: "screen-title" }, "We couldn't get a measurement we'd stand behind."),
      h("p", {
        class: "lede",
        text: `Only ${rej.framesValid} of ${rej.framesCaptured} frames passed the quality gates (minimum ${20}). Rather than guess, here's what got in the way:`,
      }),
      h(
        "ul",
        { class: "reject-list" },
        ...(reasons.length
          ? reasons.map((r) =>
              h("li", {}, icon("alert", 16), h("span", { text: FAILURE_GUIDANCE[r.failure] ?? r.failure })),
            )
          : [h("li", {}, icon("alert", 16), h("span", { text: "Very few frames arrived — the device may be struggling; close other tabs/apps and retry." }))]),
      ),
      h(
        "div",
        { class: "action-col" },
        h("button", { class: "btn btn--primary", onclick: () => orch.retry() }, icon("refresh", 17), "Try again"),
        h("button", { class: "btn btn--ghost", onclick: () => orch.goWelcome() }, "Back to start"),
      ),
    );
    return { el };
  }

  const r = outcome.result;
  const uncalibrated = r.method.includes("population");
  const monoOk =
    r.monocularLeftMm !== null &&
    r.monocularRightMm !== null &&
    Math.abs(r.monocularLeftMm + r.monocularRightMm - r.pdFarMm) < 0.6;

  const copyBtn = h(
    "button",
    {
      class: "btn btn--ghost",
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(orch.resultText());
          const old = copyBtn.textContent;
          copyBtn.textContent = "Copied ✓";
          setTimeout(() => {
            copyBtn.replaceChildren(icon("copy", 16), document.createTextNode("Copy"));
            void old;
          }, 1600);
        } catch {
          /* clipboard blocked — JSON download still available */
        }
      },
    },
    icon("copy", 16),
    "Copy",
  );

  const downloadBtn = h(
    "button",
    {
      class: "btn btn--ghost",
      onclick: () => {
        const blob = new Blob([orch.resultJson()], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = h("a", { href: url, download: `pd-measurement-${r.capturedAt.slice(0, 10)}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      },
    },
    icon("download", 16),
    "JSON",
  );

  const row = (label: string, value: string, hint?: string) =>
    h(
      "div",
      { class: "result-row" },
      h("dt", { text: label }),
      h("dd", {}, h("span", { text: value }), hint ? h("span", { class: "result-hint", text: ` ${hint}` }) : null),
    );

  const el = h(
    "section",
    { class: "screen screen--results" },
    h("p", { class: "eyebrow", text: "Your result" }),
    h(
      "div",
      { class: "result-hero" },
      h(
        "div",
        { class: "result-number" },
        h("span", { class: "result-value", text: r.pdFarMm.toFixed(1) }),
        h("span", { class: "result-unit", text: "mm" }),
      ),
      h("p", { class: "result-sub" }, `Distance PD · ± ${r.ciMm.toFixed(1)} mm`),
      h(
        "span",
        { class: `badge badge--${r.confidence}` },
        r.confidence === "high" ? icon("check", 14) : icon("alert", 14),
        `${r.confidence[0].toUpperCase()}${r.confidence.slice(1)} confidence`,
      ),
    ),
    h(
      "dl",
      { class: "result-grid" },
      row(`Near PD (${(r.readingDistanceMm / 10).toFixed(0)} cm)`, `${r.pdNearMm.toFixed(1)} mm`, "for reading glasses"),
      r.monocularRightMm !== null && r.monocularLeftMm !== null
        ? row(
            "Monocular R / L",
            `${r.monocularRightMm.toFixed(1)} / ${r.monocularLeftMm.toFixed(1)} mm`,
            monoOk ? "✓ consistent with the total" : undefined,
          )
        : null,
      r.irisMmLeft !== null && r.irisMmRight !== null
        ? row(
            "Iris diameter L / R",
            `${r.irisMmLeft.toFixed(2)} / ${r.irisMmRight.toFixed(2)} mm`,
            uncalibrated ? "assumed population average" : "your calibrated values",
          )
        : null,
      row("Camera distance", `${(r.cameraDistanceMm / 10).toFixed(0)} cm`),
      row("Frames used", `${r.framesUsed} of ${r.framesCaptured}`, "quality-gated"),
      row("Method", r.method),
    ),
    uncalibrated
      ? h(
          "div",
          { class: "note note--suggest" },
          icon("coin", 17),
          h("span", {}, "This is a population-average estimate (±2.5 mm class). ", h("strong", { text: "Calibrate once with a coin" }), " to unlock the full accuracy."),
          h("button", { class: "btn btn--small btn--primary", onclick: () => orch.goSetup("calibrate") }, "Calibrate"),
        )
      : null,
    h(
      "div",
      { class: "action-col" },
      h("button", { class: "btn btn--primary", onclick: () => orch.retry() }, icon("refresh", 17), "Measure again"),
      h("div", { class: "action-row" }, copyBtn, downloadBtn),
      h(
        "button",
        { class: "btn btn--text", onclick: () => orch.goSetup("calibrate") },
        uncalibrated ? "Calibrate now" : "Recalibrate",
      ),
    ),
    h("p", {
      class: "disclaimer",
      text: "Not a medical device. For prism corrections or strong progressive prescriptions, have an optician confirm your PD.",
    }),
  );

  return { el };
}
