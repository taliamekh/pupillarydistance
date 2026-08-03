/**
 * Camera overlay (spec §7.2): face-outline oval + eye-level line + live iris
 * markers, and the detected coin outline during calibration.
 *
 * The <video> preview is CSS-mirrored (selfie convention); the canvas is NOT —
 * we mirror coordinates in code so any text/labels stay readable.
 */
import type { Orchestrator } from "../orchestrator";
import type { Pt } from "../engine/types";
import { CONFIG } from "../config";

const ACCENT = "#33c6b8";
const NEUTRAL = "rgba(233, 240, 242, 0.4)";
const DIM = "rgba(5, 10, 13, 0.55)";

export class CameraOverlay {
  private raf = 0;
  private ro: ResizeObserver;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);
  private readonly onPointerUp = (event: PointerEvent) => {
    if (this.orch.state.calibProgress?.phase !== "assisted") return;
    const view = this.orch.assistedCalibrationView();
    if (!view) return;
    const rect = this.canvas.getBoundingClientRect();
    const vw = view.snapshot.width;
    const vh = view.snapshot.height;
    const scale = Math.max(rect.width / vw, rect.height / vh);
    const dx = (rect.width - vw * scale) / 2;
    const dy = (rect.height - vh * scale) / 2;
    // The preview is mirrored, so undo that mirror before handing coordinates
    // to the calibration image.
    const cssX = event.clientX - rect.left;
    const cssY = event.clientY - rect.top;
    this.orch.calibrationTap({
      x: (rect.width - cssX - dx) / scale,
      y: (cssY - dy) / scale,
    });
  };

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly video: HTMLVideoElement,
    private readonly orch: Orchestrator,
  ) {
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas.parentElement ?? canvas);
    this.canvas.addEventListener("pointerup", this.onPointerUp);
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
    this.canvas.removeEventListener("pointerup", this.onPointerUp);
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
    const assistedView = state.calibProgress?.phase === "assisted"
      ? this.orch.assistedCalibrationView()
      : null;
    this.canvas.classList.toggle("stage-overlay--interactive", !!assistedView);

    if (assistedView) {
      const snapshot = assistedView.snapshot;
      const scale = Math.max(boxW / snapshot.width, boxH / snapshot.height);
      const dx = (boxW - snapshot.width * scale) / 2;
      const dy = (boxH - snapshot.height * scale) / 2;
      ctx.save();
      ctx.translate(boxW, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(snapshot, dx, dy, snapshot.width * scale, snapshot.height * scale);
      ctx.restore();
    }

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
    // Avoid flashing markers off between inference frames on slower phones.
    const fresh = frame && performance.now() - frame.timestampMs < 800;

    // --- Iris markers
    if (map && frame && fresh) {
      ctx.save();
      ctx.lineWidth = 1.5;
      for (const { iris, ear } of [
        { iris: frame.irisLeftPx, ear: frame.quality.earLeft },
        { iris: frame.irisRightPx, ear: frame.quality.earRight },
      ]) {
        // The iris marker communicates "iris detected", independently from
        // pose, lighting, distance, or stillness. Those have their own chips.
        const irisOk =
          ear >= CONFIG.gates.minEar &&
          iris.majorAxisPx > 4 &&
          iris.fitResidual <= CONFIG.gates.maxFitResidual;
        ctx.strokeStyle = irisOk ? ACCENT : NEUTRAL;
        const c = map(iris.centerPx);
        const vw = this.video.videoWidth;
        const scale = Math.max(boxW / vw, boxH / this.video.videoHeight);
        const r = (iris.majorAxisPx / 2) * scale;
        ctx.beginPath();
        ctx.ellipse(c.x, c.y, r, r * (iris.minorAxisPx / iris.majorAxisPx), 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, 1.6, 0, Math.PI * 2);
        ctx.fillStyle = irisOk ? ACCENT : NEUTRAL;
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

    if (isCalib && map && assistedView?.points.length) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
      ctx.fillStyle = ACCENT;
      ctx.lineWidth = 2;
      const points = assistedView.points.map(map);
      if (points.length === 2) {
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].y);
        ctx.lineTo(points[1].x, points[1].y);
        ctx.stroke();
      }
      for (const point of points) {
        ctx.beginPath();
        ctx.arc(point.x, point.y, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}
