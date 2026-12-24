import type { InstallValues, PostgresConnection, PostgresSslMode } from "../contract.ts";

const defaultPort = 5432;

const sslModes: Record<string, PostgresSslMode> = {
  disable: "disable",
  allow: "prefer",
  prefer: "prefer",
  require: "require",
  "verify-ca": "verify-full",
  "verify-full": "verify-full",
};

function sslModeOf(value: string | null | undefined): PostgresSslMode | null {
  if (!value) return null;
  const mode = sslModes[value];
  if (!mode) throw new Error(`${value} is not an SSL mode. Use disable, require or verify-full.`);
  return mode;
}

function portOf(value: string) {
  if (!value) return defaultPort;
  if (!/^\d+$/.test(value)) throw new Error("The port must be a number, such as 5432.");
  return Number(value);
}

function decoded(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function fromConnectionString(source: string, ssl: PostgresSslMode | null): PostgresConnection {
  const invalid =
    "The connection string is not valid. It looks like postgresql://user:password@host:5432/database, with special characters in the password percent-encoded.";
  if (!/^postgres(ql)?:\/\//i.test(source)) throw new Error(invalid);
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    throw new Error(invalid);
  }
  const user = decoded(url.username);
  if (!url.hostname || !user) throw new Error(invalid);
  return {
    host: decoded(url.hostname),
    port: portOf(url.port),
    database: decoded(url.pathname.slice(1)) || user,
    user,
    password: decoded(url.password),
    ssl: ssl ?? sslModeOf(url.searchParams.get("sslmode")) ?? "require",
  };
}

export function connectionOf(installed: InstallValues | null): PostgresConnection {
  const ssl = sslModeOf(installed?.sslMode);
  const source = installed?.connectionString?.trim();
  if (source) return fromConnectionString(source, ssl);
  const host = installed?.host?.trim();
  const user = installed?.user?.trim();
  if (!host || !user) {
    throw new Error("Enter a connection string, or at least a host and a user.");
  }
  return {
    host,
    port: portOf(installed?.port?.trim() ?? ""),
    database: installed?.database?.trim() || user,
    user,
    password: installed?.password ?? "",
    ssl: ssl ?? "require",
  };
}
