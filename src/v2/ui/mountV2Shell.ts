import { detectBrowserCapabilities } from "../capture/browserCapabilities";
import { V2WorkflowMachine } from "../workflow/stateMachine";
import { mountOracleAnnotator } from "../oracle/ui/mountOracleAnnotator";
import { mountOracleCapture } from "../oracle/ui/mountOracleCapture";
import { element } from "./dom";
import "./v2.css";

function capabilityRow(label: string, detected: boolean, detail: string): HTMLLIElement {
  const item = element("li", "v2-capability");
  const status = element("span", detected ? "v2-capability__yes" : "v2-capability__no", detected ? "Detected" : "Missing");
  item.append(element("strong", undefined, label), status, element("p", undefined, detail));
  return item;
}

export function mountV2Shell(root: HTMLElement): () => void {
  if (window.location.hash === "#oracle-capture") return mountOracleCapture(root);
  if (window.location.hash === "#oracle-annotate") return mountOracleAnnotator(root);

  const machine = new V2WorkflowMachine();
  machine.transition("start-capability-check", "checking-device-capabilities");

  const profile = detectBrowserCapabilities();
  const cameraReady = profile.capabilities["rgb-camera"];
  const contextReady = profile.capabilities["secure-context"];
  const localRuntimeReady = profile.capabilities.wasm && profile.capabilities["web-worker"];

  if (cameraReady && contextReady && localRuntimeReady) {
    machine.transition("capabilities-confirmed", "oracle-validation-required");
  } else {
    const reason = !cameraReady
      ? "no-rgb-camera-api"
      : !contextReady
        ? "insecure-camera-context"
        : "no-local-inference-runtime";
    machine.transition("capabilities-rejected", reason);
  }

  const shell = element("main", "v2-shell");
  shell.dataset.v2State = machine.snapshot.state;

  const header = element("header", "v2-header");
  header.append(
    element("span", "v2-mark", "PD"),
    element("span", "v2-wordmark", "PD Measure"),
    element("span", "v2-version", "v2 rebuild"),
  );

  const hero = element("section", "v2-panel v2-hero");
  hero.append(
    element("p", "v2-eyebrow", "Current phase: safety foundation"),
    element("h1", undefined, "The unreliable measurement path has been retired."),
    element(
      "p",
      "v2-lede",
      "The earlier camera calibration did not work reliably in real testing. It is no longer allowed to show a pupillary-distance result in the normal application.",
    ),
  );

  const status = element("div", "v2-status");
  status.setAttribute("role", "status");
  status.append(
    element("span", "v2-status__dot"),
    element("strong", undefined, machine.snapshot.state === "awaiting-oracle" ? "Ready for the next research phase" : "This browser is not ready"),
    element("p", undefined, machine.snapshot.message),
  );
  hero.append(status);

  const explanation = element("section", "v2-panel");
  explanation.append(
    element("h2", undefined, "What happens next"),
    element(
      "p",
      undefined,
      "We will manually mark the real coin edges and eye centres in test recordings. This checks whether the filming method can be accurate before any machine-learning model is trained.",
    ),
  );
  const steps = element("ol", "v2-steps");
  for (const step of [
    "Record original camera footage without uploading it.",
    "Mark the true coin and eye geometry by hand.",
    "Calculate the best accuracy perfect detection could achieve.",
    "Continue to model training only if that physical test passes.",
  ]) {
    steps.append(element("li", undefined, step));
  }
  explanation.append(steps);

  const tools = element("section", "v2-panel");
  tools.append(
    element("p", "v2-eyebrow", "Phase 1 tools"),
    element("h2", undefined, "Prepare private oracle evidence"),
    element(
      "p",
      undefined,
      "These tools keep recordings local. The recording tool does not detect or measure your face; the marking tool lets a human identify the true geometry for the feasibility calculation.",
    ),
  );
  const toolActions = element("div", "v2-actions");
  const captureLink = element("a", "v2-button v2-button--primary", "Open private recording tool");
  captureLink.href = "#oracle-capture";
  const annotateLink = element("a", "v2-button", "Open manual marking tool");
  annotateLink.href = "#oracle-annotate";
  toolActions.append(captureLink, annotateLink);
  tools.append(toolActions);

  const capabilities = element("section", "v2-panel");
  capabilities.append(
    element("h2", undefined, "This device's detected building blocks"),
    element(
      "p",
      "v2-small",
      "These checks only confirm that browser features exist. They do not claim that measurement is accurate.",
    ),
  );
  const capabilityList = element("ul", "v2-capabilities");
  capabilityList.append(
    capabilityRow("Camera interface", cameraReady, "Required to request an RGB camera later."),
    capabilityRow("Secure page", contextReady, "Browsers allow camera access only on HTTPS or localhost."),
    capabilityRow("Local processing", localRuntimeReady, "WebAssembly and a worker can process future models without uploading frames."),
    capabilityRow("Optional acceleration", profile.capabilities.webgpu, "WebGPU may improve speed, but never changes the accuracy rules."),
  );
  capabilities.append(capabilityList);

  const privacy = element("section", "v2-privacy");
  privacy.append(
    element("strong", undefined, "Privacy boundary"),
    element(
      "p",
      undefined,
      "This safety shell does not start the camera, collect a face, upload an image, or calculate a PD.",
    ),
  );

  shell.append(header, hero, explanation, tools, capabilities, privacy);
  root.replaceChildren(shell);
  document.title = "PD Measure v2 - rebuild and validation";
  return () => undefined;
}
