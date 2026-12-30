import { z } from "zod";

import { combinators, conditionsSchema } from "../../conditions.ts";

export const maxSwitchOutputs = 20;

const conditionOptions = {
  caseSensitive: z.enum(["yes", "no"]).default("yes"),
  looseTypes: z.enum(["yes", "no"]).default("no"),
};

export const ifConfigSchema = z.object({
  mode: z.enum(["expression", "conditions"]).default("expression"),
  condition: z.string().default(""),
  combinator: z.enum(combinators).default("and"),
  conditions: conditionsSchema,
  ...conditionOptions,
});

export const switchRuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().default(""),
  combinator: z.enum(combinators).default("and"),
  conditions: conditionsSchema,
});

export const switchConfigSchema = z.object({
  mode: z.enum(["value", "rules", "expression"]).default("value"),
  value: z.string().default(""),
  cases: z
    .array(z.object({ id: z.string().min(1), value: z.string() }))
    .max(maxSwitchOutputs)
    .default([]),
  rules: z.array(switchRuleSchema).max(maxSwitchOutputs).default([]),
  output: z.string().default(""),
  outputCount: z.coerce.number().int().min(1).max(maxSwitchOutputs).catch(2),
  fallback: z.enum(["default", "none"]).default("default"),
  matching: z.enum(["first", "all"]).default("first"),
  ...conditionOptions,
});

export const loopConfigSchema = z.object({
  mode: z.enum(["items", "until"]).default("items"),
  items: z.string().default(""),
  batchSize: z.coerce.string().default("1"),
  until: z.string().default(""),
  maxPasses: z.coerce.string().default("100"),
});

export const stopLoopConfigSchema = z.object({});
