import type { JsonValue } from "../../graph.ts";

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

const worksheet = {
  id: "{00000000-0001-0000-0000-000000000000}",
  name: "Sheet1",
  position: 0,
  visibility: "Visible",
};

const table = {
  id: "{4D2A9B1C-6C1F-4B0A-9E07-0C0C5A4E1B11}",
  name: "Orders",
  showHeaders: true,
  showTotals: false,
  style: "TableStyleMedium2",
};

export const excelSamples = {
  new_row: newRow,
  new_table_row: { ...newRow, index: 24 },
  list_workbooks: {
    workbooks: [
      {
        id: "01BYE5RZ6QN3ZWBTUFOFD3GSPGOHDJD36K",
        name: "Budget.xlsx",
        path: "/Reports/Budget.xlsx",
        url: "https://contoso-my.sharepoint.com/personal/ada_contoso_com/Documents/Reports/Budget.xlsx",
        size: 18_432,
        modifiedAt: "2026-03-02T09:15:00Z",
      },
    ],
    count: 1,
  },
  list_worksheets: {
    worksheets: [
      worksheet,
      { ...worksheet, id: "{2F1C7A55-0B9E-4D53-8F4E-1D6B3A9C7E21}", name: "Orders", position: 1 },
    ],
    count: 2,
  },
  get_range: {
    worksheet: "Sheet1",
    address: "Sheet1!A1:C3",
    values: [
      ["Name", "Plan", "Amount"],
      ["Jane Doe", "Pro", "$1,200.00"],
      ["John Smith", "Starter", "$300.00"],
    ],
    rowCount: 3,
    columnCount: 3,
  },
  update_range: { worksheet: "Sheet1", address: "Sheet1!B2:C3", rowCount: 2, columnCount: 2 },
  get_rows: { rows: [janeRow, johnRow], count: 2 },
  append_row: { rows: [newRow], count: 1 },
  update_row: { rows: [updatedRow], count: 1, unmatched: 0 },
  append_or_update_row: { rows: [updatedRow], count: 1, updated: 1, appended: 0 },
  clear: { worksheet: "Sheet1", clearedRange: "Sheet1!2:1048576" },
  delete_rows_or_columns: (config: { dimension: "rows" | "columns" }) => ({
    worksheet: "Sheet1",
    dimension: config.dimension,
    start: config.dimension === "rows" ? 2 : "C",
    count: 1,
  }),
  create_worksheet: { ...worksheet, name: "Orders", position: 1 },
  list_tables: { tables: [table], count: 1 },
  get_table_rows: {
    rows: [
      { ...janeRow, index: 0 },
      { ...johnRow, index: 1 },
    ],
    count: 2,
  },
  add_table_row: {
    rows: [
      { Name: "Alex Kim", Email: "alex.kim@example.com", Plan: "Pro", Amount: 1200, index: 24 },
    ],
    count: 1,
  },
  create_table: table,
} satisfies Record<string, JsonValue | ((config: { dimension: "rows" | "columns" }) => JsonValue)>;
