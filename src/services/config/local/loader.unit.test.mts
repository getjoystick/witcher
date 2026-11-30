import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import fs from "fs";
import os from "os";
import path from "path";
import { LocalLoader } from "./loader.mjs";

describe("LocalLoader.loadTestUnitsConfigs", () => {
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "witcher-local-loader-"));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test("reads <name>.json next to the setup config", async () => {
    fs.writeFileSync(path.join(dir, "tests.json"), JSON.stringify({ name: "plain" }));
    const loader = new LocalLoader(path.join(dir, "setup.json"));

    await expect(loader.loadTestUnitsConfigs(["tests"])).resolves.toEqual([{ name: "plain" }]);
  });

  // The flow controller strips a trailing ".json" before calling the loader; the loader must not strip
  // ".json" again from the middle of a name.
  test("keeps '.json' inside a name", async () => {
    fs.writeFileSync(path.join(dir, "my.jsonfile.json"), JSON.stringify({ name: "inner" }));
    const loader = new LocalLoader(path.join(dir, "setup.json"));

    await expect(loader.loadTestUnitsConfigs(["my.jsonfile"])).resolves.toEqual([{ name: "inner" }]);
  });
});
