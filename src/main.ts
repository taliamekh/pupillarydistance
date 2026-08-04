import { mountV2Shell } from "./v2/ui/mountV2Shell";

const root = document.getElementById("app");

if (!root) {
  throw new Error("#app root missing");
}
const appRoot = root;

let cleanup: (() => void) | undefined;

function render(): void {
  cleanup?.();
  cleanup = mountV2Shell(appRoot);
}

window.addEventListener("hashchange", render);
render();
