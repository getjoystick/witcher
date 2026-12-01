import http from "node:http";
import util from "node:util";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadAndValidateSecret } from "./config/secrets/loader.mjs";
import { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import { TestFlowControllerService } from "./testFlowControllerService.mjs";
import { ConfigLoader } from "./config/loaderInterface.mjs";
import { SecretsConfigRaw, SetupConfigRaw, TestConfig, TestUnitsConfigRaw } from "../models/models.mjs";
import { FailureChoice, FailurePolicy, Option } from "../models/options.mjs";
import { clearSecrets, installConsoleRedaction } from "../redaction.mjs";

// A local API for the test units: /json answers, /hang never answers.
let server: http.Server;
let root: string;
const openRequests = new Set<http.ServerResponse>();
let requestCount = 0;
const requestedUrls: string[] = [];

beforeAll(async () => {
  server = http.createServer((req, res) => {
    requestCount++;
    requestedUrls.push(req.url ?? "");
    if (req.url?.startsWith("/hang")) {
      openRequests.add(res);
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Custom", "v");
    res.setHeader("X-Echo-Key", String(req.headers["x-api-key"] ?? ""));
    res.setHeader("Set-Cookie", "session=cookie-secret-1");
    res.end(
      JSON.stringify({
        name: "n",
        nested: { a: null },
        apiKey: req.headers["x-api-key"] ?? null,
        token: "tok-abcdef-123456789012345",
        creds: { token: "creds-token-9876543210" },
      }),
    );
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
      // Format as console does (objects via util.inspect), so the test sees what a user would see.
      output.push(util.format(...args));
    });
  }
});
afterEach(() => jest.restoreAllMocks());

const run = async (
  testUnits: TestConfig[],
  {
    onFailure = "continue",
    promptOnFailure,
    setup = {},
    secrets,
  }: {
    onFailure?: FailurePolicy;
    promptOnFailure?: (testName: string) => Promise<FailureChoice>;
    setup?: Partial<SetupConfigRaw>;
    secrets?: SecretsConfigRaw;
  } = {},
) => {
  const loader = new FakeLoader({ testUnitsConfigs: ["units"], initialTestRunVariables: { root }, ...setup }, {
    testUnits,
  } as TestUnitsConfigRaw);
  const service = new TestFlowControllerService(
    loader,
    secrets ? async () => secrets : undefined,
    { [Option.Interactive]: false, [Option.OnFailure]: onFailure },
    async () => true,
    promptOnFailure,
  );
  const result = await service.runTests();
  return {
    success: result.outcome === "passed",
    outcome: result.outcome,
    report: result.report,
    text: output.join("\n"),
  };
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
    const { success, text } = await run(suite, { onFailure: "stop" });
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

  it("shows why each test unit failed in the summary, under its name", async () => {
    const wrongStatus = unit("wrong status", { validation: { statusCode: 201 } });
    const { text } = await run([failing, unit("passes"), wrongStatus]);
    const summary = text.slice(text.indexOf("Failed Tests:"));
    expect(summary).toContain(
      [
        "   - fails",
        '       Assertion Failed for "responseBody.name": Responded with n. Expecting response to equal x.',
        "   - wrong status",
        "       Error: wrong status - Status Code Check Failed! (Expected: 201 | Got: 200)",
      ].join("\n"),
    );
  });

  it("indents every line of a failure that spans several lines", async () => {
    const { text } = await run([unit("uses unset", {}, "/json?x=${ captured }")], {
      setup: { initialTestRunVariables: { root, captured: undefined as unknown as string } },
    });
    const details = text.slice(text.indexOf("   - uses unset\n") + "   - uses unset\n".length).split("\n");
    const detailLines = details.slice(
      0,
      details.findIndex((line) => line.startsWith("   ---")),
    );
    expect(detailLines.length).toBeGreaterThan(0);
    expect(detailLines.every((line) => line.startsWith("       "))).toBe(true);
    expect(detailLines.join("\n")).toContain('Variable "captured" not found.');
  });

  it("without stop on failure, runs every test (existing behaviour)", async () => {
    const { success, text } = await run(suite, { onFailure: "continue" });
    expect(success).toBe(false);
    expect(text).toMatch(/Successful\.+3/);
    expect(text).toMatch(/Failed\.+1/);
    expect(text).not.toMatch(/Skipped/);
  });
});

// S4: API keys for the services under test can come from the environment or the secrets file instead of the config.
describe("secrets for the APIs under test (S4)", () => {
  beforeEach(() => {
    process.env.WITCHER_VAR_TEST_KEY = "s3cret";
  });
  afterEach(() => {
    delete process.env.WITCHER_VAR_TEST_KEY;
  });

  const sendsKey = unit("sends the key", {
    validation: { assertions: [{ path: "responseBody.apiKey", assertion: "value = 's3cret'" }] },
  });
  sendsKey.endpointDetails.headers = { "x-api-key": "${ apiKey }" };

  it("resolves ${ env.WITCHER_VAR_* } in initialTestRunVariables", async () => {
    const { success } = await run([sendsKey], {
      setup: { initialTestRunVariables: { root, apiKey: "${ env.WITCHER_VAR_TEST_KEY }" } },
    });
    expect(success).toBe(true);
  });

  it("merges initialTestRunVariables from the secrets file into the setup config's, key by key", async () => {
    const { success } = await run([sendsKey], {
      setup: { initialTestRunVariables: { root, apiKey: "overridden" } },
      secrets: { initialTestRunVariables: { apiKey: "s3cret" } },
    });
    expect(success).toBe(true);
  });

  it("fails before sending any request when a test unit uses an unset environment variable", async () => {
    const before = requestCount;
    const usesUnset = unit("uses unset", {}, "/json?k=${ env.WITCHER_VAR_NOT_SET }");
    const { outcome, report } = await run([unit("would run first"), usesUnset]);
    expect(outcome).toBe("error");
    expect(report.error).toBe('Environment variable "WITCHER_VAR_NOT_SET" is not set.');
    expect(requestCount).toBe(before);
  });

  it("fails before sending any request when a test unit reads a variable without the WITCHER_VAR_ prefix", async () => {
    const before = requestCount;
    const { outcome, report } = await run([unit("reads PATH", {}, "/json?p=${ env.PATH }")]);
    expect(outcome).toBe("error");
    expect(report.error).toMatch(/WITCHER_VAR_/);
    expect(requestCount).toBe(before);
  });
});

// S3: debug output must not print secrets: values from WITCHER_VAR_* variables, the secrets file and sensitive
// captured variables are redacted everywhere, and sensitive headers are redacted by name.
describe("debug output does not leak secrets (S3)", () => {
  const debugAll = {
    testRunnerOptions: {
      debugResponseOptions: { showBody: true, showHeaders: true, showStatusCode: true, showRequestErrors: true },
    },
  };
  let uninstall: () => void;
  beforeEach(() => {
    process.env.WITCHER_VAR_TEST_KEY = "s3cret-value-123";
    // Installed over the test's console spies, as the CLI installs it over the real console.
    uninstall = installConsoleRedaction();
  });
  afterEach(() => {
    uninstall();
    clearSecrets();
    delete process.env.WITCHER_VAR_TEST_KEY;
  });

  it("redacts an environment variable value in headers, bodies, URLs and request errors", async () => {
    const echoes = unit("server echoes the key", {}, "/json?k=${ env.WITCHER_VAR_TEST_KEY }");
    echoes.endpointDetails.headers = { "x-api-key": "${ apiKey }" };
    const fails = unit("request fails", {}, "/json?k=${ apiKey }");
    fails.endpointDetails.url = "http://127.0.0.1:1/json?k=${ apiKey }";
    const { text } = await run([echoes, fails], {
      setup: { ...debugAll, initialTestRunVariables: { root, apiKey: "${ env.WITCHER_VAR_TEST_KEY }" } },
    });
    expect(text).toContain("[redacted]");
    expect(text).toContain("ECONNREFUSED");
    expect(text).not.toContain("s3cret-value-123");
  });

  it("redacts sensitive response headers by name", async () => {
    const { text } = await run([unit("cookies")], { setup: debugAll });
    expect(text).toMatch(/set-cookie: \[redacted\]/);
    expect(text).not.toContain("cookie-secret-1");
  });

  it("prints only the code, message, method and URL of a failed request, not its headers", async () => {
    const fails = unit("request fails");
    fails.endpointDetails.url = "http://127.0.0.1:1/json";
    fails.endpointDetails.headers = { "x-api-key": "literal-key-999" };
    const { text } = await run([fails], { setup: debugAll });
    expect(text).toContain("ECONNREFUSED");
    expect(text).toContain("GET http://127.0.0.1:1/json");
    expect(text).not.toContain("literal-key-999");
  });

  it("redacts initialTestRunVariables from the secrets file", async () => {
    const sends = unit("sends secret from file", {}, "/json?k=${ fileKey }");
    const { text } = await run([sends], {
      setup: debugAll,
      secrets: { initialTestRunVariables: { fileKey: "file-secret-42" } },
    });
    expect(text).not.toContain("file-secret-42");
  });

  it("redacts the values inside a captured object marked sensitive (Copilot review)", async () => {
    const { text } = await run(
      [
        unit("captures creds", {
          variablesToSet: [{ variableName: "creds", path: "responseBody.creds", sensitive: true }],
        }),
      ],
      { setup: debugAll },
    );
    expect(text).toContain("'creds' SET AS: [redacted]");
    expect(text).not.toContain("creds-token-9876543210");
  });

  it("does not print a captured variable marked sensitive, and redacts it later", async () => {
    const { text } = await run(
      [
        unit("captures a token", {
          variablesToSet: [{ variableName: "token", path: "responseBody.token", sensitive: true }],
        }),
        unit("uses the token", {}, "/json?t=${ token }"),
      ],
      { setup: debugAll },
    );
    expect(text).toContain("'token' SET AS: [redacted]");
    expect(text).not.toContain("tok-abcdef");
  });
});

// B10: only validation errors were printed; a missing file, bad JSON, a bad API key or a network error printed just
// "There was an error loading the test setup config".
describe("root config load errors (B10)", () => {
  it("prints the reason the setup config could not be loaded", async () => {
    const loader: ConfigLoader = {
      loadAndValidateRootConfig: async () => {
        throw new Error("ENOENT: no such file or directory, open 'missing.json'");
      },
      loadTestUnitsConfigs: async () => [],
    };
    const service = new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: false, [Option.OnFailure]: "stop" },
      async () => true,
    );
    const result = await service.runTests();
    expect(result.outcome).toBe("error");
    expect(result.report.error).toBe("ENOENT: no such file or directory, open 'missing.json'");
    expect(output.join("\n")).toContain("ENOENT: no such file or directory, open 'missing.json'");
  });
});

// Exit codes: 1 means tests failed, 2 means Witcher could not run them. The flow controller reports which.
describe("run outcome (exit code 2)", () => {
  const failing = unit("fails", {
    validation: { assertions: [{ path: "responseBody.name", assertion: "value = 'x'" }] },
  });

  it("is passed when every test unit passes, with timing in the report", async () => {
    const { outcome, report } = await run([unit("passes")]);
    expect(outcome).toBe("passed");
    expect(report.success).toBe(true);
    expect(report.error).toBeNull();
    expect(report.startedAt).toBeInstanceOf(Date);
    expect(report.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("is failed when a test unit fails", async () => {
    const { outcome, report } = await run([failing]);
    expect(outcome).toBe("failed");
    expect(report.success).toBe(false);
    expect(report.error).toBeNull();
  });

  it("is error for an invalid test units config", async () => {
    const { outcome, report } = await run([
      { ...unit("typo"), validation: { statuscode: 201 } } as unknown as TestConfig,
    ]);
    expect(outcome).toBe("error");
    expect(report.success).toBe(false);
    expect(report.error).toBe(
      'Test config validation failed: /testUnits/0/validation must NOT have additional properties: "statuscode"',
    );
  });

  it("is error for an unsupported DBMS", async () => {
    const { outcome, report } = await run([unit("passes")], {
      setup: {
        databaseConnectionOptions: {
          dbms: "oracle",
          host: "h",
          user: "u",
          password: "p",
          database: "d",
        } as unknown as SetupConfigRaw["databaseConnectionOptions"],
      },
    });
    expect(outcome).toBe("error");
    expect(report.error).toBe('Database "oracle" is not supported.');
  });

  it("is error when the database cannot be reached", async () => {
    const { outcome, report } = await run([unit("passes")], {
      setup: {
        databaseConnectionOptions: {
          dbms: "postgresql",
          host: "127.0.0.1",
          port: 1,
          user: "u",
          password: "p",
          database: "d",
        } as unknown as SetupConfigRaw["databaseConnectionOptions"],
      },
    });
    expect(outcome).toBe("error");
    expect(report.error).toMatch(/ECONNREFUSED|connect/);
  });

  it("still rethrows Ctrl+C at a prompt", async () => {
    const loader: ConfigLoader = {
      loadAndValidateRootConfig: async () => ({ testUnitsConfigs: ["units"], initialTestRunVariables: { root } }),
      loadTestUnitsConfigs: async () => [{ testUnits: [unit("a"), unit("b")] } as TestUnitsConfigRaw],
    };
    const exit = Object.assign(new Error("User force closed the prompt"), { name: "ExitPromptError" });
    const service = new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: true, [Option.OnFailure]: "continue" },
      async () => {
        throw exit;
      },
    );
    await expect(service.runTests()).rejects.toBe(exit);
  });
});

// Reports: each test unit's suite, status, duration and failure lines.
describe("per test unit outcomes in the report", () => {
  const failing = unit("fails", {
    validation: { assertions: [{ path: "responseBody.name", assertion: "value = 'x'" }] },
  });

  it("records the failure lines of a failed assertion, without emoji prefixes", async () => {
    const { report } = await run([unit("passes"), failing]);
    expect(report.tests.map((t) => [t.name, t.suite, t.status])).toEqual([
      ["passes", "units", "passed"],
      ["fails", "units", "failed"],
    ]);
    expect(report.tests[0].failures).toEqual([]);
    expect(report.tests[1].failures).toEqual([
      'Assertion Failed for "responseBody.name": Responded with n. Expecting response to equal x.',
    ]);
    expect(report.tests.every((t) => t.durationMs > 0)).toBe(true);
  });

  it("records status code failures and request errors", async () => {
    const wrongStatus = unit("wrong status", { validation: { statusCode: 201 } });
    const refused = unit("refused");
    refused.endpointDetails.url = "http://127.0.0.1:1/json";
    const { report } = await run([wrongStatus, refused]);
    expect(report.tests[0].failures).toEqual([
      "Error: wrong status - Status Code Check Failed! (Expected: 201 | Got: 200)",
    ]);
    expect(report.tests[1].failures.join("\n")).toContain("ECONNREFUSED");
  });

  it("records an error thrown inside a test unit", async () => {
    const { report } = await run([unit("uses unset", {}, "/json?x=${ captured }")], {
      setup: { initialTestRunVariables: { root, captured: undefined as unknown as string } },
    });
    expect(report.tests[0].status).toBe("failed");
    expect(report.tests[0].failures.join("\n")).toContain('Variable "captured" not found.');
  });

  it("lists tests not run after a stop on failure as skipped, with their suite", async () => {
    const { report } = await run([failing, unit("never runs")], { onFailure: "stop" });
    expect(report.tests[1]).toEqual({
      name: "never runs",
      suite: "units",
      status: "skipped",
      durationMs: 0,
      failures: [],
    });
  });

  it("keeps same-named test units from different configs apart, by suite", async () => {
    const loader: ConfigLoader = {
      loadAndValidateRootConfig: async () => ({
        testUnitsConfigs: ["first.json", "second"],
        initialTestRunVariables: { root },
      }),
      loadTestUnitsConfigs: async () =>
        [{ testUnits: [unit("same")] }, { testUnits: [unit("same")] }] as TestUnitsConfigRaw[],
    };
    const service = new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: false, [Option.OnFailure]: "stop" },
      async () => true,
    );
    const { report } = await service.runTests();
    expect(report.tests.map((t) => `${t.suite}/${t.name}`)).toEqual(["first/same", "second/same"]);
  });
});

// The hang guard writes getPartialReport() from the exit handler: it must include the test unit in flight and
// the ones that never started.
describe("getPartialReport", () => {
  it("lists finished, in-flight and not-started test units", async () => {
    const loader = new FakeLoader(
      { testUnitsConfigs: ["units"], initialTestRunVariables: { root }, testRunnerOptions: { requestTimeoutMs: 1000 } },
      { testUnits: [unit("done"), unit("hangs", {}, "/hang"), unit("later")] } as TestUnitsConfigRaw,
    );
    const service = new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: false, [Option.OnFailure]: "stop" },
      async () => true,
    );
    const hangingBefore = openRequests.size;
    const running = service.runTests();
    // Wait until the server holds the /hang request (not a fixed delay, which is flaky on a busy machine).
    for (let waited = 0; openRequests.size === hangingBefore && waited < 5000; waited += 10) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const partial = service.getPartialReport("exited early");
    await running;

    expect(partial.error).toBe("exited early");
    expect(partial.success).toBe(false);
    expect(partial.tests.map((t) => [t.name, t.status])).toEqual([
      ["done", "passed"],
      ["hangs", "failed"],
      ["later", "skipped"],
    ]);
    expect(partial.tests[1].failures).toEqual(["Did not finish: exited early"]);
    expect(partial.tests[1].durationMs).toBeGreaterThan(0);
  });
});

describe("invalid secrets file", () => {
  it("prints and reports which key is wrong", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "witcher-secrets-"));
    const file = path.join(dir, "s.json");
    fs.writeFileSync(file, JSON.stringify({ databaseConnectionOption: {} }));
    try {
      const loader = new FakeLoader({ testUnitsConfigs: ["units"], initialTestRunVariables: { root } }, {
        testUnits: [unit("a")],
      } as TestUnitsConfigRaw);
      const service = new TestFlowControllerService(
        loader,
        () => loadAndValidateSecret(file),
        { [Option.Interactive]: false, [Option.OnFailure]: "stop" },
        async () => true,
      );
      const { outcome, report } = await service.runTests();
      expect(outcome).toBe("error");
      expect(report.error).toBe(
        'Secrets config validation failed: must NOT have additional properties: "databaseConnectionOption"',
      );
      expect(output.join("\n")).toContain('must NOT have additional properties: "databaseConnectionOption"');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("report error details (review c3)", () => {
  it("names the variable used before it is set", async () => {
    const { outcome, report } = await run([unit("early", {}, "/json?x=${ notYet }")]);
    expect(outcome).toBe("error");
    expect(report.error).toBe('Test Unit "early" attempts to use variable "${ notYet }" before it is set.');
  });
});

// Interactive runs ask what to do when a test unit fails, so one failure does not end the run.
describe("when a test unit fails and the policy is ask", () => {
  const failing = (name: string) =>
    unit(name, { validation: { assertions: [{ path: "responseBody.name", assertion: "value = 'x'" }] } });
  const suite = [failing("first failure"), unit("passes"), failing("second failure"), unit("last")];

  it("skip: asks at each failure, runs every test unit, and lists all failures", async () => {
    const asked: string[] = [];
    const { outcome, report, text } = await run(suite, {
      onFailure: "ask",
      promptOnFailure: async (name) => {
        asked.push(name);
        return "skip";
      },
    });
    expect(asked).toEqual(["first failure", "second failure"]);
    expect(outcome).toBe("failed");
    expect(report.tests.map((t) => t.status)).toEqual(["failed", "passed", "failed", "passed"]);
    expect(text).toMatch(/Failed\.+2/);
    expect(text).toContain("- first failure");
    expect(text).toContain("- second failure");
  });

  it("continue-all: asks once, then runs the rest without asking", async () => {
    const asked: string[] = [];
    const { report } = await run(suite, {
      onFailure: "ask",
      promptOnFailure: async (name) => {
        asked.push(name);
        return "continue-all";
      },
    });
    expect(asked).toEqual(["first failure"]);
    expect(report.tests.map((t) => t.status)).toEqual(["failed", "passed", "failed", "passed"]);
  });

  it("stop: ends the run and lists the test units that did not run", async () => {
    const { report, text } = await run(suite, { onFailure: "ask", promptOnFailure: async () => "stop" });
    expect(report.tests.map((t) => t.status)).toEqual(["failed", "skipped", "skipped", "skipped"]);
    expect(text).toContain('Ending Test Run: Test "first failure" failed.');
  });

  it("does not also ask 'continue the test run?' for the test unit that just failed", async () => {
    const pauses: number[] = [];
    let units = 0;
    const loader = new FakeLoader({ testUnitsConfigs: ["units"], initialTestRunVariables: { root } }, {
      testUnits: [failing("fails"), unit("passes")],
    } as TestUnitsConfigRaw);
    const service = new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: true, [Option.OnFailure]: "ask" },
      async () => {
        pauses.push(units++);
        return true;
      },
      async () => "skip",
    );
    const { report } = await service.runTests();
    expect(report.tests.map((t) => t.status)).toEqual(["failed", "passed"]);
    expect(pauses).toHaveLength(1); // only after the passing test unit
  });
});

// Rerun only the failed test units (interactive): with the variables the last run ended with, and the configs
// loaded again, so a test unit fixed in its config can be checked without running the whole suite.
describe("rerun only the failed test units", () => {
  class MutableLoader implements ConfigLoader {
    constructor(public units: TestConfig[]) {}
    async loadAndValidateRootConfig() {
      return { testUnitsConfigs: ["units"], initialTestRunVariables: { root } } as SetupConfigRaw;
    }
    async loadTestUnitsConfigs() {
      return [{ testUnits: this.units } as TestUnitsConfigRaw];
    }
  }
  const service = (loader: ConfigLoader) =>
    new TestFlowControllerService(
      loader,
      undefined,
      { [Option.Interactive]: false, [Option.OnFailure]: "continue" },
      async () => true,
    );
  const login = unit("login", { variablesToSet: [{ variableName: "token", path: "responseBody.token" }] });
  const usesToken = (assertion: string) =>
    unit(
      "uses token",
      { validation: { assertions: [{ path: "responseBody.name", assertion }] } },
      "/json?t=${ token }&h=${ testRunHash }",
    );
  const suite = () => [login, usesToken("value = 'x'"), unit("passes")];

  it("runs only the failed test units, with the variables and testRunHash of the last run", async () => {
    const first = service(new MutableLoader(suite()));
    expect((await first.runTests()).outcome).toBe("failed");
    const state = first.getRerunState();
    expect(state?.failed).toEqual([{ name: "uses token", suite: "units" }]);
    const firstUrl = requestedUrls[requestedUrls.length - 2];

    const before = requestedUrls.length;
    const { outcome, report } = await service(new MutableLoader(suite())).runTests(state);
    expect(outcome).toBe("failed");
    expect(requestedUrls.slice(before)).toEqual([firstUrl]);
    expect(firstUrl).toContain("t=tok-abcdef-123456789012345");
    expect(report.tests.map((t) => [t.name, t.status])).toEqual([["uses token", "failed"]]);
  });

  it("loads the configs again, so a fixed test unit passes and nothing is left to rerun", async () => {
    const loader = new MutableLoader(suite());
    const first = service(loader);
    await first.runTests();
    loader.units = [login, usesToken("value = 'n'"), unit("passes")];
    const again = service(loader);
    expect((await again.runTests(first.getRerunState())).outcome).toBe("passed");
    expect(again.getRerunState()).toBeUndefined();
    expect(output.join("\n")).toContain("Rerunning 1 failed test unit from the last run");
  });

  it("keeps the failures of a rerun for the next rerun", async () => {
    const first = service(new MutableLoader(suite()));
    await first.runTests();
    const again = service(new MutableLoader(suite()));
    await again.runTests(first.getRerunState());
    expect(again.getRerunState()).toEqual(first.getRerunState());
  });

  it("is an error when none of the failed test units are in the configs any more", async () => {
    const first = service(new MutableLoader(suite()));
    await first.runTests();
    const renamed = { ...usesToken("value = 'n'"), name: "renamed" };
    const before = requestedUrls.length;
    const { outcome } = await service(new MutableLoader([login, renamed])).runTests(first.getRerunState());
    expect(outcome).toBe("error");
    expect(requestedUrls.length).toBe(before);
    expect(output.join("\n")).toContain('Test unit "uses token" (units) is not in the configs any more');
    expect(output.join("\n")).toContain("None of the failed test units are in the configs");
  });

  it("offers no rerun after a run that passed or could not run", async () => {
    const passed = service(new MutableLoader([unit("passes")]));
    await passed.runTests();
    expect(passed.getRerunState()).toBeUndefined();
    const broken = service(
      new MutableLoader([{ ...unit("typo"), validation: { statuscode: 1 } } as unknown as TestConfig]),
    );
    await broken.runTests();
    expect(broken.getRerunState()).toBeUndefined();
  });
});
