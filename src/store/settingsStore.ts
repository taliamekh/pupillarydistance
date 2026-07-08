/**
 * App settings + anonymous device id. Plain JSON in localStorage — never any
 * image data (spec §2).
 */
const SETTINGS_KEY = "pd.settings.v1";
const DEVICE_ID_KEY = "pd.deviceId";

export interface AppSettings {
  /** Selected calibration reference (see scale/coinCalibration REFERENCES). */
  referenceId: string;
  readingDistanceMm: number;
  torchEnabled: boolean;
  /** Live metric readout for validation work (VALIDATION.md). */
  debugOverlay: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  referenceId: "cad-toonie",
  readingDistanceMm: 400,
  torchEnabled: false,
  debugOverlay: false,
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: AppSettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

/** Stable random id for tagging calibration records — not a fingerprint. */
export function getDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}
