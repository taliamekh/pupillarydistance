import { describe, expect, it } from "vitest";
import { annotationsToCsv, annotationsToDatumaro } from "../conversion";
import { evaluateOracleSession } from "../evaluator";
import { oracleReportMarkdown } from "../report";
import { validateOracleAnnotation, validateOracleSession } from "../validation";
import {
  completeAnnotationFixtureSet,
  oracleAnnotationFixture,
  oracleSessionFixture,
} from "./fixtures";

describe("oracle validation and evaluation", () => {
  it("accepts the complete versioned synthetic fixture", () => {
    expect(validateOracleSession(oracleSessionFixture())).toEqual({ ok: true, errors: [] });
    expect(validateOracleAnnotation(oracleAnnotationFixture({ gripIndex: 1, frameIndex: 1 }))).toEqual({
      ok: true,
      errors: [],
    });
  });

  it("refuses personal-name style participant identifiers", () => {
    const session = { ...oracleSessionFixture(), participantId: "Talia Smith" };
    const validation = validateOracleSession(session);
    expect(validation.ok).toBe(false);
    expect(validation.errors.join(" ")).toMatch(/generated participant-/);
  });

  it("returns insufficient-data before all three grips and labels exist", () => {
    const report = evaluateOracleSession(
      oracleSessionFixture(),
      [oracleAnnotationFixture({ gripIndex: 1, frameIndex: 1 })],
      "2026-08-03T13:00:00.000Z",
    );
    expect(report.decision).toBe("insufficient-data");
    expect(report.requirements.threeRegrips).toBe(false);
    expect(report.requirements.fiveFramesPerGrip).toBe(false);
  });

  it("permits model research when perfect labels fit the preliminary target", () => {
    const report = evaluateOracleSession(
      oracleSessionFixture(),
      completeAnnotationFixtureSet(),
      "2026-08-03T13:00:00.000Z",
    );
    expect(report.decision).toBe("preliminary-go");
    expect(report.metrics.framesEvaluated).toBe(15);
    expect(report.metrics.independentlyReviewedFrames).toBe(3);
    expect(report.metrics.p95AbsoluteErrorMm).toBeLessThan(0.2);
    expect(report.metrics.maxFiveMmDepthSensitivityMm).toBeGreaterThan(0.7);
    expect(report.evidenceLimitation).toMatch(/cannot establish population accuracy/);
  });

  it("stops model training when perfect labels miss the target", () => {
    const bad = completeAnnotationFixtureSet().map((annotation) => ({
      ...annotation,
      subjectLeftEye: {
        ...annotation.subjectLeftEye,
        fullIris: {
          ...annotation.subjectLeftEye.fullIris,
          center: {
            ...annotation.subjectLeftEye.fullIris.center,
            x: annotation.subjectLeftEye.fullIris.center.x + 12,
          },
        },
      },
    }));
    const report = evaluateOracleSession(oracleSessionFixture(), bad);
    expect(report.decision).toBe("no-go");
    expect(report.metrics.p95AbsoluteErrorMm).toBeGreaterThan(1);
  });

  it("retains blink labels but excludes them from measurement evidence", () => {
    const annotations = completeAnnotationFixtureSet();
    const blink = {
      ...annotations[0],
      subjectLeftEye: { ...annotations[0].subjectLeftEye, blinkState: "partial-blink" as const },
    };
    const report = evaluateOracleSession(oracleSessionFixture(), [blink, ...annotations.slice(1)]);

    expect(report.decision).toBe("insufficient-data");
    expect(report.excludedAnnotations).toEqual([
      { annotationId: blink.annotationId, reason: "blink-or-partial-blink" },
    ]);
    expect(report.metrics.framesEvaluated).toBe(14);
  });

  it("creates auditable CSV, Datumaro/CVAT, and beginner-readable report outputs", () => {
    const session = oracleSessionFixture();
    const annotations = completeAnnotationFixtureSet();
    const report = evaluateOracleSession(session, annotations);
    const csv = annotationsToCsv(annotations);
    const datumaro = annotationsToDatumaro(session, annotations);
    const markdown = oracleReportMarkdown(report);

    expect(csv.split("\n")).toHaveLength(20);
    expect(datumaro.items).toHaveLength(18);
    expect(datumaro.items[0].annotations).toHaveLength(4);
    expect(markdown).toMatch(/Plain-language decision/);
    expect(markdown).toMatch(/preliminary-go/);
  });
});
