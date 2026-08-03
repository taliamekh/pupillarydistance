/**
 * Privacy-safe calibration diagnostics.
 *
 * This deliberately stores numbers and rejection reasons only. It never stores
 * camera pixels, screenshots, face landmarks, names, or network identifiers.
 * Keeping a few recent sessions makes field failures reproducible without
 * turning the measurement app into an image recorder.
 */
import type { FrameQuality } from "../engine/types";

const KEY = "pd.calibrationDiagnostics.v1";
const MAX_SESSIONS = 6;
const MAX_EVENTS = 120;

export type CalibrationBlocker =
  | "loading"
  | "no-fresh-frame"
  | "blink"
  | "eyes-not-refined"
  | "head-turned"
  | "head-tilted"
  | "too-close"
  | "too-far"
  | "blur"
  | "dark"
  | "bright"
  | "iris-fit"
  | "iris-mismatch"
  | "reference-not-found"
  | "reference-stabilizing"
  | "reference-tilted"
  | "waiting-new-frame"
  | "accepted";

export interface CalibrationDiagnosticSummary {
  sessionId: string;
  framesAnalyzed: number;
  referenceDetections: number;
  stableLocks: number;
  samplesSaved: number;
  samplesLeft: number;
  samplesRight: number;
  topBlocker: CalibrationBlocker | null;
  blockerCounts: Partial<Record<CalibrationBlocker, number>>;
}

interface DiagnosticEvent {
  elapsedMs: number;
  blockers: CalibrationBlocker[];
  samples: number;
  samplesLeft: number;
  samplesRight: number;
  referenceSeen: boolean;
  referenceLocked: boolean;
  referenceDiameterPx?: number;
  referenceAxisRatio?: number;
  eyeRefined?: boolean;
  irisLeftPx?: number;
  irisRightPx?: number;
  quality?: Pick<
    FrameQuality,
    | "earLeft"
    | "earRight"
    | "yawDeg"
    | "pitchDeg"
    | "rollDeg"
    | "distanceMm"
    | "sharpnessLeft"
    | "sharpnessRight"
    | "lumaLeft"
    | "lumaRight"
    | "fitResidualLeft"
    | "fitResidualRight"
    | "failures"
  >;
}

interface DiagnosticSession extends CalibrationDiagnosticSummary {
  version: 1;
  startedAt: string;
  endedAt?: string;
  outcome: "running" | "complete" | "failed" | "stopped";
  referenceId: string;
  events: DiagnosticEvent[];
}

export interface DiagnosticObservation {
  nowMs: number;
  frameTimestampMs: number | null;
  blockers: CalibrationBlocker[];
  samples: number;
  samplesLeft: number;
  samplesRight: number;
  referenceSeen: boolean;
  referenceLocked: boolean;
  referenceDiameterPx?: number;
  referenceAxisRatio?: number;
  eyeRefined?: boolean;
  irisLeftPx?: number;
  irisRightPx?: number;
  quality?: FrameQuality;
}

function loadSessions(): DiagnosticSession[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]") as DiagnosticSession[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveSessions(sessions: DiagnosticSession[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(sessions.slice(-MAX_SESSIONS)));
  } catch {
    // Diagnostics must never interrupt calibration when storage is unavailable.
  }
}

export class CalibrationDiagnosticsRecorder {
  private readonly startedAtMs = performance.now();
  private readonly data: DiagnosticSession;
  private lastFrameTimestampMs = -1;
  private lastEventAtMs = -Infinity;
  private lastEventSignature = "";
  private lastPersistAtMs = -Infinity;
  private lastSamples = 0;

  constructor(referenceId: string) {
    this.data = {
      version: 1,
      sessionId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      outcome: "running",
      referenceId,
      framesAnalyzed: 0,
      referenceDetections: 0,
      stableLocks: 0,
      samplesSaved: 0,
      samplesLeft: 0,
      samplesRight: 0,
      topBlocker: null,
      blockerCounts: {},
      events: [],
    };
    this.persist(true);
  }

  record(observation: DiagnosticObservation): void {
    const isNewFrame =
      observation.frameTimestampMs !== null && observation.frameTimestampMs !== this.lastFrameTimestampMs;
    if (isNewFrame) {
      this.lastFrameTimestampMs = observation.frameTimestampMs!;
      this.data.framesAnalyzed += 1;
      if (observation.referenceSeen) this.data.referenceDetections += 1;
      if (observation.referenceLocked) this.data.stableLocks += 1;
      for (const blocker of new Set(observation.blockers.filter((b) => b !== "accepted"))) {
        this.data.blockerCounts[blocker] = (this.data.blockerCounts[blocker] ?? 0) + 1;
      }
    } else if (observation.frameTimestampMs === null && observation.nowMs - this.lastEventAtMs >= 1000) {
      for (const blocker of new Set(observation.blockers)) {
        this.data.blockerCounts[blocker] = (this.data.blockerCounts[blocker] ?? 0) + 1;
      }
    }
    this.data.samplesSaved = Math.max(this.data.samplesSaved, observation.samples);
    this.data.samplesLeft = Math.max(this.data.samplesLeft, observation.samplesLeft);
    this.data.samplesRight = Math.max(this.data.samplesRight, observation.samplesRight);
    this.lastSamples = observation.samples;
    this.refreshTopBlocker();

    const signature = [
      ...observation.blockers,
      observation.referenceSeen ? "seen" : "missing",
      observation.referenceLocked ? "locked" : "unlocked",
      String(observation.samples),
    ].join("|");
    if (signature !== this.lastEventSignature || observation.nowMs - this.lastEventAtMs >= 1000) {
      this.lastEventSignature = signature;
      this.lastEventAtMs = observation.nowMs;
      this.data.events.push({
        elapsedMs: Math.max(0, Math.round(observation.nowMs - this.startedAtMs)),
        blockers: [...observation.blockers],
        samples: observation.samples,
        samplesLeft: observation.samplesLeft,
        samplesRight: observation.samplesRight,
        referenceSeen: observation.referenceSeen,
        referenceLocked: observation.referenceLocked,
        referenceDiameterPx: roundMaybe(observation.referenceDiameterPx, 2),
        referenceAxisRatio: roundMaybe(observation.referenceAxisRatio, 3),
        eyeRefined: observation.eyeRefined,
        irisLeftPx: roundMaybe(observation.irisLeftPx, 3),
        irisRightPx: roundMaybe(observation.irisRightPx, 3),
        quality: observation.quality ? compactQuality(observation.quality) : undefined,
      });
      if (this.data.events.length > MAX_EVENTS) this.data.events.shift();
    }
    this.persist(false, observation.nowMs);
  }

  finish(outcome: DiagnosticSession["outcome"]): void {
    this.data.outcome = outcome;
    this.data.endedAt = new Date().toISOString();
    this.data.samplesSaved = Math.max(this.data.samplesSaved, this.lastSamples);
    this.persist(true);
  }

  summary(): CalibrationDiagnosticSummary {
    return {
      sessionId: this.data.sessionId,
      framesAnalyzed: this.data.framesAnalyzed,
      referenceDetections: this.data.referenceDetections,
      stableLocks: this.data.stableLocks,
      samplesSaved: this.data.samplesSaved,
      samplesLeft: this.data.samplesLeft,
      samplesRight: this.data.samplesRight,
      topBlocker: this.data.topBlocker,
      blockerCounts: { ...this.data.blockerCounts },
    };
  }

  private refreshTopBlocker(): void {
    const entries = Object.entries(this.data.blockerCounts) as [CalibrationBlocker, number][];
    entries.sort((a, b) => b[1] - a[1]);
    this.data.topBlocker = entries[0]?.[0] ?? null;
  }

  private persist(force: boolean, nowMs = performance.now()): void {
    if (!force && nowMs - this.lastPersistAtMs < 1000) return;
    this.lastPersistAtMs = nowMs;
    const sessions = loadSessions().filter((s) => s.sessionId !== this.data.sessionId);
    sessions.push(this.data);
    saveSessions(sessions);
  }
}

function compactQuality(q: FrameQuality): DiagnosticEvent["quality"] {
  return {
    earLeft: round(q.earLeft, 3),
    earRight: round(q.earRight, 3),
    yawDeg: round(q.yawDeg, 2),
    pitchDeg: round(q.pitchDeg, 2),
    rollDeg: round(q.rollDeg, 2),
    distanceMm: q.distanceMm === null ? null : round(q.distanceMm, 0),
    sharpnessLeft: round(q.sharpnessLeft, 1),
    sharpnessRight: round(q.sharpnessRight, 1),
    lumaLeft: round(q.lumaLeft, 1),
    lumaRight: round(q.lumaRight, 1),
    fitResidualLeft: round(q.fitResidualLeft, 4),
    fitResidualRight: round(q.fitResidualRight, 4),
    failures: [...q.failures],
  };
}

function round(value: number, places: number): number {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function roundMaybe(value: number | undefined, places: number): number | undefined {
  return value === undefined ? undefined : round(value, places);
}

export function exportCalibrationDiagnostics(): string {
  return JSON.stringify(
    {
      notice: "No images or face landmarks are included. This report stays on this device until you copy it.",
      exportedAt: new Date().toISOString(),
      sessions: loadSessions(),
    },
    null,
    2,
  );
}

export function calibrationDiagnosticsCount(): number {
  return loadSessions().length;
}

export async function copyCalibrationDiagnostics(): Promise<boolean> {
  const report = exportCalibrationDiagnostics();
  try {
    await navigator.clipboard.writeText(report);
    return true;
  } catch {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = report;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.append(textarea);
      textarea.select();
      const copied = document.execCommand("copy");
      textarea.remove();
      return copied;
    } catch {
      return false;
    }
  }
}

export function clearCalibrationDiagnostics(): void {
  if (typeof localStorage !== "undefined") localStorage.removeItem(KEY);
}
