import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FrameQuality } from "../../engine/types";
import {
  CalibrationDiagnosticsRecorder,
  calibrationDiagnosticsCount,
  clearCalibrationDiagnostics,
  exportCalibrationDiagnostics,
} from "../calibrationDiagnostics";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
}

const quality: FrameQuality = {
  earLeft: 0.25,
  earRight: 0.26,
  yawDeg: 4.123,
  pitchDeg: 0.2,
  rollDeg: 0.3,
  distanceMm: 412.4,
  sharpnessLeft: 30.25,
  sharpnessRight: 29.75,
  lumaLeft: 100.2,
  lumaRight: 102.4,
  fitResidualLeft: 0.03123,
  fitResidualRight: 0.02987,
  passed: false,
  failures: ["yaw"],
};

describe("calibration diagnostics", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", new MemoryStorage());
    vi.stubGlobal("crypto", { randomUUID: () => "session-test" });
  });

  it("counts each vision frame once and records the dominant blocker", () => {
    const recorder = new CalibrationDiagnosticsRecorder("cad-toonie");
    const observation = {
      nowMs: performance.now() + 100,
      frameTimestampMs: 123,
      blockers: ["head-turned" as const, "reference-not-found" as const],
      samples: 0,
      samplesLeft: 0,
      samplesRight: 0,
      referenceSeen: false,
      referenceLocked: false,
      quality,
    };
    recorder.record(observation);
    recorder.record({ ...observation, nowMs: observation.nowMs + 50 });
    const summary = recorder.summary();
    expect(summary.framesAnalyzed).toBe(1);
    expect(summary.blockerCounts["head-turned"]).toBe(1);
    expect(summary.topBlocker).toBe("head-turned");
  });

  it("exports numbers and reasons without image data and can be cleared", () => {
    const recorder = new CalibrationDiagnosticsRecorder("cad-toonie");
    recorder.record({
      nowMs: performance.now() + 100,
      frameTimestampMs: 456,
      blockers: ["accepted"],
      samples: 1,
      samplesLeft: 1,
      samplesRight: 1,
      referenceSeen: true,
      referenceLocked: true,
      referenceDiameterPx: 182.345,
      referenceAxisRatio: 0.9234,
      eyeRefined: true,
      quality: { ...quality, passed: true, failures: [], yawDeg: 0.2 },
    });
    recorder.finish("complete");
    const report = exportCalibrationDiagnostics();
    expect(report).toContain('"samplesSaved": 1');
    expect(report).toContain('"referenceDiameterPx": 182.35');
    const parsed = JSON.parse(report) as { sessions: unknown[] };
    const storedSessionJson = JSON.stringify(parsed.sessions);
    expect(storedSessionJson).not.toMatch(/data:image|snapshot|landmarks|pixels/i);
    expect(calibrationDiagnosticsCount()).toBe(1);
    clearCalibrationDiagnostics();
    expect(calibrationDiagnosticsCount()).toBe(0);
  });
});
