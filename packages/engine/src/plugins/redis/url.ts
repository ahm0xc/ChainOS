export type RedisConnection = {
  host: string;
  port: number;
  tls: boolean;
  username: string;
  password: string;
  database: number;
};

const defaultPort = 6379;
const example = "redis://default:password@host:6379/0";

function decoded(value: string) {
  let text: string;
  try {
    text = decodeURIComponent(value);
  } catch {
    throw new Error(
      "The username or password in the connection URL is not encoded correctly. Write a % sign as %25.",
    );
  }
  if ([...text].some((character) => character < " " || character === "\u007f")) {
    throw new Error("The username or password in the connection URL contains a line break.");
  }
  return text;
}

export function parseRedisUrl(value: string | undefined): RedisConnection {
  const text = (value ?? "").trim();
  if (!text) throw new Error(`Enter a connection URL, such as ${example}.`);
  if (!/^rediss?:\/\//i.test(text)) {
    throw new Error(
      `The connection URL must start with redis:// or rediss://, such as ${example}. Paste only the URL, not a redis-cli command.`,
    );
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(
      `The connection URL is not valid. It should look like ${example}. Percent-encode characters such as @, #, / and ? in the password.`,
    );
  }
  if (!url.hostname)
    throw new Error(`The connection URL has no host. It should look like ${example}.`);
  const path = url.pathname.replace(/^\/|\/$/g, "");
  if (url.search || url.hash || !/^\d{0,6}$/.test(path)) {
    throw new Error(
      "The connection URL can only end with a database number, such as /0. Percent-encode characters such as #, / and ? in the password.",
    );
  }
  return {
    host: url.hostname,
    port: url.port ? Number(url.port) : defaultPort,
    tls: url.protocol.toLowerCase() === "rediss:",
    username: decoded(url.username),
    password: decoded(url.password),
    database: Number(path || 0),
  };
}

export function addressOf(connection: RedisConnection) {
  return `${connection.host}:${connection.port}`;
}
