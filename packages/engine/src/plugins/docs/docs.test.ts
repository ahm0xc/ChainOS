import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { builtInPlugins, installOf, nodeOf } from "../registry.ts";
import { documentRefOf, replacementsOf, requestsOf } from "./input.ts";
import { tabsMaskOf } from "./shape.ts";

type Reply = Partial<HttpResponseOutput> & { bytes?: Uint8Array };

type Route = (request: PluginHttpRequest, url: URL) => Reply | undefined;

const documentId = "1AbCdEfGhIjKlMnOpQrStUv";
const link = `https://docs.google.com/document/d/${documentId}/edit`;
const docsUrl = `https://docs.googleapis.com/v1/documents/${documentId}`;
const driveFiles = "https://www.googleapis.com/drive/v3/files";
const written = { documentId, writeControl: { requiredRevisionId: "rev-2" } };

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `docs-refresh-${counter}`,
  };
}

function paragraph(
  text: string,
  startIndex: number,
  style = "NORMAL_TEXT",
  bullet = false,
): JsonValue {
  return {
    startIndex,
    endIndex: startIndex + text.length,
    paragraph: {
      elements: [{ startIndex, endIndex: startIndex + text.length, textRun: { content: text } }],
      paragraphStyle: { namedStyleType: style },
      ...(bullet ? { bullet: { listId: "kix.list" } } : {}),
    },
  };
}

function cell(text: string): JsonValue {
  return { content: [paragraph(`${text}\n`, 0)] };
}

const mainContent: JsonValue[] = [
  { endIndex: 1, sectionBreak: {} },
  paragraph("Offer letter\n", 1, "TITLE"),
  {
    startIndex: 14,
    endIndex: 25,
    paragraph: {
      elements: [
        { textRun: { content: "Dear " } },
        { person: { personProperties: { name: "Jane", email: "jane@example.com" } } },
        { textRun: { content: ",\n" } },
      ],
      paragraphStyle: { namedStyleType: "NORMAL_TEXT" },
    },
  },
  paragraph("First point\n", 25, "NORMAL_TEXT", true),
  {
    startIndex: 37,
    endIndex: 70,
    table: {
      rows: 2,
      columns: 2,
      tableRows: [
        { tableCells: [cell("Role"), cell("Salary")] },
        { tableCells: [cell("Engineer"), cell("$120,000")] },
      ],
    },
  },
  paragraph("\n", 70),
];

const document: JsonValue = {
  documentId,
  title: "Offer letter",
  revisionId: "rev-1",
  tabs: [
    {
      tabProperties: { tabId: "t.0", title: "Letter", index: 0 },
      documentTab: { body: { content: mainContent } },
      childTabs: [
        {
          tabProperties: { tabId: "t.child", title: "Notes", index: 0, parentTabId: "t.0" },
          documentTab: {
            body: { content: [{ endIndex: 1, sectionBreak: {} }, paragraph("Private\n", 1)] },
          },
        },
      ],
    },
  ],
};

const emptyDocument: JsonValue = {
  documentId,
  tabs: [
    {
      tabProperties: { tabId: "t.0", title: "Tab 1", index: 0 },
      documentTab: { body: { content: [{ endIndex: 1 }, { startIndex: 1, endIndex: 2 }] } },
    },
  ],
};

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  function reply(input: PluginHttpRequest): Reply {
    requests.push(input);
    if (input.url === "https://oauth2.googleapis.com/token") {
      return { body: { access_token: "access-token", expires_in: 3600 } };
    }
    return route(input, new URL(input.url)) ?? {};
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const result = reply(input);
        return { status: result.status ?? 200, headers: {}, body: result.body ?? {} };
      },
      downloadFile: async (
        input: PluginHttpRequest,
        described: { name: string; mimeType?: string },
      ): Promise<HttpFileResponse> => {
        const result = reply(input);
        const status = result.status ?? 200;
        return {
          status,
          headers: {},
          body: result.body ?? "",
          file:
            status < 400
              ? fileValueOf({
                  name: described.name,
                  mimeType: described.mimeType ?? "application/octet-stream",
                  bytes: result.bytes ?? new Uint8Array(),
                })
              : null,
        };
      },
    },
  };
}

async function runAction(type: string, config: Record<string, JsonValue>, route: Route) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: installedValues(),
    http,
  } as never);
  return {
    output: result.output as Record<string, JsonValue>,
    requests: requests.filter((item) => !item.url.includes("oauth2")),
  };
}

async function runPoll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf(type);
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error(`${type} is not a poll trigger.`);
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests: requests.filter((item) => !item.url.includes("oauth2")) };
}

function isGet(request: PluginHttpRequest) {
  return (request.method ?? "GET") === "GET";
}

function requestsIn(request: PluginHttpRequest | undefined) {
  const body = request?.json as { requests: Record<string, JsonValue>[] } | undefined;
  return body?.requests ?? [];
}

function queryOf(request: PluginHttpRequest | undefined) {
  return Object.fromEntries(new URL(request!.url).searchParams);
}

function driveFile(id: string, time: string, field = "createdTime"): JsonValue {
  return {
    id,
    name: `Doc ${id}`,
    webViewLink: `https://docs.google.com/document/d/${id}/edit`,
    createdTime: "2026-01-01T00:00:00.000Z",
    modifiedTime: "2026-01-01T00:00:00.000Z",
    [field]: time,
    owners: [{ emailAddress: "ada@example.com" }],
    lastModifyingUser: { displayName: "Grace", emailAddress: "grace@example.com" },
  };
}

describe("docs input", () => {
  test("a document is read from an ID or a link, with the tab of the link", () => {
    expect(documentRefOf(documentId)).toEqual({ id: documentId, tabId: null });
    expect(documentRefOf(`${link}?tab=t.abc123#heading=h.1`)).toEqual({
      id: documentId,
      tabId: "t.abc123",
    });
    expect(documentRefOf(`https://docs.google.com/document/u/1/d/${documentId}/edit`).id).toBe(
      documentId,
    );
    expect(() => documentRefOf("")).toThrow("Enter a document.");
    expect(() => documentRefOf("not an id")).toThrow("is not a document ID");
    expect(() => documentRefOf("https://docs.google.com/spreadsheets/d/abc/edit")).toThrow(
      "is not a link to a Google Doc",
    );
  });

  test("placeholders are wrapped in the chosen style and repeated names are dropped", () => {
    const config = {
      mapping: "pairs",
      placeholders: [
        { key: " name ", value: "Ada" },
        { key: "name", value: "Grace" },
        { key: "", value: "skipped" },
        { key: "amount", value: 1200 },
      ],
      data: "",
    };
    expect(replacementsOf(config, "curly")).toEqual([
      { name: "name", find: "{{name}}", replace: "Ada" },
      { name: "amount", find: "{{amount}}", replace: "1200" },
    ]);
    expect(replacementsOf(config, "angle").map((item) => item.find)).toEqual([
      "<<name>>",
      "<<amount>>",
    ]);
    expect(replacementsOf(config, "exact")[0]?.find).toBe("name");
  });

  test("placeholder data is read from an object or its JSON text", () => {
    const base = { mapping: "json", placeholders: [] };
    expect(replacementsOf({ ...base, data: { city: "Paris", tags: ["a"] } }, "square")).toEqual([
      { name: "city", find: "[city]", replace: "Paris" },
      { name: "tags", find: "[tags]", replace: '["a"]' },
    ]);
    expect(replacementsOf({ ...base, data: '{"city":"Rome"}' }, "single")).toEqual([
      { name: "city", find: "{city}", replace: "Rome" },
    ]);
    expect(replacementsOf({ ...base, data: "" }, "curly")).toEqual([]);
    expect(() => replacementsOf({ ...base, data: "[1]" }, "curly")).toThrow("must be an object");
    expect(() => replacementsOf({ ...base, data: "{oops" }, "curly")).toThrow("not valid JSON");
  });

  test("requests are taken from a list, one request, a batchUpdate body or JSON text", () => {
    const request = { insertPageBreak: { endOfSegmentLocation: {} } };
    expect(requestsOf([request])).toEqual([request]);
    expect(requestsOf(request)).toEqual([request]);
    expect(requestsOf({ requests: [request] })).toEqual([request]);
    expect(requestsOf(JSON.stringify([request]))).toEqual([request]);
    expect(() => requestsOf("[]")).toThrow("must be a list");
    expect(() => requestsOf([1])).toThrow("must be a list");
    expect(() => requestsOf("nope")).toThrow("not valid JSON");
  });

  test("the tabs mask reaches three levels of tabs", () => {
    expect(tabsMaskOf("tabProperties")).toBe(
      "tabs(tabProperties,childTabs(tabProperties,childTabs(tabProperties)))",
    );
  });
});

describe("docs plugin", () => {
  test("is registered with the Docs and Drive hosts and both scopes", () => {
    const plugin = builtInPlugins.find((item) => item.id === "docs");
    expect(plugin?.hosts).toEqual([
      "docs.googleapis.com",
      "www.googleapis.com",
      "oauth2.googleapis.com",
      "openidconnect.googleapis.com",
    ]);
    expect(installOf("docs", "account")?.oauth?.defaultScopes).toEqual([
      "https://www.googleapis.com/auth/documents",
      "https://www.googleapis.com/auth/drive",
    ]);
  });

  test("get document returns text, paragraphs, tables and tabs", async () => {
    const { output, requests } = await runAction("docs.get_document", { documentId: link }, () => ({
      body: document,
    }));
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`${docsUrl}?includeTabsContent=true`);
    expect(requests[0]!.headers?.Authorization).toBe("Bearer access-token");
    expect(output).toEqual({
      documentId,
      title: "Offer letter",
      url: link,
      revisionId: "rev-1",
      tabId: "t.0",
      tabTitle: "Letter",
      text: "Offer letter\nDear Jane,\nFirst point\nRole\tSalary\nEngineer\t$120,000\n\n",
      endIndex: 71,
      paragraphs: [
        { text: "Offer letter", style: "TITLE", startIndex: 1, endIndex: 14, listItem: false },
        { text: "Dear Jane,", style: "NORMAL_TEXT", startIndex: 14, endIndex: 25, listItem: false },
        { text: "First point", style: "NORMAL_TEXT", startIndex: 25, endIndex: 37, listItem: true },
        { text: "", style: "NORMAL_TEXT", startIndex: 70, endIndex: 71, listItem: false },
      ],
      tables: [
        {
          startIndex: 37,
          endIndex: 70,
          rows: [
            ["Role", "Salary"],
            ["Engineer", "$120,000"],
          ],
        },
      ],
      tabs: [
        { tabId: "t.0", title: "Letter", index: 0, parentTabId: null },
        { tabId: "t.child", title: "Notes", index: 0, parentTabId: "t.0" },
      ],
    });
  });

  test("get document reads a nested tab by name, or the tab of the link", async () => {
    const byName = await runAction(
      "docs.get_document",
      { documentId, tab: "notes", raw: "yes" },
      () => ({ body: document }),
    );
    expect(byName.output.tabId).toBe("t.child");
    expect(byName.output.text).toBe("Private\n");
    expect(byName.output.url).toBe(`${link}?tab=t.child`);
    expect(byName.output.document).toEqual(document);
    const byLink = await runAction(
      "docs.get_document",
      { documentId: `${link}?tab=t.child` },
      () => ({ body: document }),
    );
    expect(byLink.output.tabTitle).toBe("Notes");
    await expect(
      runAction("docs.get_document", { documentId, tab: "Missing" }, () => ({ body: document })),
    ).rejects.toThrow("The document has no tab called Missing. Its tabs are: Letter, Notes.");
  });

  test("get document reads a document that comes back without tabs", async () => {
    const { output } = await runAction("docs.get_document", { documentId }, () => ({
      body: { documentId, title: "Old", body: { content: [paragraph("Hello\n", 1)] } },
    }));
    expect(output.text).toBe("Hello\n");
    expect(output.tabId).toBeNull();
    expect(output.tabs).toEqual([]);
  });

  test("create document adds the content and moves it into the folder", async () => {
    const { output, requests } = await runAction(
      "docs.create_document",
      {
        title: "Notes",
        content: "Line one\nLine two",
        folderId: "https://drive.google.com/drive/folders/folder1",
      },
      (request, url): Reply => {
        if (url.pathname.endsWith(":batchUpdate")) return { body: written };
        if (url.hostname === "www.googleapis.com" && isGet(request)) {
          return { body: { parents: ["root-id"] } };
        }
        if (url.hostname === "www.googleapis.com") return { body: { id: documentId } };
        return { body: { documentId, title: "Notes", revisionId: "rev-1" } };
      },
    );
    expect(requests.map((item) => item.method ?? "GET")).toEqual(["POST", "POST", "GET", "PATCH"]);
    expect(requests[0]!.url).toBe("https://docs.googleapis.com/v1/documents");
    expect(requests[0]!.json).toEqual({ title: "Notes" });
    expect(requestsIn(requests[1])).toEqual([
      { insertText: { text: "Line one\nLine two", endOfSegmentLocation: {} } },
    ]);
    expect(queryOf(requests[3])).toEqual({
      supportsAllDrives: "true",
      fields: "id",
      addParents: "folder1",
      removeParents: "root-id",
    });
    expect(output).toEqual({ documentId, title: "Notes", url: link, revisionId: "rev-2" });
  });

  test("create document makes one call when there is no content or folder", async () => {
    const { output, requests } = await runAction(
      "docs.create_document",
      { title: "Blank" },
      () => ({
        body: { documentId, title: "Blank", revisionId: "rev-1" },
      }),
    );
    expect(requests).toHaveLength(1);
    expect(output.revisionId).toBe("rev-1");
  });

  test("append text starts on a new line and styles only the added paragraph", async () => {
    const { output, requests } = await runAction(
      "docs.append_text",
      { documentId, text: "Summary", style: "HEADING_2" },
      (request) => (isGet(request) ? { body: document } : { body: written }),
    );
    expect(queryOf(requests[0])).toEqual({
      includeTabsContent: "true",
      fields: tabsMaskOf("tabProperties,documentTab(body(content(startIndex,endIndex)))"),
    });
    expect(requestsIn(requests[1])).toEqual([
      { insertText: { text: "\nSummary", endOfSegmentLocation: {} } },
      {
        updateParagraphStyle: {
          range: { startIndex: 71, endIndex: 78 },
          paragraphStyle: { namedStyleType: "HEADING_2" },
          fields: "namedStyleType",
        },
      },
    ]);
    expect(output).toEqual({ documentId, url: link, revisionId: "rev-2" });
  });

  test("append text adds no blank line to an empty document", async () => {
    const { requests } = await runAction(
      "docs.append_text",
      { documentId, text: "First" },
      (request) => (isGet(request) ? { body: emptyDocument } : { body: written }),
    );
    expect(requestsIn(requests[1])).toEqual([
      { insertText: { text: "First", endOfSegmentLocation: {} } },
    ]);
  });

  test("append text on the same line needs no read and keeps spaces", async () => {
    const { requests } = await runAction(
      "docs.append_text",
      { documentId: `${link}?tab=t.child`, text: " and more ", placement: "same_line" },
      () => ({ body: written }),
    );
    expect(requests).toHaveLength(1);
    expect(requestsIn(requests[0])).toEqual([
      { insertText: { text: " and more ", endOfSegmentLocation: { tabId: "t.child" } } },
    ]);
  });

  test("insert text goes to the index of a tab found by name", async () => {
    const { requests } = await runAction(
      "docs.insert_text",
      { documentId, text: "Hello ", index: "14", tab: "Notes" },
      (request) => (isGet(request) ? { body: document } : { body: written }),
    );
    expect(queryOf(requests[0]).fields).toBe(tabsMaskOf("tabProperties"));
    expect(requestsIn(requests[1])).toEqual([
      { insertText: { text: "Hello ", location: { index: 14, tabId: "t.child" } } },
    ]);
    await expect(
      runAction("docs.insert_text", { documentId, text: "x", index: "0" }, () => ({})),
    ).rejects.toThrow("Index must be a whole number of at least 1.");
  });

  test("find and replace covers every tab and reports how much changed", async () => {
    const { output, requests } = await runAction(
      "docs.replace_text",
      { documentId: `${link}?tab=t.child`, find: "Acme", replace: "" },
      () => ({ body: { ...written, replies: [{ replaceAllText: { occurrencesChanged: 3 } }] } }),
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe(`${docsUrl}:batchUpdate`);
    expect(requestsIn(requests[0])).toEqual([
      { replaceAllText: { containsText: { text: "Acme", matchCase: false }, replaceText: "" } },
    ]);
    expect(output).toEqual({ documentId, url: link, revisionId: "rev-2", occurrencesChanged: 3 });
  });

  test("find and replace can match case, use a regular expression and stay in one tab", async () => {
    const { output, requests } = await runAction(
      "docs.replace_text",
      { documentId, find: "\\d+", replace: "#", matchCase: "yes", findAs: "regex", tab: "t.child" },
      () => ({ body: { ...written, replies: [{ replaceAllText: {} }] } }),
    );
    expect(requestsIn(requests[0])).toEqual([
      {
        replaceAllText: {
          containsText: { text: "\\d+", matchCase: true, searchByRegex: true },
          replaceText: "#",
          tabsCriteria: { tabIds: ["t.child"] },
        },
      },
    ]);
    expect(output.occurrencesChanged).toBe(0);
  });

  test("insert image sends the size in points and returns the object", async () => {
    const { output, requests } = await runAction(
      "docs.insert_image",
      {
        documentId,
        imageUrl: "https://example.com/chart.png",
        position: "index",
        index: "5",
        width: "300",
      },
      () => ({ body: { ...written, replies: [{ insertInlineImage: { objectId: "kix.1" } }] } }),
    );
    expect(requestsIn(requests[0])).toEqual([
      {
        insertInlineImage: {
          uri: "https://example.com/chart.png",
          location: { index: 5 },
          objectSize: { width: { magnitude: 300, unit: "PT" } },
        },
      },
    ]);
    expect(output.objectId).toBe("kix.1");
    await expect(
      runAction("docs.insert_image", { documentId, imageUrl: "chart.png" }, () => ({})),
    ).rejects.toThrow("is not a link");
  });

  test("create from template copies the template and fills in the placeholders", async () => {
    const { output, requests } = await runAction(
      "docs.create_from_template",
      {
        templateId: link,
        title: "Offer for Ada",
        folderId: "folder1",
        placeholders: [
          { key: "name", value: "Ada" },
          { key: "start_date", value: "2026-02-01" },
        ],
      },
      (_request, url): Reply =>
        url.hostname === "www.googleapis.com"
          ? { body: { id: "copy1", name: "Offer for Ada" } }
          : {
              body: {
                writeControl: { requiredRevisionId: "rev-9" },
                replies: [{ replaceAllText: { occurrencesChanged: 2 } }, { replaceAllText: {} }],
              },
            },
    );
    expect(requests).toHaveLength(2);
    expect(requests[0]!.url).toBe(
      `${driveFiles}/${documentId}/copy?supportsAllDrives=true&fields=id%2Cname%2CmimeType`,
    );
    expect(requests[0]!.json).toEqual({ name: "Offer for Ada", parents: ["folder1"] });
    expect(requests[1]!.url).toBe("https://docs.googleapis.com/v1/documents/copy1:batchUpdate");
    expect(requestsIn(requests[1])).toEqual([
      {
        replaceAllText: {
          containsText: { text: "{{name}}", matchCase: true },
          replaceText: "Ada",
        },
      },
      {
        replaceAllText: {
          containsText: { text: "{{start_date}}", matchCase: true },
          replaceText: "2026-02-01",
        },
      },
    ]);
    expect(output).toEqual({
      documentId: "copy1",
      title: "Offer for Ada",
      url: "https://docs.google.com/document/d/copy1/edit",
      revisionId: "rev-9",
      occurrencesChanged: 2,
      missing: ["start_date"],
    });
  });

  test("create from template only copies when there is nothing to fill in", async () => {
    const { output, requests } = await runAction(
      "docs.create_from_template",
      { templateId: documentId, title: "Copy", mapping: "json", data: "" },
      () => ({ body: { id: "copy1", name: "Copy" } }),
    );
    expect(requests).toHaveLength(1);
    expect(output.revisionId).toBeNull();
    expect(output.missing).toEqual([]);
  });

  test("export document names the file after the document", async () => {
    const bytes = new TextEncoder().encode("%PDF");
    const { output, requests } = await runAction(
      "docs.export_document",
      { documentId: link },
      (_request, url): Reply =>
        url.pathname.endsWith("/export") ? { bytes } : { body: { name: "Offer letter" } },
    );
    expect(requests[1]!.url).toBe(`${driveFiles}/${documentId}/export?mimeType=application%2Fpdf`);
    expect(output.name).toBe("Offer letter.pdf");
    expect(output.mimeType).toBe("application/pdf");
    expect(output.size).toBe(4);
    expect((output.file as { name: string }).name).toBe("Offer letter.pdf");
  });

  test("export document uses the given file name and format", async () => {
    const { output, requests } = await runAction(
      "docs.export_document",
      { documentId, format: "docx", fileName: "letter.docx" },
      () => ({ bytes: new Uint8Array([1, 2]) }),
    );
    expect(requests).toHaveLength(1);
    expect(output.name).toBe("letter.docx");
    expect(queryOf(requests[0]).mimeType).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
  });

  test("update document sends the requests and returns the replies", async () => {
    const request = { insertPageBreak: { endOfSegmentLocation: {} } };
    const { output, requests } = await runAction(
      "docs.update_document",
      { documentId, requests: JSON.stringify([request]) },
      () => ({ body: { ...written, replies: [{}] } }),
    );
    expect(requestsIn(requests[0])).toEqual([request]);
    expect(output).toEqual({ documentId, url: link, revisionId: "rev-2", replies: [{}] });
  });

  test("find documents searches Drive for Google Docs by name", async () => {
    const { output, requests } = await runAction(
      "docs.find_documents",
      { name: "Ada's letter", folderId: "folder1", maxResults: "5" },
      () => ({
        body: { files: [driveFile("d1", "2026-01-02T00:00:00.000Z")], nextPageToken: "next" },
      }),
    );
    const query = queryOf(requests[0]);
    expect(query.q).toBe(
      "mimeType = 'application/vnd.google-apps.document' and trashed = false and name contains 'Ada\\'s letter' and 'folder1' in parents",
    );
    expect(query.pageSize).toBe("5");
    expect(query.orderBy).toBe("modifiedTime desc");
    expect(output).toEqual({
      documents: [
        {
          documentId: "d1",
          title: "Doc d1",
          url: "https://docs.google.com/document/d/d1/edit",
          createdTime: "2026-01-02T00:00:00.000Z",
          modifiedTime: "2026-01-01T00:00:00.000Z",
          owners: ["ada@example.com"],
          modifiedBy: "grace@example.com",
        },
      ],
      count: 1,
      hasMore: true,
    });
    await expect(
      runAction("docs.find_documents", { maxResults: "500" }, () => ({})),
    ).rejects.toThrow("Max results must be a whole number from 1 to 100.");
  });

  test("a missing Drive scope is explained", async () => {
    await expect(
      runAction("docs.create_from_template", { templateId: documentId, title: "Copy" }, () => ({
        status: 403,
        body: {
          error: {
            code: 403,
            message: "Request had insufficient authentication scopes.",
            status: "PERMISSION_DENIED",
            details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }],
          },
        },
      })),
    ).rejects.toThrow("Reconnect the plugin and include the drive scope.");
  });

  test("an index outside the document is explained", async () => {
    await expect(
      runAction("docs.insert_text", { documentId, text: "x", index: "500" }, () => ({
        status: 400,
        body: {
          error: {
            code: 400,
            message:
              "Invalid requests[0].insertText: Index 500 must be less than the end index of the referenced segment, 71.",
            status: "INVALID_ARGUMENT",
          },
        },
      })),
    ).rejects.toThrow(
      "That index is outside the document. Index 500 must be less than the end index of the referenced segment, 71.",
    );
  });

  test("a missing document is explained", async () => {
    await expect(
      runAction("docs.get_document", { documentId }, () => ({ status: 404, body: {} })),
    ).rejects.toThrow("Google Docs could not find that document.");
  });
});

describe("docs triggers", () => {
  test("the first check records where to start and returns nothing", async () => {
    const before = Date.now();
    const { items, state, requests } = await runPoll("docs.new_document", {}, null, () => ({
      body: { files: [driveFile("old", "2026-01-01T00:00:00.000Z")] },
    }));
    expect(items).toEqual([]);
    expect(requests).toHaveLength(1);
    const since = Date.parse((state as { since: string }).since);
    expect(since).toBeGreaterThanOrEqual(before);
    expect((state as { ids: string[] }).ids).toEqual([]);
  });

  test("new documents come oldest first and move the cursor", async () => {
    const state = { since: "2026-01-05T10:00:00.000Z", ids: ["seen"] };
    const {
      items,
      state: next,
      requests,
    } = await runPoll("docs.new_document", { folderId: "folder1" }, state, () => ({
      body: {
        files: [
          driveFile("seen", "2026-01-05T10:00:00.000Z"),
          driveFile("b", "2026-01-05T10:02:00.000Z"),
          driveFile("a", "2026-01-05T10:01:00.000Z"),
        ],
      },
    }));
    const query = queryOf(requests[0]);
    expect(query.q).toBe(
      "mimeType = 'application/vnd.google-apps.document' and trashed = false and createdTime >= '2026-01-05T10:00:00.000Z' and 'folder1' in parents",
    );
    expect(query.orderBy).toBe("createdTime");
    expect(query.pageSize).toBe("21");
    expect(items.map((item) => (item as { documentId: string }).documentId)).toEqual(["a", "b"]);
    expect(next).toEqual({ since: "2026-01-05T10:02:00.000Z", ids: ["b"] });
  });

  test("a check passes on at most the limit and keeps the rest for the next one", async () => {
    const files = [
      driveFile("a", "2026-01-05T10:01:00.000Z"),
      driveFile("b", "2026-01-05T10:01:00.000Z"),
      driveFile("c", "2026-01-05T10:03:00.000Z"),
    ];
    const first = await runPoll(
      "docs.new_document",
      {},
      { since: "2026-01-05T10:00:00.000Z", ids: [] },
      () => ({ body: { files } }),
      1,
    );
    expect(first.items).toHaveLength(1);
    expect(first.state).toEqual({ since: "2026-01-05T10:01:00.000Z", ids: ["a"] });
    const second = await runPoll(
      "docs.new_document",
      {},
      first.state,
      () => ({ body: { files } }),
      5,
    );
    expect(second.items.map((item) => (item as { documentId: string }).documentId)).toEqual([
      "b",
      "c",
    ]);
    expect(second.state).toEqual({ since: "2026-01-05T10:03:00.000Z", ids: ["c"] });
  });

  test("document updated watches one document by its modified time", async () => {
    const state = { since: "2026-01-05T10:00:00.000Z", ids: [] };
    const route: Route = () => ({
      body: driveFile(documentId, "2026-01-05T10:30:00.000Z", "modifiedTime"),
    });
    const changed = await runPoll("docs.document_updated", { documentId: link }, state, route);
    expect(changed.requests[0]!.url.startsWith(`${driveFiles}/${documentId}?`)).toBe(true);
    expect(changed.items).toHaveLength(1);
    expect(changed.state).toEqual({ since: "2026-01-05T10:30:00.000Z", ids: [documentId] });
    const unchanged = await runPoll(
      "docs.document_updated",
      { documentId: link },
      changed.state,
      route,
    );
    expect(unchanged.items).toEqual([]);
    expect(unchanged.state).toEqual(changed.state);
  });

  test("document updated lists by modified time when no document is given", async () => {
    const { requests } = await runPoll(
      "docs.document_updated",
      {},
      { since: "2026-01-05T10:00:00.000Z", ids: [] },
      () => ({ body: { files: [] } }),
    );
    const query = queryOf(requests[0]);
    expect(query.q).toContain("modifiedTime >= '2026-01-05T10:00:00.000Z'");
    expect(query.orderBy).toBe("modifiedTime");
  });
});
