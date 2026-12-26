import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { documentUrlOf } from "./api.ts";

export type TabInfo = {
  tabId: string;
  title: string;
  index: number;
  parentTabId: string | null;
  content: JsonValue[];
};

export type Paragraph = {
  text: string;
  style: string;
  startIndex: number;
  endIndex: number;
  listItem: boolean;
};

export type Table = { startIndex: number; endIndex: number; rows: string[][] };

const tabDepth = 3;

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function numberOf(value: JsonValue | undefined, fallback = 0) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function listOf(value: JsonValue | undefined) {
  return Array.isArray(value) ? value : [];
}

function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

// Tabs nest at most three levels deep, so the mask is written out that far. Asking for childTabs
// without one would send back the whole content of every nested tab.
export function tabsMaskOf(inner: string) {
  let mask = inner;
  for (let level = 1; level < tabDepth; level += 1) mask = `${inner},childTabs(${mask})`;
  return `tabs(${mask})`;
}

function contentOf(holder: JsonValue | undefined) {
  return listOf(recordOf(recordOf(holder).body).content);
}

function flatTabsOf(tabs: JsonValue[]): TabInfo[] {
  return tabs.flatMap((tab) => {
    const record = recordOf(tab);
    const properties = recordOf(record.tabProperties);
    const tabId = stringOf(properties.tabId);
    const own: TabInfo[] = tabId
      ? [
          {
            tabId,
            title: stringOf(properties.title) ?? "",
            index: numberOf(properties.index),
            parentTabId: stringOf(properties.parentTabId),
            content: contentOf(record.documentTab),
          },
        ]
      : [];
    return [...own, ...flatTabsOf(listOf(record.childTabs))];
  });
}

export function tabsOf(document: JsonValue): TabInfo[] {
  const record = recordOf(document);
  const tabs = flatTabsOf(listOf(record.tabs));
  if (tabs.length > 0 || !isRecord(record.body)) return tabs;
  return [{ tabId: "", title: "", index: 0, parentTabId: null, content: contentOf(record) }];
}

export function tabIn(tabs: TabInfo[], wanted: string | null) {
  if (!wanted) {
    const first = tabs[0];
    if (!first) throw new Error("Google Docs did not return the content of the document.");
    return first;
  }
  const lowered = wanted.toLowerCase();
  const found =
    tabs.find((tab) => tab.tabId === wanted) ??
    tabs.find((tab) => tab.title === wanted) ??
    tabs.find((tab) => tab.title.toLowerCase() === lowered);
  if (!found) {
    const titles = tabs.map((tab) => tab.title).filter(Boolean);
    throw new Error(
      `The document has no tab called ${wanted}. Its tabs are: ${titles.join(", ") || "none"}.`,
    );
  }
  return found;
}

function elementTextOf(element: JsonValue) {
  const record = recordOf(element);
  const run = stringOf(recordOf(record.textRun).content);
  if (run !== null) return run;
  const person = recordOf(recordOf(record.person).personProperties);
  if (isRecord(record.person)) return stringOf(person.name) ?? stringOf(person.email) ?? "";
  const link = recordOf(recordOf(record.richLink).richLinkProperties);
  if (isRecord(record.richLink)) return stringOf(link.title) ?? stringOf(link.uri) ?? "";
  return "";
}

function paragraphTextOf(paragraph: JsonRecord) {
  return listOf(paragraph.elements).map(elementTextOf).join("");
}

function withoutLineEnd(text: string) {
  return text.endsWith("\n") ? text.slice(0, -1) : text;
}

function rowsOf(table: JsonRecord) {
  return listOf(table.tableRows).map((row) =>
    listOf(recordOf(row).tableCells).map((cell) =>
      withoutLineEnd(textOfContent(listOf(recordOf(cell).content))),
    ),
  );
}

export function textOfContent(content: JsonValue[]): string {
  return content
    .map((element) => {
      const record = recordOf(element);
      if (isRecord(record.paragraph)) return paragraphTextOf(record.paragraph);
      if (isRecord(record.table)) {
        return `${rowsOf(record.table)
          .map((row) => row.join("\t"))
          .join("\n")}\n`;
      }
      if (isRecord(record.tableOfContents)) {
        return textOfContent(listOf(record.tableOfContents.content));
      }
      return "";
    })
    .join("");
}

export function endIndexOf(content: JsonValue[]) {
  return numberOf(recordOf(content.at(-1)).endIndex, 1);
}

export function paragraphsOf(content: JsonValue[]): Paragraph[] {
  return content.flatMap((element) => {
    const record = recordOf(element);
    if (!isRecord(record.paragraph)) return [];
    return [
      {
        text: withoutLineEnd(paragraphTextOf(record.paragraph)),
        style: stringOf(recordOf(record.paragraph.paragraphStyle).namedStyleType) ?? "NORMAL_TEXT",
        startIndex: numberOf(record.startIndex),
        endIndex: numberOf(record.endIndex),
        listItem: isRecord(record.paragraph.bullet),
      },
    ];
  });
}

export function tablesOf(content: JsonValue[]): Table[] {
  return content.flatMap((element) => {
    const record = recordOf(element);
    if (!isRecord(record.table)) return [];
    return [
      {
        startIndex: numberOf(record.startIndex),
        endIndex: numberOf(record.endIndex),
        rows: rowsOf(record.table),
      },
    ];
  });
}

export function documentOf(document: JsonValue, wantedTab: string | null): JsonRecord {
  const record = recordOf(document);
  const documentId = stringOf(record.documentId) ?? "";
  const tabs = tabsOf(document);
  const tab = tabIn(tabs, wantedTab);
  return {
    documentId,
    title: stringOf(record.title) ?? "",
    url: documentUrlOf(documentId, wantedTab ? tab.tabId : null),
    revisionId: stringOf(record.revisionId),
    tabId: tab.tabId || null,
    tabTitle: tab.title || null,
    text: textOfContent(tab.content),
    endIndex: endIndexOf(tab.content),
    paragraphs: paragraphsOf(tab.content),
    tables: tablesOf(tab.content),
    tabs: tabs
      .filter((item) => item.tabId)
      .map(({ tabId, title, index, parentTabId }) => ({ tabId, title, index, parentTabId })),
  };
}

export function revisionIdOf(reply: JsonValue) {
  return stringOf(recordOf(recordOf(reply).writeControl).requiredRevisionId);
}

export function writeResultOf(documentId: string, reply: JsonValue): JsonRecord {
  return { documentId, url: documentUrlOf(documentId), revisionId: revisionIdOf(reply) };
}

export function repliesOf(reply: JsonValue) {
  return listOf(recordOf(reply).replies);
}

export function driveDocumentOf(file: JsonValue): JsonRecord {
  const record = recordOf(file);
  const documentId = stringOf(record.id) ?? "";
  const editor = recordOf(record.lastModifyingUser);
  return {
    documentId,
    title: stringOf(record.name) ?? "",
    url: stringOf(record.webViewLink) ?? documentUrlOf(documentId),
    createdTime: stringOf(record.createdTime),
    modifiedTime: stringOf(record.modifiedTime),
    owners: listOf(record.owners).flatMap((owner) =>
      isRecord(owner) && typeof owner.emailAddress === "string" ? [owner.emailAddress] : [],
    ),
    modifiedBy: stringOf(editor.emailAddress) ?? stringOf(editor.displayName),
  };
}
