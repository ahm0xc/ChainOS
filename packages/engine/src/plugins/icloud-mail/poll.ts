import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginNet, PollResult } from "../contract.ts";
import type { JsonRecord } from "../google/api.ts";
import { mailCursorOf, newMailSince } from "./email-id.ts";
import type { FetchedMessage, ImapClient } from "./imap.ts";
import { accountKeyOf, withImap } from "./imap.ts";
import type { Account } from "./message.ts";
import { accountOf, credentialsOf, emailOf, resolveMailbox, summaryOf } from "./message.ts";

export type NewEmailFilters = {
  mailbox: string;
  from: string;
  subject: string;
  status: "any" | "unread";
  content: "full" | "headers";
};

export type PollBudget = { ms: number; bytes: number };

type SavedState = { [key: string]: JsonValue };

type Check = {
  client: ImapClient;
  account: Account;
  accountKey: string;
  saved: SavedState | null;
  limit: number;
  filters: NewEmailFilters;
  budget: PollBudget;
  deadline: number;
};

const maxPolledMessageBytes = 5 * 1024 * 1024;
const maxPolledHeaderBytes = 64 * 1024;
const pollImapTimeoutMs = 10_000;
const defaultBudget: PollBudget = { ms: 20_000, bytes: 10 * 1024 * 1024 };

function includes(value: JsonValue | undefined, wanted: string) {
  if (!wanted) return true;
  return typeof value === "string" && value.toLowerCase().includes(wanted.toLowerCase());
}

function matches(item: JsonRecord, filters: NewEmailFilters) {
  if (filters.status === "unread" && item.isRead === true) return false;
  if (!includes(item.from, filters.from.trim())) return false;
  return includes(item.subject, filters.subject.trim());
}

function savedStateOf(state: JsonValue): SavedState | null {
  return state && typeof state === "object" && !Array.isArray(state) ? state : null;
}

function loginNameOf(email: string, login: JsonValue | undefined) {
  const address = email.trim();
  if (login === "address") return address;
  if (login === "name" && address.includes("@")) return address.slice(0, address.lastIndexOf("@"));
  return null;
}

function loginKindOf(client: ImapClient, email: string) {
  return client.user() === email.trim() ? "address" : "name";
}

function summaryFor(mailbox: string, uidValidity: number, message: FetchedMessage) {
  try {
    return summaryOf(mailbox, uidValidity, message);
  } catch {
    return summaryOf(mailbox, uidValidity, { ...message, raw: null });
  }
}

function headersOnly(mailbox: string, uidValidity: number, message: FetchedMessage) {
  try {
    return emailOf(mailbox, uidValidity, { ...message, truncated: true });
  } catch {
    return emailOf(mailbox, uidValidity, { ...message, raw: null, truncated: true });
  }
}

function fullEmail(mailbox: string, uidValidity: number, message: FetchedMessage, raw: Uint8Array) {
  try {
    return emailOf(mailbox, uidValidity, { ...message, raw, truncated: false });
  } catch {
    return headersOnly(mailbox, uidValidity, message);
  }
}

// Headers for the whole batch come first, then bodies one at a time while the time and byte budget
// lasts. A check that runs out returns what it has with the cursor at the first email it did not
// deliver, and an email that cannot be fetched whole is delivered with its headers only, so the same
// email can never stop the trigger from moving on.
async function check(input: Check): Promise<PollResult> {
  const { client, account, saved, filters, budget, deadline } = input;
  const mailbox = await resolveMailbox(client, filters.mailbox);
  const sameTarget = saved?.account === input.accountKey && saved?.mailbox === mailbox;
  const cursor = sameTarget ? mailCursorOf(saved) : null;
  const found = await newMailSince(client, mailbox, cursor, { limit: input.limit });
  const base = {
    account: input.accountKey,
    mailbox,
    login: loginKindOf(client, account.email),
  };
  if (found.uids.length === 0) return { items: [], state: { ...base, ...found.cursor } };
  const uidValidity = found.cursor.uidValidity;
  const headers = await client.fetch(mailbox, found.uids, {
    body: "headers",
    maxHeaderBytes: maxPolledHeaderBytes,
  });
  const byUid = new Map(headers.map((message) => [message.uid, message]));
  const items: JsonValue[] = [];
  let resumeAt: number | null = null;
  let spent = 0;
  const stopAt = (uid: number, message: FetchedMessage) => {
    if (items.length > 0) return uid;
    items.push(headersOnly(mailbox, uidValidity, message));
    return uid + 1;
  };
  for (const uid of found.uids) {
    const message = byUid.get(uid);
    if (!message) continue;
    const summary = summaryFor(mailbox, uidValidity, message);
    if (!matches(summary, filters)) continue;
    if (filters.content === "headers") {
      items.push(summary);
      continue;
    }
    const exhausted =
      Date.now() >= deadline ||
      client.isClosed() ||
      (items.length > 0 && spent + message.size > budget.bytes);
    if (exhausted) {
      resumeAt = stopAt(uid, message);
      break;
    }
    if (message.size > maxPolledMessageBytes) {
      items.push(headersOnly(mailbox, uidValidity, message));
      continue;
    }
    try {
      const body = await client.fetchBody(mailbox, uid, maxPolledMessageBytes);
      spent += body?.raw.length ?? 0;
      items.push(
        body && !body.truncated
          ? fullEmail(mailbox, uidValidity, message, body.raw)
          : headersOnly(mailbox, uidValidity, message),
      );
    } catch {
      if (!client.isClosed()) {
        items.push(headersOnly(mailbox, uidValidity, message));
        continue;
      }
      resumeAt = stopAt(uid, message);
      break;
    }
  }
  return { items, state: { ...base, uidValidity, uidNext: resumeAt ?? found.cursor.uidNext } };
}

// The cursor is tied to the signed-in account and the mailbox, because the values inside an
// installed plugin can change without the platform resetting the state.
export async function pollNewEmail(input: {
  net: PluginNet;
  installed: InstallValues | null;
  state: JsonValue;
  limit: number;
  filters: NewEmailFilters;
  signal?: AbortSignal;
  budget?: PollBudget;
}): Promise<PollResult> {
  const budget = input.budget ?? defaultBudget;
  const deadline = Date.now() + budget.ms;
  const account = accountOf(input.installed);
  const accountKey = await accountKeyOf(account.email);
  const saved = savedStateOf(input.state);
  const login = saved?.account === accountKey ? loginNameOf(account.email, saved.login) : null;
  return withImap(
    input.net,
    { ...credentialsOf(account), user: login },
    input.signal,
    async (client) => {
      const timer = setTimeout(() => client.close(), Math.max(0, deadline - Date.now()));
      try {
        return await check({
          client,
          account,
          accountKey,
          saved,
          limit: input.limit,
          filters: input.filters,
          budget,
          deadline,
        });
      } catch (error) {
        if (client.isClosed() && Date.now() >= deadline) {
          throw new Error(
            `iCloud Mail did not answer within ${budget.ms / 1000} seconds. New email will be picked up on a later check.`,
          );
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
    { timeoutMs: pollImapTimeoutMs },
  );
}
