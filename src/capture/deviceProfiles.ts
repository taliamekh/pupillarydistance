/**
 * Device-profile registry (spec §3.1, §10).
 *
 * Adding accuracy for a brand/model later = adding a row here (focal length,
 * FOV, distortion, rotation-centre, accuracy class). Unknown devices fall
 * through to the universal default and simply report lower confidence — the
 * non-negotiable universal fallback (spec §3.2.4).
 *
 * Honesty note: no fabricated per-model focal lengths are shipped. Browser UAs
 * don't expose iPhone models anyway (they all say "iPhone"), and a wrong
 * "exact" focal length is worse than the FOV fallback. The seams are here;
 * fill rows in as devices get measured.
 * // TODO(scale): per-model focalLengthPx rows measured via the printed-target
 * // procedure in VALIDATION.md, keyed by heuristics (screen size + DPR) or a
 * // native shell that knows the model.
 */
import type { DeviceProfile } from "../engine/types";

const PROFILES: DeviceProfile[] = [
  {
    id: "iphone-generic",
    label: "iPhone (front camera)",
    formFactor: "phone",
    match: (ua) => /iPhone/i.test(ua),
    // Front TrueDepth-era selfie cams stream a centre crop in video mode;
    // ~60° horizontal (long axis) is representative across recent models.
    horizontalFovDeg: 60,
    eyeRotationCenterMm: 12,
    accuracyClass: "medium",
  },
  {
    id: "ipad-generic",
    label: "iPad (front camera)",
    formFactor: "tablet",
    // Modern iPadOS masquerades as Mac; MacIntel + touch = iPad.
    match: (ua) =>
      /iPad/i.test(ua) ||
      (/Macintosh/i.test(ua) && typeof navigator !== "undefined" && navigator.maxTouchPoints > 1),
    horizontalFovDeg: 58,
    eyeRotationCenterMm: 12,
    accuracyClass: "medium",
  },
  {
    id: "android-generic",
    label: "Android phone (front camera)",
    formFactor: "phone",
    match: (ua) => /Android/i.test(ua) && /Mobile/i.test(ua),
    horizontalFovDeg: 62,
    eyeRotationCenterMm: 12,
    accuracyClass: "medium",
  },
  {
    id: "android-tablet-generic",
    label: "Android tablet (front camera)",
    formFactor: "tablet",
    match: (ua) => /Android/i.test(ua),
    horizontalFovDeg: 60,
    eyeRotationCenterMm: 12,
    accuracyClass: "medium",
  },
  {
    id: "desktop-webcam",
    label: "Desktop / laptop webcam",
    formFactor: "desktop",
    match: (ua) => /Windows|Macintosh|Linux|CrOS/i.test(ua),
    horizontalFovDeg: 65, // typical built-in/USB webcam (spec §5.4)
    eyeRotationCenterMm: 12,
    accuracyClass: "medium",
  },
];

/** Universal fallback — matches anything; FOV defaults come from config. */
const DEFAULT_PROFILE: DeviceProfile = {
  id: "unknown-device",
  label: "Unknown device",
  formFactor: "phone",
  match: () => true,
  eyeRotationCenterMm: 12,
  accuracyClass: "unknown",
};

export function matchProfile(ua: string, model?: string): DeviceProfile {
  return PROFILES.find((p) => p.match(ua, model)) ?? DEFAULT_PROFILE;
}

export function allProfiles(): readonly DeviceProfile[] {
  return [...PROFILES, DEFAULT_PROFILE];
}
