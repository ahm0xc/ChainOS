import { describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue } from "../../graph.ts";
import { secretValuesOf } from "../../redact.ts";
import { runSingleNode } from "../../run-single-node.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost, PostgresDriverInput } from "../../types.ts";
import { createPluginContext } from "../context.ts";
import type { InstalledPlugin, InstallValues, PostgresResult } from "../contract.ts";
import { createRegistry } from "../registry.ts";
import { connectionOf } from "./connection.ts";
import { postgresPlugin } from "./index.ts";
import { quoteIdentifier, quoteTable, tableOf } from "./sql.ts";

const registry = createRegistry([postgresPlugin]);

const values: InstallValues = {
  host: "db.example.com",
  user: "chain",
  password: "s3cret-pass",
  database: "app",
};

const publicAddress = "93.184.216.34";

const limits = { ...defaultLimits, allowPrivateNetwork: true };

function resultOf(rows: Record<string, JsonValue>[] = []): PostgresResult {
  return { rows, rowCount: rows.length, fields: [], truncated: false };
}

function fakeHost(answers: Record<string, JsonValue>[][] = []) {
  const queries: PostgresDriverInput[] = [];
  const host: EngineHost = {
    storage: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      increment: async (_key, by) => by,
    },
    runWorkflow: async () => ({ output: null }),
    respond: () => undefined,
    postgres: async (input) => {
      queries.push(input);
      return resultOf(answers.shift());
    },
  };
  return { host, queries };
}

async function runNode(
  name: string,
  config: Record<string, JsonValue>,
  options: { trigger?: JsonValue; answers?: Record<string, JsonValue>[][] } = {},
) {
  const { host, queries } = fakeHost(options.answers);
  const node: GraphNode = {
    id: "n",
    key: "n",
    type: `postgres.${name}`,
    position: { x: 0, y: 0 },
    config: { plugin: "db", ...config },
    onError: "stop",
  };
  const installed: InstalledPlugin = {
    id: "db",
    plugin: "postgres",
    type: "database",
    name: "Main",
    values: { ...values, host: publicAddress },
  };
  const result = await runSingleNode({
    graph: { nodes: [node], edges: [] },
    nodeId: "n",
    scope: { trigger: options.trigger ?? null, nodes: {}, loop: null },
    secrets: {},
    installedPlugins: { db: installed },
    registry,
    host,
    limits,
  });
  return { result, queries };
}

function poll(
  name: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  answers: Record<string, JsonValue>[][],
  limit = 20,
) {
  const { host, queries } = fakeHost(answers);
  const definition = registry.nodeOf(`postgres.${name}`)!;
  const result = definition.trigger!.poll!.poll({
    ...createPluginContext({ plugin: definition.plugin, host, limits }),
    config: definition.config.parse(config),
    installed: { ...values, host: publicAddress },
    state,
    limit,
  });
  return { result, queries };
}

describe("identifiers", () => {
  test("names are quoted so they cannot change the statement", () => {
    expect(quoteIdentifier('a"b')).toBe('"a""b"');
    expect(quoteTable("users")).toBe('"users"');
    expect(quoteTable("public.Users")).toBe('"public"."Users"');
    expect(quoteTable('sales."2026.q1"')).toBe('"sales"."2026.q1"');
    expect(() => quoteTable('users"; drop table x; --')).toThrow("is not a table name");
    expect(quoteTable("users; drop table x; --")).toBe('"users; drop table x; --"');
    expect(tableOf("public . users")).toEqual({ schema: "public", name: "users" });
    expect(() => quoteTable("a.b.c")).toThrow("is not a table name");
    expect(() => quoteTable("users.")).toThrow("is not a table name");
    expect(() => quoteTable('"a"b')).toThrow("is not a table name");
    expect(() => quoteTable("  ")).toThrow("Enter a table name");
    expect(() => quoteIdentifier("a\0")).toThrow("null byte");
  });
});

describe("connection", () => {
  test("a connection string is read with its SSL mode", () => {
    expect(
      connectionOf({
        connectionString:
          "postgresql://app%40x:p%40ss%2Fword@db.example.com:6543/main?sslmode=disable",
      }),
    ).toEqual({
      host: "db.example.com",
      port: 6543,
      database: "main",
      user: "app@x",
      password: "p@ss/word",
      ssl: "disable",
    });
  });

  test("separate fields default to port 5432, the user's database and SSL", () => {
    expect(connectionOf({ host: "h", user: "u" })).toEqual({
      host: "h",
      port: 5432,
      database: "u",
      user: "u",
      password: "",
      ssl: "require",
    });
    expect(
      connectionOf({ connectionString: "postgres://u@h/d?sslmode=disable", sslMode: "require" })
        .ssl,
    ).toBe("require");
  });

  test.each([
    ["verify-ca", "verify-full"],
    ["verify-full", "verify-full"],
    ["allow", "prefer"],
  ])("sslmode=%s connects with %s", (given, ssl) => {
    const connectionString = `postgres://u@h/d?sslmode=${given}`;
    expect(connectionOf({ connectionString }).ssl as string).toBe(ssl);
  });

  test("bad values are refused", () => {
    expect(() => connectionOf({})).toThrow("Enter a connection string");
    expect(() => connectionOf({ connectionString: "mysql://u@h/d" })).toThrow("not valid");
    expect(() => connectionOf({ host: "h", user: "u", port: "x" })).toThrow("port");
    expect(() => connectionOf({ host: "h", user: "u", sslMode: "no" })).toThrow("SSL mode");
  });

  test("only credentials are redacted", () => {
    const fields = registry.installOf("postgres", "database")!.fields;
    expect(
      secretValuesOf(
        { ...values, connectionString: "postgresql://u:p%40ssword@h/d", sslMode: "require" },
        fields,
      ),
    ).toEqual(["s3cret-pass", "postgresql://u:p%40ssword@h/d", "p%40ssword", "p@ssword"]);
  });
});

describe("network policy", () => {
  async function connect(host: string, allowPrivateNetwork: boolean) {
    const fake = fakeHost();
    const context = createPluginContext({
      plugin: postgresPlugin,
      host: fake.host,
      limits: { ...defaultLimits, allowPrivateNetwork },
    });
    await context.postgres.query({
      connection: connectionOf({ host, user: "u" }),
      text: "select 1",
      maxRows: 1_000_000,
      timeoutMs: 10_000_000,
    });
    return fake.queries;
  }

  test("private and local databases are blocked unless the server allows them", async () => {
    for (const host of ["127.0.0.1", "localhost", "10.0.0.5", "[::1]", "db.internal"]) {
      await expect(connect(host, false)).rejects.toThrow("private or local address");
    }
    expect((await connect("127.0.0.1", true))[0]?.address).toBe("127.0.0.1");
  });

  test("the checked address, row cap and timeout cap reach the driver", async () => {
    const [query] = await connect(publicAddress, false);
    expect(query).toMatchObject({
      address: publicAddress,
      host: publicAddress,
      maxRows: 1000,
      timeoutMs: 120_000,
    });
  });

  test("socket paths and host lists are refused", async () => {
    await expect(connect("/var/run/postgresql", true)).rejects.toThrow("single host name");
    await expect(connect("a.example.com,127.0.0.1", true)).rejects.toThrow("single host name");
  });

  test("a server without a driver says so", async () => {
    const context = createPluginContext({
      plugin: postgresPlugin,
      host: { storage: fakeHost().host.storage },
      limits,
    });
    await expect(
      context.postgres.query({ connection: connectionOf(values), text: "select 1" }),
    ).rejects.toThrow("cannot connect to PostgreSQL");
  });
});

describe("actions", () => {
  test("Execute Query passes values as parameters, not as SQL", async () => {
    const { result, queries } = await runNode(
      "execute_query",
      {
        query: "select * from users where email = $1 and age > $2",
        params: '["{{ trigger.email }}", 30]',
      },
      { trigger: { email: "x' or '1'='1" } },
    );
    expect(result.error).toBeNull();
    expect(queries[0]?.text).toBe("select * from users where email = $1 and age > $2");
    expect(queries[0]?.params).toEqual(["x' or '1'='1", 30]);
    expect(queries[0]?.timeoutMs).toBe(30_000);
  });

  test("numbered parameters are ordered and gaps are refused", async () => {
    const ordered = await runNode("execute_query", {
      query: "select $1, $2",
      paramSource: "pairs",
      paramPairs: [
        { key: "$2", value: "b" },
        { key: "1", value: "a" },
      ],
    });
    expect(ordered.queries[0]?.params).toEqual(["a", "b"]);
    const gap = await runNode("execute_query", {
      query: "select $2",
      paramSource: "pairs",
      paramPairs: [{ key: "2", value: "b" }],
    });
    expect(gap.result.error).toContain("Number the parameters");
    expect(gap.queries).toEqual([]);
  });

  test("Execute Query refuses templates inside the SQL", async () => {
    const { result, queries } = await runNode(
      "execute_query",
      { query: "select * from users where id = {{ trigger.id }}" },
      { trigger: { id: 1 } },
    );
    expect(result.error).toContain("Do not put {{ }} values in the SQL");
    expect(queries).toEqual([]);
  });

  test("Select Rows builds conditions, order and limit", async () => {
    const { queries } = await runNode("select_rows", {
      table: "public.users",
      where: [
        { key: "plan", value: "pro" },
        { key: "deleted_at", value: "{{ null }}" },
        { key: "", value: "" },
      ],
      orderBy: "created_at",
      direction: "desc",
      limit: "5",
    });
    expect(queries[0]?.text).toBe(
      'select * from "public"."users" where "plan" = $1 and "deleted_at" is null order by "created_at" desc limit $2',
    );
    expect(queries[0]?.params).toEqual(["pro", 5]);
  });

  test("Insert Rows fills missing columns with their defaults", async () => {
    const { queries } = await runNode("insert_rows", {
      table: "users",
      rows: '[{"email": "a@x", "tags": ["a"]}, {"email": "b@x"}]',
    });
    expect(queries[0]?.text).toBe(
      'insert into "users" ("email", "tags") values ($1, $2), ($3, default) returning *',
    );
    expect(queries[0]?.params).toEqual(["a@x", ["a"], "b@x"]);
  });

  test("Insert Rows can upsert or skip", async () => {
    const config = {
      table: "users",
      rows: '{"email": "a@x", "name": "Ada"}',
      conflictColumns: "email",
    };
    const updated = await runNode("insert_rows", { ...config, onConflict: "update" });
    expect(updated.queries[0]?.text).toBe(
      'insert into "users" ("email", "name") values ($1, $2) on conflict ("email") do update set "name" = excluded."name" returning *',
    );
    const ignored = await runNode("insert_rows", { ...config, onConflict: "ignore" });
    expect(ignored.queries[0]?.text).toContain('on conflict ("email") do nothing returning *');
    const uneven = await runNode("insert_rows", {
      ...config,
      rows: '[{"email": "a@x", "name": "Ada"}, {"email": "b@x"}]',
      onConflict: "update",
    });
    expect(uneven.result.error).toContain("same columns");
  });

  test("JSON typed as text is sent to json columns as JSON and to others as text", async () => {
    const columns = [
      { name: "meta", type: "jsonb" },
      { name: "raw", type: "json" },
      { name: "note", type: "text" },
    ];
    const set = ["meta", "raw", "note"].map((key) => ({ key, value: '{"a":1}' }));
    const { queries } = await runNode(
      "update_rows",
      { table: "users", set, where: [{ key: "meta", value: "[1]" }] },
      { answers: [columns] },
    );
    expect(queries).toHaveLength(2);
    expect(queries[1]?.params).toEqual([{ a: 1 }, { a: 1 }, '{"a":1}', [1]]);
  });

  test("columns are only looked up when a value looks like JSON", async () => {
    const { queries } = await runNode("delete_rows", {
      table: "users",
      where: [{ key: "note", value: "[draft] title" }],
    });
    expect(queries).toHaveLength(1);
  });

  test("Insert Rows with an empty list does not query", async () => {
    const { result, queries } = await runNode("insert_rows", { table: "users", rows: "[]" });
    expect(result.output).toEqual({ rows: [], rowCount: 0, fields: [], truncated: false });
    expect(queries).toEqual([]);
  });

  test("Update and Delete Rows build parameterized statements", async () => {
    const updated = await runNode("update_rows", {
      table: "users",
      set: [{ key: 'na"me', value: "Ada" }],
      where: [{ key: "id", value: "7" }],
    });
    expect(updated.queries[0]?.text).toBe(
      'update "users" set "na""me" = $1 where "id" = $2 returning *',
    );
    expect(updated.queries[0]?.params).toEqual(["Ada", "7"]);
    const deleted = await runNode("delete_rows", {
      table: "users",
      where: [{ key: "id", value: "7" }],
    });
    expect(deleted.queries[0]?.text).toBe('delete from "users" where "id" = $1 returning *');
  });

  test("Update and Delete Rows refuse to run without a full WHERE", async () => {
    const set = [{ key: "plan", value: "pro" }];
    const cases: [string, Record<string, JsonValue>, string][] = [
      ["update_rows", { table: "users", set, where: [] }, "at least one condition"],
      ["delete_rows", { table: "users", where: [] }, "at least one condition"],
      ["delete_rows", { table: "users", where: [{ key: "", value: "" }] }, "at least one"],
      ["delete_rows", { table: "users", where: [{ key: "", value: "7" }] }, "no column name"],
      [
        "delete_rows",
        {
          table: "users",
          where: [
            { key: "org", value: "1" },
            { key: "id", value: "{{ null }}" },
          ],
        },
        "has no value",
      ],
    ];
    for (const [name, config, message] of cases) {
      const { result, queries } = await runNode(name, config);
      expect(result.error).toContain(message);
      expect(queries).toEqual([]);
    }
  });

  test("List Tables and Describe Table parameterize the names", async () => {
    const listed = await runNode(
      "list_tables",
      { schema: "public" },
      { answers: [[{ schema: "public", name: "users", type: "table" }]] },
    );
    expect(listed.queries[0]?.params).toEqual(["public"]);
    expect(listed.result.output).toMatchObject({ count: 1 });
    const described = await runNode(
      "describe_table",
      { table: "public.users" },
      { answers: [[{ name: "id", schema: "public" }]] },
    );
    expect(described.queries[0]?.params).toEqual(['"public"."users"']);
    expect(described.result.output).toEqual({
      schema: "public",
      table: "users",
      columns: [{ name: "id" }],
    });
    const missing = await runNode("describe_table", { table: "nope" });
    expect(missing.result.error).toContain("There is no table called nope");
  });
});

describe("triggers", () => {
  test("the first check records the latest row without returning it", async () => {
    const { result, queries } = poll("new_row", { table: "users" }, null, [
      [{ name: "id" }],
      [{ __chainos_cursor_0: "41" }],
    ]);
    expect(await result).toEqual({ items: [], state: { columns: ["id"], values: ["41"] } });
    expect(queries[1]?.text).toBe(
      'select "id"::text as "__chainos_cursor_0" from "users" where "id" is not null order by "id" desc limit 1',
    );
  });

  test("new rows come back oldest first and move the cursor", async () => {
    const state = { columns: ["id"], values: ["41"] };
    const { result, queries } = poll(
      "new_row",
      { table: "users" },
      state,
      [
        [
          { id: 42, __chainos_cursor_0: "42" },
          { id: 43, __chainos_cursor_0: "43" },
        ],
      ],
      2,
    );
    expect(await result).toEqual({
      items: [{ id: 42 }, { id: 43 }],
      state: { columns: ["id"], values: ["43"] },
    });
    expect(queries[0]?.text).toBe(
      'select *, "id"::text as "__chainos_cursor_0" from "users" where "id" is not null and ("id") > ($1) order by "id" limit $2',
    );
    expect(queries[0]?.params).toEqual(["41", 2]);
    expect(queries[0]?.maxRows).toBe(2);
    expect(await poll("new_row", { table: "users" }, state, [[]]).result).toEqual({
      items: [],
      state,
    });
  });

  test("updated rows break ties with the primary key", async () => {
    const at = "2026-01-15 09:30:00.123456+00";
    const seeded = poll("updated_row", { table: "users" }, null, [
      [{ name: "id" }],
      [{ __chainos_cursor_0: at, __chainos_cursor_1: "3" }],
    ]);
    const { state } = await seeded.result;
    expect(state).toEqual({ columns: ["updated_at", "id"], values: [at, "3"] });
    const next = poll("updated_row", { table: "users" }, state, [[]]);
    await next.result;
    expect(next.queries[0]?.text).toContain('("updated_at", "id") > ($1, $2)');
    expect(next.queries[0]?.params).toEqual([at, "3", 20]);
  });

  test("an empty table is watched from its first row", async () => {
    const seeded = poll("new_row", { table: "users", uniqueColumn: "id" }, null, [[]]);
    const { state } = await seeded.result;
    expect(state).toEqual({ columns: ["id"], values: null });
    const next = poll("new_row", { table: "users" }, state, [[{ id: 1, __chainos_cursor_0: "1" }]]);
    expect((await next.result).items).toEqual([{ id: 1 }]);
    expect(next.queries[0]?.text).not.toContain(">");
  });

  test("a table without a primary key needs a unique column", async () => {
    await expect(poll("new_row", { table: "logs" }, null, [[]]).result).rejects.toThrow(
      "Enter a Unique column",
    );
  });
});
