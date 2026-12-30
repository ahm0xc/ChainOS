import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { pollRows } from "../sheets/triggers.ts";
import { blockAddressOf, cellRefOf, splitRange, tableOf, usedOf } from "./workbook.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest, path: string) => Reply | undefined;

const root = "https://graph.microsoft.com/v1.0";
const book = `${root}/me/drive/root:/Reports/Budget.xlsx:`;
const sheetId = "{00000000-0001-0000-0000-000000000000}";
const sheetUrl = `${book}/workbook/worksheets/${encodeURIComponent(sheetId)}`;
const workbook = "/Reports/Budget.xlsx";

const worksheets = {
  value: [
    { id: "{2}", name: "Orders", position: 1, visibility: "Visible" },
    { id: sheetId, name: "Sheet1", position: 0, visibility: "Visible" },
  ],
};

const cells = [
  ["Name", "Email", "Status"],
  ["Ada", "ada@example.com", "Paid"],
  ["", "", ""],
  ["Grace", "grace@example.com", "Trial"],
  ["Linus", "linus@example.com", "Paid"],
];

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `excel-refresh-${counter}`,
  };
}

function usedReply(grid: JsonValue[][], rowIndex = 0, columnIndex = 0) {
  return {
    address: "Sheet1!A1:C5",
    rowIndex,
    columnIndex,
    text: grid,
    values: grid,
    formulas: grid,
  };
}

function sheetRoute(grid: JsonValue[][], route: Route = () => undefined): Route {
  return (request, path) => {
    if (path.endsWith("/workbook/worksheets")) return { body: worksheets };
    if (path.includes("/usedRange")) return { body: usedReply(grid) };
    return route(request, path);
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const isToken = input.url.includes("login.microsoftonline.com");
        if (!isToken) requests.push(input);
        const reply: Reply = isToken
          ? { body: { access_token: "access-token", expires_in: 3600 } }
          : (route(input, decodeURIComponent(input.url.split("?")[0]!)) ?? {});
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  source: Record<string, JsonValue> = {},
  values: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    node: { config: source },
    evaluate: async (expression: string) => values[expression] ?? null,
    config: definition.config.parse(config),
    installed: installedValues(),
    http,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

async function runPoll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf(type);
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error(`${type} is not a poll trigger.`);
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests };
}

function writesOf(requests: PluginHttpRequest[]) {
  return requests.filter((item) => item.method === "PATCH" || item.method === "POST");
}

function addressOf(request: PluginHttpRequest | undefined) {
  return /range\(address='([^']*)'\)/.exec(decodeURIComponent(request?.url ?? ""))?.[1] ?? "";
}

function valuesOf(request: PluginHttpRequest | undefined) {
  const json = request?.json as { values?: JsonValue[][] } | undefined;
  return json?.values ?? [];
}

describe("excel helpers", () => {
  test("splits a range into its worksheet and address", () => {
    expect(splitRange("a2:d50")).toEqual({ sheet: "", address: "A2:D50" });
    expect(splitRange("'Q1 ''26'!$A$1:B9")).toEqual({ sheet: "Q1 '26", address: "A1:B9" });
    expect(splitRange("Orders!C:D")).toEqual({ sheet: "Orders", address: "C:D" });
    expect(() => splitRange("A1')/delete")).toThrow("not a range");
    expect(() => splitRange("!")).toThrow("not a range");
  });

  test("reads a start cell and builds the block under it", () => {
    expect(cellRefOf("B2", "Start cell")).toEqual({ column: 1, row: 2 });
    expect(cellRefOf("AA10:AB11", "Start cell")).toEqual({ column: 26, row: 10 });
    expect(() => cellRefOf("B:C", "Start cell")).toThrow("one cell");
    expect(blockAddressOf(1, 2, 2, 3)).toBe("B2:C4");
    expect(() => blockAddressOf(16_383, 1, 2, 1)).toThrow("does not fit");
  });

  test("places a used range that does not start at A1", () => {
    const used = usedOf(usedReply([["Name"], ["Ada"]], 2, 1), ["text"]);
    const table = tableOf(used, "text", 3);
    expect(table.headers).toEqual(["", "Name"]);
    expect(table.rows).toEqual([{ rowNumber: 4, cells: ["", "Ada"] }]);
    expect(table.lastRow).toBe(4);
    expect(usedOf(usedReply([[""]]), ["text"]).lastRow).toBe(0);
  });

  test("a poll remembers the last row and hands out the rows after it", () => {
    const entries = [1, 2, 3, 4].map((position) => ({
      position,
      row: { position },
      isBlank: position === 4,
    }));
    expect(pollRows(null, entries, 20)).toEqual({ items: [], state: { lastRow: 3 } });
    expect(pollRows({ lastRow: 1 }, entries, 1)).toEqual({
      items: [{ position: 2 }],
      state: { lastRow: 2 },
    });
    expect(pollRows({ lastRow: 9 }, entries, 20)).toEqual({ items: [], state: { lastRow: 3 } });
  });
});

describe("excel plugin", () => {
  test("is registered with the Microsoft hosts and an OAuth install", () => {
    const plugin = plugins.find((item) => item.id === "microsoft-excel");
    expect(plugin?.hosts).toEqual(["graph.microsoft.com", "login.microsoftonline.com"]);
    const install = installOf("microsoft-excel", "account");
    expect(install?.oauth?.defaultScopes).toEqual(["Files.ReadWrite"]);
    expect(install?.oauth?.requiredScopes).toEqual(["offline_access", "User.Read"]);
  });

  test("get rows returns objects with row numbers and skips empty rows", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.get_rows",
      { workbook, filters: [{ key: "Status", value: "Paid" }] },
      sheetRoute(cells),
    );
    expect(output).toEqual({
      rows: [
        { Name: "Ada", Email: "ada@example.com", Status: "Paid", rowNumber: 2 },
        { Name: "Linus", Email: "linus@example.com", Status: "Paid", rowNumber: 5 },
      ],
      count: 2,
    });
    expect(requests[0]?.url).toBe(
      `${book}/workbook/worksheets?$select=${encodeURIComponent("id,name,position,visibility")}`,
    );
    expect(requests[1]?.url).toBe(
      `${sheetUrl}/usedRange(valuesOnly=true)?$select=${encodeURIComponent("address,rowIndex,columnIndex,text")}`,
    );
    expect(requests[1]?.headers?.Authorization).toBe("Bearer access-token");
  });

  test("get rows names the columns when a filter column is missing", async () => {
    await expect(
      runAction(
        "microsoft-excel.get_rows",
        { workbook, filters: [{ key: "Plan", value: "Pro" }] },
        sheetRoute(cells),
      ),
    ).rejects.toThrow("Sheet1 has no column called Plan. Its columns are: Name, Email, Status.");
  });

  test("a sharing link is resolved to its drive item first", async () => {
    const link = "https://contoso-my.sharepoint.com/:x:/g/personal/ada/EaBcD?e=1";
    const { requests } = await runAction(
      "microsoft-excel.list_worksheets",
      { workbook: link },
      () => ({
        body: { id: "ITEM1", parentReference: { driveId: "b!drive" }, ...worksheets },
      }),
    );
    expect(requests[0]?.url).toStartWith(`${root}/shares/u!aHR0cHM6Ly9jb250b3Nv`);
    expect(requests[0]?.url).toContain("/driveItem?$select=");
    expect(requests[1]?.url).toStartWith(`${root}/drives/b!drive/items/ITEM1/workbook/worksheets`);
  });

  test("a workbook can be an ID, and a path cannot climb out of the drive", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.list_worksheets",
      { workbook: "01BYE5RZ6QN3ZWBTUFOFD3GSPGOHDJD36K" },
      () => ({ body: worksheets }),
    );
    expect(requests[0]?.url).toStartWith(
      `${root}/me/drive/items/01BYE5RZ6QN3ZWBTUFOFD3GSPGOHDJD36K/workbook/worksheets`,
    );
    expect((output.worksheets as { name: string }[]).map((sheet) => sheet.name)).toEqual([
      "Sheet1",
      "Orders",
    ]);
    await expect(
      runAction("microsoft-excel.list_worksheets", { workbook: "/../users/x.xlsx" }, () => ({})),
    ).rejects.toThrow("not the path of a workbook");
  });

  test("an unknown worksheet lists the ones that exist", async () => {
    await expect(
      runAction("microsoft-excel.get_rows", { workbook, sheet: "Missing" }, sheetRoute(cells)),
    ).rejects.toThrow("Its worksheets are: Sheet1, Orders.");
  });

  test("get range reads a named range on the worksheet the range names", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.get_range",
      { workbook, range: "Orders!a1:b2", render: "unformatted" },
      sheetRoute(cells, () => ({
        body: {
          address: "Orders!A1:B2",
          values: [
            ["Qty", "Price"],
            [2, 9.5],
          ],
        },
      })),
    );
    expect(decodeURIComponent(requests[1]?.url ?? "")).toBe(
      `${book}/workbook/worksheets/{2}/range(address='A1:B2')?$select=address,values`,
    );
    expect(output).toEqual({
      worksheet: "Orders",
      address: "Orders!A1:B2",
      values: [
        ["Qty", "Price"],
        [2, 9.5],
      ],
      rowCount: 2,
      columnCount: 2,
    });
  });

  test("append row writes below the last filled row and adds new columns", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.append_row",
      {
        workbook,
        columns: [
          { key: "Name", value: "Alan" },
          { key: "Plan", value: "Pro" },
        ],
      },
      sheetRoute(cells),
    );
    const writes = writesOf(requests);
    expect(writes.map(addressOf)).toEqual(["D1:D1", "A6:D6"]);
    expect(valuesOf(writes[0])).toEqual([["Plan"]]);
    expect(valuesOf(writes[1])).toEqual([["Alan", "", "", "Pro"]]);
    expect(output).toEqual({
      rows: [{ Name: "Alan", Email: "", Status: "", Plan: "Pro", rowNumber: 6 }],
      count: 1,
    });
  });

  test("append row starts under the header on an empty worksheet", async () => {
    const { requests } = await runAction(
      "microsoft-excel.append_row",
      { workbook, mapping: "json", data: '[{"Name":"Ada"},{"Name":"Grace"}]' },
      sheetRoute([[""]]),
    );
    const writes = writesOf(requests);
    expect(writes.map(addressOf)).toEqual(["A1:A1", "A2:A3"]);
    expect(valuesOf(writes[1])).toEqual([["Ada"], ["Grace"]]);
  });

  test("append row can refuse columns that are not in the worksheet", async () => {
    await expect(
      runAction(
        "microsoft-excel.append_row",
        { workbook, unknownColumns: "error", columns: [{ key: "Plan", value: "Pro" }] },
        sheetRoute(cells),
      ),
    ).rejects.toThrow("Sheet1 has no column called Plan. The header row has: Name, Email, Status.");
  });

  test("a formula from data is stored as text and one written in the node is kept", async () => {
    const config = {
      workbook,
      columns: [
        { key: "Name", value: "=HYPERLINK(1)" },
        { key: "Email", value: "=SUM(A:A)" },
      ],
    };
    const source = {
      columns: [
        { key: "Name", value: "{{ trigger.name }}" },
        { key: "Email", value: "=SUM(A:A)" },
      ],
    };
    const guarded = await runAction(
      "microsoft-excel.append_row",
      config,
      sheetRoute(cells),
      source,
      {
        "trigger.name": "=HYPERLINK(1)",
      },
    );
    expect(valuesOf(writesOf(guarded.requests)[0])).toEqual([["'=HYPERLINK(1)", "=SUM(A:A)", ""]]);
    const allowed = await runAction(
      "microsoft-excel.append_row",
      { ...config, cellFormat: "formulas" },
      sheetRoute(cells),
      source,
    );
    expect(valuesOf(writesOf(allowed.requests)[0])).toEqual([["=HYPERLINK(1)", "=SUM(A:A)", ""]]);
  });

  test("update row writes only the given cells of the rows that match", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.update_row",
      {
        workbook,
        matchColumn: "Status",
        columns: [
          { key: "Status", value: "Paid" },
          { key: "Email", value: "billing@example.com" },
        ],
      },
      sheetRoute(cells),
    );
    const writes = writesOf(requests);
    expect(writes.map(addressOf)).toEqual(["A2:C5"]);
    expect(valuesOf(writes[0])).toEqual([
      [null, "billing@example.com", "Paid"],
      [null, null, null],
      [null, null, null],
      [null, "billing@example.com", "Paid"],
    ]);
    expect(output.count).toBe(2);
    expect(output.unmatched).toBe(0);
    expect((output.rows as JsonValue[])[1]).toEqual({
      Name: "Linus",
      Email: "billing@example.com",
      Status: "Paid",
      rowNumber: 5,
    });
  });

  test("update row by row number counts the rows it did not find a match for", async () => {
    const byNumber = await runAction(
      "microsoft-excel.update_row",
      { workbook, matchBy: "rowNumber", mapping: "json", data: { rowNumber: 4, Status: "Paid" } },
      sheetRoute(cells),
    );
    expect(writesOf(byNumber.requests).map(addressOf)).toEqual(["A4:C4"]);
    expect(valuesOf(writesOf(byNumber.requests)[0])).toEqual([[null, null, "Paid"]]);
    const unmatched = await runAction(
      "microsoft-excel.update_row",
      { workbook, matchColumn: "Name", columns: [{ key: "Name", value: "Nobody" }] },
      sheetRoute(cells),
    );
    expect(writesOf(unmatched.requests)).toEqual([]);
    expect(unmatched.output).toEqual({ rows: [], count: 0, unmatched: 1 });
  });

  test("append or update row updates matches and appends the rest", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.append_or_update_row",
      {
        workbook,
        matchColumn: "Name",
        mapping: "json",
        data: [
          { Name: "Ada", Status: "Churned" },
          { Name: "Alan", Status: "Trial" },
        ],
      },
      sheetRoute(cells),
    );
    const writes = writesOf(requests);
    expect(writes.map(addressOf)).toEqual(["A2:C2", "A6:C6"]);
    expect(valuesOf(writes[1])).toEqual([["Alan", "", "Trial"]]);
    expect(output.updated).toBe(1);
    expect(output.appended).toBe(1);
  });

  test("update range fills the block under the start cell and keeps null cells", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.update_range",
      { workbook, range: "B2", data: '[["Ada", 3], ["=A1", null]]' },
      sheetRoute(cells),
      { data: '[["Ada", 3], ["{{ trigger.cell }}", null]]' },
      { "trigger.cell": "=A1" },
    );
    const writes = writesOf(requests);
    expect(writes.map(addressOf)).toEqual(["B2:C3"]);
    expect(valuesOf(writes[0])).toEqual([
      ["Ada", 3],
      ["'=A1", null],
    ]);
    expect(output).toEqual({
      worksheet: "Sheet1",
      address: "Sheet1!B2:C3",
      rowCount: 2,
      columnCount: 2,
    });
  });

  test("clear empties the contents below the header row", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.clear",
      { workbook, headerRow: "2" },
      sheetRoute(cells),
    );
    const [clear] = writesOf(requests);
    expect(decodeURIComponent(clear?.url ?? "")).toBe(
      `${book}/workbook/worksheets/${sheetId}/range(address='3:1048576')/clear`,
    );
    expect(clear?.json).toEqual({ applyTo: "Contents" });
    expect(output).toEqual({ worksheet: "Sheet1", clearedRange: "Sheet1!3:1048576" });
  });

  test("delete removes rows upwards and columns to the left", async () => {
    const rows = await runAction(
      "microsoft-excel.delete_rows_or_columns",
      { workbook, start: "3", count: "2" },
      sheetRoute(cells),
    );
    expect(addressOf(writesOf(rows.requests)[0])).toBe("3:4");
    expect(writesOf(rows.requests)[0]?.json).toEqual({ shift: "Up" });
    expect(rows.output).toEqual({ worksheet: "Sheet1", dimension: "rows", start: 3, count: 2 });
    const columns = await runAction(
      "microsoft-excel.delete_rows_or_columns",
      { workbook, dimension: "columns", start: "C" },
      sheetRoute(cells),
    );
    expect(addressOf(writesOf(columns.requests)[0])).toBe("C:C");
    expect(writesOf(columns.requests)[0]?.json).toEqual({ shift: "Left" });
    expect(columns.output.start).toBe("C");
  });

  test("create worksheet adds the tab and writes its column names", async () => {
    await expect(
      runAction("microsoft-excel.create_worksheet", { workbook, name: "a/b" }, () => ({})),
    ).rejects.toThrow("at most 31 characters");
    const { output, requests } = await runAction(
      "microsoft-excel.create_worksheet",
      { workbook, name: "Leads", headers: "Name, Email" },
      (request) =>
        request.method === "POST"
          ? { status: 201, body: { id: "{9}", name: "Leads", position: 2, visibility: "Visible" } }
          : undefined,
    );
    expect(requests[0]?.url).toBe(`${book}/workbook/worksheets/add`);
    expect(requests[0]?.json).toEqual({ name: "Leads" });
    expect(addressOf(requests[1])).toBe("A1:B1");
    expect(valuesOf(requests[1])).toEqual([["Name", "Email"]]);
    expect(output).toEqual({ id: "{9}", name: "Leads", position: 2, visibility: "Visible" });
  });

  test("list workbooks keeps the xlsx files and follows the next page", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.list_workbooks",
      { query: "Ada's", limit: "2" },
      (request): Reply =>
        request.url.includes("skiptoken")
          ? {
              body: {
                value: [
                  { id: "3", name: "Plan.xlsx", webUrl: "https://example.com/3", size: 9 },
                  { id: "4", name: "More.xlsx" },
                ],
              },
            }
          : {
              body: {
                "@odata.nextLink": `${root}/me/drive/root/search?$skiptoken=abc`,
                value: [
                  { id: "1", name: "Notes.docx" },
                  {
                    id: "2",
                    name: "Budget.xlsx",
                    webUrl: "https://example.com/2",
                    size: 12,
                    lastModifiedDateTime: "2026-03-02T09:15:00Z",
                    parentReference: { path: "/drive/root:/Reports" },
                  },
                ],
              },
            },
    );
    expect(decodeURIComponent(requests[0]?.url ?? "")).toStartWith(
      `${root}/me/drive/root/search(q='Ada''s')?$select=`,
    );
    expect(output.count).toBe(2);
    expect(output.workbooks).toEqual([
      {
        id: "2",
        name: "Budget.xlsx",
        path: "/Reports/Budget.xlsx",
        url: "https://example.com/2",
        size: 12,
        modifiedAt: "2026-03-02T09:15:00Z",
      },
      {
        id: "3",
        name: "Plan.xlsx",
        path: null,
        url: "https://example.com/3",
        size: 9,
        modifiedAt: null,
      },
    ]);
  });

  test("list tables reads the whole workbook or one worksheet", async () => {
    const tables = {
      value: [
        {
          id: "{T1}",
          name: "Orders",
          showHeaders: true,
          showTotals: false,
          style: "TableStyleMedium2",
        },
      ],
    };
    const all = await runAction("microsoft-excel.list_tables", { workbook }, () => ({
      body: tables,
    }));
    expect(all.requests[0]?.url).toStartWith(`${book}/workbook/tables?$select=`);
    expect(all.output).toEqual({ tables: tables.value, count: 1 });
    const one = await runAction(
      "microsoft-excel.list_tables",
      { workbook, sheet: "Orders" },
      sheetRoute(cells, () => ({ body: tables })),
    );
    expect(decodeURIComponent(one.requests[1]?.url ?? "")).toStartWith(
      `${book}/workbook/worksheets/{2}/tables?$select=`,
    );
  });

  test("get table rows keys the cells by the table columns", async () => {
    const { output, requests } = await runAction(
      "microsoft-excel.get_table_rows",
      { workbook, table: "Orders", returnAll: "first", filters: [{ key: "Qty", value: "5" }] },
      (_request, path): Reply =>
        path.endsWith("/columns")
          ? { body: { value: [{ name: "Item" }, { name: "Qty" }] } }
          : {
              body: {
                rowIndex: 3,
                text: [
                  ["Pen", "2"],
                  ["Ink", "5"],
                  ["Cap", "5"],
                ],
              },
            },
    );
    expect(requests.map((request) => request.url.split("?")[0])).toEqual([
      `${book}/workbook/tables/Orders/columns`,
      `${book}/workbook/tables/Orders/dataBodyRange`,
    ]);
    expect(output).toEqual({ rows: [{ Item: "Ink", Qty: "5", rowNumber: 5, index: 1 }], count: 1 });
  });

  test("add table row posts the cells in column order", async () => {
    const route: Route = (request, path): Reply | undefined =>
      path.endsWith("/columns")
        ? { body: { value: [{ name: "Item" }, { name: "Qty" }] } }
        : request.method === "POST"
          ? { status: 201, body: { index: 7, values: [[]] } }
          : undefined;
    const { output, requests } = await runAction(
      "microsoft-excel.add_table_row",
      {
        workbook,
        table: "Orders",
        mapping: "json",
        data: [{ Qty: 2, Item: "Pen" }, { Item: "Ink" }],
      },
      route,
    );
    expect(requests[1]?.url).toBe(`${book}/workbook/tables/Orders/rows`);
    expect(requests[1]?.json).toEqual({
      index: null,
      values: [
        ["Pen", 2],
        ["Ink", ""],
      ],
    });
    expect(output).toEqual({
      rows: [
        { Item: "Pen", Qty: 2, index: 7 },
        { Item: "Ink", Qty: "", index: 8 },
      ],
      count: 2,
    });
    await expect(
      runAction(
        "microsoft-excel.add_table_row",
        { workbook, table: "Orders", columns: [{ key: "Colour", value: "Red" }] },
        route,
      ),
    ).rejects.toThrow("Orders has no column called Colour. Its columns are: Item, Qty.");
  });

  test("create table uses the filled cells and renames the table", async () => {
    const table = {
      id: "{T2}",
      name: "Table1",
      showHeaders: true,
      showTotals: false,
      style: "TableStyleMedium2",
    };
    const { output, requests } = await runAction(
      "microsoft-excel.create_table",
      { workbook, name: "Leads" },
      sheetRoute(cells, (request) =>
        request.method === "PATCH" ? { body: { ...table, name: "Leads" } } : { body: table },
      ),
    );
    const [add, rename] = writesOf(requests);
    expect(decodeURIComponent(add?.url ?? "")).toBe(
      `${book}/workbook/worksheets/${sheetId}/tables/add`,
    );
    expect(add?.json).toEqual({ address: "Sheet1!A1:C5", hasHeaders: true });
    expect(decodeURIComponent(rename?.url ?? "")).toBe(`${book}/workbook/tables/{T2}`);
    expect(output).toEqual({ ...table, name: "Leads" });
  });

  test("explains a locked workbook, a missing one and a personal account", async () => {
    const failing = (status: number, code: string) =>
      runAction("microsoft-excel.list_worksheets", { workbook }, () => ({
        status,
        body: { error: { code, message: "Something went wrong." } },
      }));
    await expect(failing(423, "EditModeCannotAcquireLockTooManyRequests")).rejects.toThrow(
      "The workbook is locked",
    );
    await expect(failing(404, "itemNotFound")).rejects.toThrow(
      "Excel could not find that workbook, worksheet, table or range.",
    );
    await expect(failing(400, "notSupported")).rejects.toThrow(
      "Personal OneDrive is not supported",
    );
    await expect(failing(400, "Other")).rejects.toThrow(
      "Excel rejected the request: Something went wrong. (status 400).",
    );
    await expect(failing(403, "Other")).rejects.toThrow("include the Files.ReadWrite scope");
  });

  test("new row starts from the last row and then returns the rows after it", async () => {
    const first = await runPoll("microsoft-excel.new_row", { workbook }, null, sheetRoute(cells));
    expect(first.items).toEqual([]);
    expect(first.state).toEqual({ lastRow: 5 });
    const grown = [...cells, ["Alan", "alan@example.com", "Trial"], ["", "", ""]];
    const next = await runPoll(
      "microsoft-excel.new_row",
      { workbook },
      first.state,
      sheetRoute(grown),
    );
    expect(next.items).toEqual([
      { Name: "Alan", Email: "alan@example.com", Status: "Trial", rowNumber: 6 },
    ]);
    expect(next.state).toEqual({ lastRow: 6 });
  });

  test("new table row hands out at most the limit and keeps its place", async () => {
    const route: Route = (_request, path): Reply =>
      path.endsWith("/columns")
        ? { body: { value: [{ name: "Item" }] } }
        : { body: { rowIndex: 1, text: [["Pen"], ["Ink"], ["Cap"]] } };
    const { items, state } = await runPoll(
      "microsoft-excel.new_table_row",
      { workbook, table: "Orders" },
      { lastRow: 1 },
      route,
      1,
    );
    expect(items).toEqual([{ Item: "Ink", rowNumber: 3, index: 1 }]);
    expect(state).toEqual({ lastRow: 2 });
  });
});
