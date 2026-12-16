import { describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "../../graph.ts";
import { validateGraph } from "../../validate.ts";
import { defaultConfigOf } from "../registry.ts";
import { formNodesOf, nodeOf, registry, webhookNodesOf } from "../registry.ts";
import { coreConfigSchemas } from "./schemas.ts";

function graphWith(config: Record<string, JsonValue>): WorkflowGraph {
  const trigger: GraphNode = {
    id: "form_1",
    type: "form_trigger",
    key: "form_1",
    position: { x: 0, y: 0 },
    config,
    onError: "stop",
  };
  return { nodes: [trigger], edges: [] };
}

function field(patch: Record<string, JsonValue> = {}) {
  return { id: "f1", label: "Email", name: "email", required: true, ...patch };
}

describe("form_trigger config", () => {
  test("fills in the defaults", () => {
    expect(defaultConfigOf("form_trigger")).toEqual({
      title: "Submit a response",
      description: "",
      fields: [],
      completionTitle: "Thank you",
      completionMessage: "Your response has been recorded.",
      redirectUrl: "",
    });
  });

  test("parses fields and applies their defaults", () => {
    const config = coreConfigSchemas.form_trigger.parse({
      fields: [{ id: "f1", label: "Email", name: "email" }],
    });
    expect(config.fields).toEqual([
      {
        id: "f1",
        label: "Email",
        name: "email",
        type: "text",
        required: false,
        placeholder: "",
        options: [],
      },
    ]);
  });
});

describe("form_trigger validation", () => {
  function issueWith(config: Record<string, JsonValue>) {
    return validateGraph(graphWith(config)).find((issue) => issue.nodeId === "form_1")?.message;
  }

  test("accepts a valid form", () => {
    expect(
      issueWith({
        title: "Contact us",
        fields: [field(), field({ id: "f2", name: "message" })],
        redirectUrl: "https://example.com/thanks",
      }),
    ).toBeUndefined();
  });

  test("rejects a field name with surrounding spaces", () => {
    expect(issueWith({ fields: [field({ name: " email " })] })).toContain("space");
  });

  test("rejects reserved field names", () => {
    expect(issueWith({ fields: [field({ name: "__proto__" })] })).toContain("reserved");
    expect(issueWith({ fields: [field({ name: "constructor" })] })).toContain("reserved");
  });

  test("rejects a missing field name", () => {
    expect(issueWith({ fields: [field({ name: "" })] })).toContain("name");
  });

  test("rejects an invalid field name", () => {
    expect(issueWith({ fields: [field({ name: "1 email" })] })).toContain("not valid");
  });

  test("rejects two fields sharing a name", () => {
    expect(issueWith({ fields: [field(), field({ id: "f2", name: "email" })] })).toContain(
      "share the name email",
    );
  });

  test("rejects a redirect URL that is not http", () => {
    expect(issueWith({ redirectUrl: "ftp://example.com" })).toContain("http:// or https://");
  });

  test("ignores a non-array fields value", () => {
    expect(issueWith({ fields: "nope" })).toBeUndefined();
  });
});

describe("form_trigger registration", () => {
  test("registers as a form-kind trigger with no webhook spec", () => {
    const definition = nodeOf("form_trigger");
    expect(definition?.isTrigger).toBe(true);
    expect(definition?.trigger?.kind).toBe("form");
    expect(definition?.trigger?.webhook).toBeNull();
  });

  test("formNodesOf finds form nodes and only form nodes", () => {
    const graph = graphWith({});
    const webhook: GraphNode = {
      id: "hook_1",
      type: "webhook_trigger",
      key: "hook_1",
      position: { x: 100, y: 0 },
      config: {},
      onError: "stop",
    };
    graph.nodes.push(webhook);
    expect(formNodesOf(graph).map((node) => node.id)).toEqual(["form_1"]);
    expect(webhookNodesOf(graph).map((node) => node.id)).toEqual(["hook_1"]);
  });

  test("the built-in registry includes the form trigger", () => {
    expect(registry.nodeOf("form_trigger")?.label).toBe("Form Trigger");
  });
});
