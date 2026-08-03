import { describe, expect, it } from "vitest";
import { V2WorkflowMachine } from "../stateMachine";

describe("v2 workflow state machine", () => {
  it("stops at the oracle gate during Phase 0", () => {
    const machine = new V2WorkflowMachine();
    machine.transition("start-capability-check", "checking-device-capabilities");
    const snapshot = machine.transition("capabilities-confirmed", "oracle-validation-required");

    expect(snapshot.state).toBe("awaiting-oracle");
    expect(snapshot.reasonCode).toBe("oracle-validation-required");
    expect(snapshot.message).toMatch(/manual feasibility study/);
  });

  it("rejects impossible jumps instead of silently advancing", () => {
    const machine = new V2WorkflowMachine();

    expect(() => machine.transition("calculation-succeeded", "measurement-complete")).toThrow(
      /Invalid v2 workflow transition/,
    );
    expect(machine.snapshot.state).toBe("booting");
  });

  it("requires an explicit reason for every valid transition", () => {
    const machine = new V2WorkflowMachine();
    const checking = machine.transition("start-capability-check", "checking-device-capabilities");
    const unsupported = machine.transition("capabilities-rejected", "no-rgb-camera-api");
    const retrying = machine.transition("retry", "retrying-capability-check");

    expect(checking.transitionNumber).toBe(1);
    expect(unsupported.reasonCode).toBe("no-rgb-camera-api");
    expect(retrying.state).toBe("checking-capabilities");
    expect(retrying.transitionNumber).toBe(3);
  });

  it("rejects a reason that does not describe its event", () => {
    const machine = new V2WorkflowMachine();

    expect(() => machine.transition("start-capability-check", "measurement-complete")).toThrow(
      /not valid for v2 event/,
    );
    expect(machine.snapshot.state).toBe("booting");
  });
});
