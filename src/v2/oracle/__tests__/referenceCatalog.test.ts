import { describe, expect, it } from "vitest";
import { ORACLE_REFERENCES, oracleReferenceById } from "../referenceCatalog";

describe("official v2 oracle reference catalog", () => {
  it("contains only the five approved Canadian and U.S. coins", () => {
    expect(ORACLE_REFERENCES.map((reference) => reference.id)).toEqual([
      "cad-toonie",
      "cad-loonie",
      "cad-quarter",
      "us-quarter",
      "us-nickel",
    ]);
    expect(ORACLE_REFERENCES.map((reference) => reference.diameterMm)).toEqual([
      28,
      26.5,
      23.88,
      24.26,
      21.21,
    ]);
  });

  it("records official mint provenance beside every physical dimension", () => {
    expect(ORACLE_REFERENCES.every((reference) => reference.sourceUrl.startsWith("https://"))).toBe(true);
    expect(new Set(ORACLE_REFERENCES.map((reference) => reference.sourceOrganization))).toEqual(
      new Set(["Royal Canadian Mint", "United States Mint"]),
    );
    expect(oracleReferenceById("unsupported-coin")).toBeNull();
  });
});
