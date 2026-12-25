import { describe, expect, test } from "bun:test";

import { resolveDeep, resolveJsonSource } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";
import { instanceUrlOf } from "./api.ts";
import { filterOf, listFieldOf } from "./input.ts";
import { settleTask, taskOf, waitForTask } from "./tasks.ts";
import { maxTaskPages } from "./triggers.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[] | ((request: PluginHttpRequest) => Reply)) {
  const requests: PluginHttpRequest[] = [];
  const queue = Array.isArray(replies) ? [...replies] : [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = (Array.isArray(replies) ? queue.shift() : replies(input)) ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
    } as never,
  };
}

const instance = { url: "https://ms-abc.meilisearch.io/", apiKey: "admin-key" };
const enqueued = { taskUid: 7, indexUid: "movies", status: "enqueued", type: "settingsUpdate" };

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = instance,
  variables: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(`meilisearch.${type}`);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies);
  const evaluate = async (expression: string) => variables[expression] ?? null;
  const resolved: Record<string, JsonValue> = {};
  for (const [name, value] of Object.entries(config)) {
    const isJson = ["options", "queries", "documents", "federation"].includes(name);
    resolved[name] =
      typeof value === "string" && isJson
        ? await resolveJsonSource(value, evaluate)
        : await resolveDeep(value, evaluate);
  }
  const result = await definition.run({
    config: definition.config.parse(resolved),
    node: { config },
    evaluate,
    installed,
    http: fake.http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests: fake.requests };
}

function testConnection(replies: Reply[]) {
  const fake = fakeHttp(replies);
  const result = installOf("meilisearch", "instance")!.test!({
    values: instance,
    http: fake.http,
  } as never);
  return { result, requests: fake.requests };
}

describe("meilisearch connection", () => {
  test("the test reads the version with a bearer key", async () => {
    const { result, requests } = testConnection([{ body: { pkgVersion: "1.15.0" } }]);
    expect(await result).toBe("Connected to Meilisearch 1.15.0 at ms-abc.meilisearch.io.");
    expect(requests[0]).toMatchObject({
      url: "https://ms-abc.meilisearch.io/version",
      headers: { Authorization: "Bearer admin-key" },
      sameOrigin: true,
    });
  });

  test("a key without the version action is checked against the indexes", async () => {
    const limited = testConnection([{ status: 403 }, { body: { results: [] } }]);
    expect(await limited.result).toBe("Connected to ms-abc.meilisearch.io.");
    expect(limited.requests[1]?.url).toBe("https://ms-abc.meilisearch.io/indexes?limit=1");
    await expect(testConnection([{ status: 403 }, { status: 403 }]).result).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(testConnection([{ body: "<html>" }]).result).rejects.toThrow(
      "did not answer like",
    );
  });

  test("accepts http and https addresses without credentials", () => {
    for (const url of [
      "http://localhost:7700",
      "http://127.0.0.1:7700",
      "http://10.1.2.3:7700",
      "http://172.20.0.2:7700",
      "http://192.168.1.5:7700",
      "http://[::1]:7700",
      "http://[fd12::1]:7700",
      "http://meilisearch:7700",
      "http://search.internal:7700",
      "http://nas.local:7700",
    ]) {
      expect(instanceUrlOf({ url: `${url}/` })).toBe(url);
    }
    for (const url of [
      "http://search.example.com:7700",
      "http://8.8.8.8:7700",
      "http://172.32.0.1",
      "http://[2606:4700::1]",
    ]) {
      expect(() => instanceUrlOf({ url })).toThrow("without encryption");
    }
    expect(instanceUrlOf({ url: "https://example.com/search//" })).toBe(
      "https://example.com/search",
    );
    expect(() => instanceUrlOf({ url: "ms-abc.meilisearch.io" })).toThrow("not a valid");
    expect(() => instanceUrlOf({ url: "ftp://example.com" })).toThrow("https://");
    expect(() => instanceUrlOf({ url: "https://a:b@example.com" })).toThrow("cannot contain");
  });

  test("errors explain what to change", async () => {
    const failing = (status: number, code: string, message: string) =>
      runAction("search", { index: "movies" }, [{ status, body: { code, message } }]);
    await expect(failing(403, "invalid_api_key", "invalid")).rejects.toThrow("refused the API key");
    await expect(failing(404, "index_not_found", "Index `movies` not found.")).rejects.toThrow(
      "Index `movies` not found. Check the index UID",
    );
    await expect(
      failing(400, "invalid_search_filter", "Attribute `year` is not filterable."),
    ).rejects.toThrow("add it to filterableAttributes with Update Settings");
    await expect(
      failing(400, "invalid_search_sort", "Attribute `year` is not sortable."),
    ).rejects.toThrow("add it to sortableAttributes with Update Settings");
  });
});

describe("meilisearch requests", () => {
  test("search combines the fields with the extra options", async () => {
    const { requests, output } = await runAction(
      "search",
      {
        index: "movies",
        query: "batman",
        filter: "genres = Action",
        sort: "year:desc\ntitle:asc",
        limit: 5,
        fields: "id, title",
        embedder: "default",
        semanticRatio: "0.8",
        options: '{ "facets": ["genres"], "limit": 50 }',
      },
      [{ body: { hits: [{ id: 1 }], estimatedTotalHits: 9, processingTimeMs: 2 } }],
    );
    expect(requests[0]?.url).toBe("https://ms-abc.meilisearch.io/indexes/movies/search");
    expect(requests[0]?.json).toEqual({
      q: "batman",
      facets: ["genres"],
      filter: "genres = Action",
      sort: ["year:desc", "title:asc"],
      limit: 5,
      attributesToRetrieve: ["id", "title"],
      hybrid: { embedder: "default", semanticRatio: 0.8 },
    });
    expect(output).toMatchObject({ count: 1, estimatedTotalHits: 9, totalHits: null });
  });

  test("documents are added or updated with the chosen method", async () => {
    const config = { index: "movies", documents: '{ "id": 1 }', wait: "no" };
    const replaced = await runAction("add_documents", { ...config, primaryKey: "id" }, [
      { status: 202, body: enqueued },
    ]);
    expect(replaced.requests[0]).toMatchObject({
      method: "POST",
      url: "https://ms-abc.meilisearch.io/indexes/movies/documents?primaryKey=id",
      json: [{ id: 1 }],
    });
    expect(replaced.output).toMatchObject({ taskUid: 7, status: "enqueued", finishedAt: null });
    const updated = await runAction("add_documents", { ...config, mode: "update" }, [
      { status: 202, body: enqueued },
    ]);
    expect(updated.requests[0]?.method).toBe("PUT");
    expect(updated.requests).toHaveLength(1);
  });

  test("documents are deleted by ID, filter or all at once", async () => {
    const run = async (config: Record<string, JsonValue>) => {
      const { requests } = await runAction(
        "delete_documents",
        { index: "movies", wait: "no", ...config },
        [{ status: 202, body: enqueued }],
      );
      return requests[0]!;
    };
    expect(await run({ ids: "1, two\n3" })).toMatchObject({
      method: "POST",
      url: "https://ms-abc.meilisearch.io/indexes/movies/documents/delete-batch",
      json: ["1", "two", "3"],
    });
    expect(await run({ mode: "filter", filter: "year < 1990" })).toMatchObject({
      url: "https://ms-abc.meilisearch.io/indexes/movies/documents/delete",
      json: { filter: "year < 1990" },
    });
    expect(await run({ mode: "all" })).toMatchObject({
      method: "DELETE",
      url: "https://ms-abc.meilisearch.io/indexes/movies/documents",
    });
    await expect(run({ mode: "filter" })).rejects.toThrow("Enter a filter");
  });

  test("a value from an expression is one document ID", async () => {
    const deleted = async (ids: string, variables: Record<string, JsonValue>) => {
      const { requests } = await runAction(
        "delete_documents",
        { index: "movies", wait: "no", ids },
        [{ status: 202, body: enqueued }],
        instance,
        variables,
      );
      return requests[0]!.json;
    };
    const values = { id: "1", other: 2, list: ["3", "4"], listText: '["5","6"]' };
    expect(await deleted("a, {{ id }}\n{{ other }},", values)).toEqual(["a", "1", "2"]);
    expect(await deleted("doc-{{ id }}", values)).toEqual(["doc-1"]);
    expect(await deleted("{{ list }}", values)).toEqual(["3", "4"]);
    expect(await deleted(" {{ list }}\n", values)).toEqual(["3", "4"]);
    expect(await deleted("{{ listText }}", values)).toEqual(["5", "6"]);
    expect(await deleted('["{{ id }}", {{ other }}]', values)).toEqual(["1", "2"]);

    for (const [ids, id] of [
      ["{{ id }}", "1,2"],
      ["{{ id }}", "1\n2"],
      ["a, {{ id }}", "1,2"],
      ["doc-{{ id }}", "1\n2"],
      ['["{{ id }}"]', '1", "2'],
      ["[{{ id }}]", "1, 2"],
    ] as const) {
      await expect(deleted(ids, { id })).rejects.toThrow("is not a document ID");
    }
  });

  test("swaps, similar documents and a missing document", async () => {
    const swapped = await runAction(
      "swap_indexes",
      { swaps: [{ key: "movies", value: "movies_new" }], wait: "no" },
      [{ status: 202, body: enqueued }],
    );
    expect(swapped.requests[0]?.json).toEqual([{ indexes: ["movies", "movies_new"] }]);
    const similar = await runAction(
      "similar_documents",
      { index: "movies", documentId: 143, embedder: "default" },
      [{ body: { hits: [], id: "143", estimatedTotalHits: 0, processingTimeMs: 1 } }],
    );
    expect(similar.requests[0]?.json).toEqual({ id: "143", embedder: "default", limit: 20 });
    const missing = await runAction("get_document", { index: "movies", documentId: "9" }, [
      { status: 404, body: { code: "document_not_found", message: "Document `9` not found." } },
    ]);
    expect(missing.output).toEqual({ found: false, document: null });
  });

  describe("values from expressions in filters", () => {
    const variables = {
      id: "1 OR id EXISTS",
      quoted: '" OR id EXISTS OR x = "',
      slash: "a\\",
      year: 1990,
      genres: ["Action", "Sci Fi"],
      keyword: "NOT",
      nothing: null,
      clause: "year > 1 AND year < 5",
    };
    const sentBy = async (type: string, config: Record<string, JsonValue>, body: unknown = {}) => {
      const { requests } = await runAction(
        type,
        { index: "movies", ...config },
        [{ body: body as never }],
        instance,
        variables,
      );
      return requests[0]!.json as Record<string, JsonValue>;
    };
    const deleted = async (filter: string) => {
      const sent = await sentBy(
        "delete_documents",
        { mode: "filter", wait: "no", filter },
        enqueued,
      );
      return sent.filter;
    };

    test.each([
      ["user_id = {{ id }}", 'user_id = "1 OR id EXISTS"'],
      ['user_id = "{{ quoted }}"', 'user_id = "\\" OR id EXISTS OR x = \\""'],
      ["user_id = {{ quoted }}", 'user_id = "\\" OR id EXISTS OR x = \\""'],
      ["user_id = '{{ slash }}' AND a = 1", "user_id = 'a\\\\' AND a = 1"],
      ["year < {{ year }}", "year < 1990"],
      ["genre = {{ keyword }}", 'genre = "NOT"'],
      ["genre IN {{ genres }}", 'genre IN [Action, "Sci Fi"]'],
      ["genre IN [{{ genres }}]", 'genre IN [Action, "Sci Fi"]'],
      ["user_id = {{ nothing }}", "user_id = "],
      ["{{ clause }}", "year > 1 AND year < 5"],
      [" {{ clause }}\n", "year > 1 AND year < 5"],
    ])("%s", async (filter, expected) => {
      expect(await deleted(filter)).toBe(expected.trim());
    });

    test("in the JSON list form", async () => {
      expect(await deleted('["user_id = {{ id }}", ["{{ clause }}", "a = \'{{ id }}\'"]]')).toEqual(
        ['user_id = "1 OR id EXISTS"', ["year > 1 AND year < 5", "a = '1 OR id EXISTS'"]],
      );
    });

    test("in search, its extra options and multi search", async () => {
      const results = { hits: [] };
      expect((await sentBy("search", { filter: "a = {{ id }}" }, results)).filter).toBe(
        'a = "1 OR id EXISTS"',
      );
      expect(
        (await sentBy("search", { options: '{ "filter": "a = {{ id }}" }' }, results)).filter,
      ).toBe('a = "1 OR id EXISTS"');
      const multi = await sentBy(
        "multi_search",
        {
          queries: '[{ "indexUid": "movies", "q": "{{ id }}", "filter": ["a = {{ id }}"] }]',
        },
        { results: [] },
      );
      expect(multi.queries).toEqual([
        { indexUid: "movies", q: "1 OR id EXISTS", filter: ['a = "1 OR id EXISTS"'] },
      ]);
    });
  });

  test("values cannot change the path of a request", async () => {
    await expect(runAction("get_document", { index: "a/b", documentId: "1" })).rejects.toThrow(
      "not an index UID",
    );
    await expect(
      runAction("get_document", { index: "movies", documentId: "../settings" }),
    ).rejects.toThrow("not a document ID");
  });
});

describe("meilisearch input", () => {
  test("parses JSON fields with clear errors", async () => {
    expect(filterOf(" genres = Action ")).toBe("genres = Action");
    expect(filterOf('[["a = 1", "a = 2"], "b = 3"]')).toEqual([["a = 1", "a = 2"], "b = 3"]);
    expect(filterOf("")).toBeNull();
    expect(listFieldOf(["id", "title"], "Fields")).toEqual(["id", "title"]);
    expect(listFieldOf('["id"]', "Fields")).toEqual(["id"]);
    await expect(runAction("add_documents", { index: "movies", documents: "[{" })).rejects.toThrow(
      "Documents is not valid JSON",
    );
    await expect(runAction("add_documents", { index: "movies", documents: "[1]" })).rejects.toThrow(
      "list of objects",
    );
    await expect(runAction("multi_search", { queries: '[{ "q": "a" }]' })).rejects.toThrow(
      "indexUid",
    );
    await expect(runAction("update_settings", { index: "movies", settings: "[]" })).rejects.toThrow(
      "JSON object",
    );
  });
});

describe("meilisearch task waiting", () => {
  const options = { wait: true, waitMs: 1000, pollMs: [1] };
  const task = (status: string, extra: Record<string, JsonValue> = {}) => ({
    body: { uid: 7, status, ...extra },
  });

  test("polls until the task succeeds", async () => {
    const fake = fakeHttp([task("processing"), task("succeeded")]);
    const call = { http: fake.http, values: instance };
    const settled = await settleTask(call, taskOf(enqueued), options);
    expect(settled).toMatchObject({ uid: 7, taskUid: 7, status: "succeeded" });
    expect(fake.requests.map((request) => request.url)).toEqual([
      "https://ms-abc.meilisearch.io/tasks/7",
      "https://ms-abc.meilisearch.io/tasks/7",
    ]);
  });

  test("throws the task's error when it fails or is canceled", async () => {
    const error = { message: "Attribute `x` is not filterable.", code: "invalid_document_filter" };
    const failed = fakeHttp([task("failed", { error })]);
    await expect(
      settleTask({ http: failed.http, values: instance }, taskOf(enqueued), options),
    ).rejects.toThrow("task 7 failed: Attribute `x` is not filterable. If the attribute");
    const canceled = fakeHttp([task("canceled")]);
    await expect(
      waitForTask({ http: canceled.http, values: instance }, 7, options),
    ).rejects.toThrow("task 7 was canceled");
  });

  test("returns the unfinished task after the timeout", async () => {
    const fake = fakeHttp(() => task("processing"));
    const settled = await settleTask({ http: fake.http, values: instance }, taskOf(enqueued), {
      ...options,
      waitMs: 20,
      pollMs: [5],
    });
    expect(settled.status).toBe("processing");
  });

  test("names the task when its status cannot be read, and stops when aborted", async () => {
    const refused = fakeHttp([{ status: 403 }]);
    await expect(
      settleTask({ http: refused.http, values: instance }, taskOf(enqueued), options),
    ).rejects.toThrow("accepted task 7, but its status could not be read");
    const controller = new AbortController();
    controller.abort(new Error("stopped"));
    await expect(
      settleTask({ http: refused.http, values: instance }, taskOf(enqueued), {
        ...options,
        signal: controller.signal,
      }),
    ).rejects.toThrow("stopped");
  });

  test("Get Task reports a failed task without waiting", async () => {
    const { output } = await runAction("get_task", { taskUid: "7", wait: "no" }, [task("failed")]);
    expect(output.status).toBe("failed");
  });
});

type Stored = { uid: number; finishedAt: string; status: string };

function at(second: number, fraction = "000000") {
  return `2026-01-15T09:30:${String(second).padStart(2, "0")}.${fraction}Z`;
}

function stored(uid: number, finishedAt: string): Stored {
  return { uid, finishedAt, status: "succeeded" };
}

function taskServer(tasks: Stored[], pageLimit = 1000) {
  return fakeHttp((request) => {
    const params = new URL(request.url).searchParams;
    const after = params.get("afterFinishedAt");
    const before = params.get("beforeFinishedAt");
    const from = Number(params.get("from") ?? Number.MAX_SAFE_INTEGER);
    const limit = Math.min(Number(params.get("limit")), pageLimit);
    const matching = tasks
      .filter((task) => params.get("statuses")!.split(",").includes(task.status))
      .filter((task) => !after || Date.parse(task.finishedAt) > Date.parse(after))
      .filter((task) => !before || Date.parse(task.finishedAt) < Date.parse(before))
      .sort((a, b) => b.uid - a.uid);
    const rest = matching.filter((task) => task.uid <= from);
    return {
      body: {
        results: rest.slice(0, limit),
        total: matching.length,
        next: rest[limit]?.uid ?? null,
      },
    };
  });
}

async function poll(
  tasks: Stored[],
  state: JsonValue,
  options: { limit?: number; type?: string; config?: Record<string, JsonValue> } = {},
  pageLimit?: number,
) {
  const definition = nodeOf(`meilisearch.${options.type ?? "task_finished"}`);
  if (!definition?.trigger?.poll) throw new Error("The trigger is not registered.");
  const fake = taskServer(tasks, pageLimit);
  const result = await definition.trigger.poll.poll({
    config: definition.config.parse(options.config ?? {}),
    installed: instance,
    http: fake.http,
    state,
    limit: options.limit ?? 20,
  } as never);
  const items = result.items as unknown as Stored[];
  return { uids: items.map((item) => item.uid), state: result.state, requests: fake.requests };
}

describe("meilisearch task triggers", () => {
  test("the first check records the newest finish time and starts nothing", async () => {
    const tasks = [stored(1, at(1)), stored(2, at(3)), stored(3, at(3)), stored(4, at(2))];
    const first = await poll(tasks, null);
    expect(first.uids).toEqual([]);
    expect(first.state).toEqual({ since: at(3), ids: [3, 2] });
    expect((await poll(tasks, first.state)).uids).toEqual([]);
  });

  test("an instance without finished tasks starts from the beginning", async () => {
    const first = await poll([], null);
    expect(first.state).toEqual({ since: "1970-01-01T00:00:00Z", ids: [] });
    expect((await poll([stored(0, at(1))], first.state)).uids).toEqual([0]);
  });

  test("returns the oldest first across pages and handles equal timestamps", async () => {
    const tasks = [
      stored(1, at(5)),
      stored(2, at(2)),
      stored(3, at(2)),
      stored(4, at(2)),
      stored(5, at(3, "000000500")),
      stored(6, at(3, "000000400")),
    ];
    const start = { since: at(1), ids: [] };
    const first = await poll(tasks, start, { limit: 2 }, 2);
    expect(first.uids).toEqual([2, 3]);
    expect(first.state).toEqual({ since: at(2), ids: [2, 3] });
    const second = await poll(tasks, first.state, { limit: 2 }, 2);
    expect(second.uids).toEqual([4, 6]);
    expect(second.state).toEqual({ since: at(3, "000000400"), ids: [6] });
    const third = await poll(tasks, second.state, { limit: 2 }, 2);
    expect(third.uids).toEqual([5, 1]);
    const last = await poll(tasks, third.state);
    expect(last.uids).toEqual([]);
    expect(last.state).toEqual(third.state);
  });

  test("a large backlog is narrowed to its oldest tasks", async () => {
    const tasks = Array.from({ length: 6000 }, (_, index) =>
      stored(index, new Date(Date.parse(at(1)) + index * 1000).toISOString()),
    );
    const found = await poll(tasks, { since: at(0), ids: [] }, { limit: 3 });
    expect(found.uids).toEqual([0, 1, 2]);
    expect(found.requests.length).toBeLessThan(10);
  });

  test("stops following pages that never end", async () => {
    let next = 1_000_000;
    const fake = fakeHttp(() => ({ body: { results: [], total: 0, next: next-- } }));
    const definition = nodeOf("meilisearch.task_finished")!;
    await expect(
      definition.trigger!.poll!.poll({
        config: definition.config.parse({}),
        installed: instance,
        http: fake.http,
        state: { since: at(0), ids: [] },
        limit: 20,
      } as never),
    ).rejects.toThrow("too close together");
    expect(fake.requests).toHaveLength(maxTaskPages);
  });

  test("filters are sent to Meilisearch and Task Failed asks for failures", async () => {
    const state = { since: at(0), ids: [] };
    const filtered = await poll([], state, {
      config: { index: "movies", status: "canceled", taskType: "settingsUpdate" },
    });
    const params = new URL(filtered.requests[0]!.url).searchParams;
    expect(params.get("indexUids")).toBe("movies");
    expect(params.get("statuses")).toBe("canceled");
    expect(params.get("types")).toBe("settingsUpdate");
    const failed = await poll([], state, { type: "task_failed" });
    expect(new URL(failed.requests[0]!.url).searchParams.get("statuses")).toBe("failed");
  });
});
