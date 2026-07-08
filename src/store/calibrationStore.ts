/**
 * Calibration persistence (spec §6.7).
 *
 * Privacy: only a handful of numbers are ever stored — the user's iris size in
 * mm and quality metadata. No image data is persisted anywhere, ever.
 */
import { CONFIG } from "../config";
import { FIT_VERSION } from "../vision/irisFit";
import type { CalibrationRecord } from "../engine/types";

const KEY = "pd.calibration.v1";

export function loadCalibration(): CalibrationRecord | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const rec = JSON.parse(raw) as CalibrationRecord;
    if (rec?.version !== 1) return null;
    if (!(rec.irisMmLeft > 0) || !(rec.irisMmRight > 0)) return null;
    // A calibration captured with an older fit algorithm must not silently mix
    // with the current one — the px-ratio trick only cancels bias when both
    // sides use the same fit (see irisFit.ts header).
    if (rec.fitVersion !== FIT_VERSION) return null;
    return rec;
  } catch {
    return null;
  }
}

export function saveCalibration(rec: CalibrationRecord): void {
  localStorage.setItem(KEY, JSON.stringify(rec));
}

export function clearCalibration(): void {
  localStorage.removeItem(KEY);
}

/**
 * Merge a fresh calibration into the stored history and return the record to
 * persist: per-eye running median over recent sessions (spec §6.6) so the
 * stored value improves over time instead of jittering with each redo.
 */
export function mergeCalibration(
  fresh: Omit<CalibrationRecord, "historyLeft" | "historyRight">,
  prior: CalibrationRecord | null,
): CalibrationRecord {
  const max = CONFIG.calibration.historyMax;
  const histL = [...(prior?.historyLeft ?? []), fresh.irisMmLeft].slice(-max);
  const histR = [...(prior?.historyRight ?? []), fresh.irisMmRight].slice(-max);
  const med = (arr: number[]) => {
    const s = [...arr].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  return {
    ...fresh,
    irisMmLeft: med(histL),
    irisMmRight: med(histR),
    historyLeft: histL,
    historyRight: histR,
  };
}
