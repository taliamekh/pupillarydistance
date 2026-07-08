/**
 * Camera overlay (spec §7.2): face-outline oval + eye-level line + live iris
 * markers, and the detected coin/card outline during calibration.
 *
 * The <video> preview is CSS-mirrored (selfie convention); the canvas is NOT —
 * we mirror coordinates in code so any text/labels stay readable.
 */
import type { Orchestrator } from "../orchestrator";
import type { Pt } from "../engine/types";

const ACCENT = "#33c6b8";
const NEUTRAL = "rgba(233, 240, 242, 0.4)";
const DIM = "rgba(5, 10, 13, 0.55)";

export class CameraOverlay {
  private raf = 0;
  private ro: ResizeObserver;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly video: HTMLVideoElement,
    private readonly orch: Orchestrator,
  ) {
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  start(): void {
    const loop = () => {
      this.draw();
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
  }

  private resize(): void {
    const box = this.canvas.parentElement?.getBoundingClientRect();
    if (!box || !box.width) return;
    this.canvas.width = Math.round(box.width * this.dpr);
    this.canvas.height = Math.round(box.height * this.dpr);
    this.canvas.style.width = `${box.width}px`;
    this.canvas.style.height = `${box.height}px`;
  }

  /** Map full-frame video px → mirrored canvas css px (object-fit: cover). */
  private mapper(boxW: number, boxH: number): ((p: Pt) => Pt) | null {
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return null;
    const scale = Math.max(boxW / vw, boxH / vh);
    const dx = (boxW - vw * scale) / 2;
    const dy = (boxH - vh * scale) / 2;
    return (p) => ({ x: boxW - (dx + p.x * scale), y: dy + p.y * scale });
  }

  private draw(): void {
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    const boxW = this.canvas.width / this.dpr;
    const boxH = this.canvas.height / this.dpr;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, boxW, boxH);

    const state = this.orch.state;
    const phase = state.cameraPhase;
    if (phase === "starting") return;

    const locked = state.chips.allOk || phase === "capturing" || phase === "countdown";
    const isCalib = phase === "calibrating";

    // --- Guide oval + eye line (skip during calibration: the coin is the star)
    if (!isCalib) {
      const cx = boxW / 2;
      const cy = boxH * 0.44;
      const rx = Math.min(boxW * 0.27, boxH * 0.21);
      const ry = rx * 1.35;

      // Soft vignette outside the oval while aligning, to focus attention.
      if (phase === "align") {
        ctx.save();
        ctx.fillStyle = DIM;
        ctx.beginPath();
        ctx.rect(0, 0, boxW, boxH);
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill("evenodd");
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = locked ? ACCENT : NEUTRAL;
      ctx.lineWidth = 2;
      if (locked) {
        ctx.shadowColor = "rgba(51, 198, 184, 0.55)";
        ctx.shadowBlur = 14;
      }
      ctx.setLineDash(locked ? [] : [7, 7]);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      // Eye-level line across the oval.
      const eyeY = cy - ry * 0.16;
      const halfChord = rx * Math.sqrt(Math.max(0, 1 - ((eyeY - cy) / ry) ** 2));
      ctx.setLineDash([4, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - halfChord, eyeY);
      ctx.lineTo(cx + halfChord, eyeY);
      ctx.stroke();
      ctx.restore();
    }

    const map = this.mapper(boxW, boxH);
    const frame = this.orch.lastFrame;
    const fresh = frame && performance.now() - frame.timestampMs < 400;

    // --- Iris markers
    if (map && frame && fresh) {
      const ok = frame.quality.passed;
      ctx.save();
      ctx.strokeStyle = ok || locked ? ACCENT : NEUTRAL;
      ctx.lineWidth = 1.5;
      for (const iris of [frame.irisLeftPx, frame.irisRightPx]) {
        const c = map(iris.centerPx);
        const vw = this.video.videoWidth;
        const scale = Math.max(boxW / vw, boxH / this.video.videoHeight);
        const r = (iris.majorAxisPx / 2) * scale;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, r, r * (iris.minorAxisPx / iris.majorAxisPx), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = ok || locked ? ACCENT : NEUTRAL;
        ctx.fill();
      }
      ctx.restore();
    }

    // --- Calibration reference outline
    const det = state.calibProgress?.detection;
    if (isCalib && map && det) {
      ctx.save();
      ctx.strokeStyle = ACCENT;
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(51, 198, 184, 0.5)";
      ctx.shadowBlur = 10;
      if (det.quad) {
        ctx.beginPath();
        det.quad.forEach((p, i) => {
          const m = map(p);
          if (i === 0) ctx.moveTo(m.x, m.y);
          else ctx.lineTo(m.x, m.y);
        });
        ctx.closePath();
        ctx.stroke();
      } else if (det.ellipse) {
        const c = map({ x: det.ellipse.cx, y: det.ellipse.cy });
        const vw = this.video.videoWidth;
        const scale = Math.max(boxW / vw, boxH / this.video.videoHeight);
        ctx.beginPath();
        // Mirrored x flips the ellipse angle sign.
        ctx.ellipse(
          c.x,
          c.y,
          det.ellipse.rx * scale,
          det.ellipse.ry * scale,
          (-det.ellipse.angleDeg * Math.PI) / 180,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
