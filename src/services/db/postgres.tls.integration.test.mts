import fs from "node:fs";
import Postgres from "./postgres.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

// Needs a PostgreSQL server with TLS enabled whose certificate is signed by the CA at WITCHER_IT_PG_TLS_CA
// (and is not trusted by the system). CI starts one; locally, set both variables to run these tests.
const tlsPort = process.env.WITCHER_IT_PG_TLS_PORT;
const caPath = process.env.WITCHER_IT_PG_TLS_CA;
const describeTls = tlsPort && caPath ? describe : describe.skip;

describeTls("Postgres TLS", () => {
  const base = {
    dbms: "postgresql" as const,
    host: "localhost",
    port: Number(tlsPort),
    database: "dbname",
    user: "user",
    password: "password",
  };
  const ca = caPath ? fs.readFileSync(caPath).toString() : "";

  const connectionUsesTls = async (options: StandardizedDatabaseConnectionOptions): Promise<boolean> => {
    const db = new Postgres();
    await db.connect(options);
    try {
      const result = await db.pool!.query("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()");
      return result.rows[0].ssl;
    } finally {
      await db.disconnect();
    }
  };

  // Existing behaviour.
  it("connects without TLS when no TLS option is set", async () => {
    expect(await connectionUsesTls({ ...base })).toBe(false);
  });

  it("connects with TLS when sslCertificate is set", async () => {
    expect(await connectionUsesTls({ ...base, sslCertificate: ca })).toBe(true);
  });

  // S6: ssl: true requires TLS and verifies the server certificate against the system's trusted CAs.
  it("with ssl: true, refuses a server whose certificate is not trusted", async () => {
    await expect(connectionUsesTls({ ...base, ssl: true })).rejects.toThrow(
      /self[- ]signed certificate|unable to verify/i,
    );
  });

  it("with ssl: true and sslCertificate, connects with TLS using that CA", async () => {
    expect(await connectionUsesTls({ ...base, ssl: true, sslCertificate: ca })).toBe(true);
  });

  it("with ssl: false, connects without TLS", async () => {
    expect(await connectionUsesTls({ ...base, ssl: false })).toBe(false);
  });
});
