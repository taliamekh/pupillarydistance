import { REASON_MESSAGES, type V2ReasonCode } from "./reasonCodes";

export type V2WorkflowState =
  | "booting"
  | "checking-capabilities"
  | "awaiting-oracle"
  | "unsupported"
  | "ready"
  | "aligning"
  | "collecting-reference"
  | "collecting-eyes"
  | "calculating"
  | "complete"
  | "failed"
  | "cancelled";

export type V2WorkflowEvent =
  | "start-capability-check"
  | "capabilities-confirmed"
  | "capabilities-rejected"
  | "oracle-approved"
  | "begin-alignment"
  | "begin-reference-collection"
  | "reference-evidence-ready"
  | "eye-evidence-ready"
  | "calculation-succeeded"
  | "fail"
  | "cancel"
  | "retry"
  | "measure-again";

export interface V2WorkflowSnapshot {
  readonly state: V2WorkflowState;
  readonly reasonCode: V2ReasonCode;
  readonly message: string;
  readonly transitionNumber: number;
}

const TRANSITIONS: Readonly<
  Record<V2WorkflowState, Partial<Record<V2WorkflowEvent, V2WorkflowState>>>
> = {
  booting: { "start-capability-check": "checking-capabilities" },
  "checking-capabilities": {
    "capabilities-confirmed": "awaiting-oracle",
    "capabilities-rejected": "unsupported",
    fail: "failed",
  },
  "awaiting-oracle": { "oracle-approved": "ready", fail: "failed" },
  unsupported: { retry: "checking-capabilities" },
  ready: { "begin-alignment": "aligning", cancel: "cancelled", fail: "failed" },
  aligning: {
    "begin-reference-collection": "collecting-reference",
    cancel: "cancelled",
    fail: "failed",
  },
  "collecting-reference": {
    "reference-evidence-ready": "collecting-eyes",
    "begin-alignment": "aligning",
    cancel: "cancelled",
    fail: "failed",
  },
  "collecting-eyes": {
    "eye-evidence-ready": "calculating",
    "begin-alignment": "aligning",
    cancel: "cancelled",
    fail: "failed",
  },
  calculating: { "calculation-succeeded": "complete", fail: "failed" },
  complete: { "measure-again": "ready" },
  failed: { retry: "checking-capabilities" },
  cancelled: { retry: "ready" },
};

const EVENT_REASONS: Readonly<Record<V2WorkflowEvent, readonly V2ReasonCode[]>> = {
  "start-capability-check": ["checking-device-capabilities"],
  "capabilities-confirmed": ["oracle-validation-required"],
  "capabilities-rejected": [
    "no-rgb-camera-api",
    "insecure-camera-context",
    "no-local-inference-runtime",
    "provider-combination-unvalidated",
  ],
  "oracle-approved": ["ready-for-capture"],
  "begin-alignment": ["waiting-for-alignment"],
  "begin-reference-collection": ["collecting-reference-evidence"],
  "reference-evidence-ready": ["collecting-eye-evidence"],
  "eye-evidence-ready": ["calculating-with-accepted-evidence"],
  "calculation-succeeded": ["measurement-complete"],
  fail: ["model-not-loaded", "provider-combination-unvalidated"],
  cancel: ["capture-cancelled"],
  retry: ["retrying-capability-check", "ready-for-capture"],
  "measure-again": ["ready-for-capture"],
};

export class V2WorkflowMachine {
  private current: V2WorkflowSnapshot = {
    state: "booting",
    reasonCode: "v2-booting",
    message: REASON_MESSAGES["v2-booting"],
    transitionNumber: 0,
  };

  get snapshot(): V2WorkflowSnapshot {
    return this.current;
  }

  transition(event: V2WorkflowEvent, reasonCode: V2ReasonCode): V2WorkflowSnapshot {
    const nextState = TRANSITIONS[this.current.state][event];
    if (!nextState) {
      throw new Error(`Invalid v2 workflow transition: ${this.current.state} -> ${event}.`);
    }
    if (!EVENT_REASONS[event].includes(reasonCode)) {
      throw new Error(`Reason "${reasonCode}" is not valid for v2 event "${event}".`);
    }

    this.current = {
      state: nextState,
      reasonCode,
      message: REASON_MESSAGES[reasonCode],
      transitionNumber: this.current.transitionNumber + 1,
    };
    return this.current;
  }
}
