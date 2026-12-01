import { errorMessage } from "../../errors.mjs";
import { StandardizedDatabaseConnectionOptions } from "../../models/models.mjs";

// How to use TLS for a database connection:
// - "verify-ca": TLS, verifying the server certificate against the given certificate (sslCertificate).
// - "verify": TLS, verifying the server certificate against the system's trusted CAs.
// - "off": no TLS.
export type TlsMode = "off" | "verify" | "verify-ca";

// This machine: localhost, 127.0.0.0/8, ::1, or a Unix socket path.
export function isLocalHost(host: string): boolean {
  const name = host.toLowerCase();
  return (
    name === "localhost" ||
    name === "::1" ||
    name === "[::1]" ||
    name.startsWith("/") ||
    /^127(\.\d{1,3}){3}$/.test(name)
  );
}

// ssl: true/false decides. Without it, TLS is required (and verified) unless the database is on this machine, so
// credentials never cross a network in plain text by default.
export function tlsMode(options: StandardizedDatabaseConnectionOptions): TlsMode {
  if (options.sslCertificate) {
    return "verify-ca";
  }
  if (options.ssl !== undefined) {
    return options.ssl ? "verify" : "off";
  }
  return isLocalHost(options.host) ? "off" : "verify";
}

// The setup error for a failed connection; when TLS was only required by default, says how to turn it off.
export function connectionErrorMessage(e: unknown, options: StandardizedDatabaseConnectionOptions): string {
  const message = `Could not connect to the database: ${errorMessage(e).replace(/\.$/, "")}`;
  const tlsByDefault = options.ssl === undefined && !options.sslCertificate && !isLocalHost(options.host);
  const aboutTls = /ssl|tls|certificate/i.test(errorMessage(e));
  return tlsByDefault && aboutTls
    ? `${message}. TLS is required by default for a database that is not on this machine; set "ssl": false in databaseConnectionOptions to connect without it.`
    : message;
}
