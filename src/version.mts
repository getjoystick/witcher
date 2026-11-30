import fs from "node:fs";

// Witcher's version, from package.json (one level above both src/ and dist/).
export const WITCHER_VERSION: string = JSON.parse(
  fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"),
).version;
