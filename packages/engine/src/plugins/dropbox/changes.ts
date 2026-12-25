import type { JsonValue } from "../../graph.ts";
import type { PluginStorage } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { callDropbox, errorSummaryOf, failureOf, requestDropbox } from "./api.ts";
import type { DropboxCall } from "./api.ts";
import { entriesOf, summaryOf } from "./files.ts";

export const includeOptions = ["files", "files_folders", "all"] as const;

export type ChangeOptions = {
  call: DropboxCall;
  storage: PluginStorage;
  key: string;
  legacyKey?: string;
  path: string;
  recursive: boolean;
  include: (typeof includeOptions)[number];
  startFrom: "now" | "existing";
  limit: number;
};

type Page = { entries: JsonValue[]; cursor: string; hasMore: boolean };

function pageOf(body: JsonValue): Page {
  const cursor = isRecord(body) && typeof body.cursor === "string" ? body.cursor : "";
  if (!cursor) throw new Error("Dropbox did not say where the list of changes continues.");
  return { entries: entriesOf(body), cursor, hasMore: isRecord(body) && body.has_more === true };
}

function savedCursorOf(saved: JsonValue, watching: string) {
  if (!isRecord(saved) || saved.watching !== watching) return null;
  return typeof saved.cursor === "string" && saved.cursor ? saved.cursor : null;
}

function isWanted(change: JsonRecord, include: ChangeOptions["include"]) {
  if (include === "all") return true;
  if (change.type === "deleted") return false;
  return include === "files_folders" || change.type === "file";
}

export async function listChanges(options: ChangeOptions): Promise<JsonValue> {
  const { call, storage, key, limit } = options;
  const watching = JSON.stringify([call.installed?.account ?? "", options.path, options.recursive]);
  const listArgs = {
    path: options.path,
    recursive: options.recursive,
    limit,
    include_non_downloadable_files: true,
  };
  const result = (changes: JsonRecord[], hasMore: boolean, started: boolean): JsonValue => ({
    changes,
    count: changes.length,
    hasMore,
    started,
  });

  async function startFromNow() {
    const latest = await callDropbox(call, {
      path: "/files/list_folder/get_latest_cursor",
      args: listArgs,
    });
    const cursor = isRecord(latest) && typeof latest.cursor === "string" ? latest.cursor : "";
    if (!cursor) throw new Error("Dropbox did not say where to start watching from.");
    await storage.set(key, { cursor, watching });
    return result([], false, true);
  }

  let source = key;
  let stored = await storage.get(key);
  if (stored === null && options.legacyKey) {
    stored = await storage.get(options.legacyKey);
    if (stored !== null) source = options.legacyKey;
  }
  const saved = savedCursorOf(stored, watching);
  let page: Page;
  if (saved) {
    const response = await requestDropbox(call, {
      path: "/files/list_folder/continue",
      args: { cursor: saved },
    });
    // Dropbox drops a cursor it can no longer follow, and the only way on is to start again.
    if (response.status === 409 && errorSummaryOf(response).startsWith("reset")) {
      return startFromNow();
    }
    if (response.status >= 400) throw new Error(failureOf(response, call.scope));
    page = pageOf(response.body);
  } else if (options.startFrom === "now") {
    return startFromNow();
  } else {
    page = pageOf(await callDropbox(call, { path: "/files/list_folder", args: listArgs }));
  }

  const entries = [...page.entries];
  while (page.hasMore && entries.length < limit) {
    page = pageOf(
      await callDropbox(call, {
        path: "/files/list_folder/continue",
        args: { cursor: page.cursor },
      }),
    );
    entries.push(...page.entries);
  }

  // Two runs can start from the same position when Dropbox notifies twice in a row. The one
  // that finishes second finds the position already moved and returns nothing, not the same files.
  if (savedCursorOf(await storage.get(source), watching) !== saved) return result([], false, false);
  await storage.set(key, { cursor: page.cursor, watching });
  // Left in place, a workflow copied later would pick up this old position and repeat its changes.
  if (saved && source !== key) await storage.delete(source);
  const changes = entries.map(summaryOf).filter((change) => isWanted(change, options.include));
  return result(changes, page.hasMore, saved === null);
}
