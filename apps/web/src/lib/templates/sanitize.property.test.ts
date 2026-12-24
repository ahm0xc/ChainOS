import { expect, test } from "bun:test";

import type { WorkflowGraph } from "@repo/engine/graph";
import { installs, installedPluginField, nodeDefinitions } from "@repo/engine/registry";
import * as fc from "fast-check";

import {
  fromTemplateGraph,
  prepareImportedTemplate,
  requirementsOfTemplateGraph,
  toTemplateGraph,
} from "./sanitize";

const installable = nodeDefinitions.filter((definition) => definition.install);
const kinds = installs.map((item) => ({ plugin: item.plugin.id, type: item.name }));

const graphAndInstalls = fc
  .uniqueArray(fc.integer({ min: 0, max: kinds.length - 1 }), { minLength: 1, maxLength: 6 })
  .chain((picked) => {
    const available = picked.flatMap((index) => [
      { id: `install-${index}-a`, ...kinds[index]! },
      { id: `install-${index}-b`, ...kinds[index]! },
    ]);
    const usable = installable.filter((definition) =>
      available.some(
        (item) => item.plugin === definition.plugin.id && item.type === definition.install!.name,
      ),
    );
    const node = fc.oneof(
      ...(usable.length > 0
        ? [
            fc
              .record({
                definition: fc.constantFrom(...usable),
                which: fc.constantFrom("a", "b", ""),
                secret: fc.constantFrom("", "{{ secrets.API_KEY }}", "{{ secrets['OTHER'] }}"),
              })
              .map(({ definition, which, secret }) => ({
                type: definition.type,
                config: {
                  note: secret,
                  [installedPluginField]:
                    available.find(
                      (item) =>
                        item.plugin === definition.plugin.id &&
                        item.type === definition.install!.name &&
                        item.id.endsWith(`-${which}`),
                    )?.id ?? "",
                },
              })),
          ]
        : []),
      fc.constant({ type: "run_workflow", config: { workflowId: "someone-elses" } }),
      fc.constant({ type: "code", config: { code: "return secrets.TOKEN" } }),
    );
    return fc.array(node, { maxLength: 12 }).map((nodes) => ({
      available,
      graph: {
        nodes: nodes.map((item, index) => ({
          ...item,
          id: `n${index}`,
          key: `node_${index}`,
          position: { x: 0, y: 0 },
          onError: "stop" as const,
        })),
        edges: [],
      } as WorkflowGraph,
    }));
  });

test("a template holds no id of the project it came from", () => {
  fc.assert(
    fc.property(graphAndInstalls, ({ graph, available }) => {
      const text = JSON.stringify(toTemplateGraph(graph, available).graph);
      for (const install of available) expect(text).not.toContain(install.id);
      expect(text).not.toContain("someone-elses");
    }),
  );
});

test("different installed plugins get different slots, and the same one keeps its slot", () => {
  fc.assert(
    fc.property(graphAndInstalls, ({ graph, available }) => {
      const template = toTemplateGraph(graph, available).graph;
      const slotOf = new Map<unknown, unknown>();
      graph.nodes.forEach((node, index) => {
        const id = node.config[installedPluginField];
        if (!id) return;
        const slot = template.nodes[index]!.config[installedPluginField];
        expect(slotOf.get(id) ?? slot).toBe(slot!);
        slotOf.set(id, slot);
      });
      expect(new Set(slotOf.values()).size).toBe(slotOf.size);
    }),
  );
});

test("what a template says it needs is what an importer reads from it", () => {
  fc.assert(
    fc.property(graphAndInstalls, ({ graph, available }) => {
      const template = toTemplateGraph(graph, available);
      expect(requirementsOfTemplateGraph(template.graph)).toEqual(template.requirements);
      const imported = prepareImportedTemplate(template.graph);
      expect(imported.graph).toEqual(template.graph);
      expect(prepareImportedTemplate(imported.graph)).toEqual(imported);
    }),
  );
});

test("importing only ever fills in a plugin of the right kind", () => {
  fc.assert(
    fc.property(graphAndInstalls, ({ graph, available }) => {
      const targets = available
        .filter((item) => item.id.endsWith("-a"))
        .map((item) => ({ ...item, id: `mine-${item.id}` }));
      const imported = fromTemplateGraph(toTemplateGraph(graph, available).graph, targets);
      imported.nodes.forEach((node) => {
        const id = node.config[installedPluginField];
        if (!id) return;
        const target = targets.find((item) => item.id === id);
        const install = installable.find((item) => item.type === node.type)!;
        expect(target).toMatchObject({
          plugin: install.plugin.id,
          type: install.install!.name,
        });
      });
    }),
  );
});
