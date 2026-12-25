import type { JsonValue } from "../../graph.ts";
import type { PluginStorage } from "../contract.ts";
import { isRecord, statusOf } from "../google/api.ts";
import {
  callForms,
  deleteWatchIfPresent,
  formsBodyScope,
  formsResponsesScope,
  isAlreadyExistsError,
} from "./api.ts";
import type { FormsCall } from "./api.ts";
import { listOf, stringOf } from "./input.ts";

export type WatchEvent = "RESPONSES" | "SCHEMA";

export type Watch = { eventType: string; watchId: string; created?: boolean };

export type WatchTarget = {
  call: Omit<FormsCall, "scope">;
  storage: PluginStorage;
  formId: string;
  user: string;
};

type Holders = { created: boolean; users: string[] };

function watchPathOf(formId: string, watchId?: string) {
  const path = `/${encodeURIComponent(formId)}/watches`;
  return watchId ? `${path}/${encodeURIComponent(watchId)}` : path;
}

function scopeOf(eventType: string) {
  return eventType === "SCHEMA" ? formsBodyScope : formsResponsesScope;
}

export function storedWatchesOf(state: JsonValue): Watch[] {
  if (!isRecord(state)) return [];
  const watches = listOf(state.watches).flatMap((entry): Watch[] => {
    if (!isRecord(entry)) return [];
    const watchId = stringOf(entry.watchId);
    if (!watchId) return [];
    const created = typeof entry.created === "boolean" ? { created: entry.created } : {};
    return [{ eventType: stringOf(entry.eventType) ?? "", watchId, ...created }];
  });
  const legacyId = stringOf(state.watchId);
  return legacyId ? [...watches, { eventType: "", watchId: legacyId }] : watches;
}

async function renewWatch(call: Omit<FormsCall, "scope">, formId: string, watch: Watch) {
  return callForms({
    ...call,
    scope: scopeOf(watch.eventType),
    request: { method: "POST", path: `${watchPathOf(formId, watch.watchId)}:renew`, json: {} },
  });
}

export async function ensureWatch(
  call: Omit<FormsCall, "scope">,
  formId: string,
  topicName: string,
  eventType: WatchEvent,
): Promise<Watch | null> {
  const scope = scopeOf(eventType);
  try {
    const body = await callForms({
      ...call,
      scope,
      request: {
        method: "POST",
        path: watchPathOf(formId),
        json: { watch: { target: { topic: { topicName } }, eventType } },
      },
    });
    const watchId = isRecord(body) ? stringOf(body.id) : null;
    return watchId ? { eventType, watchId, created: true } : null;
  } catch (error) {
    if (!isAlreadyExistsError(error)) throw error;
    const listed = await callForms({ ...call, scope, request: { path: watchPathOf(formId) } });
    const watches = isRecord(listed) ? listOf(listed.watches) : [];
    const match = watches.find(
      (item) =>
        isRecord(item) &&
        stringOf(item.eventType) === eventType &&
        isRecord(item.target) &&
        isRecord(item.target.topic) &&
        stringOf(item.target.topic.topicName) === topicName,
    );
    const existingId = isRecord(match) ? stringOf(match.id) : null;
    if (!existingId) throw error;
    const renewed = await renewWatch(call, formId, { eventType, watchId: existingId });
    const watchId = (isRecord(renewed) ? stringOf(renewed.id) : null) ?? existingId;
    return { eventType, watchId, created: false };
  }
}

// Google allows one watch per form, event and account, so workflows share it. Who uses each one is
// kept in storage, so turning one workflow off leaves the watch in place for the others.
function holdersKeyOf(formId: string, watchId: string) {
  return `forms-watch:${formId}:${watchId}`;
}

async function holdersOf(storage: PluginStorage, key: string): Promise<Holders | null> {
  const value = await storage.get(key);
  if (!isRecord(value)) return null;
  return {
    created: value.created === true,
    users: listOf(value.users).filter((user): user is string => typeof user === "string"),
  };
}

export async function holdWatch({ storage, formId, user }: WatchTarget, watch: Watch) {
  const key = holdersKeyOf(formId, watch.watchId);
  const known = await holdersOf(storage, key);
  const created = known?.created === true || watch.created !== false;
  if (known?.users.includes(user) && known.created === created) return;
  await storage.set(key, { created, users: [...new Set([...(known?.users ?? []), user])] });
}

// A watch this trigger found already there is left alone, as it may belong to something else.
export async function releaseWatch({ call, storage, formId, user }: WatchTarget, watch: Watch) {
  const key = holdersKeyOf(formId, watch.watchId);
  const known = await holdersOf(storage, key);
  const users = known?.users.filter((item) => item !== user) ?? [];
  const created = known?.created ?? watch.created !== false;
  if (users.length > 0) {
    await storage.set(key, { created, users });
    return;
  }
  if (created) {
    await deleteWatchIfPresent({ ...call, scope: formsBodyScope }, formId, watch.watchId);
  }
  if (known) await storage.delete(key);
}

export async function keepWatchAlive(
  target: WatchTarget,
  topicName: string,
  eventType: WatchEvent,
  stored: Watch | undefined,
) {
  const { call, storage, formId } = target;
  let watch: Watch | null = null;
  if (stored) {
    try {
      await renewWatch(call, formId, stored);
      watch = stored;
    } catch (error) {
      if (statusOf(error) !== 404) throw error;
      await storage.delete(holdersKeyOf(formId, stored.watchId));
    }
  }
  watch ??= await ensureWatch(call, formId, topicName, eventType);
  if (watch) await holdWatch(target, watch);
  return watch;
}
