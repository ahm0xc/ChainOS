import { describe, expect, test } from "bun:test";

import { executeWorkflow } from "../../execute.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import type { FileValue } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import type { JsonRecord } from "./api.ts";
import { blocksFromMarkdown, blocksFromText, plainRichText, richTextOf } from "./blocks.ts";
import { filterFromPairs, sortsFromPairs } from "./filters.ts";
import { idOf } from "./input.ts";
import { propertiesOf, propertyOf, propertyValueOf, schemaOf } from "./properties.ts";
import { signatureOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

const pageId = "b4eeb113-e118-403a-a450-af65ac25f0b9";

const sourceId = "11111111-2222-4333-8444-555555555555";

const databaseId = "0fe2f7de-558b-471e-ab07-e9d871cdf4a9";

const api = "https://api.notion.com/v1";

const install: InstallValues = { token: "ntn_abc" };

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const downloads: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    downloads,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async (input: PluginHttpRequest, described: { name: string }) => {
        downloads.push(input);
        const file: FileValue = {
          name: described.name,
          mimeType: "application/pdf",
          size: 3,
          base64: "YWJj",
        };
        return { status: 200, headers: {}, body: "", file };
      },
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests, downloads } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests, downloads };
}

const schemaSource = {
  object: "data_source",
  id: sourceId,
  title: [{ plain_text: "Tasks" }],
  parent: { type: "database_id", database_id: databaseId },
  properties: {
    Name: { id: "title", type: "title", title: {} },
    Status: { id: "s1", type: "status", status: {} },
    Tags: { id: "t1", type: "multi_select", multi_select: {} },
    Points: { id: "p1", type: "number", number: {} },
    Done: { id: "d1", type: "checkbox", checkbox: {} },
    Due: { id: "u1", type: "date", date: {} },
    Owner: { id: "o1", type: "people", people: {} },
    Related: { id: "r1", type: "relation", relation: {} },
    Attachments: { id: "a1", type: "files", files: {} },
    Link: { id: "l1", type: "url", url: {} },
    Notes: { id: "n1", type: "rich_text", rich_text: {} },
    Score: { id: "f1", type: "formula", formula: {} },
  },
};

const schema = schemaOf(schemaSource.properties);

const noLookup = async (email: string) => {
  throw new Error(`unexpected lookup of ${email}`);
};

function pageOf(properties: Record<string, JsonValue> = {}) {
  return {
    object: "page",
    id: pageId,
    url: "https://www.notion.so/Write-docs-b4eeb113e118403aa450af65ac25f0b9",
    created_time: "2026-12-01T00:00:00.000Z",
    last_edited_time: "2026-12-02T00:00:00.000Z",
    in_trash: false,
    icon: { type: "emoji", emoji: "📝" },
    parent: { type: "data_source_id", data_source_id: sourceId, database_id: databaseId },
    properties: {
      Name: {
        id: "title",
        type: "title",
        title: [{ plain_text: "Write " }, { plain_text: "docs" }],
      },
      Status: { id: "s1", type: "status", status: { name: "In progress" } },
      ...properties,
    },
  };
}

describe("notion plugin", () => {
  test("is registered with its hosts, installs and nodes", () => {
    const plugin = plugins.find((item) => item.id === "notion");
    expect(plugin?.hosts).toContain("api.notion.com");
    expect(installOf("notion", "token")).not.toBeNull();
    expect(installOf("notion", "webhook")).not.toBeNull();
    expect(nodeOf("notion.event")?.isTrigger).toBe(true);
    expect(nodeOf("notion.event")?.install?.name).toBe("webhook");
    const actions = [
      "append_blocks",
      "get_blocks",
      "get_block_markdown",
      "get_data_source",
      "search_data_sources",
      "get_database",
      "create_database_page",
      "get_database_page",
      "find_database_pages",
      "update_database_page",
      "create_page",
      "archive_page",
      "search_pages",
      "get_page_markdown",
      "update_page_markdown",
      "get_user",
      "get_users",
    ];
    for (const name of actions) expect(nodeOf(`notion.${name}`)?.install?.name).toBe("token");
  });

  test("the install test names the workspace and sends the Notion headers", async () => {
    const { http, requests } = fakeHttp([
      { body: { object: "user", type: "bot", name: "Chainos", bot: { workspace_name: "Acme" } } },
    ]);
    const check = installOf("notion", "token")?.test;
    expect(await check?.({ values: { token: "Bearer ntn_abc" }, http, net: noNet })).toBe(
      "Connected to Acme as Chainos.",
    );
    expect(requests[0]).toEqual({
      url: `${api}/users/me`,
      headers: { Authorization: "Bearer ntn_abc", "Notion-Version": "2026-03-11" },
      failOnErrorStatus: false,
    });
  });

  test("an ID can be a link, a peeked page, a block hash or a bare ID", () => {
    expect(
      idOf("https://www.notion.so/acme/Write-docs-b4eeb113e118403aa450af65ac25f0b9?pvs=4", "page"),
    ).toBe(pageId);
    expect(idOf("b4eeb113e118403aa450af65ac25f0b9", "page")).toBe(pageId);
    expect(idOf(pageId.toUpperCase(), "page")).toBe(pageId);
    expect(idOf("https://app.notion.com/p/b4eeb113e118403aa450af65ac25f0b9", "page")).toBe(pageId);
    expect(
      idOf(
        "https://www.notion.so/0fe2f7de558b471eab07e9d871cdf4a9?v=f2d424ba0c404733a3f500c78c881610",
        "database",
      ),
    ).toBe(databaseId);
    expect(
      idOf(
        "https://www.notion.so/Board-0fe2f7de558b471eab07e9d871cdf4a9?p=b4eeb113e118403aa450af65ac25f0b9",
        "page",
      ),
    ).toBe(pageId);
    expect(
      idOf(
        "https://www.notion.so/Doc-0fe2f7de558b471eab07e9d871cdf4a9#b4eeb113e118403aa450af65ac25f0b9",
        "block",
      ),
    ).toBe(pageId);
    expect(() => idOf("hello", "page")).toThrow("is not a Notion page");
    expect(() => idOf("", "page")).toThrow("Enter a page ID or link");
  });

  test("inline markdown becomes annotated rich text and long text is split", () => {
    expect(richTextOf("Hi **bold** and *it* `code` [link](https://x.dev) ~~gone~~")).toEqual([
      { type: "text", text: { content: "Hi " } },
      { type: "text", text: { content: "bold" }, annotations: { bold: true } },
      { type: "text", text: { content: " and " } },
      { type: "text", text: { content: "it" }, annotations: { italic: true } },
      { type: "text", text: { content: " " } },
      { type: "text", text: { content: "code" }, annotations: { code: true } },
      { type: "text", text: { content: " " } },
      { type: "text", text: { content: "link", link: { url: "https://x.dev" } } },
      { type: "text", text: { content: " " } },
      { type: "text", text: { content: "gone" }, annotations: { strikethrough: true } },
    ]);
    expect(richTextOf("snake_case_name")).toEqual([
      { type: "text", text: { content: "snake_case_name" } },
    ]);
    const long = richTextOf("a".repeat(4500));
    expect(long.map((item) => (item.text as { content: string }).content.length)).toEqual([
      2000, 2000, 500,
    ]);
  });

  test("markdown becomes blocks with nested list items", () => {
    const blocks = blocksFromMarkdown(
      [
        "# Title",
        "First line",
        "second line",
        "",
        "- one",
        "  - one.a",
        "- [x] done",
        "1. first",
        "> quoted",
        "---",
        "![Logo](https://x.dev/logo.png)",
        "```ts",
        "const a = 1;",
        "```",
      ].join("\n"),
    );
    expect(blocks.map((block) => block.type)).toEqual([
      "heading_1",
      "paragraph",
      "bulleted_list_item",
      "to_do",
      "numbered_list_item",
      "quote",
      "divider",
      "image",
      "code",
    ]);
    expect(blocks[1]).toEqual({
      object: "block",
      type: "paragraph",
      paragraph: { rich_text: [{ type: "text", text: { content: "First line\nsecond line" } }] },
    });
    expect(blocks[2]).toEqual({
      object: "block",
      type: "bulleted_list_item",
      bulleted_list_item: {
        rich_text: [{ type: "text", text: { content: "one" } }],
        children: [
          {
            object: "block",
            type: "bulleted_list_item",
            bulleted_list_item: { rich_text: [{ type: "text", text: { content: "one.a" } }] },
          },
        ],
      },
    });
    expect(blocks[3]?.to_do).toEqual({
      rich_text: [{ type: "text", text: { content: "done" } }],
      checked: true,
    });
    expect(blocks[7]?.image).toEqual({
      type: "external",
      external: { url: "https://x.dev/logo.png" },
      caption: [{ type: "text", text: { content: "Logo" } }],
    });
    expect(blocks[8]?.code).toEqual({
      rich_text: [{ type: "text", text: { content: "const a = 1;" } }],
      language: "typescript",
    });
  });

  test("text mode makes one block per line", () => {
    expect(blocksFromText("[x] Ship\n[ ] Test\n", "to_do").map((block) => block.to_do)).toEqual([
      { rich_text: [{ type: "text", text: { content: "Ship" } }], checked: true },
      { rich_text: [{ type: "text", text: { content: "Test" } }], checked: false },
    ]);
    expect(blocksFromText("a\nb", "heading_2")).toHaveLength(2);
    expect(blocksFromText("line 1\nline 2", "code")).toHaveLength(1);
    expect(blocksFromText("", "divider")).toEqual([
      { object: "block", type: "divider", divider: {} },
    ]);
  });

  test("property pairs become Notion values from the schema", async () => {
    const lookup = async (email: string) => {
      expect(email).toBe("ada@example.com");
      return "aaaaaaaa-0000-4000-8000-000000000000";
    };
    const properties = await propertiesOf(
      [
        { key: "status", value: "Done" },
        { key: "Tags", value: "urgent, docs" },
        { key: "Points", value: "1,200" },
        { key: "Done", value: "yes" },
        { key: "Due", value: "2026-12-01T09:00/2026-12-02" },
        { key: "Owner", value: "ada@example.com" },
        { key: "Related", value: "https://www.notion.so/b4eeb113e118403aa450af65ac25f0b9" },
        { key: "Attachments", value: "Brief|https://x.dev/brief.pdf" },
        { key: "Link", value: "" },
        { key: "Notes", value: "**hi**" },
      ],
      schema,
      { timeZone: "Europe/Berlin", lookup },
    );
    expect(properties).toEqual({
      Status: { status: { name: "Done" } },
      Tags: { multi_select: [{ name: "urgent" }, { name: "docs" }] },
      Points: { number: 1200 },
      Done: { checkbox: true },
      Due: { date: { start: "2026-12-01T09:00", end: "2026-12-02", time_zone: "Europe/Berlin" } },
      Owner: { people: [{ object: "user", id: "aaaaaaaa-0000-4000-8000-000000000000" }] },
      Related: { relation: [{ id: pageId }] },
      Attachments: {
        files: [{ name: "Brief", type: "external", external: { url: "https://x.dev/brief.pdf" } }],
      },
      Link: { url: null },
      Notes: {
        rich_text: [{ type: "text", text: { content: "hi" }, annotations: { bold: true } }],
      },
    });
    await expect(
      propertiesOf([{ key: "Score", value: "1" }], schema, { timeZone: null, lookup: noLookup }),
    ).rejects.toThrow("Score is a formula property");
    await expect(
      propertiesOf([{ key: "Nope", value: "1" }], schema, { timeZone: null, lookup: noLookup }),
    ).rejects.toThrow("no property called Nope");
    await expect(
      propertiesOf([{ key: "Points", value: "many" }], schema, {
        timeZone: null,
        lookup: noLookup,
      }),
    ).rejects.toThrow("many is not a number");
  });

  test("conditions become a Notion filter and sorts follow the schema", async () => {
    expect(
      await filterFromPairs(
        [
          { key: "Status", value: "equals in_progress" },
          { key: "Points", value: ">= 3" },
          { key: "Due", value: "< 2026-12-31" },
          { key: "Done", value: "equals yes" },
          { key: "Name", value: "contains Write docs" },
          { key: "Notes", value: "is empty" },
          { key: "last edited time", value: "past week" },
          { key: "Owner", value: "contains me" },
        ],
        "all",
        schema,
        noLookup,
      ),
    ).toEqual({
      and: [
        { property: "Status", status: { equals: "in_progress" } },
        { property: "Points", number: { greater_than_or_equal_to: 3 } },
        { property: "Due", date: { before: "2026-12-31" } },
        { property: "Done", checkbox: { equals: true } },
        { property: "Name", rich_text: { contains: "Write docs" } },
        { property: "Notes", rich_text: { is_empty: true } },
        { timestamp: "last_edited_time", last_edited_time: { past_week: {} } },
        { property: "Owner", people: { contains: "me" } },
      ],
    });
    expect(
      await filterFromPairs([{ key: "Tags", value: "contains a" }], "any", schema, noLookup),
    ).toEqual({
      property: "Tags",
      multi_select: { contains: "a" },
    });
    await expect(
      filterFromPairs([{ key: "Done", value: "> 1" }], "all", schema, noLookup),
    ).rejects.toThrow("Done cannot use greater than");
    await expect(
      filterFromPairs([{ key: "Score", value: "= 1" }], "all", schema, noLookup),
    ).rejects.toThrow("Filter (JSON)");
    expect(
      sortsFromPairs(
        [
          { key: "Due", value: "" },
          { key: "created_time", value: "desc" },
        ],
        schema,
      ),
    ).toEqual([
      { property: "Due", direction: "ascending" },
      { timestamp: "created_time", direction: "descending" },
    ]);
  });

  test("get many database pages resolves a database link to its data source and pages on", async () => {
    const { output, requests } = await runAction(
      "notion.find_database_pages",
      {
        dataSource: `https://www.notion.so/${databaseId.replace(/-/g, "")}?v=f2d424ba0c404733a3f500c78c881610`,
        filterMode: "conditions",
        conditions: [{ key: "Status", value: "equals Done" }],
        sorts: [{ key: "Due", value: "descending" }],
        limit: "3",
      },
      [
        { status: 404, body: { object: "error", code: "object_not_found" } },
        {
          body: {
            object: "database",
            id: databaseId,
            data_sources: [{ id: sourceId, name: "Tasks" }],
          },
        },
        { body: schemaSource },
        { body: { results: [pageOf(), pageOf()], has_more: true, next_cursor: "c2" } },
        { body: { results: [pageOf(), pageOf()], has_more: false, next_cursor: null } },
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      `${api}/data_sources/${databaseId}`,
      `${api}/databases/${databaseId}`,
      `${api}/data_sources/${sourceId}`,
      `${api}/data_sources/${sourceId}/query`,
      `${api}/data_sources/${sourceId}/query`,
    ]);
    expect(requests[3]?.json).toEqual({
      filter: { property: "Status", status: { equals: "Done" } },
      sorts: [{ property: "Due", direction: "descending" }],
      page_size: 3,
    });
    expect(requests[4]?.json).toMatchObject({ page_size: 1, start_cursor: "c2" });
    expect(output.count).toBe(3);
    expect(output.hasMore).toBe(true);
    expect((output.items as JsonValue[])[0]).toEqual({
      id: pageId,
      url: "https://www.notion.so/Write-docs-b4eeb113e118403aa450af65ac25f0b9",
      createdTime: "2026-12-01T00:00:00.000Z",
      lastEditedTime: "2026-12-02T00:00:00.000Z",
      inTrash: false,
      name: "Write docs",
      icon: "📝",
      parent: { type: "data_source_id", id: sourceId, databaseId, dataSourceId: sourceId },
      properties: { Name: "Write docs", Status: "In progress" },
    });
  });

  test("a database with several data sources asks which one to use", async () => {
    await expect(
      runAction("notion.get_data_source", { dataSource: databaseId }, [
        { status: 404, body: {} },
        {
          body: {
            data_sources: [
              { id: sourceId, name: "Tasks" },
              { id: pageId, name: "Archive" },
            ],
          },
        },
      ]),
    ).rejects.toThrow("more than one data source");
  });

  test("create database page fills the title, properties, icon and markdown", async () => {
    const { requests } = await runAction(
      "notion.create_database_page",
      {
        dataSource: sourceId,
        title: "Write docs",
        properties: [{ key: "Points", value: 5 }],
        propertiesJson: '{ "Link": { "url": "https://x.dev" } }',
        contentType: "markdown",
        markdown: "# Plan",
        icon: "📝",
      },
      [{ body: schemaSource }, { body: pageOf() }],
    );
    expect(requests[1]).toMatchObject({ method: "POST", url: `${api}/pages` });
    expect(requests[1]?.json).toEqual({
      parent: { type: "data_source_id", data_source_id: sourceId },
      properties: {
        Points: { number: 5 },
        Link: { url: "https://x.dev" },
        Name: { title: [{ type: "text", text: { content: "Write docs" } }] },
      },
      icon: { type: "emoji", emoji: "📝" },
      markdown: "# Plan",
    });
  });

  test("create page sends more than 100 blocks in batches", async () => {
    const text = Array.from({ length: 150 }, (_, index) => `Item ${index}`).join("\n");
    const { requests } = await runAction(
      "notion.create_page",
      { page: pageId, title: "Log", contentType: "text", blockType: "bulleted_list_item", text },
      [{ body: { ...pageOf(), id: sourceId } }, { body: { results: [] } }],
    );
    const created = requests[0]?.json as { children: JsonValue[]; parent: JsonValue };
    expect(created.parent).toEqual({ type: "page_id", page_id: pageId });
    expect(created.children).toHaveLength(100);
    expect(requests[1]).toMatchObject({
      method: "PATCH",
      url: `${api}/blocks/${sourceId}/children`,
    });
    expect((requests[1]!.json as { children: JsonValue[] }).children).toHaveLength(50);
  });

  test("append blocks keeps order across batches and honours the position", async () => {
    const markdown = Array.from({ length: 120 }, (_, index) => `- item ${index}`).join("\n");
    const { output, requests } = await runAction(
      "notion.append_blocks",
      {
        block: pageId,
        contentType: "markdown",
        markdown,
        position: "after",
        afterBlock: databaseId,
      },
      [
        { body: { results: [{ id: "x1" }, { id: "x100" }] } },
        { body: { results: [{ id: "x120" }] } },
      ],
    );
    expect(requests[0]?.json).toMatchObject({
      position: { type: "after_block", after_block: { id: databaseId } },
    });
    expect((requests[0]!.json as { children: JsonValue[] }).children).toHaveLength(100);
    expect(requests[1]?.json).toMatchObject({
      position: { type: "after_block", after_block: { id: "x100" } },
    });
    expect(output.count).toBe(3);
  });

  test("get child blocks reads nested blocks in order and simplifies them", async () => {
    const { output, requests } = await runAction(
      "notion.get_blocks",
      { block: pageId, nested: "yes", limit: "10" },
      [
        {
          body: {
            results: [
              {
                id: "b1",
                type: "toggle",
                has_children: true,
                parent: { type: "page_id", page_id: pageId },
                toggle: { rich_text: [{ plain_text: "More" }] },
              },
              { id: "b3", type: "child_page", has_children: true, child_page: { title: "Sub" } },
            ],
            has_more: false,
          },
        },
        {
          body: {
            results: [
              {
                id: "b2",
                type: "to_do",
                has_children: false,
                parent: { type: "block_id", block_id: "b1" },
                to_do: { rich_text: [{ plain_text: "Task" }], checked: true },
              },
            ],
            has_more: false,
          },
        },
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      `${api}/blocks/${pageId}/children`,
      `${api}/blocks/b1/children`,
    ]);
    expect(output.items).toEqual([
      {
        id: "b1",
        type: "toggle",
        content: "More",
        hasChildren: true,
        parentId: pageId,
        rootId: pageId,
      },
      {
        id: "b2",
        type: "to_do",
        content: "Task",
        hasChildren: false,
        parentId: "b1",
        rootId: pageId,
        checked: true,
      },
      {
        id: "b3",
        type: "child_page",
        content: "Sub",
        hasChildren: true,
        parentId: null,
        rootId: pageId,
      },
    ]);
  });

  test("update database page reads the page schema and changes only what is given", async () => {
    const { requests } = await runAction(
      "notion.update_database_page",
      { page: pageId, properties: [{ key: "Status", value: "Done" }] },
      [{ body: pageOf() }, { body: pageOf() }],
    );
    expect(requests[0]?.url).toBe(`${api}/pages/${pageId}`);
    expect(requests[1]).toMatchObject({ method: "PATCH", url: `${api}/pages/${pageId}` });
    expect(requests[1]?.json).toEqual({ properties: { Status: { status: { name: "Done" } } } });
  });

  test("get database page can download files uploaded to Notion", async () => {
    const page = pageOf({
      Attachments: {
        id: "a1",
        type: "files",
        files: [
          {
            name: "brief.pdf",
            type: "file",
            file: { url: "https://prod-files-secure.s3.us-west-2.amazonaws.com/x" },
          },
          { name: "site", type: "external", external: { url: "https://x.dev" } },
        ],
      },
    });
    const { output, downloads } = await runAction(
      "notion.get_database_page",
      { page: pageId, downloadFiles: "yes" },
      [{ body: page }],
    );
    expect(downloads.map((item) => item.url)).toEqual([
      "https://prod-files-secure.s3.us-west-2.amazonaws.com/x",
    ]);
    expect(output.files).toEqual({
      Attachments: [{ name: "brief.pdf", mimeType: "application/pdf", size: 3, base64: "YWJj" }],
    });
    expect((output.properties as Record<string, JsonValue>).Attachments).toEqual([
      "https://prod-files-secure.s3.us-west-2.amazonaws.com/x",
      "https://x.dev",
    ]);
  });

  test("downloaded files have a limit together", async () => {
    const attached = {
      name: "a.pdf",
      type: "file",
      file: { url: "https://prod-files-secure.s3.us-west-2.amazonaws.com/x" },
    };
    const definition = nodeOf("notion.get_database_page")!;
    const { http } = fakeHttp([
      {
        body: pageOf({ A: { id: "a1", type: "files", files: [attached, attached, attached] } }),
      },
    ]);
    await expect(
      definition.run!({
        config: definition.config.parse({ page: pageId, downloadFiles: "yes" }),
        installed: install,
        http,
        limits: { ...defaultLimits, maxFileBytes: 2 },
      } as never),
    ).rejects.toThrow("one step can download");
  });

  test("long content is split to fit what Notion takes", () => {
    const itemsOf = (block: JsonRecord) =>
      (block[block.type as string] as { rich_text: { text: { content: string } }[] }).rich_text;
    const formatted = blocksFromMarkdown("**a** b ".repeat(120));
    expect(formatted.map((block) => itemsOf(block).length)).toEqual([100, 100, 40]);
    const emoji = plainRichText(`${"x".repeat(1999)}😀`);
    expect(emoji.map((item) => (item.text as { content: string }).content.length)).toEqual([
      1999, 2,
    ]);
    const nested = blocksFromMarkdown(`- top\n${"  - child\n".repeat(101)}`);
    expect(nested).toHaveLength(2);
    expect((nested[0]!.bulleted_list_item as { children: JsonValue[] }).children).toHaveLength(100);
    expect(blocksFromText("y".repeat(200_001), "code")).toHaveLength(2);
  });

  test("a number with a comma is read only between thousands", async () => {
    const options = { timeZone: null, lookup: async () => "" };
    expect(await propertyValueOf("number", "Price", "1,234.5", options)).toEqual({
      number: 1234.5,
    });
    await expect(propertyValueOf("number", "Price", "1,5", options)).rejects.toThrow(
      "not a number",
    );
    expect(await propertyValueOf("date", "Due", "2026-12-31 09:00", options)).toEqual({
      date: { start: "2026-12-31T09:00", end: null },
    });
    expect(propertyOf({}, "constructor")).toBeNull();
  });

  test("archive moves the page to the trash", async () => {
    const { requests, output } = await runAction("notion.archive_page", { page: pageId }, [
      { body: { ...pageOf(), in_trash: true } },
    ]);
    expect(requests[0]).toMatchObject({ method: "PATCH", json: { in_trash: true } });
    expect(output.inTrash).toBe(true);
  });

  test("search filters by object type and sorts by last edit", async () => {
    const { requests } = await runAction(
      "notion.search_data_sources",
      { query: "Tasks", order: "newest", limit: "5" },
      [{ body: { results: [schemaSource], has_more: false } }],
    );
    expect(requests[0]?.json).toEqual({
      filter: { property: "object", value: "data_source" },
      query: "Tasks",
      sort: { timestamp: "last_edited_time", direction: "descending" },
      page_size: 5,
    });
    const pages = await runAction("notion.search_pages", { order: "relevance" }, [
      { body: { results: [], has_more: false } },
    ]);
    expect(pages.requests[0]?.json).toEqual({
      filter: { property: "object", value: "page" },
      page_size: 50,
    });
  });

  test("update page markdown sends each kind of change", async () => {
    const replace = await runAction(
      "notion.update_page_markdown",
      { page: pageId, mode: "replace", markdown: "# New", allowDeleting: "yes" },
      [{ body: { object: "page_markdown", id: pageId, markdown: "# New", truncated: false } }],
    );
    expect(replace.requests[0]).toMatchObject({
      method: "PATCH",
      url: `${api}/pages/${pageId}/markdown`,
    });
    expect(replace.requests[0]?.json).toEqual({
      type: "replace_content",
      replace_content: { new_str: "# New", allow_deleting_content: true },
    });
    expect(replace.output).toEqual({
      id: pageId,
      markdown: "# New",
      truncated: false,
      unknownBlockIds: [],
    });
    const update = await runAction(
      "notion.update_page_markdown",
      { page: pageId, mode: "update", updates: [{ key: "old", value: "new" }], replaceAll: "yes" },
      [{ status: 202, body: { object: "async_task", status: "pending", status_url: "https://x" } }],
    );
    expect(update.requests[0]?.json).toEqual({
      type: "update_content",
      update_content: {
        content_updates: [{ old_str: "old", new_str: "new", replace_all_matches: true }],
      },
    });
    expect(update.output).toEqual({ status: "pending", statusUrl: "https://x" });
    const append = await runAction(
      "notion.update_page_markdown",
      { page: pageId, mode: "append", markdown: "More" },
      [{ body: {} }],
    );
    expect(append.requests[0]?.json).toEqual({
      type: "insert_content",
      insert_content: { content: "More" },
    });
  });

  test("users are shaped and listed", async () => {
    const { output } = await runAction("notion.get_users", { limit: "2" }, [
      {
        body: {
          results: [
            {
              object: "user",
              id: "u1",
              type: "person",
              name: "Ada",
              avatar_url: null,
              person: { email: "ada@x.dev" },
            },
            { object: "user", id: "u2", type: "bot", name: "Bot", bot: { workspace_name: "Acme" } },
          ],
          has_more: false,
        },
      },
    ]);
    expect(output.items).toEqual([
      {
        id: "u1",
        type: "person",
        name: "Ada",
        avatarUrl: null,
        email: "ada@x.dev",
        workspaceName: null,
      },
      { id: "u2", type: "bot", name: "Bot", avatarUrl: null, email: null, workspaceName: "Acme" },
    ]);
  });

  test("errors explain sharing, bad secrets and retry rate limits", async () => {
    await expect(
      runAction("notion.get_database_page", { page: pageId }, [
        { status: 404, body: { code: "object_not_found" } },
      ]),
    ).rejects.toThrow("Connections");
    await expect(
      runAction("notion.get_database_page", { page: pageId }, [
        { status: 401, body: { code: "unauthorized" } },
      ]),
    ).rejects.toThrow("did not accept the integration secret");
    await expect(
      runAction("notion.get_database_page", { page: pageId }, [
        { status: 400, body: { code: "validation_error", message: "body.x should be y" } },
      ]),
    ).rejects.toThrow("body.x should be y");
    const retried = await runAction("notion.get_database_page", { page: pageId }, [
      { status: 429, headers: { "retry-after": "0" }, body: { code: "rate_limited" } },
      { body: pageOf() },
    ]);
    expect(retried.requests).toHaveLength(2);
    expect(retried.output.name).toBe("Write docs");
  });
});

describe("notion event trigger", () => {
  const definition = nodeOf("notion.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  const token = "secret_verify";

  async function deliver(
    body: Record<string, JsonValue>,
    config: Record<string, JsonValue> = {},
    installed: InstallValues = { verificationToken: token },
  ) {
    const text = JSON.stringify(body);
    return webhook!.parse({
      request: {
        method: "POST",
        headers: { "x-notion-signature": await signatureOf(token, text) },
        query: {},
        body,
        text,
      },
      config: definition!.config.parse(config),
      installed,
      state: null,
    });
  }

  const event = {
    id: "evt1",
    timestamp: "2026-12-15T00:00:00.000Z",
    workspace_id: "w1",
    workspace_name: "Acme",
    subscription_id: "s1",
    type: "page.properties_updated",
    authors: [{ id: "u1", type: "person" }],
    attempt_number: 1,
    entity: { id: pageId, type: "page" },
    data: {
      parent: { id: databaseId, type: "database", data_source_id: sourceId },
      updated_properties: ["s1"],
    },
  };

  test("the verification request stores the token and starts no run", async () => {
    const result = await webhook.parse({
      request: {
        method: "POST",
        headers: {},
        query: {},
        body: { verification_token: "secret_new" },
        text: "",
      },
      config: definition.config.parse({}),
      installed: { verificationToken: "" },
      state: null,
    });
    expect(result).toEqual({
      response: { status: 200, headers: {}, body: { ok: true } },
      store: { key: "verification-token", value: "secret_new" },
    });
    expect(webhook.continues?.({ event: "verification" })).toBe(false);
    expect(webhook.continues?.({ event: "page.created" })).toBe(true);
  });

  test("a verification run ends after the trigger", async () => {
    const host: EngineHost = {
      storage: {
        get: async () => null,
        set: async () => undefined,
        delete: async () => undefined,
        increment: async () => 0,
      },
      runWorkflow: async () => ({ output: null }),
      respond: () => undefined,
    };
    const started: string[] = [];
    const run = (payload: JsonValue) =>
      executeWorkflow({
        graph: {
          nodes: [
            {
              id: "start",
              type: "notion.event",
              key: "start",
              position: { x: 0, y: 0 },
              config: {},
              onError: "stop",
            },
            {
              id: "next",
              type: "set",
              key: "next",
              position: { x: 100, y: 0 },
              config: { fields: [] },
              onError: "stop",
            },
          ],
          edges: [{ id: "e", source: "start", sourceHandle: "out", target: "next" }],
        },
        triggerNodeId: "start",
        triggerPayload: payload,
        secrets: {},
        host,
        limits: defaultLimits,
        onNodeStart: (id) => started.push(id),
        onStep: () => undefined,
      });
    const verification = await run({ event: "verification", verificationToken: "secret_new" });
    expect(verification.status).toBe("success");
    expect(started).toEqual(["start"]);
    started.length = 0;
    await run({ event: "page.created" });
    expect(started).toEqual(["start", "next"]);
  });

  test("a saved token answers a repeated verification without a run", async () => {
    expect(await deliver({ verification_token: token })).toEqual({
      response: { status: 200, headers: {}, body: { ok: true } },
    });
  });

  test("signed events become the payload", async () => {
    const result = await deliver(event);
    expect(result).toEqual({
      payload: {
        event: "page.properties_updated",
        id: "evt1",
        timestamp: "2026-12-15T00:00:00.000Z",
        entityId: pageId,
        entityType: "page",
        workspaceId: "w1",
        workspaceName: "Acme",
        subscriptionId: "s1",
        authors: [{ id: "u1", type: "person" }],
        attemptNumber: 1,
        data: event.data,
        payload: event,
      },
    });
  });

  test("bad signatures and a missing token are refused", async () => {
    const forged = await webhook.parse({
      request: {
        method: "POST",
        headers: { "x-notion-signature": "sha256=00" },
        query: {},
        body: event,
        text: JSON.stringify(event),
      },
      config: definition.config.parse({}),
      installed: { verificationToken: token },
      state: null,
    });
    expect(forged).toMatchObject({ response: { status: 401 } });
    expect(await deliver(event, {}, { verificationToken: "" })).toMatchObject({
      response: { status: 401 },
    });
  });

  test("events and databases are filtered", async () => {
    expect(await deliver(event, { events: "page_created" })).toMatchObject({
      response: { body: { skipped: true } },
    });
    expect(await deliver(event, { events: "page_changed" })).toHaveProperty("payload");
    expect(
      await deliver(event, { events: "custom", customEvents: "comment.*\npage.*" }),
    ).toHaveProperty("payload");
    expect(
      await deliver(event, {
        database: `https://www.notion.so/${databaseId.replace(/-/g, "")}?v=1`,
      }),
    ).toHaveProperty("payload");
    expect(await deliver(event, { database: sourceId })).toHaveProperty("payload");
    expect(await deliver(event, { database: pageId })).toMatchObject({
      response: { body: { skipped: true } },
    });
  });
});
