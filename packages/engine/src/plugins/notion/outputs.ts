import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

type OutputMode = "simple" | "raw";

const exampleId = "b4eeb113-e118-403a-a450-af65ac25f0b9";

const exampleTime = "2026-12-01T09:30:00.000Z";

const examplePageUrl = "https://www.notion.so/Write-docs-b4eeb113e118403aa450af65ac25f0b9";

function parentOutput(description: string) {
  return out.nullable(
    out.object(
      {
        type: out.nullable(
          out.string("The kind of parent, such as page_id or data_source_id.", "data_source_id"),
        ),
        id: out.nullable(out.string("The ID of the parent.", exampleId)),
        databaseId: out.optional(
          out.string("The ID of the database it is in, when it is in one.", exampleId),
        ),
        dataSourceId: out.optional(
          out.string("The ID of the data source it is in, when it is in one.", exampleId),
        ),
      },
      description,
    ),
  );
}

function commonFields(thing: string) {
  return {
    id: out.nullable(out.string(`The ID of the ${thing}.`, exampleId)),
    url: out.nullable(out.string(`The link to the ${thing} in Notion.`, examplePageUrl)),
    createdTime: out.nullable(out.string(`When the ${thing} was created.`, exampleTime)),
    lastEditedTime: out.nullable(out.string(`When the ${thing} was last changed.`, exampleTime)),
    inTrash: out.boolean(`Whether the ${thing} is in the trash.`),
  };
}

const downloadedFilesOutput = out.record(
  "The downloaded files, as a list of files under each property name.",
);

const simplePageFields = {
  ...commonFields("page"),
  name: out.string("The title of the page.", "Write docs"),
  icon: out.nullable(out.string("The page's emoji, or the link to its icon image.", "📝")),
  parent: parentOutput("Where the page lives."),
  properties: out.record("The page's properties as plain values, by property name."),
};

const rawPageFields = {
  object: out.string("Always page.", "page"),
  id: out.string("The ID of the page.", exampleId),
  url: out.string("The link to the page in Notion.", examplePageUrl),
  created_time: out.string("When the page was created.", exampleTime),
  last_edited_time: out.string("When the page was last changed.", exampleTime),
  in_trash: out.boolean("Whether the page is in the trash."),
  icon: out.nullable(out.record("The page's icon as Notion describes it.")),
  parent: out.record("Where the page lives, as Notion describes it.", {
    type: out.string("The kind of parent.", "data_source_id"),
  }),
  properties: out.record("The page's properties as Notion returns them, by property name."),
};

function pageOutputOf(mode: OutputMode, download: boolean): OutputShape {
  const files: Record<string, OutputShape> = download ? { files: downloadedFilesOutput } : {};
  return mode === "simple"
    ? out.object({ ...simplePageFields, ...files }, "The page.")
    : out.record("The page as the Notion API returns it.", { ...rawPageFields, ...files });
}

const simpleDataSourceOutput = out.object(
  {
    ...commonFields("data source"),
    name: out.string("The name of the data source.", "Tasks"),
    databaseId: out.nullable(out.string("The ID of the database that holds it.", exampleId)),
    databaseParent: parentOutput("Where the database that holds it lives."),
    properties: out.record("The type of each property, by property name."),
  },
  "The data source.",
);

const rawDataSourceOutput = out.record("The data source as the Notion API returns it.", {
  object: out.string("Always data_source.", "data_source"),
  id: out.string("The ID of the data source.", exampleId),
  title: out.list(out.record("One piece of the title text."), "The name as Notion rich text."),
  parent: out.record("The database that holds it, as Notion describes it.", {
    type: out.string("The kind of parent.", "database_id"),
    database_id: out.optional(out.string("The ID of the database that holds it.", exampleId)),
  }),
  properties: out.record("The full settings of each property, by property name."),
});

const simpleDatabaseOutput = out.object(
  {
    ...commonFields("database"),
    name: out.string("The title of the database.", "Tasks"),
    icon: out.nullable(out.string("The database's emoji, or the link to its icon image.", "📋")),
    isInline: out.boolean("Whether the database sits inside a page instead of being its own page."),
    parent: parentOutput("Where the database lives."),
    dataSources: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the data source.", exampleId)),
        name: out.nullable(out.string("The name of the data source.", "Tasks")),
      }),
      "The data sources the database holds.",
    ),
  },
  "The database.",
);

const rawDatabaseOutput = out.record("The database as the Notion API returns it.", {
  object: out.string("Always database.", "database"),
  id: out.string("The ID of the database.", exampleId),
  data_sources: out.list(
    out.record(undefined, {
      id: out.string("The ID of the data source.", exampleId),
      name: out.string("The name of the data source.", "Tasks"),
    }),
    "The data sources the database holds.",
  ),
});

const simpleBlockOutput = out.object({
  id: out.nullable(out.string("The ID of the block.", exampleId)),
  type: out.string("The kind of block, such as paragraph, heading_1 or to_do.", "paragraph"),
  content: out.nullable(out.string("The plain text of the block.")),
  hasChildren: out.boolean("Whether the block has blocks nested inside it."),
  parentId: out.nullable(out.string("The ID of the block or page it sits in.", exampleId)),
  rootId: out.string("The ID of the block or page that was asked for.", exampleId),
  checked: out.optional(out.boolean("Whether a to-do is ticked. Only on to-dos.")),
  language: out.optional(
    out.nullable(out.string("The language of a code block. Only on code blocks.", "javascript")),
  ),
  url: out.optional(
    out.string(
      "The link of an image, file, embed or bookmark. Only on blocks that have one.",
      "https://example.com/logo.png",
    ),
  ),
});

const rawBlockOutput = out.record("The block as the Notion API returns it.", {
  id: out.string("The ID of the block.", exampleId),
  type: out.string("The kind of block, such as paragraph, heading_1 or to_do.", "paragraph"),
  has_children: out.optional(out.boolean("Whether the block has blocks nested inside it.")),
  parent: out.optional(out.record("The block or page it sits in, as Notion describes it.")),
});

const userOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the user.", exampleId)),
    type: out.nullable(out.string("Either person or bot.", "person")),
    name: out.nullable(out.string("The user's name.", "Ada Lovelace")),
    avatarUrl: out.nullable(
      out.string("The link to the user's picture.", "https://example.com/avatar.png"),
    ),
    email: out.nullable(
      out.string(
        "The person's email. Empty for bots, and when the integration cannot read emails.",
        "ada@example.com",
      ),
    ),
    workspaceName: out.nullable(
      out.string("The workspace a bot belongs to. Empty for people.", "Acme"),
    ),
  },
  "The user.",
);

const markdownFields = {
  id: out.nullable(out.string("The ID of the page or block.", exampleId)),
  markdown: out.string("The content as markdown.", "## Notes\n- First point"),
  truncated: out.boolean("Whether the content was too long to return whole."),
  unknownBlockIds: out.list(
    out.string(undefined, exampleId),
    "The IDs of blocks Notion could not turn into markdown.",
  ),
  warnings: out.optional(
    out.list(out.unknown(), "Warnings from Notion about the content, when there are any."),
  ),
};

function optionalFields(fields: Record<string, OutputShape>) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, shape]) => [key, out.optional(shape)]),
  );
}

function listOf(items: OutputShape, description: string, withHasMore = true) {
  return out.object({
    count: out.number("How many items came back.", 2),
    ...(withHasMore
      ? { hasMore: out.boolean("Whether Notion has more than the most results asked for.") }
      : {}),
    items: out.list(items, description),
  });
}

export const markdownOutput = out.object(markdownFields, "The content as markdown.");

export const updatedMarkdownOutput = out.object(
  {
    ...optionalFields(markdownFields),
    status: out.optional(
      out.nullable(
        out.string(
          "How far along the change is. Only when Notion applies a large change in the background.",
          "pending",
        ),
      ),
    ),
    statusUrl: out.optional(
      out.nullable(
        out.string(
          "The link to check on the change. Only when Notion applies a large change in the background.",
        ),
      ),
    ),
  },
  "The page content after the change, or the status of a change still being applied.",
);

export const appendedBlocksOutput = listOf(rawBlockOutput, "The blocks that were added.", false);

export const userOutputShape = userOutput;

export const usersOutput = listOf(userOutput, "The people and bots in the workspace.");

export function pageOutputShape(config: { output: OutputMode; downloadFiles?: "no" | "yes" }) {
  return pageOutputOf(config.output, config.downloadFiles === "yes");
}

export function pagesOutputShape(config: { output: OutputMode; downloadFiles?: "no" | "yes" }) {
  return listOf(pageOutputShape(config), "The pages that were found.");
}

export function dataSourceOutputShape(config: { output: OutputMode }) {
  return config.output === "simple" ? simpleDataSourceOutput : rawDataSourceOutput;
}

export function dataSourcesOutputShape(config: { output: OutputMode }) {
  return listOf(dataSourceOutputShape(config), "The data sources that were found.");
}

export function databaseOutputShape(config: { output: OutputMode }) {
  return config.output === "simple" ? simpleDatabaseOutput : rawDatabaseOutput;
}

export function blocksOutputShape(config: { output: OutputMode }) {
  return listOf(
    config.output === "simple" ? simpleBlockOutput : rawBlockOutput,
    "The blocks, in page order.",
  );
}

export const eventOutput = out.object(
  {
    event: out.nullable(
      out.string("The kind of event, such as page.created or comment.created.", "page.created"),
    ),
    id: out.nullable(out.string("The ID of the event. Use it to skip repeats.", exampleId)),
    timestamp: out.nullable(out.string("When the event happened.", exampleTime)),
    entityId: out.nullable(
      out.string(
        "The ID of the page, database, data source or comment the event is about.",
        exampleId,
      ),
    ),
    entityType: out.nullable(
      out.string("What the event is about, such as page, database or comment.", "page"),
    ),
    workspaceId: out.nullable(out.string("The ID of the workspace.", exampleId)),
    workspaceName: out.nullable(out.string("The name of the workspace.", "Acme")),
    subscriptionId: out.nullable(out.string("The ID of the webhook subscription.", exampleId)),
    authors: out.list(
      out.record(undefined, {
        id: out.string("The ID of the user.", exampleId),
        type: out.string("Either person, bot or agent.", "person"),
      }),
      "The people or bots who caused the event.",
    ),
    attemptNumber: out.nullable(out.number("Which delivery attempt this is, starting at 1.", 1)),
    data: out.nullable(
      out.record("Details of the event, which differ by kind of event.", {
        parent: out.optional(
          out.record("Where the page or database lives.", {
            id: out.optional(out.string("The ID of the parent.", exampleId)),
            type: out.optional(out.string("The kind of parent.", "database")),
            data_source_id: out.optional(
              out.string("The ID of the data source the page is in.", exampleId),
            ),
          }),
        ),
        updated_properties: out.optional(
          out.list(out.string(), "The IDs of the properties that changed."),
        ),
      }),
    ),
    payload: out.record("Everything Notion sent, unchanged."),
    verificationToken: out.optional(
      out.string(
        "The token to paste into Notion. Only on the first request, when Notion verifies the subscription.",
        "secret_abc123",
      ),
    ),
  },
  "The Notion event.",
);
