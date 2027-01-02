import { describe, expect, test } from "bun:test";

import { describeN8nTemplate, n8nTemplateId, parseN8nTemplate } from "./n8n";

function templateOf(nodes: unknown[], connections: unknown = {}) {
  return parseN8nTemplate(
    JSON.stringify({
      workflow: {
        id: 1954,
        name: "AI agent chat",
        description: "Chats with an agent.",
        workflow: { nodes, connections },
      },
    }),
  );
}

describe("n8nTemplateId", () => {
  test("reads the id from n8n links and bare ids", () => {
    expect(n8nTemplateId("https://n8n.io/workflows/1954-ai-agent-chat/")).toBe("1954");
    expect(n8nTemplateId(" https://n8n.io/workflows/1954?utm=x ")).toBe("1954");
    expect(n8nTemplateId("https://api.n8n.io/api/templates/workflows/1954")).toBe("1954");
    expect(n8nTemplateId("https://acme.app.n8n.cloud/templates/1954")).toBe("1954");
    expect(n8nTemplateId("1954")).toBe("1954");
  });

  test("rejects anything that is not an n8n template link", () => {
    expect(n8nTemplateId("https://example.com/workflows/1954")).toBeNull();
    expect(n8nTemplateId("https://evil-n8n.io/workflows/1954")).toBeNull();
    expect(n8nTemplateId("http://n8n.io/workflows/1954")).toBeNull();
    expect(n8nTemplateId("https://n8n.io/workflows/")).toBeNull();
    expect(n8nTemplateId("https://n8n.io/workflows/ai-agent-chat")).toBeNull();
    expect(n8nTemplateId("ai agent chat")).toBeNull();
  });
});

describe("describeN8nTemplate", () => {
  test("lists steps, connections with their output, and sticky notes without credentials", () => {
    const described = describeN8nTemplate(
      templateOf(
        [
          { name: "If", type: "n8n-nodes-base.if", parameters: { value: 1 }, position: [0, 0] },
          {
            name: "Slack",
            type: "n8n-nodes-base.slack",
            parameters: { text: "hi" },
            credentials: { slackApi: { id: "secret-id", name: "My Slack" } },
          },
          { name: "Model", type: "lmChatOpenAi", disabled: true },
          { name: "Note", type: "n8n-nodes-base.stickyNote", parameters: { content: " Read me " } },
        ],
        {
          If: { main: [null, [{ node: "Slack", type: "main", index: 0 }]] },
          Model: { ai_languageModel: [[{ node: "Slack", type: "ai_languageModel", index: 0 }]] },
        },
      ),
    );
    expect(described).toMatchObject({
      id: 1954,
      name: "AI agent chat",
      nodes: [
        { name: "If", type: "n8n-nodes-base.if", parameters: { value: 1 } },
        { name: "Slack", parameters: { text: "hi" }, credentialTypes: ["slackApi"] },
        { name: "Model", parameters: {}, disabled: true },
      ],
      connections: [
        { from: "If", output: 1, to: "Slack" },
        { from: "Model", output: 0, to: "Slack", kind: "ai_languageModel" },
      ],
      stickyNotes: ["Read me"],
    });
    expect(JSON.stringify(described)).not.toContain("secret-id");
    expect(JSON.stringify(described)).not.toContain("My Slack");
    expect(described).not.toHaveProperty("cutNodes");
  });

  test("shortens long parameters and returns them in full when the node is asked for", () => {
    const template = templateOf([
      { name: "Code", type: "n8n-nodes-base.code", parameters: { jsCode: "x".repeat(20_000) } },
      { name: "Set", type: "n8n-nodes-base.set", parameters: { a: 1 } },
    ]);
    const overview = describeN8nTemplate(template);
    expect(overview.cutNodes).toEqual(["Code"]);
    expect(JSON.stringify(overview).length).toBeLessThan(10_000);

    const one = describeN8nTemplate(template, ["Set", "Missing"]);
    expect(one.nodes).toEqual([{ name: "Set", type: "n8n-nodes-base.set", parameters: { a: 1 } }]);
    expect(one).toMatchObject({ unknownNodes: ["Missing"] });
    expect(one).not.toHaveProperty("connections");
  });

  test("keeps a large template within the result budget", () => {
    const nodes = Array.from({ length: 120 }, (_, index) => ({
      name: `Node ${index}`,
      type: "n8n-nodes-base.httpRequest",
      parameters: { body: "y".repeat(5000) },
    }));
    expect(JSON.stringify(describeN8nTemplate(templateOf(nodes))).length).toBeLessThan(60_000);
  });
});

describe("parseN8nTemplate", () => {
  test("rejects a response that is not a template", () => {
    expect(() => parseN8nTemplate("<html>")).toThrow("could not be read");
    expect(() => parseN8nTemplate('{"workflow":{"id":1}}')).toThrow("could not be read");
  });
});
