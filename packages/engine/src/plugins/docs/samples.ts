import type { JsonValue } from "../../graph.ts";

const documentId = "1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4";
const templateCopyId = "1Zq7HkT4vBn2LmXc9RdPw6YsGf3JaUe8oKiNtVbMx5C";
const url = `https://docs.google.com/document/d/${documentId}/edit`;
const title = "Offer letter for Jane Doe";
const revisionId = "ALBJ4LsuW1xCkT0gZ3vP";

const written = { documentId, url, revisionId };

const pdfText = "%PDF-1.4 Offer letter for Jane Doe";

const driveDocument = {
  documentId,
  title,
  url,
  createdTime: "2026-01-12T09:30:00.000Z",
  modifiedTime: "2026-01-14T16:05:00.000Z",
  owners: ["jane.doe@example.com"],
  modifiedBy: "john.smith@example.com",
};

const fetched = {
  documentId,
  title,
  url,
  revisionId,
  tabId: "t.0",
  tabTitle: "Tab 1",
  text: "Offer letter\nDear Jane,\nWelcome aboard.\nRole\tSalary\nEngineer\t$120,000\n",
  endIndex: 73,
  paragraphs: [
    { text: "Offer letter", style: "TITLE", startIndex: 1, endIndex: 14, listItem: false },
    { text: "Dear Jane,", style: "NORMAL_TEXT", startIndex: 14, endIndex: 25, listItem: false },
    {
      text: "Welcome aboard.",
      style: "NORMAL_TEXT",
      startIndex: 25,
      endIndex: 41,
      listItem: false,
    },
  ],
  tables: [
    {
      startIndex: 41,
      endIndex: 72,
      rows: [
        ["Role", "Salary"],
        ["Engineer", "$120,000"],
      ],
    },
  ],
  tabs: [{ tabId: "t.0", title: "Tab 1", index: 0, parentTabId: null }],
};

export const docsSamples = {
  document: driveDocument,
  create_document: { documentId, title, url, revisionId },
  get_document: (config: { raw: "no" | "yes" }): JsonValue =>
    config.raw === "yes"
      ? { ...fetched, document: { documentId, title, revisionId, tabs: [] } }
      : fetched,
  find_documents: {
    documents: [
      driveDocument,
      {
        ...driveDocument,
        documentId: templateCopyId,
        title: "Offer letter template",
        url: `https://docs.google.com/document/d/${templateCopyId}/edit`,
        modifiedTime: "2026-01-10T11:20:00.000Z",
      },
    ],
    count: 2,
    hasMore: false,
  },
  written,
  replace_text: { ...written, occurrencesChanged: 3 },
  insert_image: { ...written, objectId: "kix.8dq2xz1" },
  create_from_template: {
    documentId: templateCopyId,
    title,
    url: `https://docs.google.com/document/d/${templateCopyId}/edit`,
    revisionId,
    occurrencesChanged: 4,
    missing: [],
  },
  update_document: { ...written, replies: [{}] },
  export_document: {
    documentId,
    name: `${title}.pdf`,
    mimeType: "application/pdf",
    size: pdfText.length,
    file: {
      name: `${title}.pdf`,
      mimeType: "application/pdf",
      size: pdfText.length,
      base64: btoa(pdfText),
    },
  },
} satisfies Record<string, JsonValue | ((config: { raw: "no" | "yes" }) => JsonValue)>;
