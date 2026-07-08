import type { AppState } from "../../orchestrator";

export interface ScreenInstance {
  el: HTMLElement;
  /** Fine-grained updates within the same screen ("tick" events). */
  update?(state: AppState): void;
  destroy?(): void;
}
