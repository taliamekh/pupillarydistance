export type V2ReasonCode =
  | "v2-booting"
  | "checking-device-capabilities"
  | "oracle-validation-required"
  | "no-rgb-camera-api"
  | "insecure-camera-context"
  | "no-local-inference-runtime"
  | "provider-combination-unvalidated"
  | "ready-for-capture"
  | "waiting-for-alignment"
  | "collecting-reference-evidence"
  | "collecting-eye-evidence"
  | "calculating-with-accepted-evidence"
  | "measurement-complete"
  | "model-not-loaded"
  | "capture-cancelled"
  | "retrying-capability-check";

export const REASON_MESSAGES: Readonly<Record<V2ReasonCode, string>> = {
  "v2-booting": "Starting the new measurement system.",
  "checking-device-capabilities": "Checking which local camera and processing features are available.",
  "oracle-validation-required":
    "Measurement is paused until the manual feasibility study proves the filming method can be accurate.",
  "no-rgb-camera-api": "This browser does not expose the camera feature required by the browser path.",
  "insecure-camera-context": "Camera access requires HTTPS or localhost.",
  "no-local-inference-runtime": "This browser cannot run the required model locally.",
  "provider-combination-unvalidated": "No tested combination of camera, model, and scale evidence is available.",
  "ready-for-capture": "The validated providers are ready.",
  "waiting-for-alignment": "Waiting for a usable face, pose, distance, and lighting.",
  "collecting-reference-evidence": "Collecting physical reference evidence.",
  "collecting-eye-evidence": "Collecting usable eye evidence; blinks pause rather than reset progress.",
  "calculating-with-accepted-evidence": "Calculating from accepted unsmoothed observations.",
  "measurement-complete": "The measurement and its uncertainty are complete.",
  "model-not-loaded": "The required local model did not load; legacy calibration will not be used.",
  "capture-cancelled": "The capture was cancelled safely.",
  "retrying-capability-check": "Checking the available features again.",
};
