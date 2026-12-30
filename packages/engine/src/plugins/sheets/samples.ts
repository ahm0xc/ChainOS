import type { JsonValue } from "../../graph.ts";

const spreadsheetId = "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms";

const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

const janeRow = {
  Name: "Jane Doe",
  Email: "jane.doe@example.com",
  Plan: "Pro",
  Amount: "$1,200.00",
  rowNumber: 2,
};

const johnRow = {
  Name: "John Smith",
  Email: "john.smith@example.com",
  Plan: "Starter",
  Amount: "$300.00",
  rowNumber: 3,
};

const newRow = {
  Name: "Alex Kim",
  Email: "alex.kim@example.com",
  Plan: "Pro",
  Amount: "$1,200.00",
  rowNumber: 26,
};

const updatedRow = { ...janeRow, Plan: "Enterprise", Amount: "$4,800.00" };

export const sheetsSamples = {
  new_row: newRow,
  new_or_updated_row: updatedRow,
  get_rows: { rows: [janeRow, johnRow], count: 2 },
  append_row: { rows: [newRow], count: 1 },
  update_row: { rows: [updatedRow], count: 1, unmatched: 0 },
  append_or_update_row: { rows: [updatedRow], count: 1, updated: 1, appended: 0 },
  clear: { spreadsheetId, sheet: "Sheet1", clearedRange: "Sheet1!A2:Z1000" },
  delete_rows_or_columns: (config: { dimension: "rows" | "columns" }) => ({
    spreadsheetId,
    sheet: "Sheet1",
    dimension: config.dimension,
    start: config.dimension === "rows" ? 2 : "C",
    count: 1,
  }),
  create_sheet: {
    spreadsheetId,
    sheetId: 1298374650,
    title: "Orders",
    index: 1,
    url: `${spreadsheetUrl}#gid=1298374650`,
  },
  create_spreadsheet: {
    spreadsheetId,
    title: "Sales report",
    url: spreadsheetUrl,
    sheets: [{ sheetId: 0, title: "Sheet1", index: 0 }],
  },
} satisfies Record<string, JsonValue | ((config: { dimension: "rows" | "columns" }) => JsonValue)>;
