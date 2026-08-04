import { mkdir, rm, writeFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import {
  completeAnnotationFixtureSet,
  oracleSessionFixture,
} from "../src/v2/oracle/__tests__/fixtures";

async function main(): Promise<void> {
  const fixtureDirectory = resolve("node_modules/.cache/pd/oracle-fixture-input");
  const expectedSuffix = `${sep}node_modules${sep}.cache${sep}pd${sep}oracle-fixture-input`;
  if (!fixtureDirectory.endsWith(expectedSuffix)) {
    throw new Error("Refusing to replace an unexpected fixture directory.");
  }
  await rm(fixtureDirectory, { recursive: true, force: true });
  await mkdir(fixtureDirectory, { recursive: true });
  const session = oracleSessionFixture();
  const annotations = completeAnnotationFixtureSet();
  await writeFile(
    resolve(fixtureDirectory, `${session.sessionId}-manifest.json`),
    JSON.stringify(session, null, 2) + "\n",
  );
  await Promise.all(
    annotations.map((annotation) =>
      writeFile(
        resolve(fixtureDirectory, `${annotation.annotationId}.json`),
        JSON.stringify(annotation, null, 2) + "\n",
      ),
    ),
  );
  console.log(`Wrote one synthetic manifest and ${annotations.length} annotations.`);
  console.log(fixtureDirectory);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
