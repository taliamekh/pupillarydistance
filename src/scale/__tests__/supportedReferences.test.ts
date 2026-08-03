import { describe, expect, it } from "vitest";
import { REFERENCES, referenceById } from "../coinCalibration";

describe("supported calibration coins", () => {
  it("offers only documented Canadian and U.S. coins", () => {
    expect(REFERENCES.map((reference) => reference.id)).toEqual([
      "cad-toonie",
      "cad-loonie",
      "cad-quarter",
      "us-quarter",
      "us-nickel",
    ]);
    expect(REFERENCES.every((reference) => reference.kind === "coin")).toBe(true);
    expect(new Set(REFERENCES.map((reference) => reference.country))).toEqual(
      new Set(["Canada", "United States"]),
    );
  });

  it("falls back safely when an old unsupported saved choice is encountered", () => {
    expect(referenceById("eur-2").id).toBe("cad-toonie");
    expect(referenceById("card").id).toBe("cad-toonie");
  });
});
