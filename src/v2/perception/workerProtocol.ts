import type { FramePacket, ObservationEnvelope } from "../shared/contracts";

export interface InferenceWorkerRequest<TPixels = unknown> {
  readonly type: "infer-frame";
  readonly generation: number;
  readonly requestId: number;
  readonly frame: FramePacket<TPixels>;
}

export interface InferenceWorkerSuccess<TObservation = unknown> {
  readonly type: "inference-complete";
  readonly generation: number;
  readonly requestId: number;
  readonly result: ObservationEnvelope<TObservation>;
}

export interface InferenceWorkerFailure {
  readonly type: "inference-failed";
  readonly generation: number;
  readonly requestId: number;
  readonly frameId: number;
  readonly timestampMs: number;
  readonly reason: "model-not-loaded" | "invalid-frame" | "runtime-error";
}

export type InferenceWorkerResponse<TObservation = unknown> =
  | InferenceWorkerSuccess<TObservation>
  | InferenceWorkerFailure;

/**
 * Protects the UI from a slow worker returning an answer for an older frame.
 * A camera restart invalidates every request from the previous generation.
 */
export class InferenceFreshnessGate {
  private generation = 0;
  private nextRequestId = 1;
  private latestFrameId = -1;
  private latestTimestampMs = -1;
  private latestRequestId = -1;

  begin<TPixels>(frame: FramePacket<TPixels>): InferenceWorkerRequest<TPixels> {
    if (frame.frameId <= this.latestFrameId || frame.timestampMs <= this.latestTimestampMs) {
      throw new Error("Frames must have increasing IDs and monotonic timestamps.");
    }

    const request: InferenceWorkerRequest<TPixels> = {
      type: "infer-frame",
      generation: this.generation,
      requestId: this.nextRequestId++,
      frame,
    };
    this.latestFrameId = frame.frameId;
    this.latestTimestampMs = frame.timestampMs;
    this.latestRequestId = request.requestId;
    return request;
  }

  accepts<TObservation>(response: InferenceWorkerResponse<TObservation>): boolean {
    const frameId =
      response.type === "inference-complete" ? response.result.frameId : response.frameId;
    const timestampMs =
      response.type === "inference-complete" ? response.result.timestampMs : response.timestampMs;

    return (
      response.generation === this.generation &&
      response.requestId === this.latestRequestId &&
      frameId === this.latestFrameId &&
      timestampMs === this.latestTimestampMs
    );
  }

  reset(): void {
    this.generation++;
    this.latestFrameId = -1;
    this.latestTimestampMs = -1;
    this.latestRequestId = -1;
  }
}
