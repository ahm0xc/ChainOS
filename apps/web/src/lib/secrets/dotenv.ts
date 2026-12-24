export type DotenvEntry = { name: string; value: string };

const assignmentPattern =
  /^[^\S\r\n]*(?:export[^\S\r\n]+)?([A-Za-z_][\w.-]*)[^\S\r\n]*=([^\S\r\n]*)("(?:\\[\s\S]|[^"\\])*"|'[^']*'|`[^`]*`|[^\r\n]*)/gm;

const escapes: Record<string, string> = { n: "\n", r: "\r", t: "\t" };

function readValue(raw: string, gap: string) {
  const quote = raw[0];
  const quoted = raw.length > 1 && raw.endsWith(quote ?? "");
  if (quoted && quote === '"') {
    return raw.slice(1, -1).replace(/\\([\s\S])/g, (_, char: string) => escapes[char] ?? char);
  }
  if (quoted && (quote === "'" || quote === "`")) return raw.slice(1, -1);
  return `${gap}${raw}`.replace(/\s+#.*$/, "").trim();
}

export function toSecretName(name: string) {
  return name
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "_");
}

export function parseDotenv(text: string): DotenvEntry[] {
  const values = new Map<string, string>();
  for (const match of text.matchAll(assignmentPattern)) {
    const name = toSecretName(match[1] ?? "");
    values.delete(name);
    values.set(name, readValue(match[3] ?? "", match[2] ?? ""));
  }
  return Array.from(values, ([name, value]) => ({ name, value }));
}
