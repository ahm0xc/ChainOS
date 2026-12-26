import { describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue } from "../../graph.ts";
import { secretValuesOf } from "../../redact.ts";
import { runSingleNode } from "../../run-single-node.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost, MysqlDriverInput } from "../../types.ts";
import { createPluginContext } from "../context.ts";
import type { InstalledPlugin, InstallValues, MysqlResult } from "../contract.ts";
import { createRegistry } from "../registry.ts";
import { connectionOf } from "./connection.ts";
import { mysqlPlugin } from "./index.ts";
import { quoteIdentifier, quoteTable, tableOf } from "./sql.ts";

const registry = createRegistry([mysqlPlugin]);

const values: InstallValues = {
  host: "db.example.com",
  user: "chain",
  password: "s3cret-pass",
  database: "app",
};

const publicAddress = "93.184.216.34";

const limits = { ...defaultLimits, allowPrivateNetwork: true };

function resultOf(rows: Record<string, JsonValue>[] = []): MysqlResult {
  return { rows, rowCount: rows.length, fields: [], truncated: false, insertId: null };
}

type Answer = Record<string, JsonValue>[] | Partial<MysqlResult>;

function fakeHost(answers: Answer[] = []) {
  const queries: MysqlDriverInput[] = [];
  const host: EngineHost = {
    storage: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      increment: async (_key, by) => by,
    },
    runWorkflow: async () => ({ output: null }),
    respond: () => undefined,
    mysql: async (input) => {
      queries.push(input);
      const answer = answers.shift();
      return Array.isArray(answer) || !answer ? resultOf(answer) : { ...resultOf(), ...answer };
    },
  };
  return { host, queries };
}

async function runNode(
  name: string,
  config: Record<string, JsonValue>,
  options: { trigger?: JsonValue; answers?: Answer[] } = {},
) {
  const { host, queries } = fakeHost(options.answers);
  const node: GraphNode = {
    id: "n",
    key: "n",
    type: `mysql.${name}`,
    position: { x: 0, y: 0 },
    config: { plugin: "db", ...config },
    onError: "stop",
  };
  const installed: InstalledPlugin = {
    id: "db",
    plugin: "mysql",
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
  answers: Answer[],
  limit = 20,
) {
  const { host, queries } = fakeHost(answers);
  const definition = registry.nodeOf(`mysql.${name}`)!;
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
    expect(quoteIdentifier("a`b")).toBe("`a``b`");
    expect(quoteTable("users")).toBe("`users`");
    expect(quoteTable("app.Users")).toBe("`app`.`Users`");
    expect(quoteTable("sales.`2026.q1`")).toBe("`sales`.`2026.q1`");
    expect(() => quoteTable("users`; drop table x; --")).toThrow("is not a table name");
    expect(quoteTable("users; drop table x; --")).toBe("`users; drop table x; --`");
    expect(quoteTable('users" or "1"="1')).toBe('`users" or "1"="1`');
    expect(tableOf("app . users")).toEqual({ schema: "app", name: "users" });
    expect(tableOf("`a``b`")).toEqual({ schema: null, name: "a`b" });
    expect(() => quoteTable("a.b.c")).toThrow("is not a table name");
    expect(() => quoteTable("users.")).toThrow("is not a table name");
    expect(() => quoteTable("`a`b")).toThrow("is not a table name");
    expect(() => quoteTable("  ")).toThrow("Enter a table name");
    expect(() => quoteIdentifier("a\0")).toThrow("null byte");
  });
});

describe("connection", () => {
  test("a connection string is read with its SSL mode", () => {
    expect(
      connectionOf({
        connectionString:
          "mysql://app%40x:p%40ss%2Fword@db.example.com:3307/main?ssl-mode=DISABLED",
      }),
    ).toEqual({
      host: "db.example.com",
      port: 3307,
      database: "main",
      user: "app@x",
      password: "p@ss/word",
      ssl: "disable",
    });
  });

  test("separate fields default to port 3306, no database and SSL", () => {
    expect(connectionOf({ host: "h", user: "u" })).toEqual({
      host: "h",
      port: 3306,
      database: "",
      user: "u",
      password: "",
      ssl: "require",
    });
    expect(connectionOf({ connectionString: "mariadb://u@h" })).toMatchObject({
      database: "",
      ssl: "require",
    });
    expect(
      connectionOf({ connectionString: "mysql://u@h/d?sslmode=disable", sslMode: "require" }).ssl,
    ).toBe("require");
  });

  test.each([
    ["ssl-mode=VERIFY_CA", "verify-full"],
    ["ssl-mode=VERIFY_IDENTITY", "verify-full"],
    ["sslMode=REQUIRED", "require"],
    ["sslmode=preferred", "prefer"],
    ["ssl=true", "require"],
    ["ssl=false", "disable"],
    [`ssl=${encodeURIComponent('{"rejectUnauthorized":true}')}`, "verify-full"],
    ["sslaccept=strict", "verify-full"],
    ["sslaccept=accept_invalid_certs", "require"],
    ["charset=utf8mb4", "require"],
  ])("%s connects with %s", (given, ssl) => {
    const connectionString = `mysql://u@h/d?${given}`;
    expect(connectionOf({ connectionString }).ssl as string).toBe(ssl);
  });

  test("bad values are refused", () => {
    expect(() => connectionOf({})).toThrow("Enter a connection string");
    expect(() => connectionOf({ connectionString: "postgresql://u@h/d" })).toThrow("not valid");
    expect(() => connectionOf({ connectionString: "mysql://h/d" })).toThrow("not valid");
    expect(() => connectionOf({ connectionString: "mysql://u@h/d?ssl-mode=maybe" })).toThrow(
      "SSL mode",
    );
    expect(() => connectionOf({ host: "h", user: "u", port: "x" })).toThrow("port");
    expect(() => connectionOf({ host: "h", user: "u", sslMode: "no" })).toThrow("SSL mode");
  });

  test("only credentials are redacted", () => {
    const fields = registry.installOf("mysql", "database")!.fields;
    expect(
      secretValuesOf(
        { ...values, connectionString: "mysql://u:p%40ssword@h/d", sslMode: "require" },
        fields,
      ),
    ).toEqual(["s3cret-pass", "mysql://u:p%40ssword@h/d", "p%40ssword", "p@ssword"]);
  });
});

describe("network policy", () => {
  async function connect(host: string, allowPrivateNetwork: boolean) {
    const fake = fakeHost();
    const context = createPluginContext({
      plugin: mysqlPlugin,
      host: fake.host,
      limits: { ...defaultLimits, allowPrivateNetwork },
    });
    await context.mysql.query({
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
    await expect(connect("/var/run/mysqld/mysqld.sock", true)).rejects.toThrow("single host name");
    await expect(connect("a.example.com,127.0.0.1", true)).rejects.toThrow("single host name");
  });

  test("a server without a driver says so", async () => {
    const context = createPluginContext({
      plugin: mysqlPlugin,
      host: { storage: fakeHost().host.storage },
      limits,
    });
    await expect(
      context.mysql.query({ connection: connectionOf(values), text: "select 1" }),
    ).rejects.toThrow("cannot connect to MySQL");
  });

  test("the connection test reports the server version", async () => {
    const { host } = fakeHost([[{ version: "8.4.3" }]]);
    const context = createPluginContext({ plugin: mysqlPlugin, host, limits });
    const install = registry.installOf("mysql", "database")!;
    const message = await install.test!({
      values: { ...values, host: publicAddress },
      http: context.http,
      net: context.net,
      mysql: context.mysql,
    });
    expect(message).toBe("Connected to MySQL 8.4.3.");
    await expect(install.test!({ values, http: context.http, net: context.net })).rejects.toThrow(
      "cannot connect to MySQL",
    );
  });
});

describe("actions", () => {
  test("Execute Query passes values as parameters, not as SQL", async () => {
    const { result, queries } = await runNode(
      "execute_query",
      {
        query: "select * from users where email = ? and age > ?",
        params: '["{{ trigger.email }}", 30]',
      },
      { trigger: { email: "x' or '1'='1" } },
    );
    expect(result.error).toBeNull();
    expect(queries[0]?.text).toBe("select * from users where email = ? and age > ?");
    expect(queries[0]?.params).toEqual(["x' or '1'='1", 30]);
    expect(queries[0]?.timeoutMs).toBe(30_000);
  });

  test("Execute Query returns the insert id of a write", async () => {
    const { result } = await runNode(
      "execute_query",
      { query: "insert into users (email) values (?)", params: '["a@x"]' },
      { answers: [{ rowCount: 1, insertId: 7 }] },
    );
    expect(result.output).toEqual({
      rows: [],
      rowCount: 1,
      fields: [],
      truncated: false,
      insertId: 7,
    });
  });

  test("numbered parameters are ordered and gaps are refused", async () => {
    const ordered = await runNode("execute_query", {
      query: "select ?, ?",
      paramSource: "pairs",
      paramPairs: [
        { key: "2", value: "b" },
        { key: "1", value: "a" },
      ],
    });
    expect(ordered.queries[0]?.params).toEqual(["a", "b"]);
    const gap = await runNode("execute_query", {
      query: "select ?",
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

  test("Execute Query caps the timeout", async () => {
    const slow = await runNode("execute_query", { query: "select 1", timeoutSeconds: "90" });
    expect(slow.queries[0]?.timeoutMs).toBe(90_000);
    const tooSlow = await runNode("execute_query", { query: "select 1", timeoutSeconds: "500" });
    expect(tooSlow.result.error).toContain("from 1 to 120");
  });

  test("Select Rows builds conditions, order and limit", async () => {
    const { queries } = await runNode(
      "select_rows",
      {
        table: "app.users",
        where: [
          { key: "plan", value: "{{ trigger.plan }}" },
          { key: "deleted_at", value: "{{ null }}" },
          { key: "", value: "" },
        ],
        orderBy: "created_at",
        direction: "desc",
        limit: "5",
      },
      { trigger: { plan: "pro' or 1=1 -- " } },
    );
    expect(queries[0]?.text).toBe(
      "select * from `app`.`users` where `plan` = ? and `deleted_at` is null order by `created_at` desc limit ?",
    );
    expect(queries[0]?.params).toEqual(["pro' or 1=1 -- ", 5]);
  });

  test("names taken from workflow data stay inside their backticks", async () => {
    const { queries } = await runNode(
      "select_rows",
      { table: "{{ trigger.table }}", orderBy: "{{ trigger.column }}" },
      { trigger: { table: "users where 1=1; drop table users", column: "id` desc; --" } },
    );
    expect(queries[0]?.text).toBe(
      "select * from `users where 1=1; drop table users` order by `id`` desc; --` asc limit ?",
    );
  });

  test("Insert Rows fills missing columns with their defaults", async () => {
    const { result, queries } = await runNode(
      "insert_rows",
      { table: "users", rows: '[{"email": "a@x", "tags": ["a"]}, {"email": "b@x"}]' },
      { answers: [{ rowCount: 2, insertId: 10 }] },
    );
    expect(queries[0]?.text).toBe(
      "insert into `users` (`email`, `tags`) values (?, ?), (?, default)",
    );
    expect(queries[0]?.params).toEqual(["a@x", ["a"], "b@x"]);
    expect(result.output).toEqual({ rowCount: 2, insertId: 10 });
  });

  test("Insert Rows can upsert or skip", async () => {
    const config = { table: "users", rows: '{"email": "a@x", "name": "Ada"}' };
    const updated = await runNode("insert_rows", { ...config, onDuplicate: "update" });
    expect(updated.queries[0]?.text).toBe(
      "insert into `users` (`email`, `name`) values (?, ?) on duplicate key update `email` = values(`email`), `name` = values(`name`)",
    );
    const ignored = await runNode("insert_rows", { ...config, onDuplicate: "ignore" });
    expect(ignored.queries[0]?.text).toBe(
      "insert into `users` (`email`, `name`) values (?, ?) on duplicate key update `email` = `email`",
    );
    const uneven = await runNode("insert_rows", {
      ...config,
      rows: '[{"email": "a@x", "name": "Ada"}, {"email": "b@x"}]',
      onDuplicate: "update",
    });
    expect(uneven.result.error).toContain("same columns");
    expect(uneven.queries).toEqual([]);
  });

  test("Insert Rows can add a row of defaults", async () => {
    const plain = await runNode("insert_rows", { table: "ticks", rows: "{}" });
    expect(plain.queries[0]?.text).toBe("insert into `ticks` () values ()");
    const skipped = await runNode("insert_rows", {
      table: "ticks",
      rows: "{}",
      onDuplicate: "ignore",
    });
    expect(skipped.queries[0]?.text).toBe("insert ignore into `ticks` () values ()");
    const many = await runNode("insert_rows", { table: "ticks", rows: "[{}, {}]" });
    expect(many.result.error).toContain("no columns");
  });

  test("Insert Rows with an empty list does not query", async () => {
    const { result, queries } = await runNode("insert_rows", { table: "users", rows: "[]" });
    expect(result.output).toEqual({ rowCount: 0, insertId: null });
    expect(queries).toEqual([]);
    const invalid = await runNode("insert_rows", { table: "users", rows: '"text"' });
    expect(invalid.result.error).toContain("Rows must be an object");
  });

  test("Update and Delete Rows build parameterized statements", async () => {
    const updated = await runNode(
      "update_rows",
      {
        table: "users",
        set: [{ key: "na`me", value: "Ada" }],
        where: [{ key: "id", value: "7" }],
      },
      { answers: [{ rowCount: 1 }] },
    );
    expect(updated.queries[0]?.text).toBe("update `users` set `na``me` = ? where `id` = ?");
    expect(updated.queries[0]?.params).toEqual(["Ada", "7"]);
    expect(updated.result.output).toEqual({ rowCount: 1 });
    const deleted = await runNode(
      "delete_rows",
      { table: "users", where: [{ key: "id", value: "7" }] },
      { answers: [{ rowCount: 3 }] },
    );
    expect(deleted.queries[0]?.text).toBe("delete from `users` where `id` = ?");
    expect(deleted.result.output).toEqual({ rowCount: 3 });
  });

  test("Update and Delete Rows refuse to run without a full WHERE", async () => {
    const set = [{ key: "plan", value: "pro" }];
    const cases: [string, Record<string, JsonValue>, string][] = [
      ["update_rows", { table: "users", set, where: [] }, "at least one condition"],
      ["update_rows", { table: "users", set: [], where: [{ key: "id", value: "7" }] }, "to set"],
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
      { database: "app" },
      { answers: [[{ schema: "app", name: "users", type: "table" }]] },
    );
    expect(listed.queries[0]?.text).toContain("table_schema = ?");
    expect(listed.queries[0]?.params).toEqual(["app"]);
    expect(listed.result.output).toMatchObject({ count: 1 });
    const all = await runNode("list_tables", {});
    expect(all.queries[0]?.text).toContain("table_schema not in");
    expect(all.queries[0]?.params).toEqual([]);
    const column = { name: "id", type: "int", default: null, schema: "app" };
    const described = await runNode(
      "describe_table",
      { table: "app.users" },
      { answers: [[{ ...column, nullable: 0, primaryKey: 1, autoIncrement: 1 }]] },
    );
    expect(described.queries[0]?.params).toEqual(["app", "users"]);
    expect(described.result.output).toEqual({
      schema: "app",
      table: "users",
      columns: [
        {
          name: "id",
          type: "int",
          default: null,
          nullable: false,
          primaryKey: true,
          autoIncrement: true,
        },
      ],
    });
    const current = await runNode("describe_table", { table: "users" }, { answers: [[column]] });
    expect(current.queries[0]?.params).toEqual([null, "users"]);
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
    expect(queries[0]?.params).toEqual([null, "users"]);
    expect(queries[1]?.text).toBe(
      "select cast(`id` as char) as `__chainos_cursor_0` from `users` where `id` is not null order by `id` desc limit 1",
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
      "select *, cast(`id` as char) as `__chainos_cursor_0` from `users` where `id` is not null and (`id`) > (?) order by `id` limit ?",
    );
    expect(queries[0]?.params).toEqual(["41", 2]);
    expect(queries[0]?.maxRows).toBe(2);
    expect(await poll("new_row", { table: "users" }, state, [[]]).result).toEqual({
      items: [],
      state,
    });
  });

  test("updated rows break ties with the primary key", async () => {
    const at = "2026-01-15 09:30:00.123456";
    const seeded = poll("updated_row", { table: "users" }, null, [
      [{ name: "id" }],
      [{ __chainos_cursor_0: at, __chainos_cursor_1: "3" }],
    ]);
    const { state } = await seeded.result;
    expect(state).toEqual({ columns: ["updated_at", "id"], values: [at, "3"] });
    const next = poll("updated_row", { table: "users" }, state, [[]]);
    await next.result;
    expect(next.queries[0]?.text).toContain("(`updated_at`, `id`) > (?, ?)");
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
