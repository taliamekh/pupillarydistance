/**
 * Inline stroke icons (currentColor) — no icon font, no external fetches.
 */
const PATHS: Record<string, string> = {
  check: '<path d="M4 10.5l4 4L16 6"/>',
  alert: '<path d="M10 3L2 17h16L10 3z"/><path d="M10 8.5v4"/><circle cx="10" cy="15" r="0.6" fill="currentColor"/>',
  face: '<circle cx="10" cy="10" r="7.5"/><circle cx="7.4" cy="8.6" r="0.8" fill="currentColor"/><circle cx="12.6" cy="8.6" r="0.8" fill="currentColor"/><path d="M7 13c1 .9 2 1.3 3 1.3s2-.4 3-1.3"/>',
  ruler: '<path d="M3 13.5L13.5 3l3.5 3.5L6.5 17 3 13.5z"/><path d="M6.8 10.2l1.4 1.4M9.3 7.7l1.4 1.4M11.8 5.2l1.4 1.4"/>',
  target: '<circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="2.6"/><path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4"/>',
  level: '<path d="M3 10h14"/><path d="M6 6.5L3 10l3 3.5M14 6.5L17 10l-3 3.5"/>',
  hand: '<path d="M6.5 10.5V5a1.4 1.4 0 012.8 0v4M9.3 9V3.8a1.4 1.4 0 012.8 0V9M12.1 9.3V5a1.4 1.4 0 012.8 0v6.4c0 3.2-2 5.4-5 5.4-2.6 0-3.9-1.2-5.3-3.8L3.3 10.5c-.6-1 .5-2.1 1.6-1.5l1.6 1.5"/>',
  sun: '<circle cx="10" cy="10" r="4"/><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6L16 16M16 4l-1.4 1.4M5.4 14.6L4 16"/>',
  eye: '<path d="M2 10s3-5.2 8-5.2S18 10 18 10s-3 5.2-8 5.2S2 10 2 10z"/><circle cx="10" cy="10" r="2.4"/>',
  shield: '<path d="M10 2.2l6.5 2.4v4.9c0 4-2.7 6.7-6.5 8.3-3.8-1.6-6.5-4.3-6.5-8.3V4.6L10 2.2z"/><path d="M7.2 10l2 2 3.6-3.8"/>',
  gear: '<circle cx="10" cy="10" r="2.8"/><path d="M10 2.5l1 2.3 2.5-.6 1.4 2 2.3.9-.3 2.5 1.6 1.9-1.6 1.9.3 2.5-2.3.9-1.4 2-2.5-.6-1 2.3-1-2.3-2.5.6-1.4-2-2.3-.9.3-2.5L1.5 12l1.6-1.9-.3-2.5 2.3-.9 1.4-2 2.5.6 1-2.3z"/>',
  back: '<path d="M12.5 4L6.5 10l6 6"/>',
  copy: '<rect x="7" y="7" width="9.5" height="9.5" rx="1.5"/><path d="M13 4.5V4a1.5 1.5 0 00-1.5-1.5H4A1.5 1.5 0 002.5 4v7.5A1.5 1.5 0 004 13h.5"/>',
  download: '<path d="M10 3v9.5M6 9l4 4 4-4"/><path d="M3.5 16.5h13"/>',
  refresh: '<path d="M16.5 8A6.8 6.8 0 004 6.2L2.8 7.6M3.5 12a6.8 6.8 0 0012.5 1.8l1.2-1.4"/><path d="M2.8 3.6v4h4M17.2 16.4v-4h-4"/>',
  coin: '<circle cx="10" cy="10" r="7.2"/><circle cx="10" cy="10" r="4.6"/>',
  card: '<rect x="2" y="5" width="16" height="10.5" rx="1.6"/><path d="M2 8.4h16"/>',
  zap: '<path d="M11 2L4 11.5h5L9 18l7-9.5h-5L11 2z"/>',
  camera: '<rect x="2" y="5.5" width="16" height="11" rx="2"/><circle cx="10" cy="11" r="3.4"/><path d="M6.5 5.5L8 3h4l1.5 2.5"/>',
  x: '<path d="M5 5l10 10M15 5L5 15"/>',
};

export function icon(name: keyof typeof PATHS | string, sizePx = 18): HTMLElement {
  const span = document.createElement("span");
  span.className = "icon";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = `<svg viewBox="0 0 20 20" width="${sizePx}" height="${sizePx}" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${PATHS[name] ?? ""}</svg>`;
  return span;
}
