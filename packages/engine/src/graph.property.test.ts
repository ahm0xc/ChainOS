import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { renameKeyReferences } from "./graph.ts";

const key = fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,6}$/);
const reads = [
  (name: string) => `nodes.${name}`,
  (name: string) => `nodes?.${name}`,
  (name: string) => `nodes .${name}`,
  (name: string) => `nodes\n  ?.${name}`,
  (name: string) => `nodes["${name}"]`,
  (name: string) => `nodes['${name}']`,
  (name: string) => `nodes[ \`${name}\` ]`,
  (name: string) => `nodes?.['${name}']`,
];
const read = fc.constantFrom(...reads);
const before = fc.constantFrom("", "(", "...", "!", "1 + ", "[", "{{ ");
const after = fc.constantFrom("", ".body", "?.body", "[0]", ")", " }}", " + 1", ".nodes");

function evaluate(expression: string, nodes: Record<string, unknown>) {
  return new Function("nodes", `return ${expression}`)(nodes) as unknown;
}

test("a renamed node is still read by every expression that read it", () => {
  fc.assert(
    fc.property(key, key, read, before, after, (previous, next, write, start, end) => {
      const text = `${start}${write(previous)}${end}`;
      const renamed = renameKeyReferences({ list: [{ text }] }, previous, next);
      expect(renamed).toEqual({ list: [{ text: `${start}${write(next)}${end}` }] });
      expect(evaluate(write(next), { [next]: 1 })).toBe(1);
    }),
    { numRuns: 1000 },
  );
});

test("a node with another name, or a nodes field of something else, is left alone", () => {
  const suffix = fc.stringMatching(/^[A-Za-z0-9_$]{1,3}$/);
  const owner = fc.constantFrom("trigger.", "trigger?.", "item.body.", "my", "$");
  fc.assert(
    fc.property(key, key, read, suffix, owner, (previous, next, write, extra, prefix) => {
      const text = `${write(previous + extra)} ${prefix}${write(previous)}`;
      expect(renameKeyReferences({ text }, previous, next)).toEqual({ text });
    }),
    { numRuns: 1000 },
  );
});

test("a reference on the line after a comment is renamed, whatever the comment ends with", () => {
  const ending = fc.constantFrom("", ".", "...", ". ", "trigger.");
  const lineBreak = fc.constantFrom("\n", "\r\n", "\n  ", "\n\n");
  fc.assert(
    fc.property(key, key, read, ending, lineBreak, (previous, next, write, end, gap) => {
      const code = (name: string) => `// Go over the results${end}${gap}${write(name)}`;
      const renamed = renameKeyReferences({ code: code(previous) }, previous, next);
      expect(renamed).toEqual({ code: code(next) });
    }),
    { numRuns: 1000 },
  );
});

test("a sentence that ends in nodes is left alone", () => {
  const gap = fc.constantFrom(" ", "\n", "  ", "\r\n");
  fc.assert(
    fc.property(key, key, gap, (previous, next, space) => {
      const text = `We restarted the nodes.${space}${previous} is fine.`;
      expect(renameKeyReferences({ text }, previous, next)).toEqual({ text });
    }),
  );
});

test("renaming to an unused name and back changes nothing", () => {
  fc.assert(
    fc.property(key, fc.array(fc.tuple(read, key)), fc.string(), (previous, written, noise) => {
      const text = `${written.map(([write, name]) => write(name)).join(" ")} ${noise}`;
      const unused = "unused_name";
      const there = renameKeyReferences({ text }, previous, unused);
      expect(renameKeyReferences(there, unused, previous)).toEqual({ text });
    }),
    { numRuns: 1000 },
  );
});
