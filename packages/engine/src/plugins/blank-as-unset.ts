import { z } from "zod";

export function blankAsUnset<TSchema extends z.ZodType>(schema: TSchema) {
  return z.preprocess(
    (value) => (value === null || (typeof value === "string" && !value.trim()) ? undefined : value),
    schema,
  );
}
