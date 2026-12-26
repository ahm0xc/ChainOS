import type { JsonValue } from "../../graph.ts";
import { apiRoot, callJira, isRecord, listOf, recordOf, stringOf } from "./api.ts";
import type { Call, JsonRecord } from "./api.ts";
import { isAccountId, isNumeric } from "./input.ts";

function sameText(first: string | null, second: string) {
  return first !== null && first.trim().toLowerCase() === second.trim().toLowerCase();
}

function isPerson(user: JsonRecord) {
  const type = stringOf(user.accountType);
  return user.active !== false && (type === null || type === "atlassian");
}

export async function myAccountIdOf(call: Call) {
  const me = await callJira({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path: `${apiRoot}/myself`,
  });
  const accountId = stringOf(recordOf(me)?.accountId);
  if (!accountId) throw new Error("Jira did not return the account of the API token.");
  return accountId;
}

// Takes an account ID, me, an email address or a name. Jira only matches email addresses that
// the person lets others see.
export async function accountIdOf(call: Call, person: string) {
  if (person.toLowerCase() === "me") return myAccountIdOf(call);
  if (isAccountId(person)) return person;
  const found = await callJira({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path: `${apiRoot}/user/search`,
    query: { query: person, maxResults: "20" },
  });
  const people = listOf(found).filter(isRecord).filter(isPerson);
  const exact = people.filter(
    (user) =>
      sameText(stringOf(user.emailAddress), person) || sameText(stringOf(user.displayName), person),
  );
  const matches = exact.length > 0 ? exact : people;
  const accountId = matches.length === 1 ? stringOf(matches[0]?.accountId) : null;
  if (accountId) return accountId;
  if (matches.length === 0) {
    throw new Error(
      `Jira found no person for ${person}. Use a full name, an account ID, or an email address the person shows on their profile.`,
    );
  }
  const names = matches.map((user) => stringOf(user.displayName)).filter(Boolean);
  throw new Error(
    `Jira found more than one person for ${person}: ${names.slice(0, 5).join(", ")}. Use the account ID instead.`,
  );
}

export async function transitionsOf(call: Call, issue: string) {
  const body = await callJira({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    missing: "that issue",
    path: `${apiRoot}/issue/${encodeURIComponent(issue)}/transitions`,
  });
  return listOf(recordOf(body)?.transitions).filter(isRecord);
}

function nameOf(value: JsonValue | undefined) {
  return stringOf(recordOf(value)?.name);
}

// A status is reached through a transition, so the name of either one is taken.
export async function transitionIdOf(call: Call, issue: string, wanted: string) {
  const transitions = await transitionsOf(call, issue);
  const found = isNumeric(wanted)
    ? transitions.find((item) => item.id === wanted)
    : (transitions.find((item) => sameText(stringOf(item.name), wanted)) ??
      transitions.find((item) => sameText(nameOf(item.to), wanted)));
  const id = stringOf(found?.id);
  if (id) return id;
  const names = transitions.map((item) => nameOf(item.to) ?? stringOf(item.name)).filter(Boolean);
  throw new Error(
    names.length > 0
      ? `${issue} cannot move to ${wanted} from its current status. It can move to: ${[...new Set(names)].join(", ")}.`
      : `${issue} cannot move to another status. The workflow of the project has no transition from its current status, or the account of the API token may not use it.`,
  );
}
