import { mountV2Shell } from "./v2/ui/mountV2Shell";

const root = document.getElementById("app");

if (!root) {
  throw new Error("#app root missing");
}

mountV2Shell(root);
