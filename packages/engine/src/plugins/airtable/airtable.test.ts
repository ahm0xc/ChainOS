import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { maxRecordsScanned } from "./triggers.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async (): Promise<HttpFileResponse> => ({
        status: 200,
        headers: {},
        body: "",
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const installed: InstallValues = { token: "pat-test" };
const auth = { Authorization: "Bearer pat-test" };

const base = "appAAAAAAAAAAAAAA";
const table = { baseId: base, table: "My Contacts" };
const tableUrl = `https://api.airtable.com/v0/${base}/My%20Contacts`;

function record(id: string, createdTime: string, fields: Record<string, JsonValue> = {}) {
  return { id, createdTime, fields };
}

function idOf(index: number) {
  return `rec${String(index).padStart(14, "0")}`;
}

async function runAction(type: string, config: Record<string, JsonValue>, replies: Reply[] = []) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http: fake.http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

async function runPoll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  replies: Reply[],
  limit = 20,
) {
  const definition = nodeOf(type);
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error(`${type} is not a poll trigger.`);
  const fake = fakeHttp(replies);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed,
    http: fake.http,
    state,
    limit,
  } as never);
  return { ...result, ...fake };
}

function bodyOf(request: PluginHttpRequest | undefined) {
  return request?.json as Record<string, JsonValue>;
}

describe("airtable plugin", () => {
  test("is registered with its host and a token install", () => {
    const plugin = plugins.find((item) => item.id === "airtable");
    expect(plugin?.hosts).toEqual(["api.airtable.com"]);
    expect(installOf("airtable", "token")?.fields.map((field) => field.name)).toEqual(["token"]);
  });

  test("the install test asks who the token belongs to", async () => {
    const fake = fakeHttp([{ body: { id: "usr1" } }]);
    const message = await installOf("airtable", "token")?.test?.({
      values: installed,
      http: fake.http,
      net: noNet,
    });
    expect(message).toBe("Connected to Airtable.");
    expect(fake.requests[0]).toMatchObject({
      url: "https://api.airtable.com/v0/meta/whoami",
      headers: auth,
    });
  });

  test("list records pages with offset and stops at the most results", async () => {
    const page = (from: number, offset?: string) => ({
      body: {
        records: Array.from({ length: 100 }, (_, index) => record(idOf(from + index), "t")),
        ...(offset ? { offset } : {}),
      },
    });
    const { output, requests } = await runAction(
      "airtable.list_records",
      {
        ...table,
        view: "Grid view",
        filterByFormula: "{A}=1",
        fields: "Name, Email",
        sort: [{ key: "Name", value: "DESC" }],
        maxRecords: "150",
      },
      [page(0, "next"), page(100, "more")],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${tableUrl}/listRecords`,
      headers: auth,
      json: {
        pageSize: 100,
        view: "Grid view",
        filterByFormula: "{A}=1",
        fields: ["Name", "Email"],
        sort: [{ field: "Name", direction: "desc" }],
      },
    });
    expect(bodyOf(requests[1]).offset).toBe("next");
    expect(output.count).toBe(150);
    expect(output.hasMore).toBe(true);
  });

  test("a base link gives the base and table", async () => {
    const { requests } = await runAction(
      "airtable.get_record",
      {
        baseId: `https://airtable.com/${base}/tblBBBBBBBBBBBBBB/viwCCCCCCCCCCCCCC`,
        recordId: idOf(1),
      },
      [{ body: record(idOf(1), "t") }],
    );
    expect(requests[0]?.url).toBe(
      `https://api.airtable.com/v0/${base}/tblBBBBBBBBBBBBBB/${idOf(1)}`,
    );
  });

  test("a record ID cannot change the address", async () => {
    await expect(
      runAction("airtable.get_record", { ...table, recordId: "rec1/../../meta" }),
    ).rejects.toThrow("not an Airtable record ID");
  });

  test("search escapes the field and the value", async () => {
    const { requests } = await runAction(
      "airtable.search_records",
      { ...table, field: "Odd}Name", value: 'a"} \\ b', filterByFormula: "{Done}" },
      [{ body: { records: [] } }],
    );
    expect(bodyOf(requests[0]).filterByFormula).toBe('AND({Odd\\}Name}&""="a\\"} \\\\ b",{Done})');
  });

  test("create sends ten records at a time", async () => {
    const data = Array.from({ length: 12 }, (_, index) => ({ Name: `n${index}` }));
    const reply = (from: number, size: number) => ({
      body: { records: Array.from({ length: size }, (_, i) => record(idOf(from + i), "t")) },
    });
    const { output, requests } = await runAction(
      "airtable.create_records",
      { ...table, mapping: "json", data: JSON.stringify(data), typecast: "yes" },
      [reply(0, 10), reply(10, 2)],
    );
    expect(requests.map((request) => (bodyOf(request).records as JsonValue[]).length)).toEqual([
      10, 2,
    ]);
    expect(requests[0]).toMatchObject({ method: "POST", url: tableUrl });
    expect(bodyOf(requests[0]).typecast).toBe(true);
    expect(output.count).toBe(12);
  });

  test("a failed batch says how many records were already saved", async () => {
    const data = Array.from({ length: 11 }, () => ({ Name: "x" }));
    await expect(
      runAction("airtable.create_records", { ...table, mapping: "json", data }, [
        { body: { records: [] } },
        { status: 422, body: { error: { type: "INVALID", message: "Bad value" } } },
      ]),
    ).rejects.toThrow("Bad value (status 422). 10 of 11 records were already saved");
  });

  test("update patches by id", async () => {
    const { requests } = await runAction(
      "airtable.update_records",
      { ...table, recordId: idOf(1), fields: [{ key: "Name", value: "Ada" }] },
      [{ body: { records: [record(idOf(1), "t")] } }],
    );
    expect(requests[0]).toMatchObject({ method: "PATCH", url: tableUrl });
    expect(bodyOf(requests[0])).toEqual({
      typecast: false,
      records: [{ id: idOf(1), fields: { Name: "Ada" } }],
    });
  });

  test("upsert sends the fields to merge on", async () => {
    const { output, requests } = await runAction(
      "airtable.upsert_records",
      { ...table, mergeOn: "Email", fields: [{ key: "Email", value: "a@b.co" }] },
      [{ body: { records: [record(idOf(1), "t")], createdRecords: [idOf(1)] } }],
    );
    expect(bodyOf(requests[0]).performUpsert).toEqual({ fieldsToMergeOn: ["Email"] });
    expect(output.createdRecords).toEqual([idOf(1)]);
    expect(output.updatedRecords).toEqual([]);
  });

  test("delete names each record in the query", async () => {
    const { output, requests } = await runAction(
      "airtable.delete_records",
      { ...table, recordIds: [{ id: idOf(1) }, idOf(2)] },
      [
        {
          body: {
            records: [
              { id: idOf(1), deleted: true },
              { id: idOf(2), deleted: true },
            ],
          },
        },
      ],
    );
    expect(requests[0]?.method).toBe("DELETE");
    expect(new URL(requests[0]!.url).searchParams.getAll("records[]")).toEqual([idOf(1), idOf(2)]);
    expect(output).toEqual({ deletedIds: [idOf(1), idOf(2)], count: 2 });
  });

  test("list bases follows the offset", async () => {
    const { output, requests } = await runAction("airtable.list_bases", {}, [
      { body: { bases: [{ id: "a", name: "A", permissionLevel: "read" }], offset: "o" } },
      { body: { bases: [{ id: "b", name: "B", permissionLevel: "create" }] } },
    ]);
    expect(requests[1]?.query).toEqual({ offset: "o" });
    expect(output.count).toBe(2);
  });

  test("a rate limited request is tried again", async () => {
    const { requests } = await runAction("airtable.get_base_schema", { baseId: base }, [
      { status: 429, headers: { "retry-after": "0" } },
      { body: { tables: [] } },
    ]);
    expect(requests).toHaveLength(2);
  });

  test("a refused token is explained", async () => {
    await expect(
      runAction("airtable.list_bases", {}, [
        { status: 401, body: { error: { type: "AUTHENTICATION_REQUIRED" } } },
      ]),
    ).rejects.toThrow("did not accept the personal access token");
  });
});

describe("airtable triggers", () => {
  const since = "2026-01-01T00:00:00.000Z";
  const later = "2026-01-01T00:01:00.000Z";

  test("the first check records where to start and returns nothing", async () => {
    const { items, state, requests } = await runPoll("airtable.new_record", table, null, [
      { body: { records: [record(idOf(1), since)] } },
    ]);
    expect(items).toEqual([]);
    expect(state).toMatchObject({ ids: [] });
    expect(requests).toHaveLength(1);
  });

  test("new records come oldest first and are not repeated", async () => {
    const records = [record(idOf(3), later), record(idOf(2), since), record(idOf(1), since)];
    const first = await runPoll(
      "airtable.new_record",
      table,
      { since, ids: [idOf(1)] },
      [{ body: { records } }],
      1,
    );
    expect(first.items).toMatchObject([{ id: idOf(2) }]);
    expect(first.state).toEqual({ since, ids: [idOf(1), idOf(2)] });
    expect(bodyOf(first.requests[0]).filterByFormula).toBe(
      `NOT(IS_BEFORE(CREATED_TIME(),"${since}"))`,
    );
    const second = await runPoll("airtable.new_record", table, first.state, [
      { body: { records } },
    ]);
    expect(second.items).toMatchObject([{ id: idOf(3) }]);
    expect(second.state).toEqual({ since: later, ids: [idOf(3)] });
  });

  test("updated records are sorted by the modified field", async () => {
    const config = { ...table, modifiedField: "Changed" };
    const { items, state, requests } = await runPoll(
      "airtable.updated_record",
      config,
      { since, ids: [idOf(1)] },
      [
        {
          body: {
            records: [
              record(idOf(1), since, { Changed: since }),
              record(idOf(1), since, { Changed: later }),
            ],
          },
        },
      ],
    );
    expect(bodyOf(requests[0]).sort).toEqual([{ field: "Changed", direction: "asc" }]);
    expect(items).toMatchObject([{ id: idOf(1), modifiedAt: later }]);
    expect(state).toEqual({ since: later, ids: [idOf(1)] });
  });

  test("a modified field without a time is refused", async () => {
    await expect(
      runPoll("airtable.updated_record", table, { since, ids: [] }, [
        { body: { records: [record(idOf(1), since, { "Last Modified": "2026-01-02" })] } },
      ]),
    ).rejects.toThrow("Include time");
  });

  test("a large import is read in bounded stretches, each record once", async () => {
    const start = Date.parse(since);
    const imported = Array.from({ length: maxRecordsScanned * 3 }, (_, index) =>
      record(idOf(index), new Date(start + Math.floor(index / 5) * 1000).toISOString()),
    ).reverse();
    const poll = nodeOf("airtable.new_record")?.trigger?.poll;
    if (!poll) throw new Error("airtable.new_record is not a poll trigger.");
    let read = 0;
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const body = bodyOf(input);
        const formula = body.filterByFormula as string;
        const from = Date.parse(/NOT\(IS_BEFORE\(CREATED_TIME\(\),"([^"]+)"/.exec(formula)![1]!);
        const to = /(?<!NOT\()IS_BEFORE\(CREATED_TIME\(\),"([^"]+)"/.exec(formula)?.[1];
        const matching = imported.filter((item) => {
          const time = Date.parse(item.createdTime);
          return time >= from && (!to || time < Date.parse(to));
        });
        const at = Number(body.offset ?? 0);
        const page = matching.slice(at, at + Number(body.pageSize));
        read += page.length;
        const next = at + page.length;
        return {
          status: 200,
          headers: {},
          body: { records: page, ...(next < matching.length ? { offset: String(next) } : {}) },
        };
      },
    };
    const delivered: string[] = [];
    let state: JsonValue = { since, ids: [] };
    for (let check = 0; check < 3 && delivered.length < 60; check += 1) {
      read = 0;
      const result = await poll.poll({ config: table, installed, http, state, limit: 20 } as never);
      delivered.push(...result.items.map((item) => (item as { id: string }).id));
      state = result.state;
      expect(read).toBeLessThanOrEqual(maxRecordsScanned * 6);
    }
    expect(delivered).toEqual(Array.from({ length: 60 }, (_, index) => idOf(index)));
  }, 30_000);

  test("a poll does not wait out a rate limit it has no time for", async () => {
    await expect(
      runPoll("airtable.new_record", table, { since, ids: [] }, [{ status: 429 }]),
    ).rejects.toThrow("rate limiting");
  });
});
