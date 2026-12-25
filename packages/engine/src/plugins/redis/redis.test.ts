import { describe, expect, test } from "bun:test";

import { resolveDeep } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { textOfBytes } from "../files.ts";
import { s, scriptedNet } from "../icloud-mail/test-socket.ts";
import type { ScriptStep } from "../icloud-mail/test-socket.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { holdingKeysOf } from "./list.ts";
import { createReplyReader, encodeCommand, readReply } from "./resp.ts";
import { parseRedisUrl } from "./url.ts";

const installed = { url: "redis://cache.example.com" };

function command(...args: string[]): ScriptStep {
  return { client: textOfBytes(encodeCommand(args)) };
}

const bulk = (value: string) => `$${Buffer.byteLength(value)}\r\n${value}\r\n`;
const array = (...items: string[]) => `*${items.length}\r\n${items.join("")}`;
const ping = [command("PING"), s("+PONG\r\n")];

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  steps: ScriptStep[],
  values = installed,
  variables: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = scriptedNet([steps]);
  const evaluate = async (expression: string) => variables[expression] ?? null;
  const resolved = (await resolveDeep(config, evaluate)) as Record<string, JsonValue>;
  const result = await definition.run({
    config: definition.config.parse(resolved),
    node: { config },
    evaluate,
    installed: values,
    net: fake.net,
  } as never);
  expect(fake.sockets[0]?.remaining()).toBe(0);
  expect(fake.sockets[0]?.closed()).toBe(true);
  return { ...result, output: result.output as Record<string, JsonValue>, ...fake };
}

async function poll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  steps: ScriptStep[],
  limit = 20,
) {
  const definition = nodeOf(type);
  const spec = definition?.trigger?.poll;
  if (!definition || !spec) throw new Error(`${type} is not a poll trigger.`);
  const fake = scriptedNet([steps]);
  const result = await spec.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed,
    net: fake.net,
    state,
    limit,
  } as never);
  expect(fake.sockets[0]?.remaining()).toBe(0);
  return result;
}

function replyOf(text: string, chunkSize: number) {
  const fake = scriptedNet([[s(text)]], { chunkSize });
  return fake.net
    .connect({ host: "cache.example.com", port: 6379, tls: false })
    .then((socket) => readReply(createReplyReader(socket, "closed")));
}

describe("redis protocol", () => {
  test("commands are arrays of bulk strings measured in bytes", () => {
    expect(textOfBytes(encodeCommand(["SET", "k", "é\r\n"]))).toBe(
      "*3\r\n$3\r\nSET\r\n$1\r\nk\r\n$4\r\né\r\n\r\n",
    );
  });

  test("replies split across chunks are read, with nesting, nulls and errors", async () => {
    const text = array(
      bulk("héllo\r\nworld"),
      "$-1\r\n",
      "*-1\r\n",
      array(":42\r\n", "-ERR inside\r\n", "+OK\r\n"),
      bulk(""),
    );
    for (const chunkSize of [1, 3, 4096]) {
      expect(await replyOf(text, chunkSize)).toEqual([
        "héllo\r\nworld",
        null,
        null,
        [42, { redisError: "ERR inside" }, "OK"],
        "",
      ]);
    }
  });

  test("a reply over 5 MB is refused before it is read", async () => {
    await expect(replyOf("$6000000\r\n", 4096)).rejects.toThrow("more than 5 MB");
  });

  test("anything else is not a Redis server", async () => {
    await expect(replyOf("HTTP/1.1 400 Bad Request\r\n", 4096)).rejects.toThrow(
      "did not answer like a Redis server",
    );
  });
});

describe("redis connection URL", () => {
  test("fills in the defaults and decodes credentials", () => {
    expect(parseRedisUrl("redis://cache.example.com")).toEqual({
      host: "cache.example.com",
      port: 6379,
      tls: false,
      username: "",
      password: "",
      database: 0,
    });
    expect(parseRedisUrl(" rediss://de%40fault:p%23ss%2F@host:6380/3 ")).toEqual({
      host: "host",
      port: 6380,
      tls: true,
      username: "de@fault",
      password: "p#ss/",
      database: 3,
    });
  });

  test("explains what is wrong", () => {
    expect(() => parseRedisUrl("")).toThrow("Enter a connection URL");
    expect(() => parseRedisUrl("redis-cli --tls -u redis://h")).toThrow("must start with");
    expect(() => parseRedisUrl("redis://host/abc")).toThrow("database number");
    expect(() => parseRedisUrl("redis://u:pa#ss@host")).toThrow("Percent-encode");
    expect(() => parseRedisUrl("redis://u:a%0D%0Ab@host")).toThrow("line break");
    expect(() => parseRedisUrl("redis://u:100%@host")).toThrow("%25");
  });
});

describe("redis plugin", () => {
  test("is registered with no web hosts and its own socket rules", () => {
    const plugin = plugins.find((item) => item.id === "redis");
    expect(plugin?.hosts).toEqual([]);
    expect(plugin?.net).toEqual({ anyHost: true, minPort: 1024 });
    expect(installOf("redis", "connection")?.fields.map((field) => field.name)).toEqual(["url"]);
  });

  test("signs in with a username and password, then picks the database", async () => {
    const { output, requests } = await runAction(
      "redis.get_value",
      { key: "k" },
      [
        command("AUTH", "ada", "pw"),
        s("+OK\r\n"),
        command("SELECT", "2"),
        s("+OK\r\n"),
        command("GET", "k"),
        s("$-1\r\n"),
      ],
      { url: "rediss://ada:pw@cache.example.com:6380/2" },
    );
    expect(output).toEqual({ key: "k", value: null, exists: false });
    expect(requests[0]).toMatchObject({ host: "cache.example.com", port: 6380, tls: true });
  });

  test("signs in with only a password", async () => {
    await runAction(
      "redis.delete_keys",
      { keys: "a\nb" },
      [command("AUTH", "pw"), s("+OK\r\n"), command("DEL", "a", "b"), s(":2\r\n")],
      { url: "redis://:pw@cache.example.com" },
    );
  });

  test("a refused sign-in never repeats the server's words", async () => {
    await expect(
      runAction(
        "redis.get_value",
        { key: "k" },
        [command("AUTH", "secret-password"), s("-ERR unknown command 'secret-password'\r\n")],
        { url: "redis://:secret-password@cache.example.com" },
      ),
    ).rejects.toThrow(/^Redis did not accept the sign-in\./);
  });

  test("nothing more is sent to a server that does not speak Redis", async () => {
    await expect(
      runAction("redis.get_value", { key: "k" }, [
        command("PING"),
        s("220 mail.example.com ESMTP\r\n"),
      ]),
    ).rejects.toThrow("did not answer like a Redis server");
  });

  test("common errors are explained", async () => {
    await expect(
      runAction("redis.get_value", { key: "k" }, [
        command("PING"),
        s("-NOAUTH Authentication required.\r\n"),
      ]),
    ).rejects.toThrow("Redis requires a password");
    await expect(
      runAction("redis.get_value", { key: "k" }, [
        ...ping,
        command("GET", "k"),
        s("-WRONGTYPE Operation against a key\r\n"),
      ]),
    ).rejects.toThrow("different type of value");
  });

  test("a refused connection is explained", async () => {
    const test = installOf("redis", "connection")?.test;
    await expect(
      test?.({
        values: installed,
        net: {
          connect: () =>
            Promise.reject(
              new Error("Could not connect to cache.example.com:6379: connect ECONNREFUSED"),
            ),
        },
      } as never),
    ).rejects.toThrow("Nothing is accepting connections at cache.example.com:6379");
  });

  test("the install test reports the server version", async () => {
    const fake = scriptedNet([
      [...ping, ...ping, command("INFO", "server"), s(bulk("# Server\r\nredis_version:7.4.1\r\n"))],
    ]);
    expect(
      await installOf("redis", "connection")?.test?.({ values: installed, net: fake.net } as never),
    ).toBe("Connected to Redis 7.4.1 at cache.example.com:6379.");
  });

  test("set value sends the expiry and condition and stores objects as JSON", async () => {
    const { output } = await runAction(
      "redis.set_value",
      { key: "k", value: { a: 1 }, expiresInSeconds: "60", condition: "if_missing" },
      [...ping, command("SET", "k", '{"a":1}', "EX", "60", "NX"), s("$-1\r\n")],
    );
    expect(output).toEqual({ key: "k", set: false });
  });

  test("get value can read JSON", async () => {
    const { output } = await runAction("redis.get_value", { key: "k", parseJson: "yes" }, [
      ...ping,
      command("GET", "k"),
      s(bulk('{"a":1}')),
    ]);
    expect(output.value).toEqual({ a: 1 });
  });

  test("find keys follows the cursor and stops at the limit", async () => {
    const { output } = await runAction("redis.find_keys", { pattern: "u:*", limit: "3" }, [
      ...ping,
      command("SCAN", "0", "MATCH", "u:*", "COUNT", "500"),
      s(array(bulk("7"), array(bulk("u:1"), bulk("u:2")))),
      command("SCAN", "7", "MATCH", "u:*", "COUNT", "500"),
      s(array(bulk("9"), array(bulk("u:2"), bulk("u:3"), bulk("u:4")))),
    ]);
    expect(output).toEqual({ keys: ["u:1", "u:2", "u:3"], count: 3 });
  });

  test("get hash returns an object", async () => {
    const { output } = await runAction("redis.get_hash", { key: "h" }, [
      ...ping,
      command("HGETALL", "h"),
      s(array(bulk("__proto__"), bulk("x"), bulk("name"), bulk("Ada"))),
    ]);
    expect(JSON.stringify(output.fields)).toBe('{"__proto__":"x","name":"Ada"}');
  });

  test("push to list trims inside a transaction", async () => {
    const { output } = await runAction(
      "redis.push_to_list",
      { key: "l", values: ["a", { b: 1 }], maxLength: "2" },
      [
        ...ping,
        command("MULTI"),
        command("RPUSH", "l", "a", '{"b":1}'),
        command("LTRIM", "l", "-2", "-1"),
        command("EXEC"),
        s("+OK\r\n+QUEUED\r\n+QUEUED\r\n"),
        s(array(":5\r\n", "+OK\r\n")),
      ],
    );
    expect(output).toEqual({ key: "l", length: 2 });
  });

  test("add to set tells whether anything was new", async () => {
    const { output } = await runAction("redis.add_to_set", { key: "seen", values: "a" }, [
      ...ping,
      command("SADD", "seen", "a"),
      s(":0\r\n"),
    ]);
    expect(output).toEqual({ key: "seen", added: 0, isNew: false });
  });

  test("a sorted set range pairs members with scores", async () => {
    const { output } = await runAction("redis.get_sorted_set_range", { key: "z", limit: "2" }, [
      ...ping,
      command("ZREVRANGE", "z", "0", "1", "WITHSCORES"),
      s(array(bulk("ada"), bulk("42"), bulk("grace"), bulk("inf"))),
    ]);
    expect(output.items).toEqual([
      { member: "ada", score: 42 },
      { member: "grace", score: null },
    ]);
  });

  test.each([
    [3, "allowed", true, 0],
    [4, "limited", false, 0],
  ])("rate limit at count %i leaves through %s", async (count, handle, allowed, remaining) => {
    const fake = scriptedNet([
      [
        ...ping,
        command("MULTI"),
        command("SET", "r", "0", "EX", "60", "NX"),
        command("INCR", "r"),
        command("TTL", "r"),
        command("EXEC"),
        s(`+OK\r\n+QUEUED\r\n+QUEUED\r\n+QUEUED\r\n*3\r\n$-1\r\n:${count}\r\n:30\r\n`),
      ],
    ]);
    const definition = nodeOf("redis.rate_limit")!;
    const result = await definition.run!({
      config: definition.config.parse({ key: "r", limit: "3" }),
      installed,
      net: fake.net,
    } as never);
    expect(result.handles).toEqual([handle]);
    expect(result.output).toEqual({ allowed, count, limit: 3, remaining, resetInSeconds: 30 });
    expect(definition.outputs({}).map((output) => output.id)).toEqual(["allowed", "limited"]);
  });

  test("run command sends the arguments and returns the reply", async () => {
    const { output } = await runAction(
      "redis.run_command",
      { command: "hincrby", args: "user:42\nvisits\n1\n" },
      [...ping, command("HINCRBY", "user:42", "visits", "1"), s(":2\r\n")],
    );
    expect(output).toEqual({ command: "HINCRBY", reply: 2 });
  });

  test("line breaks in a value never add keys, members or arguments", async () => {
    const injected = "1\nadmin:secret";
    const run = (type: string, config: Record<string, JsonValue>, steps: ScriptStep[]) =>
      runAction(type, config, [...ping, ...steps], installed, { id: injected, more: ["x", "y"] });

    await run("redis.delete_keys", { keys: "session:{{ id }}\ncache" }, [
      command("DEL", `session:${injected}`, "cache"),
      s(":2\r\n"),
    ]);
    await run("redis.delete_keys", { keys: "{{ id }}" }, [command("DEL", injected), s(":1\r\n")]);
    await run("redis.delete_keys", { keys: "{{ more }}" }, [command("DEL", "x", "y"), s(":2\r\n")]);
    await run("redis.add_to_set", { key: "k", values: "{{ id }}\n\nb" }, [
      command("SADD", "k", injected, "b"),
      s(":2\r\n"),
    ]);
    await run("redis.run_command", { command: "hset", args: "h\nname\n{{ id }}" }, [
      command("HSET", "h", "name", injected),
      s(":1\r\n"),
    ]);
  });

  test.each([
    ["subscribe", "news"],
    ["BLPOP", "l\n0"],
    ["xread", "block\n0\nSTREAMS\ns\n$"],
    ["MULTI", ""],
    ["client", "kill"],
    ["GET key", ""],
  ])("run command refuses %s without connecting", async (name, args) => {
    const fake = scriptedNet([]);
    const definition = nodeOf("redis.run_command")!;
    await expect(
      definition.run!({
        config: definition.config.parse({ command: name, args }),
        node: { config: { command: name, args } },
        installed,
        net: fake.net,
      } as never),
    ).rejects.toThrow(/cannot be run here|only the command name/);
    expect(fake.requests).toEqual([]);
  });
});

describe("redis triggers", () => {
  const server = "cache.example.com:6379/0";

  test("are checked every minute", () => {
    for (const type of ["redis.new_stream_entry", "redis.new_list_item", "redis.key_changed"]) {
      expect(nodeOf(type)?.pollMinutes({})).toBe(1);
    }
  });

  test("new stream entry starts after the last entry", async () => {
    const latest = [command("XREVRANGE", "s", "+", "-", "COUNT", "1")];
    const first = await poll("redis.new_stream_entry", { key: "s" }, null, [
      ...ping,
      ...latest,
      s(array(array(bulk("5-1"), array(bulk("a"), bulk("1"))))),
    ]);
    expect(first).toEqual({ items: [], state: { server, lastId: "5-1" } });
    const empty = await poll("redis.new_stream_entry", { key: "s" }, null, [
      ...ping,
      ...latest,
      s("*0\r\n"),
    ]);
    expect(empty.state).toEqual({ server, lastId: "0-0" });
    const next = await poll(
      "redis.new_stream_entry",
      { key: "s" },
      first.state,
      [
        ...ping,
        command("XRANGE", "s", "5-2", "+", "COUNT", "2"),
        s(array(array(bulk("6-0"), array(bulk("type"), bulk("signup"))))),
      ],
      2,
    );
    expect(next).toEqual({
      items: [{ id: "6-0", stream: "s", fields: { type: "signup" }, tooLarge: false }],
      state: { server, lastId: "6-0" },
    });
  });

  const registry = "{l}:chainos:pending:consumers";
  const registryCheck = (...entries: string[]): ScriptStep[] => [
    command("HGETALL", registry),
    command("LLEN", "{l}:chainos:pending"),
    s(`${array(...entries.map(bulk))}:0\r\n`),
  ];

  test("new list item removes nothing on the first check", async () => {
    const first = await poll("redis.new_list_item", { key: "l" }, null, [
      ...ping,
      command("LLEN", "l"),
      s(":3\r\n"),
    ]);
    const { consumer } = first.state as { consumer: string };
    expect(first).toEqual({ items: [], state: { consumer: expect.any(String), batch: "" } });
    const next = await poll(
      "redis.new_list_item",
      { key: "l", parseJson: "yes" },
      first.state,
      [
        ...ping,
        ...registryCheck(),
        { capture: `{l}:chainos:pending:${consumer}:batch` },
        { capture: registry },
        s(array(bulk("b1"), array(bulk('{"id":1}'), bulk("plain")))),
      ],
      2,
    );
    expect(next).toEqual({
      items: [
        { list: "l", value: { id: 1 } },
        { list: "l", value: "plain" },
      ],
      state: { consumer, batch: "b1" },
    });
  });

  test("new list item keeps a saved batch ID when it gives an older trigger a holding list", async () => {
    const first = await poll("redis.new_list_item", { key: "l" }, { batch: "b0" }, [
      ...ping,
      command("LLEN", "l"),
      s(":3\r\n"),
    ]);
    expect(first).toEqual({ items: [], state: { consumer: expect.any(String), batch: "b0" } });
  });

  test("new list item returns what an idle trigger was holding, and leaves a busy one alone", async () => {
    const now = String(Date.now());
    const fake = scriptedNet([
      [
        ...ping,
        ...registryCheck("me", "1", "idle", "1", "busy", now),
        { capture: "{l}:chainos:pending:idle:batch" },
        s(":1\r\n"),
        { capture: "{l}:chainos:pending:me:batch" },
        { capture: registry },
        s(array(bulk(""), array())),
      ],
    ]);
    const spec = nodeOf("redis.new_list_item")!.trigger!.poll!;
    await spec.poll({
      config: nodeOf("redis.new_list_item")!.config.parse({ key: "l" }),
      installed,
      net: fake.net,
      state: { consumer: "me", batch: "" },
      limit: 2,
    } as never);
    expect(fake.sockets[0]?.remaining()).toBe(0);
    expect(fake.captured.join("")).not.toContain("pending:busy");
  });

  test("holding keys share the list's hash tag", () => {
    expect(holdingKeysOf("jobs").items).toBe("{jobs}:chainos:pending");
    expect(holdingKeysOf("{app}:jobs").items).toBe("{app}:jobs:chainos:pending");
    expect(holdingKeysOf("jobs", "a")).toEqual({
      items: "{jobs}:chainos:pending:a",
      batch: "{jobs}:chainos:pending:a:batch",
      consumers: "{jobs}:chainos:pending:consumers",
    });
  });

  test("increment sets the expiry only when it creates the key", async () => {
    const { output } = await runAction(
      "redis.increment",
      { key: "n", amount: "2", expiresInSeconds: "60" },
      [
        ...ping,
        command("MULTI"),
        command("SET", "n", "0", "EX", "60", "NX"),
        command("INCRBY", "n", "2"),
        command("EXEC"),
        s("+OK\r\n+QUEUED\r\n+QUEUED\r\n*2\r\n+OK\r\n:2\r\n"),
      ],
    );
    expect(output).toEqual({ key: "n", value: 2 });
  });

  test("key changed fires on creation, change and deletion", async () => {
    const check = (state: JsonValue, value: string | null) =>
      poll("redis.key_changed", { key: "k" }, state, [
        ...ping,
        command("TYPE", "k"),
        s(value === null ? "+none\r\n" : "+string\r\n"),
        ...(value === null ? [] : [command("GET", "k"), s(bulk(value))]),
      ]);
    const first = await check(null, null);
    expect(first.items).toEqual([]);
    const created = await check(first.state, "a");
    expect(created.items).toEqual([{ key: "k", value: "a", exists: true, previousExists: false }]);
    expect((await check(created.state, "a")).items).toEqual([]);
    const deleted = await check(created.state, null);
    expect(deleted.items).toEqual([{ key: "k", value: null, exists: false, previousExists: true }]);
    expect(JSON.stringify(created.state)).not.toContain('"a"');
  });
});
