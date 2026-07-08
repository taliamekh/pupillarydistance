/**
 * Bootstrap: shell, screen router, orchestrator wiring (spec §8).
 */
import "./ui/styles.css";
import { Orchestrator, type AppState, type Screen } from "./orchestrator";
import { h, clear } from "./ui/dom";
import { icon } from "./ui/icons";
import { welcomeScreen } from "./ui/screens/welcome";
import { setupScreen } from "./ui/screens/setup";
import { measureScreen } from "./ui/screens/measure";
import { resultsScreen } from "./ui/screens/results";
import { settingsScreen } from "./ui/screens/settings";
import type { ScreenInstance } from "./ui/screens/types";

const orch = new Orchestrator();

const factories: Record<Screen, (o: Orchestrator) => ScreenInstance> = {
  welcome: welcomeScreen,
  setup: setupScreen,
  camera: measureScreen,
  results: resultsScreen,
  settings: settingsScreen,
};

const root = document.getElementById("app");
if (!root) throw new Error("#app root missing");

const gearBtn = h(
  "button",
  { class: "header-btn", "aria-label": "Settings", onclick: () => orch.openSettings() },
  icon("gear", 19),
);
const header = h(
  "header",
  { class: "app-header" },
  h(
    "button",
    { class: "wordmark", onclick: () => orch.goWelcome(), "aria-label": "PD Measure home" },
    icon("eye", 18),
    h("span", { text: "PD Measure" }),
  ),
  gearBtn,
);
const main = h("main", { class: "screen-root", id: "screen-root" });
const shell = h("div", { class: "app-shell" }, header, main);

let current: ScreenInstance | null = null;
let currentScreen: Screen | null = null;

function mountScreen(state: AppState): void {
  current?.destroy?.();
  clear(main);
  current = factories[state.screen](orch);
  currentScreen = state.screen;
  current.el.classList.add("screen--enter");
  main.appendChild(current.el);

  const isCamera = state.screen === "camera";
  shell.classList.toggle("app-shell--immersive", isCamera);
  gearBtn.hidden = !(state.screen === "welcome" || state.screen === "results");
  document.title =
    state.screen === "results" && state.outcome?.ok
      ? `PD ${state.outcome.result.pdFarMm.toFixed(1)} mm — PD Measure`
      : "PD Measure — pupillary distance, on-device";
}

orch.subscribe((state, kind) => {
  if (kind === "screen" || state.screen !== currentScreen) {
    mountScreen(state);
  } else {
    current?.update?.(state);
  }
});

clear(root);
root.appendChild(shell);
mountScreen(orch.state);
void orch.boot();

// Dev-only handle for the VALIDATION.md procedures (repeatability scripting,
// simulated outcomes). Stripped from production builds.
if (import.meta.env.DEV) {
  (window as unknown as { __pd?: Orchestrator }).__pd = orch;
}
