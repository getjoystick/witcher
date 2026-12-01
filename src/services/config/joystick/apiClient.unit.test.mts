import http from "node:http";
import { AddressInfo } from "node:net";
import { jest } from "@jest/globals";
import { ApiBadRequestError, MultipleContentsApiError } from "@getjoystick/joystick-js";
import { ResilientJoystickApiClient } from "./apiClient.mjs";

// A fake Joystick "combine" endpoint. Each test sets how the next requests behave.
type Behaviour = "drop" | "hang" | "ok" | "400" | "500" | "content-error";
let script: Behaviour[] = [];
let requests: { url: string; apiKey: string | undefined; body: unknown }[] = [];
const hanging = new Set<http.ServerResponse>();
let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push({ url: req.url ?? "", apiKey: req.headers["x-api-key"] as string, body: JSON.parse(body || "{}") });
      const behaviour = script.shift() ?? "ok";
      if (behaviour === "drop") return req.socket.destroy();
      if (behaviour === "hang") return void hanging.add(res);
      res.setHeader("Content-Type", "application/json");
      if (behaviour === "400") return void res.writeHead(400).end("{}");
      if (behaviour === "500") return void res.writeHead(500).end("{}");
      if (behaviour === "content-error")
        return void res.end(JSON.stringify({ a: { data: {} }, b: "Content b not found" }));
      res.end(JSON.stringify({ a: { data: { x: 1 }, hash: "h", meta: {} } }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  hanging.forEach((res) => res.destroy());
  await new Promise((resolve) => server.close(resolve));
});

let messages: string[];
beforeEach(() => {
  script = [];
  requests = [];
  messages = [];
  jest.spyOn(console, "error").mockImplementation((m: unknown) => void messages.push(String(m)));
});
afterEach(() => jest.restoreAllMocks());

const client = (extra: Partial<ConstructorParameters<typeof ResilientJoystickApiClient>[1]> = {}) =>
  new ResilientJoystickApiClient("key-abc", { baseUrl, timeoutMs: 300, retries: 2, retryDelayMs: 10, ...extra });

describe("ResilientJoystickApiClient", () => {
  it("sends the request the Joystick SDK sends", async () => {
    const result = await client().getDynamicContent(
      ["a"],
      { userId: "u1", semVer: "1.0.0", params: { p: 1 } },
      "serialized",
    );
    expect(result).toEqual({ a: { data: { x: 1 }, hash: "h", meta: {} } });
    expect(requests).toHaveLength(1);
    const url = new URL(requests[0].url, baseUrl);
    expect(url.pathname).toBe("/api/v1/combine/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ c: '["a"]', dynamic: "true", responseType: "serialized" });
    expect(requests[0].apiKey).toBe("key-abc");
    expect(requests[0].body).toEqual({ u: "u1", v: "1.0.0", p: { p: 1 } });
  });

  it("retries a dropped connection, and says so", async () => {
    script = ["drop", "ok"];
    await expect(client().getDynamicContent(["a"], {})).resolves.toHaveProperty("a");
    expect(requests).toHaveLength(2);
    expect(messages.join("\n")).toMatch(/Joystick request for a failed .*retrying \(attempt 2 of 3\)/);
  });

  it("times out a request that does not answer, and retries it", async () => {
    script = ["hang", "ok"];
    const started = Date.now();
    await expect(client().getDynamicContent(["a"], {})).resolves.toHaveProperty("a");
    expect(Date.now() - started).toBeLessThan(3000);
    expect(messages.join("\n")).toMatch(/timed out after 300 ms/);
  });

  it("retries a server error", async () => {
    script = ["500", "ok"];
    await expect(client().getDynamicContent(["a"], {})).resolves.toHaveProperty("a");
    expect(requests).toHaveLength(2);
  });

  it("gives up after the last attempt with a clear error", async () => {
    script = ["drop", "hang", "drop"];
    await expect(client().getDynamicContent(["a"], {})).rejects.toThrow(
      /Could not get a from Joystick after 3 attempts/,
    );
    expect(requests).toHaveLength(3);
  });

  it("does not retry a client error (for example a wrong API key)", async () => {
    script = ["400"];
    await expect(client().getDynamicContent(["a"], {})).rejects.toBeInstanceOf(ApiBadRequestError);
    expect(requests).toHaveLength(1);
  });

  it("reports content errors as the SDK does", async () => {
    script = ["content-error"];
    await expect(client().getDynamicContent(["a", "b"], {})).rejects.toBeInstanceOf(MultipleContentsApiError);
  });
});
