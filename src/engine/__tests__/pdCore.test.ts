import { describe, expect, it } from "vitest";
import { fitMidline, monocularSplitPx, pdMm, pdPx } from "../pdCore";
import type { Pt } from "../types";

function rotate(p: Pt, center: Pt, deg: number): Pt {
  const r = (deg * Math.PI) / 180;
  const dx = p.x - center.x;
  const dy = p.y - center.y;
  return {
    x: center.x + dx * Math.cos(r) - dy * Math.sin(r),
    y: center.y + dx * Math.sin(r) + dy * Math.cos(r),
  };
}

describe("pdPx / pdMm (spec §5.3)", () => {
  it("Euclidean distance between iris centres", () => {
    expect(pdPx({ x: 500, y: 500 }, { x: 700, y: 500 })).toBe(200);
    expect(pdPx({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });

  it("is invariant under head roll (in-plane rotation)", () => {
    const c = { x: 600, y: 500 };
    const l = { x: 500, y: 500 };
    const r = { x: 700, y: 500 };
    for (const deg of [3, 5, 12, 45]) {
      expect(pdPx(rotate(l, c, deg), rotate(r, c, deg))).toBeCloseTo(200, 9);
    }
  });

  it("applies the scale factor", () => {
    expect(pdMm({ x: 0, y: 0 }, { x: 180, y: 0 }, 0.345)).toBeCloseTo(62.1, 9);
  });
});

describe("fitMidline", () => {
  it("recovers a vertical line", () => {
    const line = fitMidline([
      { x: 590, y: 300 },
      { x: 590, y: 400 },
      { x: 590, y: 450 },
    ]);
    expect(line).not.toBeNull();
    expect(line!.a).toBeCloseTo(590, 6);
    expect(line!.b).toBeCloseTo(0, 6);
  });

  it("recovers a tilted line x = a + b·y", () => {
    const pts = [300, 350, 400, 470].map((y) => ({ x: 550 + 0.2 * y, y }));
    const line = fitMidline(pts)!;
    expect(line.a).toBeCloseTo(550, 6);
    expect(line.b).toBeCloseTo(0.2, 6);
  });

  it("rejects degenerate input", () => {
    expect(fitMidline([{ x: 1, y: 5 }])).toBeNull();
    expect(
      fitMidline([
        { x: 1, y: 5 },
        { x: 9, y: 5 },
      ]),
    ).toBeNull(); // no vertical spread
  });
});

describe("monocularSplitPx (spec §5.6)", () => {
  // Subject-left iris sits at larger image x in an unmirrored frame.
  const irisLeft = { x: 700, y: 500 };
  const irisRight = { x: 500, y: 500 };

  it("splits an asymmetric face correctly and halves sum to the binocular PD", () => {
    const midline = [
      { x: 590, y: 300 },
      { x: 590, y: 380 },
      { x: 590, y: 460 },
    ];
    const split = monocularSplitPx(irisLeft, irisRight, midline)!;
    expect(split.leftPx).toBeCloseTo(110, 6);
    expect(split.rightPx).toBeCloseTo(90, 6);
    expect(split.leftPx + split.rightPx).toBeCloseTo(pdPx(irisLeft, irisRight), 6);
  });

  it("handles a tilted midline via line intersection", () => {
    // x = 550 + 0.2·y → crosses the eye line (y=500) at x = 650.
    const midline = [300, 360, 420].map((y) => ({ x: 550 + 0.2 * y, y }));
    const split = monocularSplitPx(irisLeft, irisRight, midline)!;
    expect(split.leftPx).toBeCloseTo(50, 6);
    expect(split.rightPx).toBeCloseTo(150, 6);
  });

  it("stays consistent under global roll", () => {
    const c = { x: 600, y: 400 };
    const midline = [
      { x: 590, y: 300 },
      { x: 590, y: 380 },
      { x: 590, y: 460 },
    ];
    const rl = rotate(irisLeft, c, 7);
    const rr = rotate(irisRight, c, 7);
    const rm = midline.map((p) => rotate(p, c, 7));
    const split = monocularSplitPx(rl, rr, rm)!;
    expect(split.leftPx).toBeCloseTo(110, 5);
    expect(split.rightPx).toBeCloseTo(90, 5);
  });

  it("rejects a midline that misses the inter-ocular segment", () => {
    const farMidline = [
      { x: 100, y: 300 },
      { x: 100, y: 460 },
    ];
    expect(monocularSplitPx(irisLeft, irisRight, farMidline)).toBeNull();
  });

  it("rejects a midline parallel to the eye line", () => {
    const vertL = { x: 600, y: 400 };
    const vertR = { x: 600, y: 600 };
    const midline = [
      { x: 590, y: 300 },
      { x: 590, y: 460 },
    ];
    expect(monocularSplitPx(vertL, vertR, midline)).toBeNull();
  });
});
