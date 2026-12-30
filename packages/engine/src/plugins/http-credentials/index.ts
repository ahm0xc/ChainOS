import { definePlugin } from "../contract.ts";
import type { InstallFieldSpec, InstallValues } from "../contract.ts";
import type { SetupDefinition } from "../setup.ts";
import { allowedDomainsIssue, allowedDomainsOf } from "./domains.ts";
import { clientAuthOf, clientTokenOf, signedInTokenOf } from "./tokens.ts";

export const httpCredentialsPluginId = "http-credentials";

const setupGuide = "/plugins/http-credentials/#set-up";
const maxUrlLength = 500;
const headerNamePattern = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;
const reservedHeaders = new Set(["host", "content-length", "transfer-encoding", "connection"]);

const allowedDomains: InstallFieldSpec = {
  kind: "text",
  name: "allowedDomains",
  label: "Allowed domains",
  placeholder: "api.example.com, *.example.com",
  help: "The only places this credential is sent. A request to any other domain is refused.",
  redact: false,
};

const clientAuth: InstallFieldSpec = {
  kind: "select",
  name: "clientAuth",
  label: "Send the client ID and secret",
  options: [
    { value: "body", label: "In the request body" },
    { value: "header", label: "In a Basic Authorization header" },
  ],
  optional: true,
  redact: false,
};

const domainsStep = {
  title: "Name where it may be sent",
  body: "Fill in **Allowed domains** with the API's domain, such as `api.example.com`. An HTTP Request node sends this credential only to those domains, and only over https.",
};

function setupOf(title: string, body: string): SetupDefinition {
  return { steps: [{ title, body }, domainsStep] };
}

function urlIssue(label: string, value: string | undefined) {
  const text = value?.trim() ?? "";
  if (text.length > maxUrlLength) return `The ${label} is too long.`;
  try {
    if (new URL(text).protocol === "https:") return null;
  } catch {
    return `The ${label} is not a valid URL. It starts with https://.`;
  }
  return `The ${label} must start with https://.`;
}

function hostsOf(values: InstallValues) {
  const issue = allowedDomainsIssue(values.allowedDomains);
  if (issue) throw new Error(issue);
  return allowedDomainsOf(values.allowedDomains);
}

function valueOf(values: InstallValues, name: string, label: string) {
  const value = values[name]?.trim() ?? "";
  if (!value) throw new Error(`This credential has no ${label}. Edit it in Plugins.`);
  return value;
}

function bearer(token: string, values: InstallValues) {
  return { headers: { Authorization: `Bearer ${token}` }, hosts: hostsOf(values) };
}

export const httpCredentialsPlugin = definePlugin({
  id: httpCredentialsPluginId,
  name: "HTTP credentials",
  description:
    "Save a token, a password, an API key or an OAuth2 sign-in once, and pick it by name in any HTTP Request node.",
  icon: "Key",
  hosts: ["*"],
  installs: {
    bearer: {
      label: "Bearer token",
      description:
        "Sends Authorization: Bearer followed by the token. Use it for an API key or a personal access token.",
      setupGuide,
      setup: setupOf(
        "Paste the token",
        "Copy the API key or token from the service and paste it into **Token**, without the word Bearer.",
      ),
      fields: [{ kind: "secret", name: "token", label: "Token" }, allowedDomains],
      validate: (values) => allowedDomainsIssue(values.allowedDomains),
      httpAuth: ({ values }) =>
        bearer(valueOf(values, "token", "token").replace(/^Bearer\s+/i, ""), values),
    },
    basic: {
      label: "Basic auth",
      description: "Sends a user name and a password in a Basic Authorization header.",
      setupGuide,
      setup: setupOf(
        "Enter the user name and password",
        "Fill in **User name** and **Password**. Some services use an API key as the user name and leave the password empty.",
      ),
      fields: [
        { kind: "text", name: "username", label: "User name", redact: false },
        { kind: "secret", name: "password", label: "Password", optional: true },
        allowedDomains,
      ],
      validate: (values) => allowedDomainsIssue(values.allowedDomains),
      httpAuth: ({ values }) => {
        const pair = `${valueOf(values, "username", "user name")}:${values.password ?? ""}`;
        return {
          headers: { Authorization: `Basic ${Buffer.from(pair, "utf8").toString("base64")}` },
          hosts: hostsOf(values),
        };
      },
    },
    header: {
      label: "Header",
      description: "Sends a secret value in a header you name, such as X-API-Key.",
      setupGuide,
      setup: setupOf(
        "Name the header and paste the value",
        "Fill in **Header name** as the service documents it, such as `X-API-Key`, and paste the key into **Value**.",
      ),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "Header name",
          placeholder: "X-API-Key",
          redact: false,
        },
        { kind: "secret", name: "value", label: "Value" },
        allowedDomains,
      ],
      validate: (values) => {
        const name = values.name?.trim() ?? "";
        if (!headerNamePattern.test(name)) return `${name} is not a valid header name.`;
        if (reservedHeaders.has(name.toLowerCase())) {
          return `${name} is set by the request itself. Choose another header.`;
        }
        return allowedDomainsIssue(values.allowedDomains);
      },
      httpAuth: ({ values }) => ({
        headers: { [valueOf(values, "name", "header name")]: valueOf(values, "value", "value") },
        hosts: hostsOf(values),
      }),
    },
    query: {
      label: "Query",
      description:
        "Adds a secret value to the query string, such as ?api_key=. Prefer a header when the service accepts one, because addresses are logged more often.",
      setupGuide,
      setup: setupOf(
        "Name the parameter and paste the value",
        "Fill in **Parameter name** as the service documents it, such as `api_key`, and paste the key into **Value**.",
      ),
      fields: [
        {
          kind: "text",
          name: "name",
          label: "Parameter name",
          placeholder: "api_key",
          redact: false,
        },
        { kind: "secret", name: "value", label: "Value" },
        allowedDomains,
      ],
      validate: (values) => allowedDomainsIssue(values.allowedDomains),
      httpAuth: ({ values }) => ({
        query: { [valueOf(values, "name", "parameter name")]: valueOf(values, "value", "value") },
        hosts: hostsOf(values),
      }),
    },
    oauth2: {
      label: "OAuth2",
      description:
        "Signs in through the service in your browser (authorization code with PKCE) and renews the access token when it expires.",
      setupGuide,
      setup: {
        steps: [
          {
            title: "Create an OAuth app",
            body: "In the service's developer settings, create an OAuth app and add the **Redirect URI** shown here to it.",
          },
          {
            title: "Copy its details",
            body: "Fill in the **Authorization URL** and **Token URL** from the service's API documentation, and the **Client ID** and **Client secret** of the app. Leave the secret empty for a public client.",
          },
          domainsStep,
        ],
      },
      fields: [
        {
          kind: "text",
          name: "authorizeUrl",
          label: "Authorization URL",
          placeholder: "https://example.com/oauth/authorize",
          redact: false,
        },
        {
          kind: "text",
          name: "tokenUrl",
          label: "Token URL",
          placeholder: "https://example.com/oauth/token",
          redact: false,
        },
        { kind: "text", name: "clientId", label: "Client ID", redact: false },
        { kind: "secret", name: "clientSecret", label: "Client secret", optional: true },
        clientAuth,
        allowedDomains,
      ],
      validate: (values) =>
        urlIssue("authorization URL", values.authorizeUrl) ??
        urlIssue("token URL", values.tokenUrl) ??
        allowedDomainsIssue(values.allowedDomains),
      oauth: {
        provider: "OAuth2",
        apiName: "API",
        storesAccessToken: true,
        clientAuth: clientAuthOf,
        authorizeUrl: (values) => values.authorizeUrl ?? "",
        tokenUrl: (values) => values.tokenUrl ?? "",
        defaultScopes: [],
        requiredScopes: [],
        account: async ({ values }) => new URL(values.authorizeUrl ?? "").hostname,
      },
      httpAuth: async (context) => bearer(await signedInTokenOf(context), context.values),
    },
    oauth2_client: {
      label: "OAuth2 client",
      description:
        "Gets an access token with the client credentials grant, with no sign-in, and fetches a new one when it expires.",
      setupGuide,
      setup: {
        steps: [
          {
            title: "Copy the client details",
            body: "Fill in the **Token URL** from the service's API documentation, and the **Client ID** and **Client secret** it gave you. Add **Scopes** if the service asks for them.",
          },
          domainsStep,
        ],
      },
      fields: [
        {
          kind: "text",
          name: "tokenUrl",
          label: "Token URL",
          placeholder: "https://example.com/oauth/token",
          redact: false,
        },
        { kind: "text", name: "clientId", label: "Client ID", redact: false },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
        {
          kind: "text",
          name: "scopes",
          label: "Scopes",
          placeholder: "read write",
          optional: true,
          redact: false,
        },
        clientAuth,
        allowedDomains,
      ],
      validate: (values) =>
        urlIssue("token URL", values.tokenUrl) ?? allowedDomainsIssue(values.allowedDomains),
      test: async ({ values, http }) => {
        await clientTokenOf(http, values);
        return "The token URL returned an access token.";
      },
      httpAuth: async ({ values, http }) => bearer(await clientTokenOf(http, values), values),
    },
  },
});
