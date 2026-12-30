import type { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import type { FieldSpec, WebhookAccess, WebhookAuth, WebhookRequest } from "../contract.ts";
import { jwtAlgorithms, options, secretNameOf, webhookMethods } from "./schemas.ts";
import type { coreConfigSchemas } from "./schemas.ts";

type WebhookConfig = z.output<typeof coreConfigSchemas.webhook_trigger>;

const headerNamePattern = /^[!#$%&'*+.^_`|~0-9a-zA-Z-]+$/;
const secretPlaceholder = "{{ secrets.WEBHOOK_SECRET }}";
const secretHelp =
  "Only a project secret can go here, so the value is never saved in the workflow. Add it under Secrets in the project settings.";

function showFor(field: string, ...equals: string[]) {
  return { showWhen: { field, equals } };
}

export const webhookFields: FieldSpec[] = [
  {
    kind: "select",
    name: "method",
    label: "Method",
    help: "ANY accepts GET, POST, PUT, PATCH and DELETE. HEAD has to be chosen by name.",
    options: options(webhookMethods),
  },
  {
    kind: "select",
    name: "auth",
    label: "Authentication",
    help: "A request that fails the check is answered with 401 and starts no run. The test URL makes the same check.",
    options: [
      { value: "none", label: "None" },
      { value: "basic", label: "Basic auth" },
      { value: "header", label: "Header" },
      { value: "jwt", label: "JWT" },
      { value: "hmac", label: "HMAC signature" },
    ],
  },
  { kind: "text", name: "authUsername", label: "Username", ...showFor("auth", "basic") },
  {
    kind: "text",
    name: "authPassword",
    label: "Password",
    placeholder: "{{ secrets.WEBHOOK_PASSWORD }}",
    help: secretHelp,
    ...showFor("auth", "basic"),
  },
  {
    kind: "text",
    name: "authHeaderName",
    label: "Header name",
    placeholder: "X-Api-Key",
    ...showFor("auth", "header"),
  },
  {
    kind: "text",
    name: "authHeaderValue",
    label: "Header value",
    placeholder: secretPlaceholder,
    help: secretHelp,
    ...showFor("auth", "header"),
  },
  {
    kind: "select",
    name: "jwtAlgorithm",
    label: "Algorithm",
    help: "The token is read from Authorization: Bearer. A token signed with any other algorithm is refused, and so is one that has expired.",
    options: options(jwtAlgorithms),
    ...showFor("auth", "jwt"),
  },
  {
    kind: "text",
    name: "jwtKey",
    label: "Secret or public key",
    placeholder: "{{ secrets.JWT_KEY }}",
    help: "A project secret holding the shared secret for HS algorithms, or the PEM public key for RS, PS and ES.",
    ...showFor("auth", "jwt"),
  },
  {
    kind: "text",
    name: "jwtIssuer",
    label: "Issuer",
    help: "Leave empty to accept any issuer.",
    ...showFor("auth", "jwt"),
  },
  {
    kind: "text",
    name: "jwtAudience",
    label: "Audience",
    help: "Leave empty to accept any audience.",
    ...showFor("auth", "jwt"),
  },
  {
    kind: "text",
    name: "hmacSecret",
    label: "Signing secret",
    placeholder: secretPlaceholder,
    help: secretHelp,
    ...showFor("auth", "hmac"),
  },
  {
    kind: "text",
    name: "hmacHeader",
    label: "Signature header",
    placeholder: "X-Signature-256",
    help: "The header the sender puts the signature of the request body in.",
    ...showFor("auth", "hmac"),
  },
  {
    kind: "select",
    name: "hmacAlgorithm",
    label: "Algorithm",
    options: [
      { value: "sha256", label: "HMAC-SHA256" },
      { value: "sha1", label: "HMAC-SHA1" },
      { value: "sha512", label: "HMAC-SHA512" },
    ],
    ...showFor("auth", "hmac"),
  },
  {
    kind: "select",
    name: "hmacEncoding",
    label: "Signature encoding",
    options: [
      { value: "hex", label: "Hex" },
      { value: "base64", label: "Base64" },
    ],
    ...showFor("auth", "hmac"),
  },
  {
    kind: "text",
    name: "hmacPrefix",
    label: "Signature prefix",
    placeholder: "sha256=",
    help: "Text the sender puts before the signature, if any.",
    ...showFor("auth", "hmac"),
  },
  {
    kind: "textarea",
    name: "ipAllowlist",
    label: "IP allowlist",
    rows: 2,
    placeholder: "203.0.113.7, 198.51.100.0/24",
    help: "Addresses or CIDR ranges, separated by commas or new lines. Leave empty to accept any address. Behind a reverse proxy this needs TRUSTED_PROXY_COUNT.",
  },
  {
    kind: "select",
    name: "ignoreBots",
    label: "Ignore bots",
    help: "Refuse link previewers and crawlers, which open a URL when it is pasted into a chat.",
    options: [
      { value: "no", label: "No" },
      { value: "yes", label: "Yes" },
    ],
  },
  {
    kind: "select",
    name: "files",
    label: "Accept files",
    help: "Read multipart form uploads and binary bodies as files, under trigger.files.",
    options: [
      { value: "no", label: "No" },
      { value: "yes", label: "Yes" },
    ],
  },
  {
    kind: "select",
    name: "rawBody",
    label: "Raw body",
    help: "Also pass the body as the exact text that was sent, under trigger.rawBody.",
    options: [
      { value: "no", label: "No" },
      { value: "yes", label: "Yes" },
    ],
  },
  {
    kind: "text",
    name: "allowedOrigins",
    label: "Allowed origins (CORS)",
    placeholder: "https://app.example.com",
    help: "Origins whose pages may call this webhook from a browser, separated by commas, or * for any. Leave empty to send no CORS headers.",
  },
  {
    kind: "select",
    name: "respond",
    label: "Reply",
    help: "Reply at once with the run id, hold the request until the workflow finishes and reply with its last output, or hold it for a Respond to Webhook node.",
    options: [
      { value: "immediately", label: "Immediately" },
      { value: "finished", label: "When the workflow finishes" },
      { value: "node", label: "With a Respond to Webhook node" },
    ],
  },
  {
    kind: "text",
    name: "responseCode",
    label: "Status code",
    placeholder: "200",
    help: "Leave empty for 202 on an immediate reply and 200 on a finished one.",
    ...showFor("respond", "immediately", "finished"),
  },
  {
    kind: "pairs",
    name: "responseHeaders",
    label: "Reply headers",
    keyPlaceholder: "Content-Type",
    valuePlaceholder: "application/json",
    ...showFor("respond", "immediately", "finished"),
  },
  {
    kind: "textarea",
    name: "responseBody",
    label: "Reply body",
    rows: 3,
    help: "Sent as it is written. Leave empty to reply with the run id.",
    ...showFor("respond", "immediately"),
  },
];

function textOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function listOf(value: string) {
  return value
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function statusOf(value: string) {
  const status = Number(value.trim());
  return value.trim() !== "" && Number.isInteger(status) && status >= 200 && status <= 599
    ? status
    : null;
}

const ipv4Pattern = /^(?:\d{1,3}\.){3}\d{1,3}$/;

function isAddressRange(entry: string) {
  const [address = "", prefix, ...rest] = entry.split("/");
  if (rest.length > 0) return false;
  const isV4 = ipv4Pattern.test(address) && address.split(".").every((part) => Number(part) < 256);
  const isV6 = !isV4 && address.includes(":") && /^[0-9a-fA-F:.]+$/.test(address);
  if (!isV4 && !isV6) return false;
  if (prefix === undefined) return true;
  return /^\d{1,3}$/.test(prefix) && Number(prefix) <= (isV4 ? 32 : 128);
}

function isOrigin(entry: string) {
  if (entry === "*") return true;
  try {
    return new URL(entry).origin === entry;
  } catch {
    return false;
  }
}

function secretIssue(value: JsonValue | undefined, label: string) {
  const text = textOf(value);
  if (!text) return `Choose a project secret for the ${label}.`;
  if (!secretNameOf(text)) {
    return `The ${label} must be a project secret, like ${secretPlaceholder}, so it is not saved in the workflow.`;
  }
  return null;
}

function headerIssue(value: JsonValue | undefined, label: string) {
  const text = textOf(value);
  if (!text) return `Enter the ${label}.`;
  return headerNamePattern.test(text) ? null : `The ${label} is not a valid header name.`;
}

function authIssue(config: Record<string, JsonValue>) {
  const auth = textOf(config.auth) || "none";
  if (auth === "basic") {
    if (!textOf(config.authUsername)) return "Enter the username for basic auth.";
    return secretIssue(config.authPassword, "password");
  }
  if (auth === "header") {
    return (
      headerIssue(config.authHeaderName, "header name") ??
      secretIssue(config.authHeaderValue, "header value")
    );
  }
  if (auth === "jwt") return secretIssue(config.jwtKey, "JWT secret or public key");
  if (auth === "hmac") {
    return (
      secretIssue(config.hmacSecret, "signing secret") ??
      headerIssue(config.hmacHeader, "signature header")
    );
  }
  return null;
}

const secretFields = [
  ["authPassword", "password"],
  ["authHeaderValue", "header value"],
  ["jwtKey", "JWT secret or public key"],
  ["hmacSecret", "signing secret"],
] as const;

export function webhookIssue(config: Record<string, JsonValue>) {
  const issue = authIssue(config);
  if (issue) return issue;
  // A value left behind in a field of another kind of authentication is still saved in the workflow.
  for (const [name, label] of secretFields) {
    if (textOf(config[name])) {
      const stray = secretIssue(config[name], label);
      if (stray) return stray;
    }
  }
  const badAddress = listOf(textOf(config.ipAllowlist)).find((entry) => !isAddressRange(entry));
  if (badAddress) return `${badAddress} in the IP allowlist is not an address or a CIDR range.`;
  const badOrigin = listOf(textOf(config.allowedOrigins)).find((entry) => !isOrigin(entry));
  if (badOrigin) {
    return `${badOrigin} is not an origin. Use a form like https://app.example.com, with no path.`;
  }
  const code = textOf(config.responseCode);
  if (code && statusOf(code) === null) return "The status code must be a number from 200 to 599.";
  const pairs = Array.isArray(config.responseHeaders) ? config.responseHeaders : [];
  for (const pair of pairs) {
    if (!pair || typeof pair !== "object" || Array.isArray(pair)) continue;
    const name = textOf(pair.key);
    if (name && !headerNamePattern.test(name)) return `The reply header ${name} is not valid.`;
  }
  return null;
}

function authOf(config: WebhookConfig): WebhookAuth {
  if (config.auth === "basic") {
    return { type: "basic", username: config.authUsername, password: config.authPassword };
  }
  if (config.auth === "header") {
    return { type: "header", name: config.authHeaderName.trim(), value: config.authHeaderValue };
  }
  if (config.auth === "jwt") {
    return {
      type: "jwt",
      algorithm: config.jwtAlgorithm,
      key: config.jwtKey,
      issuer: config.jwtIssuer.trim(),
      audience: config.jwtAudience.trim(),
    };
  }
  if (config.auth === "hmac") {
    return {
      type: "hmac",
      secret: config.hmacSecret,
      header: config.hmacHeader.trim(),
      algorithm: config.hmacAlgorithm,
      encoding: config.hmacEncoding,
      prefix: config.hmacPrefix.trim(),
    };
  }
  return { type: "none" };
}

export function webhookAccessOf(config: WebhookConfig): WebhookAccess {
  const headers: Record<string, string> = {};
  for (const pair of config.responseHeaders) {
    const name = pair.key.trim();
    if (name && headerNamePattern.test(name)) headers[name] = pair.value;
  }
  return {
    auth: authOf(config),
    allowedIps: listOf(config.ipAllowlist),
    allowedOrigins: listOf(config.allowedOrigins),
    ignoreBots: config.ignoreBots === "yes",
    acceptFiles: config.files === "yes",
    respond: config.respond,
    response: {
      status: config.respond === "node" ? null : statusOf(config.responseCode),
      headers: config.respond === "node" ? {} : headers,
      body: config.respond === "immediately" ? config.responseBody : "",
    },
  };
}

export function webhookPayloadOf(request: WebhookRequest, config: WebhookConfig): JsonValue {
  return {
    method: request.method,
    headers: request.headers,
    query: request.query,
    body: request.body,
    ...(config.rawBody === "yes" ? { rawBody: request.text } : {}),
    ...(config.files === "yes" ? { files: request.files ?? {} } : {}),
    ...(config.auth === "jwt" ? { jwt: request.claims ?? null } : {}),
  };
}
