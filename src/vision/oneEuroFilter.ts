/**
 * One Euro low-pass filter for live tracking.
 *
 * Slow movement gets strong smoothing (removes shimmer); fast movement raises
 * the cutoff automatically (keeps the marker responsive instead of laggy).
 * See Casiez et al., CHI 2012: https://gery.casiez.net/publications/hdrcasiez.pdf
 */
export interface OneEuroOptions {
  minCutoff: number;
  beta: number;
  derivativeCutoff: number;
}

function alpha(cutoffHz: number, dtSeconds: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSeconds);
}

function lowPass(previous: number, value: number, a: number): number {
  return a * value + (1 - a) * previous;
}

export class OneEuroFilter {
  private lastTimestampMs: number | null = null;
  private lastRaw = 0;
  private filtered = 0;
  private filteredDerivative = 0;

  constructor(private readonly options: OneEuroOptions) {}

  reset(): void {
    this.lastTimestampMs = null;
    this.lastRaw = 0;
    this.filtered = 0;
    this.filteredDerivative = 0;
  }

  filter(value: number, timestampMs: number): number {
    if (this.lastTimestampMs === null || timestampMs <= this.lastTimestampMs) {
      this.lastTimestampMs = timestampMs;
      this.lastRaw = value;
      this.filtered = value;
      this.filteredDerivative = 0;
      return value;
    }

    const dt = Math.min(0.25, Math.max(1 / 240, (timestampMs - this.lastTimestampMs) / 1000));
    const derivative = (value - this.lastRaw) / dt;
    this.filteredDerivative = lowPass(
      this.filteredDerivative,
      derivative,
      alpha(this.options.derivativeCutoff, dt),
    );
    const cutoff = this.options.minCutoff + this.options.beta * Math.abs(this.filteredDerivative);
    this.filtered = lowPass(this.filtered, value, alpha(cutoff, dt));
    this.lastTimestampMs = timestampMs;
    this.lastRaw = value;
    return this.filtered;
  }
}
