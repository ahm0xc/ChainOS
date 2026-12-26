import { out } from "../output.ts";

const exampleId = "1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4";
const exampleUrl = `https://docs.google.com/document/d/${exampleId}/edit`;

const documentId = out.string("The ID of the document.", exampleId);
const url = out.string("A link that opens the document.", exampleUrl);
const title = out.string("The title of the document.", "Offer letter for Jane Doe");
const revisionId = out.nullable(
  out.string("The revision of the document after this step.", "ALBJ4LsuW1xCkT0gZ3vP"),
);

const writeFields = { documentId, url, revisionId };

export const writeOutput = out.object(writeFields, "The document that was changed.");

export const createdOutput = out.object(
  { documentId, title, url, revisionId },
  "The new document.",
);

const paragraphOutput = out.object(
  {
    text: out.string("The text of the paragraph, without its line break.", "Dear Jane,"),
    style: out.string("The named style, such as NORMAL_TEXT, TITLE or HEADING_1.", "NORMAL_TEXT"),
    startIndex: out.number("Where the paragraph starts in the document.", 1),
    endIndex: out.number("Where the paragraph ends, just after its line break.", 12),
    listItem: out.boolean("Whether the paragraph is part of a bulleted or numbered list."),
  },
  "One paragraph.",
);

const tableOutput = out.object(
  {
    startIndex: out.number("Where the table starts in the document.", 120),
    endIndex: out.number("Where the table ends.", 180),
    rows: out.list(
      out.list(out.string("The text of one cell."), "The cells of one row."),
      "The rows of the table.",
    ),
  },
  "One table.",
);

const tabOutput = out.object(
  {
    tabId: out.string("The ID of the tab.", "t.0"),
    title: out.string("The name of the tab.", "Tab 1"),
    index: out.number("The position of the tab among its siblings, starting at 0.", 0),
    parentTabId: out.nullable(out.string("The tab this one is nested under.", "t.0")),
  },
  "One tab.",
);

export function getOutput(config: { raw: "no" | "yes" }) {
  return out.object(
    {
      documentId,
      title,
      url,
      revisionId,
      tabId: out.nullable(out.string("The ID of the tab that was read.", "t.0")),
      tabTitle: out.nullable(out.string("The name of the tab that was read.", "Tab 1")),
      text: out.string("The content of the tab as plain text.", "Dear Jane,\nWelcome aboard.\n"),
      endIndex: out.number("Where the content ends. Text can be inserted below this index.", 28),
      paragraphs: out.list(paragraphOutput, "The paragraphs outside tables, in order."),
      tables: out.list(tableOutput, "The tables, in order."),
      tabs: out.list(tabOutput, "Every tab of the document."),
      ...(config.raw === "yes"
        ? { document: out.record("The document exactly as the Google Docs API returns it.") }
        : {}),
    },
    "The document and its content.",
  );
}

export const replaceOutput = out.object(
  {
    ...writeFields,
    occurrencesChanged: out.number("How many times the text was replaced.", 3),
  },
  "The document and how much of it changed.",
);

export const imageOutput = out.object(
  {
    ...writeFields,
    objectId: out.nullable(out.string("The ID of the image inside the document.", "kix.8dq2xz1")),
  },
  "The document and the image added to it.",
);

export const templateOutput = out.object(
  {
    documentId,
    title,
    url,
    revisionId,
    occurrencesChanged: out.number("How many placeholders were filled in.", 4),
    missing: out.list(
      out.string("The name of a placeholder.", "start_date"),
      "The placeholders that were not found in the template.",
    ),
  },
  "The document made from the template.",
);

export const updateOutput = out.object(
  {
    ...writeFields,
    replies: out.list(
      out.record("The reply to one request. It is empty for requests that return nothing."),
      "The replies, one for each request in the same order.",
    ),
  },
  "The document and the replies to the requests.",
);

export const exportOutput = out.object(
  {
    documentId,
    name: out.string("The name of the exported file.", "Offer letter for Jane Doe.pdf"),
    mimeType: out.string("The media type of the exported file.", "application/pdf"),
    size: out.number("The size in bytes.", 48213),
    file: out.file("The exported file, ready to pass to other nodes."),
  },
  "The exported document.",
);

const driveDocumentFields = {
  documentId,
  title,
  url,
  createdTime: out.nullable(
    out.string("When the document was created.", "2026-01-12T09:30:00.000Z"),
  ),
  modifiedTime: out.nullable(
    out.string("When the document was last changed.", "2026-01-14T16:05:00.000Z"),
  ),
  owners: out.list(
    out.string("The email address of an owner.", "jane.doe@example.com"),
    "Who owns the document.",
  ),
  modifiedBy: out.nullable(out.string("Who changed the document last.", "john.smith@example.com")),
};

export const driveDocumentOutput = out.object(driveDocumentFields, "The document.");

export const findOutput = out.object(
  {
    documents: out.list(
      out.object(driveDocumentFields, "One document."),
      "The documents that were found, most recently changed first.",
    ),
    count: out.number("How many documents were returned.", 2),
    hasMore: out.boolean("Whether more documents match than were returned."),
  },
  "The documents that match the search.",
);
