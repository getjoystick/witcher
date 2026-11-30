import http from "node:http";
import { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import { TestFlowControllerService } from "./testFlowControllerService.mjs";
import { ConfigLoader } from "./config/loaderInterface.mjs";
import { SetupConfigRaw, TestConfig, TestUnitsConfigRaw } from "../models/models.mjs";
import { Option } from "../cli-interfaces/interactive/chooseConfig.mjs";

// A local API for the test units: /json answers, /hang never answers.
let server: http.Server;
let root: string;
const openRequests = new Set<http.ServerResponse>();

beforeAll(async () => {
  server = http.createServer((req, res) => {
    if (req.url?.startsWith("/hang")) {
      openRequests.add(res);
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Custom", "v");
    res.end(JSON.stringify({ name: "n", nested: { a: null } }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  openRequests.forEach((res) => res.destroy());
  await new Promise((resolve) => server.close(resolve));
});

class FakeLoader implements ConfigLoader {
  constructor(
    private setup: SetupConfigRaw,
    private units: TestUnitsConfigRaw,
  ) {}
  async loadAndValidateRootConfig() {
    return this.setup;
  }
  async loadTestUnitsConfigs() {
    return [this.units];
  }
}

const unit = (name: string, extra: Partial<TestConfig> = {}, path = "/json"): TestConfig => ({
  name,
  endpointDetails: { method: "GET", url: `\${ root }${path}`, headers: {} },
  ...extra,
});

let output: string[];
beforeEach(() => {
  output = [];
  for (const method of ["log", "info", "error"] as const) {
    jest.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      output.push(args.map(String).join(" "));
    });
  }
});
afterEach(() => jest.restoreAllMocks());

const run = async (
  testUnits: TestConfig[],
  { stopOnFailure = false, setup = {} }: { stopOnFailure?: boolean; setup?: Partial<SetupConfigRaw> } = {},
) => {
  const loader = new FakeLoader({ testUnitsConfigs: ["units"], initialTestRunVariables: { root }, ...setup }, {
    testUnits,
  } as TestUnitsConfigRaw);
  const service = new TestFlowControllerService(
    loader,
    undefined,
    { [Option.Interactive]: false, [Option.StopOnFailure]: stopOnFailure },
    async () => true,
  );
  const result = await service.runTests();
  return { success: result.success, text: output.join("\n") };
};

// B3: one failing lookup or one exception in a test unit aborted the whole run, without a report.
describe("a failure stays inside its test unit (B3)", () => {
  it("fails an `exists` assertion on a missing header, and still prints the report", async () => {
    const { success, text } = await run([
      unit("missing header", {
        validation: { assertions: [{ path: "responseHeader.x-missing", assertion: "exists" }] },
      }),
    ]);
    expect(success).toBe(false);
    expect(text).toContain('Assertion Failed for "responseHeader.x-missing"');
    expect(text).toContain("Test Report");
  });

  it("evaluates the remaining assertions of a test unit after one fails", async () => {
    const { text } = await run([
      unit("two assertions", {
        validation: {
          assertions: [
            { path: "responseHeader.x-missing", assertion: "exists" },
            { path: "responseBody.name", assertion: "value = 'n'" },
          ],
        },
      }),
    ]);
    expect(text).toContain("Assertion Success! value = 'n' for responseBody.name.");
  });

  it("reads response headers regardless of case", async () => {
    const { success } = await run([
      unit("header case", {
        validation: { assertions: [{ path: "responseHeader.X-Custom", assertion: "value = 'v'" }] },
      }),
    ]);
    expect(success).toBe(true);
  });

  it("fails a test unit that throws, and runs the next ones", async () => {
    const { success, text } = await run([
      unit("capture a missing value", { variablesToSet: [{ variableName: "captured", path: "responseBody.nope" }] }),
      unit("use it", {}, "/json?x=${ captured }"),
      unit("still runs"),
    ]);
    expect(success).toBe(false);
    expect(text).toContain('Variable "captured" not found.');
    expect(text).toMatch(/Successful\.+1/);
    expect(text).toMatch(/Failed\.+2/);
  });
});

// B4: requests had no timeout, so an endpoint that never answered hung the run (and CI) indefinitely.
describe("request timeout (B4)", () => {
  it("fails a request that never answers after testRunnerOptions.requestTimeoutMs", async () => {
    const started = Date.now();
    const { success, text } = await run([unit("hangs", {}, "/hang"), unit("still runs")], {
      setup: { testRunnerOptions: { requestTimeoutMs: 200 } },
    });
    expect(success).toBe(false);
    expect(text).toContain("Request timed out after 200 ms.");
    expect(text).toMatch(/Successful\.+1/);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it("uses endpointDetails.timeoutMs for that test unit", async () => {
    const hangs = unit("hangs", {}, "/hang");
    hangs.endpointDetails.timeoutMs = 200;
    const { text } = await run([hangs], { setup: { testRunnerOptions: { requestTimeoutMs: 60000 } } });
    expect(text).toContain("Request timed out after 200 ms.");
  });
});

// B5: stopping on the first failure returned before the report, so CI showed no summary.
describe("stop on failure (B5)", () => {
  const failing = unit("fails", {
    validation: { assertions: [{ path: "responseBody.name", assertion: "value = 'x'" }] },
  });
  const suite = [unit("passes first"), failing, unit("never runs 1"), unit("never runs 2")];

  it("prints the report and lists the tests that did not run", async () => {
    const { success, text } = await run(suite, { stopOnFailure: true });
    expect(success).toBe(false);
    expect(text).toContain('Ending Test Run: Test "fails" failed.');
    expect(text).toContain("Test Report");
    expect(text).toMatch(/Successful\.+1/);
    expect(text).toMatch(/Failed\.+1/);
    expect(text).toMatch(/Skipped\.+2/);
    expect(text).toContain("- never runs 1");
    expect(text).toContain("- never runs 2");
    expect(text).toContain("- fails");
  });

  it("without stop on failure, runs every test (existing behaviour)", async () => {
    const { success, text } = await run(suite, { stopOnFailure: false });
    expect(success).toBe(false);
    expect(text).toMatch(/Successful\.+3/);
    expect(text).toMatch(/Failed\.+1/);
    expect(text).not.toMatch(/Skipped/);
  });
});
