// Writes schemas/*.json from the TypeBox config schemas (M3). Run with `npm run schemas`.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import prettier from "prettier";
import { schemaFiles } from "../src/services/config/validators/schemas.mjs";

const outputDirectory = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "schemas");
fs.mkdirSync(outputDirectory, { recursive: true });

for (const [fileName, schema] of Object.entries(schemaFiles())) {
  const filePath = path.join(outputDirectory, fileName);
  // Formatted like the rest of the repository, so `prettier --check` passes.
  const options = (await prettier.resolveConfig(filePath)) ?? {};
  const json = await prettier.format(JSON.stringify(schema, null, 2) + "\n", { ...options, filepath: filePath });
  fs.writeFileSync(filePath, json);
  console.log(`Wrote ${path.relative(process.cwd(), filePath)}`);
}
