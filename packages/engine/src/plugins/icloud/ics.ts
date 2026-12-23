export type IcsProperty = {
  name: string;
  params: Record<string, string>;
  value: string;
  line: string;
};

export type IcsComponent = {
  name: string;
  properties: IcsProperty[];
  components: IcsComponent[];
};

const maxLineBytes = 75;

function splitOutsideQuotes(text: string, separator: string) {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    if (ch === separator && !quoted) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function valueStartOf(line: string) {
  let quoted = false;
  for (let index = 0; index < line.length; index++) {
    const ch = line[index];
    if (ch === '"') quoted = !quoted;
    else if (ch === ":" && !quoted) return index;
  }
  return -1;
}

// A line that cannot be read keeps its text and an empty name, so rewriting an event never drops it.
export function parseLine(line: string): IcsProperty {
  const colon = valueStartOf(line);
  if (colon === -1) return { name: "", params: {}, value: "", line };
  const [rawName = "", ...rawParams] = splitOutsideQuotes(line.slice(0, colon), ";");
  const params: Record<string, string> = {};
  for (const item of rawParams) {
    const equals = item.indexOf("=");
    if (equals === -1) continue;
    params[item.slice(0, equals).toUpperCase()] = item.slice(equals + 1).replace(/^"(.*)"$/, "$1");
  }
  return { name: rawName.toUpperCase(), params, value: line.slice(colon + 1), line };
}

export function parseCalendar(text: string): IcsComponent | null {
  const root: IcsComponent = { name: "", properties: [], components: [] };
  const stack = [root];
  const lines = text
    .replace(/\r?\n[ \t]/g, "")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
  for (const line of lines) {
    const top = stack[stack.length - 1]!;
    const property = parseLine(line);
    if (property.name === "BEGIN") {
      const component: IcsComponent = {
        name: property.value.trim().toUpperCase(),
        properties: [],
        components: [],
      };
      top.components.push(component);
      stack.push(component);
    } else if (property.name === "END") {
      if (stack.length > 1) stack.pop();
    } else {
      top.properties.push(property);
    }
  }
  return root.components.find((component) => component.name === "VCALENDAR") ?? null;
}

function foldLine(line: string) {
  if (Buffer.byteLength(line) <= maxLineBytes) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  let limit = maxLineBytes;
  for (const ch of line) {
    const bytes = Buffer.byteLength(ch);
    if (size + bytes > limit) {
      parts.push(current);
      current = "";
      size = 0;
      limit = maxLineBytes - 1;
    }
    current += ch;
    size += bytes;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

function linesOf(component: IcsComponent): string[] {
  return [
    `BEGIN:${component.name}`,
    ...component.properties.map((property) => property.line),
    ...component.components.flatMap(linesOf),
    `END:${component.name}`,
  ];
}

export function serializeCalendar(calendar: IcsComponent) {
  return `${linesOf(calendar).map(foldLine).join("\r\n")}\r\n`;
}

export function escapeText(text: string) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n?|\n/g, "\\n");
}

export function unescapeText(text: string) {
  return text.replace(/\\([\\;,nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch));
}

function paramOf(key: string, value: string) {
  const clean = value.replace(/["\r\n]/g, "");
  return /[:;,]/.test(clean) ? `;${key}="${clean}"` : `;${key}=${clean}`;
}

export function propertyOf(
  name: string,
  value: string,
  params: Record<string, string> = {},
): IcsProperty {
  if (/[\r\n]/.test(value)) throw new Error(`${name} must be on one line.`);
  const head = Object.entries(params)
    .map(([key, item]) => paramOf(key, item))
    .join("");
  return { name, params, value, line: `${name}${head}:${value}` };
}

export function propertyIn(component: IcsComponent, name: string) {
  return component.properties.find((property) => property.name === name) ?? null;
}

export function propertiesIn(component: IcsComponent, name: string) {
  return component.properties.filter((property) => property.name === name);
}

export function removeProperties(component: IcsComponent, name: string) {
  component.properties = component.properties.filter((property) => property.name !== name);
}

export function setProperty(component: IcsComponent, property: IcsProperty) {
  const index = component.properties.findIndex((item) => item.name === property.name);
  if (index === -1) {
    component.properties.push(property);
    return;
  }
  component.properties = component.properties.filter(
    (item, position) => position === index || item.name !== property.name,
  );
  component.properties[index] = property;
}

export function eventsIn(calendar: IcsComponent) {
  return calendar.components.filter((component) => component.name === "VEVENT");
}
