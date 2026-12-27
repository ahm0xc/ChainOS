import { workflowGraphSchema } from "@repo/engine/graph";
import { z } from "zod";

import { env } from "~/env";
import { mcpScopeDetails } from "~/lib/mcp/scopes";

import { apiTags } from "./define-endpoint";
import type { EndpointDefinition } from "./define-endpoint";
import { endpoints } from "./endpoints";
import {
  errorSchema,
  projectSchema,
  runDetailSchema,
  runSchema,
  stepSchema,
  workflowSchema,
  workflowSummarySchema,
} from "./schemas";

type JsonObject = Record<string, unknown>;

const namedSchemas = new Map<unknown, string>([
  [errorSchema, "Error"],
  [projectSchema, "Project"],
  [workflowGraphSchema, "WorkflowGraph"],
  [workflowSummarySchema, "WorkflowSummary"],
  [workflowSchema, "Workflow"],
  [runSchema, "Run"],
  [stepSchema, "Step"],
  [runDetailSchema, "RunDetail"],
]);

const jsonValueName = "JsonValue";

function componentRef(name: string) {
  return `#/components/schemas/${name}`;
}

function replaceWith(target: JsonObject, value: JsonObject) {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, value);
}

// zod writes the one recursive type, any JSON value, to $defs. It becomes a shared component here.
function withSharedJsonValue(schema: JsonObject) {
  const { $schema: _dialect, $defs: definitions, ...rest } = schema;
  const names = Object.keys((definitions as JsonObject | undefined) ?? {});
  if (names.length > 1) throw new Error("Only the JSON value type may be recursive in the API.");
  const [name] = names;
  if (!name) return rest;
  return JSON.parse(
    JSON.stringify(rest).replaceAll(`"#/$defs/${name}"`, `"${componentRef(jsonValueName)}"`),
  ) as JsonObject;
}

function jsonSchemaOf(schema: z.ZodType, io: "input" | "output", root = false) {
  return withSharedJsonValue(
    z.toJSONSchema(schema, {
      io,
      unrepresentable: "any",
      override: (context) => {
        const target = context.jsonSchema as JsonObject;
        const isRoot = root && (context.zodSchema as unknown) === schema;
        const name = namedSchemas.get(context.zodSchema);
        if (name && !isRoot) {
          replaceWith(target, { $ref: componentRef(name) });
          return;
        }
        if (target.format === "date-time") delete target.pattern;
        if (target.maximum === Number.MAX_SAFE_INTEGER) delete target.maximum;
        if (target.minimum === Number.MIN_SAFE_INTEGER) delete target.minimum;
      },
    }) as JsonObject,
  );
}

function parametersOf(schema: EndpointDefinition["params"], place: "path" | "query") {
  if (!schema) return [];
  const converted = jsonSchemaOf(schema, "output");
  const properties = (converted.properties ?? {}) as Record<string, JsonObject>;
  return Object.entries(schema.shape).map(([name, field]) => {
    const { description, ...rest } = properties[name] ?? {};
    return {
      name,
      in: place,
      required: place === "path" || !(field as z.ZodType).safeParse(undefined).success,
      ...(typeof description === "string" ? { description } : {}),
      schema: rest,
    };
  });
}

function operationOf(endpoint: EndpointDefinition) {
  const permission = mcpScopeDetails[endpoint.scope];
  const status = String(endpoint.status ?? 200);
  return {
    operationId: endpoint.operationId,
    tags: [endpoint.tag],
    summary: endpoint.summary,
    description: `${endpoint.description}\n\nNeeds the permission “${permission.title}” (\`${endpoint.scope}\`).`,
    parameters: [
      ...parametersOf(endpoint.params, "path"),
      ...parametersOf(endpoint.query, "query"),
    ],
    ...(endpoint.body
      ? {
          requestBody: {
            required: !endpoint.body.safeParse({}).success,
            content: { "application/json": { schema: jsonSchemaOf(endpoint.body, "input") } },
          },
        }
      : {}),
    responses: {
      [status]: {
        description: status === "201" ? "Created." : "OK.",
        content: { "application/json": { schema: jsonSchemaOf(endpoint.response, "output") } },
      },
      "4XX": { $ref: "#/components/responses/Error" },
    },
  };
}

function buildDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of endpoints) {
    paths[endpoint.path] = {
      ...paths[endpoint.path],
      [endpoint.method.toLowerCase()]: operationOf(endpoint),
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "ChainOS API",
      version: "1.0.0",
      description:
        "Manage and run ChainOS workflows from your own code. Create an API key in the app under Settings, API keys, and send it as a Bearer token.",
    },
    servers: [{ url: new URL("/api/v1", env.BETTER_AUTH_URL).toString() }],
    tags: apiTags.map((name) => ({ name })),
    security: [{ bearerAuth: [] }, { apiKeyHeader: [] }],
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: "http", scheme: "bearer", description: "Your API key." },
        apiKeyHeader: { type: "apiKey", in: "header", name: "X-API-Key" },
      },
      responses: {
        Error: {
          description:
            "The request was refused. 400 not valid, 401 no valid key, 402 run limit reached, 403 missing permission, 404 not found or outside this key's projects, 409 the workflow changed, 422 a rule was broken.",
          content: { "application/json": { schema: { $ref: componentRef("Error") } } },
        },
      },
      schemas: {
        [jsonValueName]: { description: "Any JSON value." },
        ...Object.fromEntries(
          [...namedSchemas].map(([schema, name]) => [
            name,
            jsonSchemaOf(schema as z.ZodType, "output", true),
          ]),
        ),
      },
    },
  };
}

let document: ReturnType<typeof buildDocument> | undefined;

export function openApiDocument() {
  document ??= buildDocument();
  return document;
}
