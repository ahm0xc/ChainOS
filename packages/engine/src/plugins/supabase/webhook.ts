import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isAuthorized } from "../revenuecat/webhook.ts";
import { isRecord, stringOf } from "./api.ts";

export const secretHeader = "x-chainos-secret";

const minSecretLength = 16;

export type ChangeType = "INSERT" | "UPDATE" | "DELETE";

export function webhookSecretOf(values: InstallValues | null | undefined) {
  const secret = (values?.webhookSecret ?? "").trim();
  if (secret.length < minSecretLength) {
    throw new Error(`The webhook secret must be at least ${minSecretLength} characters.`);
  }
  return secret;
}

export function isSignedWith(
  headers: Record<string, string>,
  values: InstallValues | null | undefined,
) {
  return isAuthorized(headers[secretHeader], webhookSecretOf(values));
}

export function changeOf(body: JsonValue) {
  const event = isRecord(body) ? body : {};
  const type = stringOf(event.type);
  const table = stringOf(event.table);
  if ((type !== "INSERT" && type !== "UPDATE" && type !== "DELETE") || !table) {
    throw new Error("The request is not a Supabase database webhook event.");
  }
  return {
    type: type as ChangeType,
    table,
    schema: stringOf(event.schema) ?? "public",
    record: isRecord(event.record) ? event.record : null,
    old_record: isRecord(event.old_record) ? event.old_record : null,
  };
}

export function isWantedTable(change: { schema: string; table: string }, wanted: string) {
  const name = wanted.trim();
  if (!name) return true;
  return name.includes(".") ? name === `${change.schema}.${change.table}` : name === change.table;
}
