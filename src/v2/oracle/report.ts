import type { OracleEvaluationReport } from "./evaluator";

function value(value: number | null, digits = 2): string {
  return value === null ? "not available" : value.toFixed(digits);
}

export function oracleReportMarkdown(report: OracleEvaluationReport): string {
  const requirementRows = Object.entries(report.requirements)
    .map(([name, passed]) => `| ${name} | ${passed ? "yes" : "no"} |`)
    .join("\n");

  return `# Oracle feasibility report

**Session:** ${report.sessionId}

**Generated:** ${report.generatedAtIso}

**Device class:** ${report.deviceClass}

**Decision:** ${report.decision}

## Plain-language decision

${report.decisionExplanation}

${report.evidenceLimitation}

## Evidence requirements

| Requirement | Met |
|---|---|
${requirementRows}

## Main measurements

| Measurement | Value |
|---|---:|
| Frames evaluated | ${report.metrics.framesEvaluated} |
| Target absolute error | ${value(report.targetAbsoluteErrorMm)} mm |
| Median distance PD | ${value(report.metrics.medianDistancePdMm)} mm |
| Mean bias | ${value(report.metrics.meanBiasMm)} mm |
| Mean absolute error | ${value(report.metrics.meanAbsoluteErrorMm)} mm |
| 95th-percentile absolute error | ${value(report.metrics.p95AbsoluteErrorMm)} mm |
| Repeatability standard deviation | ${value(report.metrics.repeatabilityStdDevMm)} mm |
| Range between grip medians | ${value(report.metrics.regripMedianRangeMm)} mm |
| Maximum effect of a 5 mm coin-depth change | ${value(report.metrics.maxFiveMmDepthSensitivityMm)} mm |
| Maximum effect of a 20 mm distance error | ${value(report.metrics.maxTwentyMmDistanceSensitivityMm)} mm |
| Smallest labelled coin | ${value(report.metrics.minimumCoinDiameterPx, 1)} px |
| Smallest labelled iris | ${value(report.metrics.minimumIrisDiameterPx, 1)} px |
| Smallest visible-rim angular support | ${value(report.metrics.minimumVisibleRimCoverageDeg, 1)} degrees |
| Independently reviewed frames | ${report.metrics.independentlyReviewedFrames} |
| Largest range between independent labels | ${value(report.metrics.maxIndependentLabelRangeMm)} mm |

## Excluded annotations

${report.excludedAnnotations.length ? report.excludedAnnotations.map((item) => `- ${item.annotationId}: ${item.reason}`).join("\n") : "None."}

## Validation errors

${report.validationErrors.length ? report.validationErrors.map((error) => `- ${error}`).join("\n") : "None."}

## Interpretation boundary

This report measures the best result available from manual labels. It does not
measure machine-learning performance and cannot approve a production release.
`;
}
