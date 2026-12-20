import { billingEnabled } from "~/lib/billing/config";

import { missingNodeTypesOf } from "./compatibility";
import { parseDirectoryListResponse, parseDirectoryPayloadResponse } from "./directory-parse";
import type { DirectoryListResponse, DirectoryPayloadResponse } from "./directory-parse";
import { prepareImportedTemplate } from "./sanitize";
import { listDirectoryInput, templatePayloadSchema } from "./schemas";
import type { ImportTemplateInput, ListDirectoryInput, TemplatePayload } from "./schemas";
import {
  getDirectoryTemplate as getLocalDirectoryTemplate,
  getSharedTemplate,
  importTemplate as importLocalTemplate,
  importTemplatePayload,
  listDirectory as listLocalDirectory,
} from "./service";

export { parseDirectoryListResponse, parseDirectoryPayloadResponse };
export type { DirectoryListResponse, DirectoryPayloadResponse };

export const cloudAppUrl = "https://app.chainos.run";

const directoryTimeoutMs = 10_000;
const directoryListCacheMs = 60_000;
const directoryListMaxBytes = 512_000;
const directoryPayloadMaxBytes = 2_000_000;

export type DirectoryStatus = "ok" | "off" | "unreachable";

type DirectoryItem = DirectoryListResponse["items"][number];

type RemotePage = {
  items: (DirectoryItem & { creatorId: string; creatorImage: string | null })[];
  nextCursor: string | null;
};

type CachedList = { expiresAt: number; page: RemotePage };

const listCache = new Map<string, CachedList>();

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

function cacheKeyOf(base: string, input: ListDirectoryInput) {
  return JSON.stringify({
    base,
    category: input.category ?? null,
    query: input.query ?? null,
    cursor: input.cursor ?? null,
    limit: input.limit ?? 20,
  });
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
  const key = cacheKeyOf(base, input);
  const cached = listCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.page;
  const response = await fetchDirectory(base, directoryQuery(input));
  if (!response.ok) throw new Error("The template directory could not be reached.");
  const parsed = parseDirectoryListResponse(await readCappedJson(response, directoryListMaxBytes));
  const page: RemotePage = {
    ...parsed,
    items: parsed.items.map((item) => ({
      ...item,
      creatorId: item.creatorId ?? item.token,
      creatorImage: item.creatorImage ?? null,
    })),
  };
  listCache.set(key, { expiresAt: Date.now() + directoryListCacheMs, page });
  return page;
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
