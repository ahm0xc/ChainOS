import type { InstallValues, MysqlConnection, MysqlSslMode } from "../contract.ts";

const defaultPort = 3306;

const sslModes: Record<string, MysqlSslMode> = {
  disable: "disable",
  disabled: "disable",
  prefer: "prefer",
  preferred: "prefer",
  require: "require",
  required: "require",
  "verify-ca": "verify-full",
  "verify-full": "verify-full",
  "verify-identity": "verify-full",
};

function sslModeOf(value: string | null | undefined): MysqlSslMode | null {
  if (!value) return null;
  const mode = sslModes[value.trim().toLowerCase().replaceAll("_", "-")];
  if (!mode) throw new Error(`${value} is not an SSL mode. Use disable, require or verify-full.`);
  return mode;
}

function sslFlagOf(value: string): MysqlSslMode {
  const text = value.trim().toLowerCase();
  if (text === "false" || text === "0") return "disable";
  return /"rejectunauthorized"\s*:\s*true/.test(text) ? "verify-full" : "require";
}

function sslAcceptOf(value: string): MysqlSslMode {
  return value.trim().toLowerCase() === "strict" ? "verify-full" : "require";
}

function sslOfParams(params: URLSearchParams): MysqlSslMode | null {
  let found: MysqlSslMode | null = null;
  for (const [key, value] of params) {
    const name = key.toLowerCase().replaceAll(/[-_]/g, "");
    if (name === "sslmode") return sslModeOf(value);
    if (name === "ssl") found = sslFlagOf(value);
    if (name === "sslaccept") found = sslAcceptOf(value);
  }
  return found;
}

function portOf(value: string) {
  if (!value) return defaultPort;
  if (!/^\d+$/.test(value)) throw new Error("The port must be a number, such as 3306.");
  return Number(value);
}

function decoded(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function fromConnectionString(source: string, ssl: MysqlSslMode | null): MysqlConnection {
  const invalid =
    "The connection string is not valid. It looks like mysql://user:password@host:3306/database, with special characters in the password percent-encoded.";
  if (!/^(mysql|mariadb):\/\//i.test(source)) throw new Error(invalid);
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
    database: decoded(url.pathname.slice(1)),
    user,
    password: decoded(url.password),
    ssl: ssl ?? sslOfParams(url.searchParams) ?? "require",
  };
}

export function connectionOf(installed: InstallValues | null): MysqlConnection {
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
    database: installed?.database?.trim() ?? "",
    user,
    password: installed?.password ?? "",
    ssl: ssl ?? "require",
  };
}
