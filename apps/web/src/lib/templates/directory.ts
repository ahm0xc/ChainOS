import { billingEnabled } from "~/lib/billing/config";

import { missingNodeTypesOf } from "./compatibility";
import {
  parseDirectoryIndexResponse,
  parseDirectoryListResponse,
  parseDirectoryPayloadResponse,
} from "./directory-parse";
import type {
  DirectoryCard,
  DirectoryListResponse,
  DirectoryPayloadResponse,
} from "./directory-parse";
import { pluginIdsOf } from "./directory-search";
import { prepareImportedTemplate } from "./sanitize";
import { listDirectoryInput, templatePayloadSchema } from "./schemas";
import type { ImportTemplateInput, ListDirectoryInput, TemplatePayload } from "./schemas";
import {
  getDirectoryTemplate as getLocalDirectoryTemplate,
  getSharedTemplate,
  importTemplate as importLocalTemplate,
  importTemplatePayload,
  listDirectory as listLocalDirectory,
  listDirectoryIndex,
} from "./service";

export { parseDirectoryListResponse, parseDirectoryPayloadResponse };
export type { DirectoryListResponse, DirectoryPayloadResponse };

export const cloudAppUrl = "https://app.chainos.run";

const directoryTimeoutMs = 10_000;
const directorySnapshotFreshMs = 60_000;
const directorySnapshotMaxAgeMs = 10 * 60_000;
const directoryListMaxBytes = 512_000;
const directoryIndexMaxBytes = 8_000_000;
const directoryPayloadMaxBytes = 2_000_000;
const directoryFallbackPageSize = 50;

export type DirectoryStatus = "ok" | "off" | "unreachable";

type DirectoryItem = DirectoryListResponse["items"][number];

type Snapshot = { fetchedAt: number; items: DirectoryCard[] };

const snapshots = new Map<string, Snapshot>();
const refreshes = new Map<string, Promise<Snapshot>>();

export function isChainosCloud() {
  return billingEnabled;
}

export function remoteDirectoryBase() {
  if (billingEnabled) return null;
  const raw = process.env.TEMPLATE_DIRECTORY_URL;
  if (raw === "") return null;
  if (raw === undefined) return cloudAppUrl;
  return raw.replace(/\/$/, "");
}

async function readCappedJson(response: Response, maxBytes: number) {
  const length = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(length) && length > maxBytes) {
    throw new Error("The template directory sent a response that is too large.");
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new Error("The template directory sent a response that is too large.");
  }
  return JSON.parse(new TextDecoder().decode(buffer)) as unknown;
}

async function fetchDirectory(base: string, path: string, init?: RequestInit) {
  const url = new URL(path, `${base}/`);
  const response = await fetch(url, {
    ...init,
    headers: {
      Accept: "application/json",
      "User-Agent": "chainos-template-directory",
      ...init?.headers,
    },
    signal: AbortSignal.timeout(directoryTimeoutMs),
    redirect: "error",
  });
  return response;
}

function directoryQuery(input: ListDirectoryInput) {
  const params = new URLSearchParams();
  if (input.category) params.set("category", input.category);
  if (input.query) params.set("query", input.query);
  if (input.cursor) params.set("cursor", input.cursor);
  if (input.limit) params.set("limit", String(input.limit));
  const query = params.toString();
  return query ? `/api/templates?${query}` : "/api/templates";
}

async function fetchRemoteList(base: string, input: ListDirectoryInput) {
  const response = await fetchDirectory(base, directoryQuery(input));
  if (!response.ok) throw new Error("The template directory could not be reached.");
  const parsed = parseDirectoryListResponse(await readCappedJson(response, directoryListMaxBytes));
  return {
    nextCursor: parsed.nextCursor,
    items: parsed.items.map((item) => ({
      ...item,
      creatorId: item.creatorId ?? item.token,
      creatorImage: item.creatorImage ?? null,
    })),
  };
}

function cardOf(item: DirectoryItem): DirectoryCard {
  return {
    token: item.token,
    name: item.name,
    summary: item.summary,
    category: item.category,
    creatorName: item.creatorName,
    creatorId: item.creatorId ?? item.token,
    creatorImage: item.creatorImage ?? null,
    plugins: pluginIdsOf(item.requirements),
    importCount: item.importCount,
    updatedAt: item.updatedAt,
  };
}

async function fetchRemotePages(base: string) {
  const items: DirectoryCard[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await fetchRemoteList(base, {
      cursor: cursor ?? undefined,
      limit: directoryFallbackPageSize,
    });
    items.push(...page.items.map(cardOf));
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) {
      throw new Error("The template directory sent the same page twice.");
    }
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}

async function fetchRemoteIndex(base: string) {
  const response = await fetchDirectory(base, "/api/templates/all");
  if (response.status === 404) return fetchRemotePages(base);
  if (!response.ok) throw new Error("The template directory could not be reached.");
  return parseDirectoryIndexResponse(await readCappedJson(response, directoryIndexMaxBytes)).items;
}

function refreshSnapshot(base: string) {
  const running = refreshes.get(base);
  if (running) return running;
  const next = fetchRemoteIndex(base)
    .then((items) => {
      const snapshot = { fetchedAt: Date.now(), items };
      snapshots.set(base, snapshot);
      return snapshot;
    })
    .finally(() => refreshes.delete(base));
  refreshes.set(base, next);
  return next;
}

async function remoteSnapshot(base: string) {
  const current = snapshots.get(base);
  const age = current ? Date.now() - current.fetchedAt : Number.POSITIVE_INFINITY;
  if (!current || age > directorySnapshotMaxAgeMs) return refreshSnapshot(base);
  if (age > directorySnapshotFreshMs) refreshSnapshot(base).catch(() => undefined);
  return current;
}

async function fetchRemotePayload(base: string, token: string) {
  const response = await fetchDirectory(base, `/api/templates/${encodeURIComponent(token)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The template directory could not be reached.");
  return parseDirectoryPayloadResponse(await readCappedJson(response, directoryPayloadMaxBytes));
}

function publicFromPayload(token: string, payload: DirectoryPayloadResponse) {
  const prepared = prepareImportedTemplate(payload.graph);
  return {
    token,
    name: payload.name,
    summary: payload.summary,
    description: payload.description,
    category: payload.category,
    creatorName: payload.creatorName,
    creatorId: payload.creatorId ?? token,
    creatorImage: payload.creatorImage ?? null,
    version: payload.version,
    graph: prepared.graph,
    requirements: prepared.requirements,
    requirementNotes: payload.requirementNotes,
    importCount: payload.importCount,
    updatedAt: payload.updatedAt ?? null,
    isReviewed: payload.isReviewed,
    missingNodeTypes: missingNodeTypesOf(prepared.graph, prepared.requirements),
  };
}

export async function browseDirectory(input: ListDirectoryInput = {}) {
  const parsed = listDirectoryInput.parse(input);
  if (billingEnabled) {
    const page = await listLocalDirectory(parsed);
    return { ...page, status: "ok" as const };
  }
  const base = remoteDirectoryBase();
  if (!base) return { items: [], nextCursor: null, status: "off" as const };
  try {
    const page = await fetchRemoteList(base, parsed);
    return { ...page, status: "ok" as const };
  } catch {
    return { items: [], nextCursor: null, status: "unreachable" as const };
  }
}

export async function directoryIndex(): Promise<{
  items: DirectoryCard[];
  status: DirectoryStatus;
}> {
  if (billingEnabled) return { items: await listDirectoryIndex(), status: "ok" };
  const base = remoteDirectoryBase();
  if (!base) return { items: [], status: "off" };
  try {
    const snapshot = await remoteSnapshot(base);
    return { items: snapshot.items, status: "ok" };
  } catch {
    return { items: [], status: "unreachable" };
  }
}

export async function loadDirectoryTemplate(token: string) {
  if (billingEnabled) {
    const found = await getLocalDirectoryTemplate(token);
    if (!found) return null;
    return {
      ...found,
      missingNodeTypes: missingNodeTypesOf(found.graph, found.requirements),
    };
  }
  const base = remoteDirectoryBase();
  if (!base) throw new Error("The template directory is turned off on this instance.");
  try {
    const payload = await fetchRemotePayload(base, token);
    if (!payload) return null;
    return publicFromPayload(token, payload);
  } catch (error) {
    if (error instanceof Error && error.message.includes("turned off")) throw error;
    throw new Error("The template directory could not be reached.");
  }
}

export async function loadTemplateView(token: string, prefer: "link" | "directory") {
  if (prefer === "link") {
    const shared = await getSharedTemplate(token);
    if (shared) return { source: "link" as const, template: shared };
    const listed = await loadDirectoryTemplate(token).catch(() => null);
    return listed ? { source: "directory" as const, template: listed } : null;
  }
  const listed = await loadDirectoryTemplate(token).catch((error: unknown) => {
    if (error instanceof Error) return error;
    throw error;
  });
  if (listed && !(listed instanceof Error)) {
    return { source: "directory" as const, template: listed };
  }
  const shared = await getSharedTemplate(token);
  if (shared) return { source: "link" as const, template: shared };
  if (listed) throw listed;
  return null;
}

export async function loadDirectoryPayload(token: string): Promise<TemplatePayload | null> {
  const found = await loadDirectoryTemplate(token);
  if (!found) return null;
  return templatePayloadSchema.parse({
    format: "chainos-template",
    formatVersion: 1,
    name: found.name,
    summary: found.summary,
    description: found.description,
    category: found.category,
    creatorName: found.creatorName,
    graph: found.graph,
    requirements: found.requirements,
    requirementNotes: found.requirementNotes,
  });
}

export function directoryOffMessage() {
  return "The template directory is turned off on this instance.";
}

export function directoryUnreachableMessage() {
  return "The template directory could not be reached.";
}

export async function importDirectoryTemplate(userId: string, input: ImportTemplateInput) {
  if (billingEnabled) return importLocalTemplate(userId, { ...input, source: "directory" });
  const payload = await loadDirectoryPayload(input.token);
  if (!payload) throw new Error("This template is not available.");
  return importTemplatePayload(userId, {
    payload,
    projectId: input.projectId,
    name: input.name,
  });
}
