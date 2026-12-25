import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf } from "../registry.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  const answer = (input: PluginHttpRequest) => {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  };
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => answer(input),
      downloadFile: async (
        input: PluginHttpRequest,
        file: { name: string },
      ): Promise<HttpFileResponse> => ({
        ...answer(input),
        file: fileValueOf({
          name: file.name,
          mimeType: "text/plain",
          bytes: new Uint8Array([104, 105]),
        }),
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

const project = { url: "https://abc.supabase.co", apiKey: "sb_secret_test" };
const webhook = { webhookSecret: "a-long-enough-secret" };

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = project,
) {
  const definition = nodeOf(`supabase.${type}`);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http: fake.http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

function urlOf(request: PluginHttpRequest | undefined) {
  return new URL(request!.url);
}

function deliver(
  body: JsonValue,
  config: Record<string, JsonValue> = {},
  secret = webhook.webhookSecret,
) {
  const definition = nodeOf("supabase.row_changed");
  if (!definition?.trigger?.webhook) throw new Error("The trigger is not registered.");
  return definition.trigger.webhook.parse({
    request: {
      method: "POST",
      headers: { "x-chainos-secret": secret },
      query: {},
      body,
      text: JSON.stringify(body),
    },
    config: definition.config.parse(config),
    installed: webhook,
  });
}

async function poll(state: JsonValue, rows: JsonValue[], limit = 20) {
  const definition = nodeOf("supabase.new_row");
  if (!definition?.trigger?.poll) throw new Error("The trigger is not registered.");
  const fake = fakeHttp([{ body: rows }]);
  const result = await definition.trigger.poll.poll({
    config: definition.config.parse({ table: "orders" }),
    installed: project,
    http: fake.http,
    state,
    limit,
  } as never);
  return { ...result, request: fake.requests[0]! };
}

describe("supabase connection", () => {
  test("the test lists one user with both key headers", async () => {
    const fake = fakeHttp([{ body: { users: [] } }]);
    const message = await installOf("supabase", "api_key")?.test?.({
      values: project,
      http: fake.http,
    } as never);
    expect(message).toBe("Connected to abc.supabase.co.");
    expect(fake.requests[0]?.url).toBe(
      "https://abc.supabase.co/auth/v1/admin/users?page=1&per_page=1",
    );
    expect(fake.requests[0]?.headers).toEqual({
      apikey: "sb_secret_test",
      Authorization: "Bearer sb_secret_test",
    });
    expect(fake.requests[0]?.sameOrigin).toBe(true);
  });

  test("only https project URLs and secret keys are accepted", async () => {
    const run = (installed: InstallValues) =>
      runAction("select_rows", { table: "orders" }, [], installed);
    await expect(run({ ...project, url: "http://abc.supabase.co" })).rejects.toThrow("https://");
    await expect(run({ ...project, url: "https://a:b@abc.supabase.co" })).rejects.toThrow(
      "cannot contain",
    );
    await expect(run({ ...project, apiKey: "sb_publishable_x" })).rejects.toThrow("publishable");
  });
});

describe("supabase database actions", () => {
  test("builds filters, order and paging", async () => {
    const { requests, output } = await runAction(
      "select_rows",
      {
        table: "orders",
        schema: "shop",
        columns: "id, total",
        filters: JSON.stringify([
          { column: "total", operator: "gte", value: 10 },
          { column: "total", operator: "lt", value: 20 },
          { column: "status", operator: "in", value: ["paid", 'a"b'] },
          { column: "deleted_at", operator: "is", value: null },
          { column: "name", value: "a&limit=0" },
        ]),
        orderBy: "created_at",
        direction: "desc",
        limit: "5",
        offset: "10",
      },
      [{ body: [{ id: 1 }] }],
    );
    const url = urlOf(requests[0]);
    expect(url.pathname).toBe("/rest/v1/orders");
    expect(url.searchParams.getAll("total")).toEqual(["gte.10", "lt.20"]);
    expect(url.searchParams.get("status")).toBe('in.("paid","a\\"b")');
    expect(url.searchParams.get("deleted_at")).toBe("is.null");
    expect(url.searchParams.get("name")).toBe("eq.a&limit=0");
    expect(url.searchParams.get("select")).toBe("id,total");
    expect(url.searchParams.get("order")).toBe("created_at.desc");
    expect(url.searchParams.getAll("limit")).toEqual(["5"]);
    expect(url.searchParams.get("offset")).toBe("10");
    expect(requests[0]?.headers?.["Accept-Profile"]).toBe("shop");
    expect(output).toEqual({ rows: [{ id: 1 }], count: 1 });
  });

  test("a single row can be asked for", async () => {
    const { output, requests } = await runAction(
      "select_rows",
      { table: "orders", single: "yes" },
      [{ body: [] }],
    );
    expect(urlOf(requests[0]).searchParams.get("limit")).toBe("1");
    expect(output).toEqual({ found: false, row: null });
  });

  test("a table name cannot change the path or host", async () => {
    await expect(runAction("select_rows", { table: "../../auth" })).rejects.toThrow();
    const { requests } = await runAction("select_rows", { table: "a?b#c" }, [{ body: [] }]);
    expect(urlOf(requests[0]).pathname).toBe("/rest/v1/a%3Fb%23c");
  });

  test("insert and upsert send the right preferences", async () => {
    const inserted = await runAction("insert_rows", { table: "orders", rows: '{ "a": 1 }' }, [
      { status: 201, body: [{ id: 1, a: 1 }] },
    ]);
    expect(inserted.requests[0]?.json).toEqual([{ a: 1 }]);
    expect(inserted.requests[0]?.headers?.Prefer).toBe("return=representation");

    const upserted = await runAction(
      "upsert_rows",
      {
        table: "orders",
        rows: [{ a: 1 }],
        onConflict: "a, b",
        ignoreDuplicates: "yes",
        returnRows: "no",
      },
      [{ status: 201, body: "" }],
    );
    expect(urlOf(upserted.requests[0]).searchParams.get("on_conflict")).toBe("a,b");
    expect(upserted.requests[0]?.headers?.Prefer).toBe(
      "resolution=ignore-duplicates,return=minimal",
    );
    expect(upserted.output).toEqual({ rows: [], count: 0 });
  });

  test.each(["update_rows", "delete_rows"])("%s needs a real filter", async (type) => {
    const run = (filters: JsonValue) =>
      runAction(type, { table: "orders", filters, values: '{ "a": 1 }' });
    await expect(run("")).rejects.toThrow("at least one filter");
    await expect(run("[]")).rejects.toThrow("at least one filter");
    await expect(run([{ column: "limit", value: 1 }])).rejects.toThrow("column name");
    await expect(run([{ column: "author.id", value: 1 }])).rejects.toThrow("column name");
    await expect(run([{ column: "id", value: null }])).rejects.toThrow("no value");
    await expect(run([{ column: "id", operator: "in", value: [] }])).rejects.toThrow("no values");
  });

  test("update sends the filters and values", async () => {
    const { requests } = await runAction(
      "update_rows",
      { table: "orders", filters: [{ column: "id", value: 1 }], values: '{ "a": 2 }' },
      [{ body: [] }],
    );
    expect(requests[0]?.method).toBe("PATCH");
    expect(urlOf(requests[0]).search).toBe("?id=eq.1");
    expect(requests[0]?.json).toEqual({ a: 2 });
  });

  test("calls a database function", async () => {
    const { requests, output } = await runAction(
      "call_function",
      { name: "total", args: '{ "id": 1 }' },
      [{ body: 12 }],
    );
    expect(urlOf(requests[0]).pathname).toBe("/rest/v1/rpc/total");
    expect(output).toEqual({ result: 12 });
  });

  test("shows the message Supabase sends", async () => {
    await expect(
      runAction("select_rows", { table: "nope" }, [
        { status: 404, body: { message: "Could not find the table" } },
      ]),
    ).rejects.toThrow("Could not find the table");
  });
});

describe("supabase storage, auth and functions", () => {
  test("a write whose rows are too large to read still succeeds", async () => {
    const definition = nodeOf("supabase.delete_rows")!;
    const result = await definition.run!({
      config: definition.config.parse({
        table: "orders",
        filters: [{ column: "id", operator: "gt", value: 0 }],
      }),
      installed: project,
      http: {
        request: async () => {
          throw new Error("The response is larger than 5 MB and was not read.");
        },
      },
    } as never);
    expect(result.output).toEqual({ rows: [], count: null, tooLarge: true });
  });

  test("a file too large to send is refused before it is read", async () => {
    const definition = nodeOf("supabase.upload_file")!;
    const file = fileValueOf({ name: "big.bin", mimeType: "", bytes: new Uint8Array(3) });
    await expect(
      definition.run!({
        config: definition.config.parse({ bucket: "docs", path: "big.bin", file }),
        installed: project,
        limits: { ...defaultLimits, maxHttpRequestBytes: 2 },
      } as never),
    ).rejects.toThrow("the most Upload File can send");
  });

  test("uploads the bytes of a file", async () => {
    const file = fileValueOf({
      name: "a.txt",
      mimeType: "text/plain",
      bytes: new Uint8Array([104, 105]),
    });
    const { requests, output } = await runAction(
      "upload_file",
      { bucket: "docs", path: "my folder/a b.txt", file, upsert: "yes" },
      [{ body: { Id: "obj1" } }],
    );
    expect(urlOf(requests[0]).pathname).toBe("/storage/v1/object/docs/my%20folder/a%20b.txt");
    expect(requests[0]?.headers?.["x-upsert"]).toBe("true");
    expect(requests[0]?.headers?.["Content-Type"]).toBe("text/plain");
    expect(requests[0]?.bodyBytes).toEqual(new Uint8Array([104, 105]));
    expect(output.size).toBe(2);
  });

  test("downloads a file and signs a link", async () => {
    const downloaded = await runAction("download_file", { bucket: "docs", path: "x/a.txt" });
    expect(downloaded.output.file).toMatchObject({ name: "a.txt", size: 2 });

    const signed = await runAction("create_signed_url", { bucket: "docs", path: "a.txt" }, [
      { body: { signedURL: "/object/sign/docs/a.txt?token=t" } },
    ]);
    expect(signed.output).toEqual({
      url: "https://abc.supabase.co/storage/v1/object/sign/docs/a.txt?token=t",
      expiresIn: 3600,
    });
  });

  test("rejects paths that walk upwards", async () => {
    await expect(
      runAction("delete_file", { bucket: "docs", path: "a/../../secret" }),
    ).rejects.toThrow("not a file path");
  });

  test("lists and deletes files", async () => {
    const listed = await runAction("list_files", { bucket: "docs", prefix: "/x/" }, [
      { body: [{ name: "a.txt", id: "1", metadata: { size: 2, mimetype: "text/plain" } }] },
    ]);
    expect(listed.requests[0]?.json).toMatchObject({ prefix: "x", limit: 100 });
    expect(listed.output.files).toMatchObject([{ path: "x/a.txt", size: 2, isFolder: false }]);

    const deleted = await runAction("delete_file", { bucket: "docs", path: "x/a.txt" }, [
      { body: [] },
    ]);
    expect(deleted.requests[0]?.json).toEqual({ prefixes: ["x/a.txt"] });
    expect(deleted.output.deleted).toBe(false);
  });

  test("manages users", async () => {
    const created = await runAction(
      "create_user",
      { email: "ada@example.com", password: "pw", emailConfirm: "yes" },
      [{ body: { id: "u1", email: "ada@example.com" } }],
    );
    expect(created.requests[0]?.json).toEqual({
      email: "ada@example.com",
      email_confirm: true,
      password: "pw",
    });
    expect(created.output.id).toBe("u1");

    const listed = await runAction("list_users", {}, [
      { body: { users: [{ id: "u1" }] }, headers: { "x-total-count": "7" } },
    ]);
    expect(listed.output).toMatchObject({ count: 1, page: 1, total: 7 });

    await expect(runAction("delete_user", { userId: "../admin" })).rejects.toThrow("UUID");
  });

  test("invokes an edge function with extra headers", async () => {
    const { requests, output } = await runAction(
      "invoke_function",
      {
        name: "hello",
        body: '{ "a": 1 }',
        headers: [{ key: "authorization", value: "Bearer user" }],
      },
      [{ body: { ok: true } }],
    );
    expect(urlOf(requests[0]).pathname).toBe("/functions/v1/hello");
    expect(requests[0]?.headers).toEqual({
      apikey: "sb_secret_test",
      authorization: "Bearer user",
    });
    expect(output).toEqual({ status: 200, body: { ok: true } });
    await expect(runAction("invoke_function", { name: "a/b" })).rejects.toThrow("function name");
  });
});

const insert = {
  type: "INSERT",
  table: "orders",
  schema: "public",
  record: { id: 1 },
  old_record: null,
};

describe("supabase row changed trigger", () => {
  test("accepts an event with the secret header", async () => {
    expect(await deliver(insert, { table: "public.orders" })).toEqual({ payload: insert });
  });

  test("refuses a wrong or missing secret", async () => {
    expect(await deliver(insert, {}, "a-long-enough-secreT")).toMatchObject({
      response: { status: 401 },
    });
    expect(await deliver(insert, {}, "")).toMatchObject({ response: { status: 401 } });
  });

  test("skips other tables and event types", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    expect(await deliver(insert, { table: "users" })).toMatchObject(skipped);
    expect(await deliver(insert, { onInsert: "no" })).toMatchObject(skipped);
  });

  test("rejects a body that is not an event", () => {
    expect(() => deliver({ hello: true })).toThrow("database webhook");
  });
});

describe("supabase new row trigger", () => {
  test("the first check remembers the newest value and starts nothing", async () => {
    const result = await poll(null, [{ id: 9 }]);
    expect(result.items).toEqual([]);
    expect(result.state).toEqual({ cursor: 9 });
    expect(urlOf(result.request).searchParams.get("order")).toBe("id.desc");
    expect((await poll(null, [])).state).toEqual({ cursor: null });
  });

  test("later checks ask for rows after the cursor", async () => {
    const result = await poll({ cursor: 9 }, [{ id: 10 }, { id: 11 }]);
    expect(result.items).toEqual([{ id: 10 }, { id: 11 }]);
    expect(result.state).toEqual({ cursor: 11 });
    const params = urlOf(result.request).searchParams;
    expect(params.getAll("id")).toEqual(["not.is.null", "gt.9"]);
    expect(params.get("order")).toBe("id.asc");
    expect((await poll({ cursor: 11 }, [])).state).toEqual({ cursor: 11 });
  });

  type Row = Record<string, string | number>;

  async function drain(rows: Row[], limit: number) {
    const definition = nodeOf("supabase.new_row")!;
    const delivered: Row[] = [];
    let state: JsonValue = { cursor: "2026-01-01" };
    for (let check = 0; check < 10; check++) {
      const http = {
        request: async (input: PluginHttpRequest) => {
          const params = new URL(input.url).searchParams;
          let found = rows.filter((row) =>
            [...params].every(([name, condition]) => {
              const [operator, ...rest] = condition.split(".");
              if (operator === "eq") return String(row[name]) === rest.join(".");
              if (operator !== "gt") return true;
              const value = rest.join(".");
              return typeof row[name] === "number" ? row[name] > Number(value) : row[name]! > value;
            }),
          );
          const [key] = params.get("order")!.split(",").at(-1)!.split(".");
          found = found.sort((a, b) => (a[key!]! < b[key!]! ? -1 : a[key!]! > b[key!]! ? 1 : 0));
          const offset = Number(params.get("offset") ?? 0);
          const body = found.slice(offset, offset + Number(params.get("limit")));
          return { status: 200, headers: {}, body };
        },
      };
      const result = await definition.trigger!.poll!.poll({
        config: definition.config.parse({ table: "orders", cursorColumn: "created_at" }),
        installed: project,
        http,
        state,
        limit,
      } as never);
      expect(result.items.length).toBeLessThanOrEqual(limit);
      delivered.push(...(result.items as Row[]));
      state = result.state;
    }
    return { delivered, state };
  }

  test.each([
    ["with an id", "id", 30],
    ["with an id, ending on a full batch", "id", 40],
    ["without an id", "number", 30],
  ])("delivers every row of a bulk insert %s", async (_, key, count) => {
    const rows: Row[] = Array.from({ length: count }, (_, index) => ({
      [key]: index + 1,
      created_at: "2026-02-01",
    }));
    rows.push({ [key]: 100, created_at: "2026-03-01" });
    const { delivered, state } = await drain(rows, 20);
    expect(delivered.map((row) => row[key])).toEqual(rows.map((row) => row[key]!));
    expect(state).toEqual({ cursor: "2026-03-01" });
  });

  test("rows sharing a value are not split between checks", async () => {
    const result = await poll({ cursor: 1 }, [{ id: 2 }, { id: 3 }, { id: 3 }], 2);
    expect(result.items).toEqual([{ id: 2 }]);
    expect(result.state).toEqual({ cursor: 2 });
  });
});
