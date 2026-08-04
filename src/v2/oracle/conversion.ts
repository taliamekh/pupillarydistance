import type { OracleFrameAnnotation, OracleSessionManifest } from "./contracts";
import { ellipsePoint } from "./geometry";

export interface DatumaroAnnotationExport {
  readonly info: Readonly<Record<string, unknown>>;
  readonly categories: {
    readonly label: {
      readonly labels: readonly { readonly name: string; readonly parent: string; readonly attributes: readonly string[] }[];
      readonly attributes: readonly string[];
    };
  };
  readonly items: readonly {
    readonly id: string;
    readonly image: { readonly path: string; readonly size: readonly [number, number] };
    readonly annotations: readonly Readonly<Record<string, unknown>>[];
    readonly attributes: Readonly<Record<string, unknown>>;
  }[];
}

const LABELS = ["coin_outer_rim", "subject_left_iris", "subject_right_iris", "visible_coin_rim"] as const;

function ellipsePolygonPoints(annotation: OracleFrameAnnotation, key: "coin" | "left" | "right"): number[] {
  const ellipse =
    key === "coin"
      ? annotation.coin.fullOuterRim
      : key === "left"
        ? annotation.subjectLeftEye.fullIris
        : annotation.subjectRightEye.fullIris;
  return Array.from({ length: 48 }, (_, index) => ellipsePoint(ellipse, (index / 48) * Math.PI * 2))
    .flatMap((point) => [point.x, point.y]);
}

export function annotationsToDatumaro(
  session: OracleSessionManifest,
  annotations: readonly OracleFrameAnnotation[],
): DatumaroAnnotationExport {
  return {
    info: {
      source: "pd-measure-v2-oracle",
      schemaVersion: session.schemaVersion,
      sessionId: session.sessionId,
      consentClass: session.consent.class,
      warning: "Frame images remain local and must be paired by frameId.",
    },
    categories: {
      label: {
        labels: LABELS.map((name) => ({ name, parent: "", attributes: [] })),
        attributes: [],
      },
    },
    items: annotations.map((annotation) => ({
      id: annotation.annotationId,
      image: {
        path: `frames/${annotation.frameId}.png`,
        size: [annotation.originalSize.height, annotation.originalSize.width],
      },
      annotations: [
        {
          id: 0,
          type: "polygon",
          label_id: 0,
          points: ellipsePolygonPoints(annotation, "coin"),
          attributes: {
            referenceId: annotation.referenceId,
            fingertipOcclusion: annotation.coin.fingertipOcclusion,
            tiltAssessment: annotation.coin.tiltAssessment,
          },
          group: 0,
          z_order: 0,
        },
        {
          id: 1,
          type: "polygon",
          label_id: 1,
          points: ellipsePolygonPoints(annotation, "left"),
          attributes: {
            blinkState: annotation.subjectLeftEye.blinkState,
            eyelidCoverage: annotation.subjectLeftEye.eyelidCoverage,
          },
          group: 1,
          z_order: 0,
        },
        {
          id: 2,
          type: "polygon",
          label_id: 2,
          points: ellipsePolygonPoints(annotation, "right"),
          attributes: {
            blinkState: annotation.subjectRightEye.blinkState,
            eyelidCoverage: annotation.subjectRightEye.eyelidCoverage,
          },
          group: 2,
          z_order: 0,
        },
        {
          id: 3,
          type: "points",
          label_id: 3,
          points: annotation.coin.visibleRimPoints.flatMap((point) => [point.x, point.y]),
          attributes: {},
          group: 0,
          z_order: 1,
        },
      ],
      attributes: {
        sessionId: annotation.sessionId,
        clipId: annotation.clipId,
        timestampMs: annotation.timestampMs,
        annotatorId: annotation.annotatorId,
        reviewPass: annotation.reviewPass,
      },
    })),
  };
}

function csvCell(value: string | number | boolean): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function annotationsToCsv(annotations: readonly OracleFrameAnnotation[]): string {
  const headers = [
    "annotation_id",
    "session_id",
    "clip_id",
    "frame_id",
    "timestamp_ms",
    "reference_id",
    "coin_center_x",
    "coin_center_y",
    "coin_major_radius_px",
    "coin_minor_radius_px",
    "coin_rotation_radians",
    "left_iris_center_x",
    "left_iris_center_y",
    "right_iris_center_x",
    "right_iris_center_y",
    "left_blink_state",
    "right_blink_state",
    "visible_rim_points",
  ];
  const rows = annotations.map((annotation) => [
    annotation.annotationId,
    annotation.sessionId,
    annotation.clipId,
    annotation.frameId,
    annotation.timestampMs,
    annotation.referenceId,
    annotation.coin.fullOuterRim.center.x,
    annotation.coin.fullOuterRim.center.y,
    annotation.coin.fullOuterRim.majorRadiusPx,
    annotation.coin.fullOuterRim.minorRadiusPx,
    annotation.coin.fullOuterRim.rotationRadians,
    annotation.subjectLeftEye.fullIris.center.x,
    annotation.subjectLeftEye.fullIris.center.y,
    annotation.subjectRightEye.fullIris.center.x,
    annotation.subjectRightEye.fullIris.center.y,
    annotation.subjectLeftEye.blinkState,
    annotation.subjectRightEye.blinkState,
    JSON.stringify(annotation.coin.visibleRimPoints),
  ]);
  return [headers, ...rows].map((row) => row.map(csvCell).join(",")).join("\n") + "\n";
}
