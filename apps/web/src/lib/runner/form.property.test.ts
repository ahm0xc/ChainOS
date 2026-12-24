import { expect, test } from "bun:test";

import * as fc from "fast-check";

import type { FormField } from "./form";
import "./test-database";

const { fieldsOf, formFieldTypes, valuesPayload } = await import("./form");

const fieldName = fc.oneof(
  fc.constantFrom(...Object.getOwnPropertyNames(Object.prototype)),
  fc.stringMatching(/^ ?[A-Za-z_]\w{0,8} ?$/),
);
const option = fc.stringMatching(/^ ?[A-Za-z]{1,5} ?$/);
const field: fc.Arbitrary<FormField> = fc.record({
  id: fc.string(),
  label: fc.string(),
  name: fieldName,
  type: fc.constantFrom(...formFieldTypes),
  required: fc.boolean(),
  placeholder: fc.constant(""),
  options: fc.array(option, { minLength: 1, maxLength: 4 }),
});
const fields = fc
  .uniqueArray(field, { selector: (item) => item.name.trim(), maxLength: 8 })
  .map((items) => fieldsOf({ fields: items }));

function answerFor(item: FormField) {
  if (item.type === "checkbox") return true;
  if (item.type === "email") return "sam@example.com";
  if (item.type === "number") return " 42 ";
  if (item.type === "select") return item.options.at(-1)!;
  return "Some text";
}

test("an empty submission is refused for exactly the required fields", () => {
  fc.assert(
    fc.property(fields, (items) => {
      const errors: Record<string, string> = {};
      const payload = valuesPayload(items, {}, errors);
      const required = items.filter((item) => item.required).map((item) => item.name);
      expect(Object.keys(errors).sort()).toEqual(required.sort());
      expect(payload === null).toBe(required.length > 0);
    }),
    { numRuns: 1000 },
  );
});

test("a form that is filled in is accepted, with every option of a dropdown allowed", () => {
  fc.assert(
    fc.property(fields, (items) => {
      const values = Object.fromEntries(items.map((item) => [item.name, answerFor(item)]));
      const errors: Record<string, string> = {};
      const payload = valuesPayload(items, values, errors);
      expect(errors).toEqual({});
      expect(Object.keys(payload!).sort()).toEqual(items.map((item) => item.name).sort());
    }),
    { numRuns: 1000 },
  );
});

test("only fields of the form reach the workflow", () => {
  fc.assert(
    fc.property(fields, fc.dictionary(fc.string(), fc.jsonValue()), (items, values) => {
      const payload = valuesPayload(items, values, {});
      const names = new Set(items.map((item) => item.name));
      for (const key of Object.keys(payload ?? {})) expect(names.has(key)).toBe(true);
    }),
  );
});
