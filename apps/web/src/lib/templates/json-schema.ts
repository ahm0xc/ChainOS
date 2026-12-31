import { z } from "zod";

import { templatePayloadSchema, workflowFilePayloadSchema } from "./schemas";

const fileSchemas = {
  workflow: {
    schema: workflowFilePayloadSchema,
    title: "ChainOS workflow file",
    description:
      "A workflow exported from ChainOS. It holds the workflow name, its graph and what it needs. It never holds credentials, secret values or run history.",
  },
  template: {
    schema: templatePayloadSchema,
    title: "ChainOS template file",
    description:
      "A template exported from ChainOS. It holds the template details, its graph and what it needs. It never holds credentials, secret values or run history.",
  },
} as const;

export type FileSchemaKind = keyof typeof fileSchemas;

export const fileSchemaVersion = 1;

export function fileSchemaPathOf(kind: FileSchemaKind) {
  return `/schema/${kind}/v${fileSchemaVersion}.json`;
}

export function fileSchemaUrlOf(kind: FileSchemaKind) {
  return `https://chainos.run${fileSchemaPathOf(kind)}`;
}

export function fileJsonSchemaOf(kind: FileSchemaKind) {
  const { schema, title, description } = fileSchemas[kind];
  const generated = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" });
  return {
    ...generated,
    $id: fileSchemaUrlOf(kind),
    title,
    description,
    properties: {
      $schema: { type: "string", description: "The address of this schema." },
      ...generated.properties,
    },
  };
}

export function fileSchemaResponse(kind: FileSchemaKind) {
  return Response.json(fileJsonSchemaOf(kind), {
    headers: {
      "Content-Type": "application/schema+json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export function latestFileSchemaRedirect(kind: FileSchemaKind) {
  return new Response(null, {
    status: 307,
    headers: { Location: fileSchemaPathOf(kind), "Access-Control-Allow-Origin": "*" },
  });
}
