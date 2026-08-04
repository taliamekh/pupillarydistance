import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { annotationsToCsv, annotationsToDatumaro } from "../src/v2/oracle/conversion";
import type { OracleFrameAnnotation, OracleSessionManifest } from "../src/v2/oracle/contracts";
import { evaluateOracleSession } from "../src/v2/oracle/evaluator";
import { oracleReportMarkdown } from "../src/v2/oracle/report";
import { validateOracleAnnotation, validateOracleSession } from "../src/v2/oracle/validation";

interface Arguments {
  readonly input: string | null;
  readonly output: string | null;
  readonly help: boolean;
}

function parseArguments(values: readonly string[]): Arguments {
  let input: string | null = null;
  let output: string | null = null;
  let help = false;
  for (let index = 0; index < values.length; index++) {
    const value = values[index];
    if (value === "--help" || value === "-h") help = true;
    else if (value === "--input") input = values[++index] ?? null;
    else if (value === "--output") output = values[++index] ?? null;
    else throw new Error(`Unknown argument: ${value}`);
  }
  return { input, output, help };
}

function instructions(): string {
  return `PD Measure v2 oracle evaluator

Usage:
  npm run v2:oracle -- --input <local-folder> [--output <report-folder>]

The input folder must contain:
  - one *-manifest.json file downloaded by the private capture tool;
  - the downloaded frame annotation JSON files for that session.

Video and PNG files are ignored by the evaluator and are never uploaded.
The default report folder is ml/runs/oracle/<anonymous-session-id>/.
`;
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, "utf8")) as unknown;
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  if (args.help || !args.input) {
    console.log(instructions());
    if (!args.help) process.exitCode = 1;
    return;
  }

  const inputDirectory = resolve(args.input);
  const files = (await readdir(inputDirectory)).filter((file) => file.toLowerCase().endsWith(".json"));
  if (!files.length) throw new Error("The input folder contains no JSON files.");

  let session: OracleSessionManifest | null = null;
  const annotations: OracleFrameAnnotation[] = [];
  for (const file of files) {
    const value = await readJson(resolve(inputDirectory, file));
    if (typeof value !== "object" || value === null) continue;
    const kind = (value as { kind?: unknown }).kind;
    if (kind === "pd-oracle-session") {
      if (session) throw new Error("The input folder contains more than one session manifest.");
      const validation = validateOracleSession(value);
      if (!validation.ok) throw new Error(`Invalid session manifest ${file}: ${validation.errors.join(" ")}`);
      session = value as OracleSessionManifest;
    } else if (kind === "pd-oracle-frame-annotation") {
      const validation = validateOracleAnnotation(value);
      if (!validation.ok) throw new Error(`Invalid annotation ${file}: ${validation.errors.join(" ")}`);
      annotations.push(value as OracleFrameAnnotation);
    }
  }
  if (!session) throw new Error("No pd-oracle-session manifest was found.");
  if (!annotations.length) throw new Error("No pd-oracle-frame-annotation files were found.");
  const annotationIds = new Set<string>();
  for (const annotation of annotations) {
    if (annotationIds.has(annotation.annotationId)) {
      throw new Error(`Duplicate annotation ID: ${annotation.annotationId}`);
    }
    annotationIds.add(annotation.annotationId);
  }

  const outputDirectory = resolve(args.output ?? `ml/runs/oracle/${session.sessionId}`);
  const report = evaluateOracleSession(session, annotations);
  await mkdir(outputDirectory, { recursive: true });
  await Promise.all([
    writeFile(resolve(outputDirectory, "oracle-report.json"), JSON.stringify(report, null, 2) + "\n"),
    writeFile(resolve(outputDirectory, "oracle-report.md"), oracleReportMarkdown(report)),
    writeFile(resolve(outputDirectory, "oracle-annotations.csv"), annotationsToCsv(annotations)),
    writeFile(
      resolve(outputDirectory, "oracle-datumaro.json"),
      JSON.stringify(annotationsToDatumaro(session, annotations), null, 2) + "\n",
    ),
  ]);

  console.log(`Oracle evaluation complete for ${session.sessionId}.`);
  console.log(`Decision: ${report.decision}`);
  console.log(`Frames evaluated: ${report.metrics.framesEvaluated}`);
  console.log(`Report folder: ${outputDirectory}`);
  console.log(`Readable report: ${basename(outputDirectory)}/oracle-report.md`);
  if (report.decision === "no-go") process.exitCode = 2;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
