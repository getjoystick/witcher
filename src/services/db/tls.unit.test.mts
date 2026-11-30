import { connectionErrorMessage, isLocalHost, tlsMode } from "./tls.mjs";
import { buildPoolConfig } from "./postgres.mjs";
import { buildPoolOptions } from "./mysql.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

const base: StandardizedDatabaseConnectionOptions = {
  dbms: "postgresql",
  host: "db.example.com",
  user: "u",
  password: "p",
  database: "d",
};
const at = (host: string, extra: Partial<StandardizedDatabaseConnectionOptions> = {}) => ({ ...base, host, ...extra });

describe("isLocalHost (S6)", () => {
  it.each(["localhost", "LOCALHOST", "127.0.0.1", "127.1.2.3", "::1", "[::1]", "/var/run/postgresql"])(
    "%s is local",
    (host) => expect(isLocalHost(host)).toBe(true),
  );
  it.each(["db.example.com", "10.0.0.5", "192.168.1.10", "db", "localhost.example.com", "128.0.0.1"])(
    "%s is remote",
    (host) => expect(isLocalHost(host)).toBe(false),
  );
});

describe("tlsMode (S6)", () => {
  it("requires verified TLS for a remote host by default", () => expect(tlsMode(at("db.example.com"))).toBe("verify"));
  it("uses no TLS for a local host by default", () => expect(tlsMode(at("localhost"))).toBe("off"));
  it("follows ssl: true and ssl: false whatever the host", () => {
    expect(tlsMode(at("localhost", { ssl: true }))).toBe("verify");
    expect(tlsMode(at("db.example.com", { ssl: false }))).toBe("off");
  });
  it("verifies against the given certificate", () => {
    expect(tlsMode(at("localhost", { sslCertificate: "CA" }))).toBe("verify-ca");
    expect(tlsMode(at("db.example.com", { sslCertificate: "CA", ssl: true }))).toBe("verify-ca");
  });
});

describe("connectionErrorMessage (S6)", () => {
  it("explains how to connect without TLS when TLS was required by default", () => {
    expect(connectionErrorMessage(new Error("The server does not support SSL connections"), at("db.example.com"))).toBe(
      'Could not connect to the database: The server does not support SSL connections. TLS is required by default for a database that is not on this machine; set "ssl": false in databaseConnectionOptions to connect without it.',
    );
  });
  it("adds no hint when the failure is not about TLS", () => {
    expect(connectionErrorMessage(new Error("getaddrinfo ENOTFOUND db.example.com"), at("db.example.com"))).toBe(
      "Could not connect to the database: getaddrinfo ENOTFOUND db.example.com",
    );
  });

  it("adds no hint when TLS was chosen explicitly or the host is local", () => {
    expect(connectionErrorMessage(new Error("SSL boom"), at("db.example.com", { ssl: true }))).toBe(
      "Could not connect to the database: SSL boom",
    );
    expect(connectionErrorMessage(new Error("boom"), at("localhost"))).toBe("Could not connect to the database: boom");
  });
});

describe("PostgreSQL pool config (S6, review c4)", () => {
  it("sets ssl: false explicitly, so PGSSLMODE cannot turn TLS on", () => {
    expect(buildPoolConfig(at("db.example.com", { ssl: false })).ssl).toBe(false);
    expect(buildPoolConfig(at("localhost")).ssl).toBe(false);
  });
  it("requires verified TLS for a remote host by default", () => {
    expect(buildPoolConfig(at("db.example.com")).ssl).toBe(true);
  });
  it("verifies against the given certificate", () => {
    expect(buildPoolConfig(at("localhost", { sslCertificate: "CA" })).ssl).toEqual({ ca: "CA" });
  });
  it("passes the connection settings through", () => {
    expect(buildPoolConfig(at("localhost", { port: 5433 }))).toMatchObject({
      host: "localhost",
      port: 5433,
      user: "u",
      password: "p",
      database: "d",
    });
  });
});

describe("MySQL pool options (S6)", () => {
  it("uses no TLS when off", () => {
    expect(buildPoolOptions(at("localhost")).ssl).toBeUndefined();
    expect(buildPoolOptions(at("db.example.com", { ssl: false })).ssl).toBeUndefined();
  });
  it("requires verified TLS for a remote host by default", () => {
    expect(buildPoolOptions(at("db.example.com")).ssl).toEqual({ rejectUnauthorized: true });
  });
  it("verifies against the given certificate", () => {
    expect(buildPoolOptions(at("localhost", { sslCertificate: "CA" })).ssl).toEqual({
      ca: "CA",
      rejectUnauthorized: true,
    });
  });
});
