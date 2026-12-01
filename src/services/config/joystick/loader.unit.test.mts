import http from "node:http";
import { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import JoystickLoader from "./loader.mjs";
import { clearSecrets } from "../../../redaction.mjs";

// A fake Joystick API: the first request of each run can be dropped, as a flaky connection does.
let dropNext = 0;
let server: http.Server;
let baseUrl: string;
const contents: Record<string, unknown> = {
  "setup-x": { testUnitsConfigs: ["units-a", "units-b"] },
  "units-a": { testUnits: [{ name: "a" }] },
  "units-b": { testUnits: [{ name: "b" }] },
};

beforeAll(async () => {
  server = http.createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      if (dropNext > 0) {
        dropNext--;
        return req.socket.destroy();
      }
      const ids: string[] = JSON.parse(new URL(req.url ?? "", "http://x").searchParams.get("c") ?? "[]");
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(Object.fromEntries(ids.map((id) => [id, { data: contents[id], hash: "h", meta: {} }]))));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  clearSecrets();
  await new Promise((resolve) => server.close(resolve));
});

let lines: string[];
beforeEach(() => {
  dropNext = 0;
  lines = [];
  for (const method of ["log", "error"] as const) {
    jest.spyOn(console, method).mockImplementation((...args: unknown[]) => void lines.push(args.join(" ")));
  }
});
afterEach(() => jest.restoreAllMocks());

const loader = () => new JoystickLoader("key-abcdefgh", "setup-x", { baseUrl, retryDelayMs: 10 });

describe("JoystickLoader", () => {
  it("says what it loads, and returns the test units configs in order", async () => {
    const units = await loader().loadTestUnitsConfigs(["units-b", "units-a"]);
    expect(units).toEqual([{ testUnits: [{ name: "b" }] }, { testUnits: [{ name: "a" }] }]);
    expect(lines).toContain("Loading 2 test units configs from Joystick...");
  });

  it("survives a dropped connection", async () => {
    dropNext = 1;
    const setup = await loader().loadAndValidateRootConfig();
    expect(setup).toEqual({ testUnitsConfigs: ["units-a", "units-b"] });
    expect(lines).toContain('Loading the setup config "setup-x" from Joystick...');
    expect(lines.join("\n")).toMatch(/retrying \(attempt 2 of 3\)/);
  });
});

describe("JoystickLoader per-config requests", () => {
  it("fetches each test units config separately, so a dropped request retries only that config", async () => {
    dropNext = 1;
    const units = await loader().loadTestUnitsConfigs(["units-a", "units-b"]);
    expect(units).toEqual([{ testUnits: [{ name: "a" }] }, { testUnits: [{ name: "b" }] }]);
    const retries = lines.filter((line) => line.includes("retrying"));
    expect(retries).toHaveLength(1);
    expect(retries[0]).toMatch(/Joystick request for units-(a|b) failed/);
  });
});
