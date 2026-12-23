import type { JsonValue } from "../../graph.ts";
import { isRecord } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { simplifyBlock } from "./blocks.ts";
import {
  shapeMarkdown,
  shapeUser,
  simplifyDatabase,
  simplifyDataSource,
  simplifyPage,
} from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

type OutputConfig = { output: "simple" | "raw"; downloadFiles?: "no" | "yes" };

const pageId = "be633bf1-dfa0-436d-b259-571129a590e5";

const secondPageId = "6df2c07b-fc6b-4c46-815a-d205d132e22d";

const parentPageId = "af5f89b5-a8ff-4c56-a5e8-69797d11b9f8";

const newPageId = "59833787-2cf9-4fdf-8782-e53db20768a5";

const databaseId = "a1d8501e-1ac1-43e9-a6bd-ea9fe6c8822b";

const dataSourceId = "1a44be12-0953-4631-b498-9e5817518db8";

const userId = "e79a0b74-3aba-4149-9f74-0bb5791a6ee6";

const secondUserId = "c2f20311-9e54-4d11-8c79-7398424ae41e";

const createdTime = "2026-11-24T14:05:00.000Z";

const editedTime = "2026-12-01T09:30:00.000Z";

function richText(content: string): JsonRecord[] {
  return [
    {
      type: "text",
      text: { content, link: null },
      annotations: {
        bold: false,
        italic: false,
        strikethrough: false,
        underline: false,
        code: false,
        color: "default",
      },
      plain_text: content,
      href: null,
    },
  ];
}

function urlOf(title: string, id: string) {
  return `https://app.notion.com/p/${title.replace(/ /g, "-")}-${id.replace(/-/g, "")}`;
}

const author = { object: "user", id: userId };

function databasePageOf(input: {
  id: string;
  title: string;
  status: string;
  due: string;
  tags: string[];
  inTrash?: boolean;
}): JsonRecord {
  return {
    object: "page",
    id: input.id,
    created_time: createdTime,
    last_edited_time: editedTime,
    created_by: author,
    last_edited_by: author,
    cover: null,
    icon: { type: "emoji", emoji: "📝" },
    parent: { type: "data_source_id", data_source_id: dataSourceId, database_id: databaseId },
    in_trash: input.inTrash === true,
    properties: {
      Name: { id: "title", type: "title", title: richText(input.title) },
      Status: {
        id: "Z%3ClH",
        type: "status",
        status: { id: "86ddb6ec-0627-47f8-800d-b65afd28be13", name: input.status, color: "blue" },
      },
      "Due date": {
        id: "M%3BBw",
        type: "date",
        date: { start: input.due, end: null, time_zone: null },
      },
      Tags: {
        id: "%3AqWr",
        type: "multi_select",
        multi_select: input.tags.map((name, index) => ({
          id: `5f1e2d3c-4b5a-4968-8776-65544332211${index}`,
          name,
          color: "purple",
        })),
      },
    },
    url: urlOf(input.title, input.id),
    public_url: null,
  };
}

const databasePage = databasePageOf({
  id: pageId,
  title: "Write launch announcement",
  status: "In progress",
  due: "2026-12-23",
  tags: ["Marketing"],
});

const secondDatabasePage = databasePageOf({
  id: secondPageId,
  title: "Book venue",
  status: "Done",
  due: "2026-12-15",
  tags: ["Events", "Marketing"],
});

const trashedPage = databasePageOf({
  id: pageId,
  title: "Write launch announcement",
  status: "In progress",
  due: "2026-12-23",
  tags: ["Marketing"],
  inTrash: true,
});

const newPage: JsonRecord = {
  object: "page",
  id: newPageId,
  created_time: editedTime,
  last_edited_time: editedTime,
  created_by: author,
  last_edited_by: author,
  cover: null,
  icon: { type: "emoji", emoji: "🚀" },
  parent: { type: "page_id", page_id: parentPageId },
  in_trash: false,
  properties: { title: { id: "title", type: "title", title: richText("Meeting notes") } },
  url: urlOf("Meeting notes", newPageId),
  public_url: null,
};

function withFiles(page: JsonValue, download: boolean): JsonValue {
  return download && isRecord(page) ? { ...page, files: {} } : page;
}

function pageSampleOf(page: JsonRecord) {
  return (config: OutputConfig) =>
    withFiles(
      config.output === "simple" ? simplifyPage(page) : page,
      config.downloadFiles === "yes",
    );
}

function pagesSampleOf(pages: JsonRecord[]) {
  return (config: OutputConfig) => ({
    count: pages.length,
    hasMore: false,
    items: pages.map(pageSampleOf).map((sample) => sample(config)),
  });
}

const dataSource: JsonRecord = {
  object: "data_source",
  id: dataSourceId,
  created_time: createdTime,
  last_edited_time: editedTime,
  created_by: author,
  last_edited_by: author,
  properties: {
    Name: { id: "title", name: "Name", type: "title", title: {} },
    Status: {
      id: "Z%3ClH",
      name: "Status",
      type: "status",
      status: {
        options: [
          { id: "86ddb6ec-0627-47f8-800d-b65afd28be13", name: "In progress", color: "blue" },
          { id: "9a2b7c4d-1e3f-4a5b-8c6d-7e8f9a0b1c2d", name: "Done", color: "green" },
        ],
      },
    },
    "Due date": { id: "M%3BBw", name: "Due date", type: "date", date: {} },
    Tags: {
      id: "%3AqWr",
      name: "Tags",
      type: "multi_select",
      multi_select: {
        options: [
          { id: "5f1e2d3c-4b5a-4968-8776-655443322110", name: "Marketing", color: "purple" },
          { id: "5f1e2d3c-4b5a-4968-8776-655443322111", name: "Events", color: "purple" },
        ],
      },
    },
  },
  parent: { type: "database_id", database_id: databaseId },
  database_parent: { type: "page_id", page_id: parentPageId },
  title: richText("Tasks"),
  description: [],
  icon: null,
  in_trash: false,
};

function dataSourceSample(config: OutputConfig) {
  return config.output === "simple" ? simplifyDataSource(dataSource) : dataSource;
}

const database: JsonRecord = {
  object: "database",
  id: databaseId,
  title: richText("Tasks"),
  description: [],
  parent: { type: "page_id", page_id: parentPageId },
  is_inline: false,
  in_trash: false,
  created_time: createdTime,
  last_edited_time: editedTime,
  data_sources: [{ id: dataSourceId, name: "Tasks" }],
  icon: { type: "emoji", emoji: "📋" },
  cover: null,
  url: urlOf("Tasks", databaseId),
  public_url: null,
};

function blockOf(id: string, type: string, body: JsonRecord): JsonRecord {
  return {
    object: "block",
    id,
    parent: { type: "page_id", page_id: pageId },
    created_time: createdTime,
    last_edited_time: editedTime,
    created_by: author,
    last_edited_by: author,
    has_children: false,
    in_trash: false,
    type,
    [type]: body,
  };
}

const blocks = [
  blockOf("c02fc1d3-db8b-45c5-a222-27595b15aea7", "heading_2", {
    rich_text: richText("Notes"),
    color: "default",
    is_toggleable: false,
  }),
  blockOf("7d1c3e8a-2b4f-4c6d-9e0a-1b2c3d4e5f60", "paragraph", {
    rich_text: richText("The launch moves to the second week of January."),
    color: "default",
  }),
  blockOf("3f9a8b7c-6d5e-4f3a-8b2c-1d0e9f8a7b6c", "to_do", {
    rich_text: richText("Send the draft to the team"),
    checked: false,
    color: "default",
  }),
];

const appendedBlocks = [
  blockOf("8e2d4c6a-1f3b-4d5e-9a7c-2b4d6f8a0c1e", "heading_2", {
    rich_text: richText("Notes"),
    color: "default",
    is_toggleable: false,
  }),
  blockOf("1a3c5e7f-9b2d-4f6a-8c0e-3d5f7a9b1c2e", "bulleted_list_item", {
    rich_text: richText("First point"),
    color: "default",
  }),
];

const markdown =
  "## Notes\nThe launch moves to the second week of January.\n- [ ] Send the draft to the team";

const pageMarkdown = shapeMarkdown({
  object: "page_markdown",
  id: pageId,
  markdown,
  truncated: false,
  unknown_block_ids: [],
});

const person: JsonRecord = {
  object: "user",
  id: userId,
  type: "person",
  name: "Jane Doe",
  avatar_url: "https://secure.notion-static.com/3b8f2a1c-6d4e-4f5a-9b7c-8d0e1f2a3b4c.jpg",
  person: { email: "jane.doe@example.com", email_verified: true },
};

const secondPerson: JsonRecord = {
  object: "user",
  id: secondUserId,
  type: "person",
  name: "John Smith",
  avatar_url: null,
  person: { email: "john.smith@example.com", email_verified: true },
};

const event = eventPayloadOf({
  id: "367cba44-b6f3-4c92-81e7-6a2e9659efd4",
  timestamp: "2026-12-01T09:30:12.345Z",
  workspace_id: "13950b26-c203-4f3b-b97d-93ec06319565",
  workspace_name: "Acme",
  subscription_id: "29d75c0d-5546-4414-8459-7b7a92f1fc4b",
  integration_id: "0ef104cd-477e-80e1-8571-0037d6a1b2c3",
  type: "page.created",
  authors: [{ id: userId, type: "person" }],
  attempt_number: 1,
  api_version: "2026-03-11",
  entity: { id: newPageId, type: "page" },
  data: { parent: { id: parentPageId, type: "page" } },
});

export const notionSamples = {
  event,
  append_blocks: { count: appendedBlocks.length, items: appendedBlocks },
  get_blocks: (config: OutputConfig) => ({
    count: blocks.length,
    hasMore: false,
    items:
      config.output === "simple" ? blocks.map((block) => simplifyBlock(block, pageId)) : blocks,
  }),
  get_block_markdown: pageMarkdown,
  get_data_source: dataSourceSample,
  search_data_sources: (config: OutputConfig) => ({
    count: 1,
    hasMore: false,
    items: [dataSourceSample(config)],
  }),
  get_database: (config: OutputConfig) =>
    config.output === "simple" ? simplifyDatabase(database) : database,
  create_database_page: pageSampleOf(databasePage),
  get_database_page: pageSampleOf(databasePage),
  find_database_pages: pagesSampleOf([databasePage, secondDatabasePage]),
  update_database_page: pageSampleOf(databasePage),
  create_page: pageSampleOf(newPage),
  archive_page: pageSampleOf(trashedPage),
  search_pages: pagesSampleOf([databasePage, newPage]),
  get_page_markdown: pageMarkdown,
  update_page_markdown: pageMarkdown,
  get_user: shapeUser(person),
  get_users: { count: 2, hasMore: false, items: [person, secondPerson].map(shapeUser) },
};
