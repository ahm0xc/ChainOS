import type { z } from "zod";

import type { ApiKeyScope } from "~/lib/api-keys/schemas";

import type { ApiContext } from "./context";

type ObjectSchema = z.ZodObject<z.ZodRawShape>;

export const apiMethods = ["GET", "POST", "PATCH", "DELETE"] as const;

export type ApiMethod = (typeof apiMethods)[number];

export const apiTags = ["Projects", "Workflows", "Runs"] as const;

export type EndpointDefinition<
  Params extends ObjectSchema = ObjectSchema,
  Query extends ObjectSchema = ObjectSchema,
  Body extends ObjectSchema = ObjectSchema,
> = {
  method: ApiMethod;
  path: string;
  operationId: string;
  tag: (typeof apiTags)[number];
  summary: string;
  description: string;
  scope: ApiKeyScope;
  params?: Params;
  query?: Query;
  body?: Body;
  status?: 200 | 201;
  response: z.ZodType;
  run: (
    context: ApiContext,
    input: { params: z.infer<Params>; query: z.infer<Query>; body: z.infer<Body> },
  ) => Promise<unknown>;
};

export function defineEndpoint<
  Params extends ObjectSchema,
  Query extends ObjectSchema,
  Body extends ObjectSchema,
>(definition: EndpointDefinition<Params, Query, Body>) {
  return definition as unknown as EndpointDefinition;
}
