import { expect, test } from "bun:test";

import * as fc from "fast-check";

import { isEnclosed, isInside, overlaps } from "./annotations";
import type { Rect } from "./annotations";
import { tidyLayout } from "./tidy-layout";
import type { Box } from "./tidy-layout";

const position = fc.record({
  x: fc.integer({ min: -2000, max: 2000 }),
  y: fc.integer({ min: -2000, max: 2000 }),
});

const canvas = fc
  .record({
    nodes: fc.array(position, { maxLength: 12 }),
    sections: fc.array(
      fc.record({
        at: position,
        width: fc.integer({ min: 100, max: 1500 }),
        height: fc.integer({ min: 100, max: 1500 }),
      }),
      { maxLength: 5 },
    ),
    notes: fc.array(position, { maxLength: 5 }),
    links: fc.array(fc.tuple(fc.nat(11), fc.nat(11)), { maxLength: 20 }),
  })
  .map((input) => ({
    nodes: input.nodes.map((at, index): Box => ({
      id: `n${index}`,
      ...at,
      width: 224,
      height: 56,
    })),
    sections: input.sections.map(({ at, width, height }, index): Box => ({
      id: `s${index}`,
      ...at,
      width,
      height,
    })),
    notes: input.notes.map((at, index): Box => ({
      id: `t${index}`,
      ...at,
      width: 240,
      height: 160,
    })),
    links: input.links
      .map(([a, b]) => [Math.min(a, b), Math.max(a, b)] as const)
      .filter(([a, b]) => a !== b && b < input.nodes.length)
      .map(([a, b]) => ({ source: `n${a}`, target: `n${b}` })),
  }));

function placed(boxes: Box[], at: Map<string, { x: number; y: number }>) {
  return boxes.map((box): Rect => ({ ...box, ...at.get(box.id)! }));
}

test("everything is placed on whole coordinates, and no two nodes overlap", () => {
  fc.assert(
    fc.property(canvas, (input) => {
      const result = tidyLayout(input);
      expect(result.nodes.size).toBe(input.nodes.length);
      expect(result.sections.size).toBe(input.sections.length);
      expect(result.notes.size).toBe(input.notes.length);
      const all = [...result.nodes.values(), ...result.notes.values(), ...result.sections.values()];
      for (const item of all) {
        expect(Number.isInteger(item.x) && Number.isInteger(item.y)).toBe(true);
      }
      const nodes = placed(input.nodes, result.nodes);
      nodes.forEach((node, index) => {
        for (const other of nodes.slice(index + 1)) expect(overlaps(node, other)).toBe(false);
      });
    }),
    { numRuns: 500 },
  );
});

test("a node stays inside the sections it was in", () => {
  fc.assert(
    fc.property(canvas, (input) => {
      const result = tidyLayout(input);
      const nodes = placed(input.nodes, result.nodes);
      input.nodes.forEach((node, index) => {
        const around = input.sections.filter((section) => isInside(node, section));
        const area = Math.min(...around.map((section) => section.width * section.height));
        const smallest = around.filter((section) => section.width * section.height === area);
        if (smallest.length === 0) return;
        const frames = smallest.map((section) => result.sections.get(section.id)!);
        expect(frames.some((frame) => isEnclosed(nodes[index]!, frame))).toBe(true);
      });
    }),
    { numRuns: 500 },
  );
});

test("a node is placed to the right of every node that leads to it", () => {
  fc.assert(
    fc.property(canvas, (input) => {
      const { nodes } = tidyLayout({ ...input, sections: [], notes: [] });
      for (const link of input.links) {
        expect(nodes.get(link.source)!.x).toBeLessThan(nodes.get(link.target)!.x);
      }
    }),
    { numRuns: 500 },
  );
});
