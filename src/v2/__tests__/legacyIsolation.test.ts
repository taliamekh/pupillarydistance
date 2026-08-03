import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const testDirectory = dirname(fileURLToPath(import.meta.url));
const v2Root = resolve(testDirectory, "..");
const sourceRoot = resolve(v2Root, "..");
const projectRoot = resolve(sourceRoot, "..");

function filesUnder(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const path = resolve(directory, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

function importedSpecifiers(source: string): string[] {
  const imports: string[] = [];
  const pattern = /(?:from\s+|import\s*\()\s*["']([^"']+)["']/g;
  for (const match of source.matchAll(pattern)) imports.push(match[1]);
  return imports;
}

describe("v2 dependency containment", () => {
  it("keeps every relative v2 import inside src/v2", () => {
    const violations: string[] = [];
    for (const file of filesUnder(v2Root).filter((path) => path.endsWith(".ts"))) {
      const source = readFileSync(file, "utf8");
      for (const specifier of importedSpecifiers(source)) {
        if (!specifier.startsWith(".")) continue;
        const target = resolve(dirname(file), specifier);
        if (target !== v2Root && !target.startsWith(`${v2Root}${sep}`)) {
          violations.push(`${file} -> ${specifier}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it("uses only the v2 shell from the production entry point", () => {
    const mainSource = readFileSync(resolve(sourceRoot, "main.ts"), "utf8");
    expect(importedSpecifiers(mainSource)).toEqual(["./v2/ui/mountV2Shell"]);
    expect(mainSource).not.toMatch(/orchestrator|coinCalibration|irisFit/);
  });

  it("removes legacy model origins and accuracy claims from the production page", () => {
    const indexSource = readFileSync(resolve(projectRoot, "index.html"), "utf8");
    expect(indexSource).not.toMatch(/cdn\.jsdelivr|storage\.googleapis|docs\.opencv/);
    expect(indexSource).not.toMatch(/sub-millimetre|coin-calibrated/i);
    expect(indexSource).toContain("physically validated before it displays");
  });

  it("does not select behavior from user-agent or device-name strings", () => {
    const productionFiles = filesUnder(v2Root).filter(
      (path) => path.endsWith(".ts") && !path.includes(`${sep}__tests__${sep}`),
    );
    const violations = productionFiles.filter((file) => {
      const source = readFileSync(file, "utf8");
      return /userAgent|deviceName|navigator\.userAgent/.test(source);
    });

    expect(violations).toEqual([]);
  });
});
