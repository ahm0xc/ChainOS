import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../graph.ts";
import { installOf, installs, nodeDefinitions } from "./registry.ts";
import { nodePermissionsOf, permissionLabelOf, setupOf } from "./setup.ts";

function installFor(plugin: string, name: string) {
  const install = installOf(plugin, name);
  if (!install) throw new Error(`${plugin}.${name} is not registered.`);
  return install;
}

function labelsFor(
  plugin: string,
  name: string,
  nodes?: { type: string; config?: Record<string, JsonValue> }[],
) {
  const setup = setupOf(
    installFor(plugin, name),
    nodes?.map((node) => ({ type: node.type, config: node.config ?? {} })),
  );
  return setup.permissions.map(permissionLabelOf);
}

function linkOf(plugin: string, name: string, types?: string[]) {
  const setup = setupOf(
    installFor(plugin, name),
    types?.map((type) => ({ type, config: {} })),
  );
  const link = setup.steps[0]?.link;
  if (!link) throw new Error("The first step has no link.");
  return new URL(link.url);
}

describe("setup guides", () => {
  test("every install has steps with secure links", () => {
    for (const install of installs) {
      const { steps } = setupOf(install);
      expect(steps.length).toBeGreaterThan(0);
      for (const step of steps) {
        if (step.link) expect(new URL(step.link.url).protocol).toBe("https:");
      }
    }
  });

  test("permissions are shown whenever there are any", () => {
    for (const install of installs) {
      const { steps, permissions } = setupOf(install);
      expect([
        install.plugin.id,
        install.name,
        steps.some((step) => step.showsPermissions),
      ]).toEqual([install.plugin.id, install.name, permissions.length > 0]);
    }
  });

  test("a permission map names every node of its install and nothing else", () => {
    for (const install of installs) {
      const mapped = install.setup.nodes;
      if (!mapped) continue;
      const names = nodeDefinitions
        .filter((node) => node.plugin.id === install.plugin.id)
        .filter((node) => node.install?.name === install.name)
        .map((node) => node.name);
      expect(Object.keys(mapped).sort()).toEqual(names.sort());
    }
  });
});

describe("permissions for a workflow", () => {
  test("only what the nodes use is asked for, and write covers read", () => {
    expect(
      labelsFor("github", "token", [
        { type: "github.event" },
        { type: "github.get_issue" },
        { type: "github.add_comment" },
        { type: "discord.send_webhook_message" },
      ]),
    ).toEqual(["Metadata: Read-only", "Webhooks: Read and write", "Issues: Read and write"]);
  });

  test("merging a pull request needs write access to contents", () => {
    expect(
      nodePermissionsOf(installFor("github", "token"), {
        type: "github.merge_pull_request",
        config: {},
      }),
    ).toEqual([{ name: "Contents", access: "write" }]);
  });

  test("the GitHub link fills in the permissions under the names GitHub uses", () => {
    const url = linkOf("github", "token", ["github.event", "github.list_pull_request_files"]);
    expect(url.searchParams.get("repository_hooks")).toBe("write");
    expect(url.searchParams.get("pull_requests")).toBe("read");
    expect(url.searchParams.has("issues")).toBe(false);
  });

  test("the Slack link carries a manifest with bot and user scopes apart", () => {
    const url = linkOf("slack", "bot", ["slack.add_reaction", "slack.search_messages"]);
    const manifest = JSON.parse(url.searchParams.get("manifest_json") ?? "");
    expect(manifest.oauth_config.scopes).toEqual({
      bot: ["reactions:write", "channels:read", "groups:read"],
      user: ["search:read"],
    });
  });

  test("a Slack channel ID needs no channel lookup", () => {
    const type = "slack.send_message";
    expect(labelsFor("slack", "bot", [{ type, config: { channel: "C0123456789" } }])).toEqual([
      "chat:write",
    ]);
    expect(labelsFor("slack", "bot", [{ type, config: { channel: "#general" } }])).toEqual([
      "chat:write",
      "channels:read",
      "groups:read",
    ]);
  });

  test("Shopify scopes follow the chosen event", () => {
    const type = "shopify.event";
    expect(labelsFor("shopify", "store", [{ type, config: { event: "product_updated" } }])).toEqual(
      ["read_products"],
    );
    expect(labelsFor("shopify", "store", [{ type, config: { event: "custom" } }])).toEqual([]);
  });
});
