import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { plainTextOf } from "./blocks.ts";
import { simplifyProperties } from "./properties.ts";

function iconOf(icon: JsonValue | undefined) {
  if (!isRecord(icon)) return null;
  if (icon.type === "emoji") return stringOf(icon.emoji);
  const kind = stringOf(icon.type);
  const holder = kind ? icon[kind] : null;
  return isRecord(holder) ? (stringOf(holder.url) ?? stringOf(holder.name)) : null;
}

function parentOf(parent: JsonValue | undefined) {
  if (!isRecord(parent)) return null;
  const type = stringOf(parent.type);
  const id = type ? parent[type] : null;
  const shaped: JsonRecord = { type, id: typeof id === "string" ? id : null };
  if (typeof parent.database_id === "string") shaped.databaseId = parent.database_id;
  if (typeof parent.data_source_id === "string") shaped.dataSourceId = parent.data_source_id;
  return shaped;
}

function titleOf(properties: JsonValue | undefined) {
  if (!isRecord(properties)) return "";
  const title = Object.values(properties).find(
    (property) => isRecord(property) && property.type === "title",
  );
  return isRecord(title) ? plainTextOf(title.title) : "";
}

function common(item: JsonRecord) {
  return {
    id: item.id ?? null,
    url: item.url ?? null,
    createdTime: item.created_time ?? null,
    lastEditedTime: item.last_edited_time ?? null,
    inTrash: item.in_trash === true || item.archived === true,
  };
}

export function simplifyPage(page: JsonValue): JsonValue {
  if (!isRecord(page)) return page;
  return {
    ...common(page),
    name: titleOf(page.properties),
    icon: iconOf(page.icon),
    parent: parentOf(page.parent),
    properties: simplifyProperties(page.properties),
  };
}

function propertyTypesOf(properties: JsonValue | undefined) {
  const types: JsonRecord = {};
  if (!isRecord(properties)) return types;
  for (const [name, property] of Object.entries(properties)) {
    if (isRecord(property)) types[name] = property.type ?? null;
  }
  return types;
}

export function simplifyDataSource(source: JsonValue): JsonValue {
  if (!isRecord(source)) return source;
  const parent = isRecord(source.database_parent) ? source.database_parent : null;
  return {
    ...common(source),
    name: plainTextOf(source.title) || stringOf(source.name) || "",
    databaseId: isRecord(source.parent) ? (source.parent.database_id ?? null) : null,
    databaseParent: parentOf(parent ?? undefined),
    properties: propertyTypesOf(source.properties),
  };
}

export function simplifyDatabase(database: JsonValue): JsonValue {
  if (!isRecord(database)) return database;
  const sources = Array.isArray(database.data_sources) ? database.data_sources : [];
  return {
    ...common(database),
    name: plainTextOf(database.title),
    icon: iconOf(database.icon),
    isInline: database.is_inline === true,
    parent: parentOf(database.parent),
    dataSources: sources.map((source) =>
      isRecord(source) ? { id: source.id ?? null, name: source.name ?? null } : source,
    ),
  };
}

export function simplifyAny(item: JsonValue): JsonValue {
  if (!isRecord(item)) return item;
  if (item.object === "page") return simplifyPage(item);
  if (item.object === "data_source") return simplifyDataSource(item);
  if (item.object === "database") return simplifyDatabase(item);
  return item;
}

export function shapeUser(user: JsonValue): JsonValue {
  if (!isRecord(user)) return user;
  const person = isRecord(user.person) ? user.person : null;
  const bot = isRecord(user.bot) ? user.bot : null;
  return {
    id: user.id ?? null,
    type: user.type ?? null,
    name: user.name ?? null,
    avatarUrl: user.avatar_url ?? null,
    email: person ? (person.email ?? null) : null,
    workspaceName: bot ? (bot.workspace_name ?? null) : null,
  };
}

export function shapeMarkdown(body: JsonValue): JsonValue {
  if (!isRecord(body)) return body;
  return {
    id: body.id ?? null,
    markdown: body.markdown ?? "",
    truncated: body.truncated === true,
    unknownBlockIds: Array.isArray(body.unknown_block_ids) ? body.unknown_block_ids : [],
    ...(Array.isArray(body.warnings) ? { warnings: body.warnings } : {}),
  };
}
