import { describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, NodeType, WorkflowGraph } from "../../graph.ts";
import { runSingleNode } from "../../run-single-node.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost } from "../../types.ts";
import { fileValueOf } from "../files.ts";
import { nodeOf, outputHandlesOf } from "../registry.ts";

const host: EngineHost = {
  storage: {
    get: async () => null,
    set: async () => undefined,
    delete: async () => undefined,
    increment: async (_key, by) => by,
  },
  runWorkflow: async () => ({ output: null }),
  respond: () => undefined,
};

function node(id: string, type: NodeType, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

async function run(
  type: NodeType,
  config: Record<string, JsonValue>,
  trigger: JsonValue = null,
  nodes: Record<string, JsonValue> = {},
) {
  const graph: WorkflowGraph = {
    nodes: [node("start", "manual_trigger"), node("target", type, config)],
    edges: [],
  };
  return runSingleNode({
    graph,
    nodeId: "target",
    scope: { trigger, nodes, loop: null },
    secrets: { KEY: "s3cret" },
    host,
    limits: defaultLimits,
  });
}

async function outputOf(
  type: NodeType,
  config: Record<string, JsonValue>,
  trigger: JsonValue = null,
) {
  const result = await run(type, config, trigger);
  expect(result.error).toBeNull();
  return result.output;
}

async function errorOf(
  type: NodeType,
  config: Record<string, JsonValue>,
  trigger: JsonValue = null,
) {
  const result = await run(type, config, trigger);
  expect(result.status).toBe("error");
  return result.error;
}

const orders: JsonValue[] = [
  { id: 1, customer: { name: "Ada", country: "GB" }, total: 40, status: "paid", tags: ["a", "b"] },
  { id: 2, customer: { name: "Bo", country: "DE" }, total: 15, status: "open", tags: [] },
  { id: 3, customer: { name: "Cy", country: "GB" }, total: 25, status: "paid", tags: ["c"] },
  { id: 4, customer: { name: "di", country: "DE" }, total: null, status: "Paid" },
];

function outputShapeOf(type: NodeType, config: Record<string, JsonValue>) {
  return nodeOf(type)!.outputShape(config)!;
}

const idsOf = (value: JsonValue) => (value as { id: number }[]).map((item) => item.id);

describe("registration", () => {
  const types = [
    "merge",
    "filter",
    "sort",
    "limit",
    "aggregate",
    "summarize",
    "split_out",
    "remove_duplicates",
    "compare_datasets",
    "date_time",
    "convert",
    "crypto",
  ];

  test("every data node is a core node with an icon and an output shape", () => {
    for (const type of types) {
      const definition = nodeOf(type);
      expect(definition?.plugin.isCore).toBe(true);
      expect(definition?.category).toBe("data");
      expect(definition?.icon).toBeTruthy();
      expect(outputShapeOf(type, {}).type).not.toBe("unknown");
    }
  });

  test("Compare Datasets has four outputs", () => {
    expect(outputHandlesOf("compare_datasets", {}).map((handle) => handle.id)).toEqual([
      "onlyInA",
      "onlyInB",
      "same",
      "different",
    ]);
  });
});

describe("Merge", () => {
  const a = [
    { id: 1, name: "Ada" },
    { id: 2, name: "Bo" },
    { id: 3, name: "Cy" },
  ];
  const b: JsonValue[] = [
    { userId: "1", plan: "pro", name: "A." },
    { userId: 3, plan: "free" },
    { userId: 9, plan: "team" },
  ];
  const inputs = { inputA: "{{ trigger.a }}", inputB: "{{ trigger.b }}" };

  test("appends B after A", async () => {
    expect(await outputOf("merge", inputs, { a: [1, 2], b: [3] })).toEqual([1, 2, 3]);
  });

  test("treats a missing input as an empty list", async () => {
    expect(await outputOf("merge", inputs, { a: [1], b: null })).toEqual([1]);
  });

  test("joins items whose fields match, with B winning a clash", async () => {
    const config = { ...inputs, mode: "matchFields", fieldA: "id", fieldB: "userId" };
    expect(await outputOf("merge", config, { a, b })).toEqual([
      { id: 1, name: "A.", userId: "1", plan: "pro" },
      { id: 3, name: "Cy", userId: 3, plan: "free" },
    ]);
  });

  test("keeps unmatched items when asked, and can prefer A", async () => {
    const config = {
      ...inputs,
      mode: "matchFields",
      fieldA: "id",
      fieldB: "userId",
      join: "outer",
      clash: "preferA",
    };
    expect(await outputOf("merge", config, { a, b })).toEqual([
      { id: 1, name: "Ada", userId: "1", plan: "pro" },
      { id: 2, name: "Bo" },
      { id: 3, name: "Cy", userId: 3, plan: "free" },
      { userId: 9, plan: "team" },
    ]);
    expect(idsOf(await outputOf("merge", { ...config, join: "left" }, { a, b }))).toEqual([
      1, 2, 3,
    ]);
  });

  test("gives one item per matching pair", async () => {
    const config = { ...inputs, mode: "matchFields", fieldA: "k" };
    const output = await outputOf("merge", config, {
      a: [{ k: "x", left: 1 }],
      b: [
        { k: "x", right: 1 },
        { k: "x", right: 2 },
      ],
    });
    expect(output).toEqual([
      { k: "x", left: 1, right: 1 },
      { k: "x", left: 1, right: 2 },
    ]);
  });

  test("joins by position", async () => {
    const trigger = { a: [{ x: 1 }, { x: 2 }], b: [{ y: 1 }] };
    expect(await outputOf("merge", { ...inputs, mode: "position" }, trigger)).toEqual([
      { x: 1, y: 1 },
    ]);
    expect(
      await outputOf("merge", { ...inputs, mode: "position", unpaired: "keep" }, trigger),
    ).toEqual([{ x: 1, y: 1 }, { x: 2 }]);
  });

  test("chooses one input", async () => {
    const trigger = { a: [], b: [2] };
    expect(await outputOf("merge", { ...inputs, mode: "choose" }, trigger)).toEqual([2]);
    expect(await outputOf("merge", { ...inputs, mode: "choose", choose: "a" }, trigger)).toEqual(
      [],
    );
  });

  test("fails when an input is not a list", async () => {
    expect(await errorOf("merge", inputs, { a: { id: 1 }, b: [] })).toContain(
      "Input A must be a list",
    );
    expect(await errorOf("merge", { ...inputs, mode: "matchFields" }, { a: [], b: [] })).toBe(
      "Enter the field to match on.",
    );
  });
});

describe("Filter", () => {
  const items = "{{ trigger }}";
  const filtered = async (conditions: JsonValue, extra: Record<string, JsonValue> = {}) =>
    idsOf(await outputOf("filter", { items, conditions, ...extra }, orders));

  test("keeps items that match every condition", async () => {
    expect(
      await filtered([
        { field: "status", operator: "equals", value: "paid" },
        { field: "total", operator: "greaterThan", value: "30" },
      ]),
    ).toEqual([1]);
  });

  test("keeps items that match any condition", async () => {
    expect(
      await filtered(
        [
          { field: "total", operator: "lessThan", value: "20" },
          { field: "customer.name", operator: "startsWith", value: "C" },
        ],
        { match: "any" },
      ),
    ).toEqual([2, 3]);
  });

  test("reads nested fields and resolves the value as an expression", async () => {
    expect(
      await filtered([
        {
          field: "customer.country",
          operator: "equals",
          value: "{{ trigger[1].customer.country }}",
        },
      ]),
    ).toEqual([2, 4]);
  });

  test("covers the other operators", async () => {
    expect(await filtered([{ field: "tags", operator: "contains", value: "c" }])).toEqual([3]);
    expect(await filtered([{ field: "customer.name", operator: "contains", value: "d" }])).toEqual([
      1, 4,
    ]);
    expect(await filtered([{ field: "status", operator: "notEquals", value: "paid" }])).toEqual([
      2, 4,
    ]);
    expect(await filtered([{ field: "total", operator: "notExists", value: "" }])).toEqual([4]);
    expect(await filtered([{ field: "tags", operator: "isEmpty", value: "" }])).toEqual([2, 4]);
    expect(await filtered([{ field: "tags", operator: "isNotEmpty", value: "" }])).toEqual([1, 3]);
    expect(await filtered([{ field: "total", operator: "lessOrEqual", value: "25" }])).toEqual([
      2, 3,
    ]);
    expect(await filtered([{ field: "customer.name", operator: "endsWith", value: "o" }])).toEqual([
      2,
    ]);
  });

  test("can ignore case", async () => {
    expect(
      await filtered([{ field: "status", operator: "equals", value: "PAID" }], {
        ignoreCase: "yes",
      }),
    ).toEqual([1, 3, 4]);
  });

  test("tests the item itself when the field is empty", async () => {
    expect(
      await outputOf(
        "filter",
        { items, conditions: [{ field: "", operator: "greaterOrEqual", value: "2" }] },
        [1, 2, 3],
      ),
    ).toEqual([2, 3]);
  });

  test("keeps everything without conditions and fails on a value that is not a list", async () => {
    expect(await outputOf("filter", { items }, [1, 2])).toEqual([1, 2]);
    expect(await errorOf("filter", { items }, { a: 1 })).toContain("Items must be a list");
  });
});

describe("Sort", () => {
  test("sorts by several fields in either direction", async () => {
    const config = {
      items: "{{ trigger }}",
      by: [
        { field: "customer.country", order: "asc" },
        { field: "total", order: "desc" },
      ],
    };
    expect(idsOf(await outputOf("sort", config, orders))).toEqual([2, 4, 1, 3]);
  });

  test("puts empty values last in both directions", async () => {
    const items = "{{ trigger }}";
    expect(idsOf(await outputOf("sort", { items, by: [{ field: "total" }] }, orders))).toEqual([
      2, 3, 1, 4,
    ]);
    expect(
      idsOf(await outputOf("sort", { items, by: [{ field: "total", order: "desc" }] }, orders)),
    ).toEqual([1, 3, 2, 4]);
  });

  test("sorts plain values and leaves the input alone", async () => {
    const trigger = { list: ["b10", "b9", "a"] };
    expect(await outputOf("sort", { items: "{{ trigger.list }}" }, trigger)).toEqual([
      "a",
      "b9",
      "b10",
    ]);
    expect(trigger.list).toEqual(["b10", "b9", "a"]);
  });
});

describe("Limit", () => {
  const items = "{{ trigger }}";

  test("keeps the first or the last items", async () => {
    expect(await outputOf("limit", { items, max: "2" }, [1, 2, 3])).toEqual([1, 2]);
    expect(await outputOf("limit", { items, max: "2", keep: "last" }, [1, 2, 3])).toEqual([2, 3]);
    expect(await outputOf("limit", { items, max: "0", keep: "last" }, [1, 2, 3])).toEqual([]);
    expect(await outputOf("limit", { items, max: "{{ 1 + 4 }}" }, [1, 2, 3])).toEqual([1, 2, 3]);
  });

  test("fails on a maximum that is not a whole number", async () => {
    expect(await errorOf("limit", { items, max: "two" }, [1])).toContain("whole number");
  });
});

describe("Aggregate", () => {
  const items = "{{ trigger }}";

  test("gathers fields into lists", async () => {
    const config = {
      items,
      fields: [
        { field: "customer.name", as: "names" },
        { field: "total", as: "" },
      ],
    };
    expect(await outputOf("aggregate", config, orders)).toEqual({
      names: ["Ada", "Bo", "Cy", "di"],
      total: [40, 15, 25],
    });
  });

  test("can keep missing values and flatten lists", async () => {
    expect(
      await outputOf(
        "aggregate",
        { items, fields: [{ field: "total" }], keepMissing: "yes" },
        orders,
      ),
    ).toEqual({ total: [40, 15, 25, null] });
    expect(
      await outputOf(
        "aggregate",
        { items, fields: [{ field: "tags" }], mergeLists: "yes" },
        orders,
      ),
    ).toEqual({ tags: ["a", "b", "c"] });
  });

  test("gathers whole items under one name", async () => {
    expect(
      await outputOf(
        "aggregate",
        { items, mode: "items", destination: "rows", only: "id, customer.name" },
        orders.slice(0, 2),
      ),
    ).toEqual({
      rows: [
        { id: 1, customer: { name: "Ada" } },
        { id: 2, customer: { name: "Bo" } },
      ],
    });
  });

  test("fails without a field", async () => {
    expect(await errorOf("aggregate", { items }, orders)).toBe("Add at least one field to gather.");
  });
});

describe("Summarize", () => {
  const items = "{{ trigger }}";

  test("summarizes the whole list into one object", async () => {
    const config = {
      items,
      summaries: [
        { operation: "count", field: "" },
        { operation: "count", field: "total" },
        { operation: "sum", field: "total" },
        { operation: "average", field: "total" },
        { operation: "min", field: "total" },
        { operation: "max", field: "customer.name" },
        { operation: "countUnique", field: "customer.country" },
        { operation: "concatenate", field: "id" },
        { operation: "list", field: "status" },
      ],
      separator: "-",
    };
    expect(await outputOf("summarize", config, orders)).toEqual({
      count: 4,
      count_total: 3,
      sum_total: 80,
      average_total: 80 / 3,
      min_total: 15,
      max_customer_name: "di",
      countUnique_customer_country: 2,
      concatenate_id: "1-2-3-4",
      list_status: ["paid", "open", "paid", "Paid"],
    });
  });

  test("gives one object per group", async () => {
    const config = {
      items,
      groupBy: "customer.country",
      summaries: [
        { operation: "count", field: "" },
        { operation: "sum", field: "total" },
      ],
    };
    expect(await outputOf("summarize", config, orders)).toEqual([
      { country: "GB", count: 2, sum_total: 65 },
      { country: "DE", count: 2, sum_total: 15 },
    ]);
  });

  test("describes its output from the settings", () => {
    const grouped = outputShapeOf("summarize", {
      groupBy: "plan",
      summaries: [{ operation: "sum", field: "amount" }],
    });
    expect(grouped.type).toBe("list");
    expect(Object.keys(grouped.items?.fields ?? {})).toEqual(["plan", "sum_amount"]);
    const whole = outputShapeOf("summarize", { summaries: [{ operation: "count", field: "" }] });
    expect(Object.keys(whole.fields ?? {})).toEqual(["count"]);
  });

  test("gives null for an average of nothing and fails without summaries", async () => {
    expect(
      await outputOf("summarize", { items, summaries: [{ operation: "average", field: "x" }] }, []),
    ).toEqual({ average_x: null });
    expect(await errorOf("summarize", { items }, orders)).toContain("Add at least one summary");
  });
});

describe("Split Out", () => {
  const order = { id: 7, customer: { email: "a@b.co" }, lines: [{ sku: "x" }, { sku: "y" }] };

  test("turns the list inside one item into separate entries", async () => {
    expect(await outputOf("split_out", { items: "{{ trigger }}", field: "lines" }, order)).toEqual([
      { sku: "x" },
      { sku: "y" },
    ]);
  });

  test("keeps the other fields beside each entry", async () => {
    expect(
      await outputOf("split_out", { items: "{{ trigger }}", field: "lines", include: "all" }, [
        order,
      ]),
    ).toEqual([
      { id: 7, customer: { email: "a@b.co" }, lines: { sku: "x" } },
      { id: 7, customer: { email: "a@b.co" }, lines: { sku: "y" } },
    ]);
  });

  test("keeps chosen fields and renames the entry", async () => {
    const config = {
      items: "{{ trigger }}",
      field: "lines",
      include: "selected",
      includeFields: "customer.email",
      destination: "line",
    };
    expect(await outputOf("split_out", config, order)).toEqual([
      { customer: { email: "a@b.co" }, line: { sku: "x" } },
      { customer: { email: "a@b.co" }, line: { sku: "y" } },
    ]);
  });

  test("skips items without the field and needs a field", async () => {
    expect(await outputOf("split_out", { items: "{{ trigger }}", field: "tags" }, orders)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(await errorOf("split_out", { items: "{{ trigger }}" }, order)).toBe(
      "Enter the field to split out.",
    );
  });
});

describe("Remove Duplicates", () => {
  const items = "{{ trigger }}";
  const rows = [
    { id: 1, email: "a@x.co" },
    { email: "a@x.co", id: 1 },
    { id: 2, email: "a@x.co" },
    { id: 3, email: "b@x.co" },
  ];

  test("compares every field, whatever the key order", async () => {
    expect(idsOf(await outputOf("remove_duplicates", { items }, rows))).toEqual([1, 2, 3]);
    expect(await outputOf("remove_duplicates", { items }, [1, "1", 1, 2])).toEqual([1, "1", 2]);
  });

  test("compares chosen fields and can keep the last", async () => {
    const config = { items, compare: "selected", fields: "email" };
    expect(idsOf(await outputOf("remove_duplicates", config, rows))).toEqual([1, 3]);
    expect(idsOf(await outputOf("remove_duplicates", { ...config, keep: "last" }, rows))).toEqual([
      2, 3,
    ]);
  });

  test("needs a field when comparing chosen fields", async () => {
    expect(await errorOf("remove_duplicates", { items, compare: "selected" }, rows)).toBe(
      "Enter at least one field to compare.",
    );
  });
});

describe("Compare Datasets", () => {
  const inputs = { inputA: "{{ trigger.a }}", inputB: "{{ trigger.b }}" };
  const trigger = {
    a: [
      { id: 1, name: "Ada", seen: "mon" },
      { id: 2, name: "Bo", seen: "mon" },
      { id: 3, name: "Cy", seen: "mon" },
    ],
    b: [
      { id: 1, name: "Ada", seen: "tue" },
      { id: 2, name: "Bob", seen: "tue" },
      { id: 4, name: "Di", seen: "tue" },
    ],
  };

  test("sorts items into four groups and follows the outputs that hold items", async () => {
    const result = await run(
      "compare_datasets",
      { ...inputs, fields: "id", skip: "seen" },
      trigger,
    );
    expect(result.output).toEqual({
      onlyInA: [trigger.a[2]!],
      onlyInB: [trigger.b[2]!],
      same: [trigger.a[0]!],
      different: [{ a: trigger.a[1]!, b: trigger.b[1]!, changed: ["name"] }],
    });
    expect(result.handles).toEqual(["onlyInA", "onlyInB", "same", "different"]);
  });

  test("skips the outputs that are empty", async () => {
    const result = await run(
      "compare_datasets",
      { ...inputs, fields: "id" },
      {
        a: [{ id: 1 }],
        b: [{ id: 1 }],
      },
    );
    expect(result.handles).toEqual(["same"]);
  });

  test("pairs whole items when no field is given", async () => {
    const result = await run("compare_datasets", inputs, { a: [1, 2, 2], b: [2, 3] });
    expect(result.output).toEqual({ onlyInA: [1, 2], onlyInB: [3], same: [2], different: [] });
  });

  test("matches on differently named fields", async () => {
    const result = await run(
      "compare_datasets",
      { ...inputs, fields: "id", fieldsB: "ref" },
      { a: [{ id: 1 }], b: [{ ref: 1 }] },
    );
    expect(result.handles).toEqual(["different"]);
  });
});

describe("Set", () => {
  test("changes an existing object", async () => {
    const config = {
      source: "{{ trigger }}",
      rename: [
        { key: "first_name", value: "name.first" },
        { key: "missing", value: "other" },
      ],
      remove: "password, meta.internal",
      fields: [{ key: "active", value: "{{ true }}" }],
    };
    const trigger = { first_name: "Ada", password: "x", meta: { internal: 1, plan: "pro" } };
    expect(await outputOf("set", config, trigger)).toEqual({
      name: { first: "Ada" },
      meta: { plan: "pro" },
      active: true,
    });
  });

  test("makes the same change to every object of a list", async () => {
    const config = { source: "{{ trigger }}", rename: [{ key: "a", value: "b" }] };
    expect(await outputOf("set", config, [{ a: 1 }, { a: 2, c: 3 }])).toEqual([
      { b: 1 },
      { b: 2, c: 3 },
    ]);
  });

  test("fails when the start value holds something that is not an object", async () => {
    expect(await errorOf("set", { source: "{{ trigger }}" }, [1])).toContain(
      "Start from must give an object",
    );
  });
});

describe("Date & Time", () => {
  const date = "2026-03-29T00:30:00Z";

  test("formats in a time zone", async () => {
    expect(await outputOf("date_time", { date })).toBe("2026-03-29T00:30:00.000Z");
    expect(await outputOf("date_time", { date, timezone: "Asia/Tokyo" })).toBe(
      "2026-03-29T09:30:00.000+09:00",
    );
    expect(
      await outputOf("date_time", { date, format: "date", timezone: "America/New_York" }),
    ).toBe("2026-03-28");
    expect(await outputOf("date_time", { date, format: "unix" })).toBe(1774744200);
    expect(
      await outputOf("date_time", {
        date,
        format: "custom",
        custom: "EEE, d MMMM yyyy 'at' h:mm a (Z)",
        timezone: "Europe/Berlin",
      }),
    ).toBe("Sun, 29 March 2026 at 1:30 AM (+0100)");
  });

  test("reads Unix times and dates without a zone", async () => {
    expect(await outputOf("date_time", { date: "1774744200" })).toBe("2026-03-29T00:30:00.000Z");
    expect(await outputOf("date_time", { date: "{{ 1774744200000 }}" })).toBe(
      "2026-03-29T00:30:00.000Z",
    );
    expect(
      await outputOf("date_time", { date: "2026-01-15 09:00", timezone: "Europe/Berlin" }),
    ).toBe("2026-01-15T09:00:00.000+01:00");
    expect(await errorOf("date_time", { date: "next tuesday" })).toContain("Date is not a date");
    expect(await errorOf("date_time", { date, timezone: "Mars/Olympus" })).toContain(
      "is not a time zone",
    );
  });

  test("uses now for an empty date", async () => {
    const before = Date.now();
    const output = await outputOf("date_time", { format: "unixMs" });
    expect(output as number).toBeGreaterThanOrEqual(before);
    expect(output as number).toBeLessThanOrEqual(Date.now());
  });

  test("adds and subtracts, keeping the wall time across a clock change", async () => {
    const zone = { timezone: "Europe/Berlin" };
    expect(
      await outputOf("date_time", {
        ...zone,
        operation: "add",
        date: "2026-03-28 09:00",
        unit: "days",
      }),
    ).toBe("2026-03-29T09:00:00.000+02:00");
    expect(
      await outputOf("date_time", {
        ...zone,
        operation: "add",
        date: "2026-03-28 09:00",
        amount: "24",
        unit: "hours",
      }),
    ).toBe("2026-03-29T10:00:00.000+02:00");
    expect(
      await outputOf("date_time", {
        operation: "add",
        date: "2026-01-31",
        unit: "months",
        format: "date",
      }),
    ).toBe("2026-02-28");
    expect(
      await outputOf("date_time", {
        operation: "subtract",
        date: "2024-02-29",
        unit: "years",
        format: "date",
      }),
    ).toBe("2023-02-28");
    expect(
      await outputOf("date_time", {
        operation: "subtract",
        date: "2026-01-01",
        amount: "2",
        unit: "weeks",
        format: "date",
      }),
    ).toBe("2025-12-18");
    expect(await errorOf("date_time", { operation: "add", date, amount: "soon" })).toBe(
      "Amount must be a number.",
    );
    expect(await errorOf("date_time", { operation: "add", date, amount: "1.5" })).toContain(
      "whole number of days",
    );
  });

  test("measures the time between two dates in whole units", async () => {
    const between = (endDate: string, unit: string, start = "2026-01-31T12:00:00Z") =>
      outputOf("date_time", { operation: "difference", date: start, endDate, unit });
    expect(await between("2026-02-02T11:00:00Z", "days")).toBe(1);
    expect(await between("2026-02-02T11:00:00Z", "hours")).toBe(47);
    expect(await between("2026-02-28T12:00:00Z", "months")).toBe(1);
    expect(await between("2026-02-28T11:00:00Z", "months")).toBe(0);
    expect(await between("2025-12-31T12:00:00Z", "months")).toBe(-1);
    expect(await between("2028-01-30T12:00:00Z", "years")).toBe(1);
    expect(await between("2026-01-30T12:00:00Z", "days")).toBe(-1);
  });

  test("extracts parts", async () => {
    const part = (name: string, timezone = "UTC") =>
      outputOf("date_time", {
        operation: "extract",
        date: "2026-01-01T23:05:09.250Z",
        part: name,
        timezone,
      });
    expect(await part("year")).toBe(2026);
    expect(await part("quarter")).toBe(1);
    expect(await part("week")).toBe(1);
    expect(await part("weekday")).toBe(4);
    expect(await part("dayOfYear")).toBe(1);
    expect(await part("hour")).toBe(23);
    expect(await part("millisecond")).toBe(250);
    expect(await part("day", "Asia/Tokyo")).toBe(2);
    expect(
      await outputOf("date_time", { operation: "extract", date: "2027-01-01", part: "week" }),
    ).toBe(53);
  });

  test("rounds down, up and to the nearest", async () => {
    const round = (roundTo: string, roundMode: string, timezone = "UTC") =>
      outputOf("date_time", {
        operation: "round",
        date: "2026-07-15T13:40:10Z",
        roundTo,
        roundMode,
        timezone,
      });
    expect(await round("hour", "down")).toBe("2026-07-15T13:00:00.000Z");
    expect(await round("hour", "up")).toBe("2026-07-15T14:00:00.000Z");
    expect(await round("hour", "nearest")).toBe("2026-07-15T14:00:00.000Z");
    expect(await round("day", "down", "America/New_York")).toBe("2026-07-15T00:00:00.000-04:00");
    expect(await round("week", "down")).toBe("2026-07-13T00:00:00.000Z");
    expect(await round("month", "up")).toBe("2026-08-01T00:00:00.000Z");
    expect(await round("year", "nearest")).toBe("2027-01-01T00:00:00.000Z");
    expect(
      await outputOf("date_time", { operation: "round", date: "2026-07-15", roundMode: "up" }),
    ).toBe("2026-07-15T00:00:00.000Z");
  });
});

describe("Convert", () => {
  const csv = 'id,name,note\r\n1,"Doe, Jane","said ""hi"""\n007,Bo,\n\n3,true,"two\nlines"\n';

  test("reads CSV into one object per row", async () => {
    expect(await outputOf("convert", { text: "{{ trigger }}" }, csv)).toEqual([
      { id: 1, name: "Doe, Jane", note: 'said "hi"' },
      { id: "007", name: "Bo", note: "" },
      { id: 3, name: true, note: "two\nlines" },
    ]);
  });

  test("can keep text as text, skip the header and use another delimiter", async () => {
    expect(
      await outputOf("convert", { text: "a;b\n1;2", delimiter: "semicolon", types: "no" }),
    ).toEqual([{ a: "1", b: "2" }]);
    expect(
      await outputOf("convert", { text: "1\t2\n3\t4", delimiter: "tab", header: "no" }),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  test("names empty and repeated columns", async () => {
    expect(await outputOf("convert", { text: "a,,a\n1,2,3" })).toEqual([
      { a: 1, column_2: 2, a_2: 3 },
    ]);
  });

  test("reads CSV from a file", async () => {
    const file = fileValueOf({
      name: "rows.csv",
      mimeType: "text/csv",
      bytes: new TextEncoder().encode("\uFEFFid\n5"),
    });
    expect(await outputOf("convert", { text: "{{ trigger }}" }, file)).toEqual([{ id: 5 }]);
  });

  test("fails on a quote that is never closed", async () => {
    expect(await errorOf("convert", { text: 'a\n"b' })).toContain("never closed");
  });

  test("writes a list as CSV", async () => {
    const rows: JsonValue[] = [
      { id: 1, name: "Doe, Jane", tags: ["a"] },
      { id: 2, note: 'say "hi"', name: null },
    ];
    const config = { operation: "itemsToCsv", data: "{{ trigger }}" };
    expect(await outputOf("convert", config, rows)).toBe(
      'id,name,tags,note\n1,"Doe, Jane","[""a""]",\n2,,,"say ""hi"""',
    );
    expect(
      await outputOf(
        "convert",
        { ...config, columns: "name, id", header: "no", delimiter: "pipe" },
        rows,
      ),
    ).toBe("Doe, Jane|1\n|2");
    expect(
      await outputOf("convert", config, [
        [1, 2],
        ["a b", "c"],
      ]),
    ).toBe("1,2\na b,c");
    expect(await errorOf("convert", config, { id: 1 })).toContain("Data must be a list");
  });

  test("reads back what it wrote", async () => {
    const rows = [
      { id: 1, text: 'a "b", c\nd' },
      { id: 2, text: " padded " },
    ];
    const written = await outputOf(
      "convert",
      { operation: "itemsToCsv", data: "{{ trigger }}" },
      rows,
    );
    expect(await outputOf("convert", { text: "{{ trigger }}" }, written)).toEqual(rows);
  });

  test("converts JSON both ways", async () => {
    expect(
      await outputOf("convert", { operation: "parseJson", text: "{{ trigger }}" }, '{"a":[1]}'),
    ).toEqual({ a: [1] });
    expect(
      await outputOf("convert", { operation: "toJson", data: "{{ trigger }}" }, { a: [1] }),
    ).toBe('{"a":[1]}');
    expect(
      await outputOf(
        "convert",
        { operation: "toJson", data: "{{ trigger }}", pretty: "yes" },
        { a: 1 },
      ),
    ).toBe('{\n  "a": 1\n}');
    expect(await errorOf("convert", { operation: "parseJson", text: "{oops" })).toContain(
      "not valid JSON",
    );
  });
});

describe("Crypto", () => {
  test("hashes text", async () => {
    const hash = (algorithm: string, value = "abc", encoding = "hex") =>
      outputOf("crypto", { algorithm, value, encoding });
    expect(await hash("md5")).toBe("900150983cd24fb0d6963f7d28e17f72");
    expect(await hash("md5", "")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    expect(await hash("md5", "a".repeat(119))).toBe(
      new Bun.CryptoHasher("md5").update("a".repeat(119)).digest("hex"),
    );
    expect(await hash("sha1")).toBe("a9993e364706816aba3e25717850c26c9cd0d89d");
    expect(await hash("sha256")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
    expect(await hash("sha256", "abc", "base64")).toBe(
      "ungWv48Bz+pBQUDeXa4iI7ADYaOWF3qctBD/YfIAFa0=",
    );
    expect(await hash("sha512", "héllo ✓")).toBe(
      new Bun.CryptoHasher("sha512").update("héllo ✓").digest("hex"),
    );
  });

  test("signs with a secret", async () => {
    const hmac = (algorithm: string, secret = "{{ secrets.KEY }}") =>
      outputOf("crypto", { operation: "hmac", algorithm, value: "payload", secret });
    for (const algorithm of ["md5", "sha1", "sha256", "sha384", "sha512"] as const) {
      expect(await hmac(algorithm)).toBe(
        new Bun.CryptoHasher(algorithm, "s3cret").update("payload").digest("hex"),
      );
    }
    const longKey = "k".repeat(100);
    expect(await hmac("md5", longKey)).toBe(
      new Bun.CryptoHasher("md5", longKey).update("payload").digest("hex"),
    );
    expect(await errorOf("crypto", { operation: "hmac", value: "x" })).toBe(
      "Enter the secret to sign with.",
    );
  });

  test("makes random values", async () => {
    const random = (kind: string, length = "16") =>
      outputOf("crypto", { operation: "random", random: kind, length });
    expect(await random("uuid")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-/,
    );
    expect(await random("hex")).toMatch(/^[0-9a-f]{32}$/);
    expect(atob((await random("base64")) as string)).toHaveLength(16);
    expect(await random("alphanumeric", "40")).toMatch(/^[A-Za-z0-9]{40}$/);
    expect(await random("hex")).not.toBe(await random("hex"));
    expect(await errorOf("crypto", { operation: "random", random: "hex", length: "0" })).toContain(
      "from 1 to 1024",
    );
  });
});

describe("Convert keeps values it cannot hold exactly", () => {
  test("leaves long ids and numbers that do not round-trip as text", async () => {
    const text = "id,v,w,x\n1234567890123456789,1e999,1.50,12.5";
    expect(await outputOf("convert", { text })).toEqual([
      { id: "1234567890123456789", v: "1e999", w: "1.50", x: 12.5 },
    ]);
  });

  test("keeps every column when names repeat or clash", async () => {
    expect(await outputOf("convert", { text: "a,a,a_2\n1,2,3" })).toEqual([
      { a: 1, a_2: 2, a_2_2: 3 },
    ]);
    expect(
      await outputOf(
        "convert",
        { operation: "itemsToCsv", data: "{{ trigger }}", columns: "user.id, order.id, total" },
        [{ user: { id: 1 }, order: { id: 2 }, total: 3 }],
      ),
    ).toBe("user.id,order.id,total\n1,2,3");
  });
});

describe("Date & Time around clock changes", () => {
  const zone = { timezone: "America/New_York" };

  test("counts days and weeks the way they are added", async () => {
    const between = (date: string, endDate: string, unit: string) =>
      outputOf("date_time", { ...zone, operation: "difference", date, endDate, unit });
    expect(await between("2026-03-08 00:00", "2026-03-09 00:00", "days")).toBe(1);
    expect(await between("2026-03-02 00:00", "2026-03-09 00:00", "weeks")).toBe(1);
    expect(await between("2026-03-09 00:00", "2026-03-08 00:00", "days")).toBe(-1);
    expect(await between("2026-03-08 00:00", "2026-03-08 23:59", "days")).toBe(0);
    expect(await between("2026-03-08 00:00", "2026-03-09 00:00", "hours")).toBe(23);
  });

  test("rounds to the minute and hour inside the repeated hour", async () => {
    const round = (date: string, roundTo: string, roundMode: string) =>
      outputOf("date_time", { ...zone, operation: "round", date, roundTo, roundMode });
    const second = "2026-11-01T01:30:30-05:00";
    expect(await round(second, "minute", "up")).toBe("2026-11-01T01:31:00.000-05:00");
    expect(await round(second, "minute", "down")).toBe("2026-11-01T01:30:00.000-05:00");
    expect(await round(second, "hour", "down")).toBe("2026-11-01T01:00:00.000-05:00");
    expect(await round("2026-11-01T01:30:30-04:00", "hour", "up")).toBe(
      "2026-11-01T01:00:00.000-05:00",
    );
    expect(
      await outputOf("date_time", {
        timezone: "Asia/Kolkata",
        operation: "round",
        date: "2026-01-01T10:40:00+05:30",
        roundTo: "hour",
      }),
    ).toBe("2026-01-01T10:00:00.000+05:30");
  });

  test("moves a time the clock skips forward and reads a repeated time as the first", async () => {
    expect(await outputOf("date_time", { ...zone, date: "2026-03-08 02:30" })).toBe(
      "2026-03-08T03:30:00.000-04:00",
    );
    expect(
      await outputOf("date_time", { timezone: "Europe/Berlin", date: "2026-03-29 02:30" }),
    ).toBe("2026-03-29T03:30:00.000+02:00");
    expect(await outputOf("date_time", { ...zone, date: "2026-11-01 01:30" })).toBe(
      "2026-11-01T01:30:00.000-04:00",
    );
    expect(
      await outputOf("date_time", { timezone: "Europe/Berlin", date: "2026-10-25 02:30" }),
    ).toBe("2026-10-25T02:30:00.000+02:00");
  });
});

describe("Date & Time reads dates the same on every server", () => {
  const hostZone = process.env.TZ;
  const tokyo = (date: string) => outputOf("date_time", { timezone: "Asia/Tokyo", date });

  test("reads text without a zone in the node's time zone", async () => {
    for (const zone of ["UTC", "America/Los_Angeles"]) {
      process.env.TZ = zone;
      expect(await tokyo("2026-01-31T09:00:00.123456")).toBe("2026-01-31T09:00:00.123+09:00");
      expect(await tokyo("Jan 31 2026 09:00")).toBe("2026-01-31T09:00:00.000+09:00");
      expect(await tokyo("2026/01/31 09:00")).toBe("2026-01-31T09:00:00.000+09:00");
    }
    process.env.TZ = hostZone;
  });

  test("keeps a zone that is written", async () => {
    expect(await tokyo("2026-01-31T09:00:00.123456789Z")).toBe("2026-01-31T18:00:00.123+09:00");
    expect(await tokyo("2026-01-31 09:00:00+0200")).toBe("2026-01-31T16:00:00.000+09:00");
    expect(await tokyo("Sat, 31 Jan 2026 09:00:00 GMT")).toBe("2026-01-31T18:00:00.000+09:00");
  });

  test("fails on a date that does not exist or is out of range", async () => {
    expect(await errorOf("date_time", { date: "2026-02-31" })).toContain("Date is not a date");
    expect(await errorOf("date_time", { date: "2026-13-01" })).toContain("Date is not a date");
    expect(await errorOf("date_time", { date: "2026-01-01 24:00" })).toContain(
      "Date is not a date",
    );
    expect(await outputOf("date_time", { date: "2024-02-29", format: "date" })).toBe("2024-02-29");
    for (const unit of ["years", "days", "seconds"]) {
      expect(
        await errorOf("date_time", { operation: "add", date: "2026-01-01", amount: "1e15", unit }),
      ).toBe("The date is outside the range this node can work with.");
    }
    expect(await errorOf("date_time", { date: "{{ 1e300 }}" })).toBe(
      "The date is outside the range this node can work with.",
    );
  });
});

describe("Sort compares numbers written as text by value", () => {
  test("orders decimals and negatives", async () => {
    const items = "{{ trigger }}";
    expect(await outputOf("sort", { items }, ["1.5", "1.25", "10", "9"])).toEqual([
      "1.25",
      "1.5",
      "9",
      "10",
    ]);
    expect(await outputOf("sort", { items }, ["-5", "-10", "3"])).toEqual(["-10", "-5", "3"]);
  });
});

describe("rows fields", () => {
  test("allow exactly as many rows as the schema does", () => {
    for (const type of ["filter", "sort", "aggregate", "summarize"]) {
      const definition = nodeOf(type)!;
      for (const field of definition.fields) {
        if (field.kind !== "rows") continue;
        const rows = (count: number) => ({
          [field.name]: Array.from({ length: count }, () => ({})),
        });
        expect(definition.config.safeParse(rows(field.max)).success).toBe(true);
        expect(definition.config.safeParse(rows(field.max + 1)).success).toBe(false);
      }
    }
  });
});

describe("output names that would clash", () => {
  const items = "{{ trigger }}";
  const rows: JsonValue[] = [
    { user: { id: 1 }, order: { id: 10 }, id: 5 },
    { user: { id: 1 }, order: { id: 11 }, id: 6 },
  ];

  test("Summarize names groups by their whole path", async () => {
    const config = {
      items,
      groupBy: "user.id, order.id",
      summaries: [
        { operation: "count", field: "" },
        { operation: "sum", field: "id" },
        { operation: "sum", field: "id" },
      ],
    };
    expect(await outputOf("summarize", config, rows)).toEqual([
      { user_id: 1, order_id: 10, count: 1, sum_id: 5, sum_id_2: 5 },
      { user_id: 1, order_id: 11, count: 1, sum_id: 6, sum_id_2: 6 },
    ]);
    expect(Object.keys(outputShapeOf("summarize", config).items?.fields ?? {})).toEqual([
      "user_id",
      "order_id",
      "count",
      "sum_id",
      "sum_id_2",
    ]);
  });

  test("Aggregate keeps a list for every field", async () => {
    const config = {
      items,
      fields: [
        { field: "user.id", as: "" },
        { field: "order.id", as: "" },
        { field: "id", as: "user_id" },
      ],
    };
    expect(await outputOf("aggregate", config, rows)).toEqual({
      user_id: [1, 1],
      order_id: [10, 11],
      user_id_2: [5, 6],
    });
    expect(Object.keys(outputShapeOf("aggregate", config).fields ?? {})).toEqual([
      "user_id",
      "order_id",
      "user_id_2",
    ]);
  });
});

describe("Aggregate with very large lists", () => {
  test("flattens a long inner list", async () => {
    const result = await run(
      "aggregate",
      { items: "{{ nodes.big }}", fields: [{ field: "tags" }], mergeLists: "yes" },
      null,
      { big: [{ tags: Array.from({ length: 90_000 }, () => 1) }] },
    );
    expect(result.error).toBeNull();
    expect((result.output as { tags: JsonValue[] }).tags).toHaveLength(90_000);
  });

  test("stops at the list limit", async () => {
    const inner = Array.from({ length: 60_000 }, () => 1);
    const result = await run(
      "aggregate",
      { items: "{{ nodes.big }}", fields: [{ field: "tags" }], mergeLists: "yes" },
      null,
      { big: [{ tags: inner }, { tags: inner }] },
    );
    expect(result.error).toContain("at most 100000");
  });
});
