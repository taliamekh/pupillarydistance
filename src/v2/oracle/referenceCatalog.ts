export type OracleReferenceId =
  | "cad-toonie"
  | "cad-loonie"
  | "cad-quarter"
  | "us-quarter"
  | "us-nickel";

export interface OracleReferenceDefinition {
  readonly id: OracleReferenceId;
  readonly country: "Canada" | "United States";
  readonly denomination: string;
  readonly commonName: string;
  readonly diameterMm: number;
  readonly sourceUrl: string;
  readonly sourceOrganization: "Royal Canadian Mint" | "United States Mint";
  readonly sourceCheckedAt: "2026-08-03";
}

/**
 * V2's independently sourced physical-reference catalog. Do not import the
 * legacy calibration catalog: these values are tied to official mint evidence.
 */
export const ORACLE_REFERENCES: readonly OracleReferenceDefinition[] = [
  {
    id: "cad-toonie",
    country: "Canada",
    denomination: "$2",
    commonName: "toonie",
    diameterMm: 28,
    sourceUrl: "https://www.mint.ca/en/discover/canadian-circulation/2-dollars",
    sourceOrganization: "Royal Canadian Mint",
    sourceCheckedAt: "2026-08-03",
  },
  {
    id: "cad-loonie",
    country: "Canada",
    denomination: "$1",
    commonName: "loonie",
    diameterMm: 26.5,
    sourceUrl: "https://www.mint.ca/en-us/discover/canadian-circulation/1-dollar",
    sourceOrganization: "Royal Canadian Mint",
    sourceCheckedAt: "2026-08-03",
  },
  {
    id: "cad-quarter",
    country: "Canada",
    denomination: "25 cents",
    commonName: "quarter",
    diameterMm: 23.88,
    sourceUrl: "https://www.mint.ca/en/discover/canadian-circulation/25-cents",
    sourceOrganization: "Royal Canadian Mint",
    sourceCheckedAt: "2026-08-03",
  },
  {
    id: "us-quarter",
    country: "United States",
    denomination: "25 cents",
    commonName: "quarter",
    diameterMm: 24.26,
    sourceUrl: "https://www.usmint.gov/learn/coins-and-medals/circulating-coins/quarter",
    sourceOrganization: "United States Mint",
    sourceCheckedAt: "2026-08-03",
  },
  {
    id: "us-nickel",
    country: "United States",
    denomination: "5 cents",
    commonName: "nickel",
    diameterMm: 21.21,
    sourceUrl: "https://www.usmint.gov/learn/coins-and-medals/circulating-coins/nickel",
    sourceOrganization: "United States Mint",
    sourceCheckedAt: "2026-08-03",
  },
] as const;

export function oracleReferenceById(id: string): OracleReferenceDefinition | null {
  return ORACLE_REFERENCES.find((reference) => reference.id === id) ?? null;
}
