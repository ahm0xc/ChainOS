import { out } from "../output.ts";

const worksheetName = out.string("The name of the worksheet.", "Sheet1");

const rowOutput = out.record("One row, with a value for each column name in the header row.", {
  rowNumber: out.number("The row it is on in the worksheet.", 2),
});

function rowsOf(description: string) {
  return out.list(rowOutput, description);
}

export const newRowOutput = rowOutput;

const workbookOutput = out.object(
  {
    id: out.string("The ID of the workbook.", "01BYE5RZ6QN3ZWBTUFOFD3GSPGOHDJD36K"),
    name: out.string("The file name.", "Budget.xlsx"),
    path: out.nullable(out.string("The path of the workbook in OneDrive.", "/Reports/Budget.xlsx")),
    url: out.string(
      "A link that opens the workbook.",
      "https://contoso-my.sharepoint.com/personal/ada_contoso_com/Documents/Reports/Budget.xlsx",
    ),
    size: out.number("The size of the file in bytes.", 18_432),
    modifiedAt: out.nullable(out.string("When the workbook last changed.", "2026-03-02T09:15:00Z")),
  },
  "One workbook.",
);

export const workbooksOutput = out.object(
  {
    workbooks: out.list(workbookOutput, "The workbooks that were found."),
    count: out.number("How many workbooks were returned.", 2),
  },
  "The workbooks found in OneDrive.",
);

const worksheetFields = {
  id: out.string("The ID of the worksheet.", "{00000000-0001-0000-0000-000000000000}"),
  name: worksheetName,
  position: out.number("The position of the worksheet, starting at 0.", 0),
  visibility: out.string("Visible, Hidden or VeryHidden.", "Visible"),
};

export const worksheetOutput = out.object(worksheetFields, "The new worksheet.");

export const worksheetsOutput = out.object(
  {
    worksheets: out.list(
      out.object(worksheetFields, "One worksheet."),
      "The worksheets in the workbook.",
    ),
    count: out.number("How many worksheets the workbook has.", 2),
  },
  "The worksheets of the workbook.",
);

export const rangeOutput = out.object(
  {
    worksheet: worksheetName,
    address: out.string("The range that was read.", "Sheet1!A1:C3"),
    values: out.list(
      out.list(out.unknown("One cell."), "One row of cells."),
      "The cells, row by row.",
    ),
    rowCount: out.number("How many rows the range has.", 3),
    columnCount: out.number("How many columns the range has.", 3),
  },
  "The cells of the range.",
);

export const updateRangeOutput = out.object(
  {
    worksheet: worksheetName,
    address: out.string("The range that was written.", "Sheet1!B2:C3"),
    rowCount: out.number("How many rows were written.", 2),
    columnCount: out.number("How many columns were written.", 2),
  },
  "What was written.",
);

export const getRowsOutput = out.object(
  {
    rows: rowsOf("The rows that were read."),
    count: out.number("How many rows were returned.", 25),
  },
  "The rows read from the worksheet.",
);

export const appendOutput = out.object(
  {
    rows: rowsOf("The rows that were added."),
    count: out.number("How many rows were added.", 1),
  },
  "The rows added to the worksheet.",
);

export const updateOutput = out.object(
  {
    rows: rowsOf("The updated rows with their new values."),
    count: out.number("How many rows were updated.", 1),
    unmatched: out.number("How many of the given rows found no row to update.", 0),
  },
  "The rows updated in the worksheet.",
);

export const upsertOutput = out.object(
  {
    rows: rowsOf("The updated rows, followed by the added ones."),
    count: out.number("How many rows were updated or added.", 1),
    updated: out.number("How many rows were updated.", 1),
    appended: out.number("How many rows were added.", 0),
  },
  "The rows updated in or added to the worksheet.",
);

export const clearOutput = out.object(
  {
    worksheet: worksheetName,
    clearedRange: out.string("The range that was emptied.", "Sheet1!2:1048576"),
  },
  "What was cleared.",
);

export function deleteOutput(config: { dimension: "rows" | "columns" }) {
  const isRows = config.dimension === "rows";
  return out.object(
    {
      worksheet: worksheetName,
      dimension: out.string("Either rows or columns.", config.dimension),
      start: isRows
        ? out.number("The number of the first row that was deleted.", 2)
        : out.string("The letter of the first column that was deleted.", "C"),
      count: out.number(
        isRows ? "How many rows were deleted." : "How many columns were deleted.",
        1,
      ),
    },
    "What was deleted.",
  );
}

const tableFields = {
  id: out.string("The ID of the table.", "{4D2A9B1C-6C1F-4B0A-9E07-0C0C5A4E1B11}"),
  name: out.string("The name of the table.", "Orders"),
  showHeaders: out.boolean("Whether the table shows its header row."),
  showTotals: out.boolean("Whether the table shows a total row."),
  style: out.string("The name of the table style.", "TableStyleMedium2"),
};

export const tableOutput = out.object(tableFields, "The new table.");

export const tablesOutput = out.object(
  {
    tables: out.list(out.object(tableFields, "One table."), "The tables that were found."),
    count: out.number("How many tables were returned.", 1),
  },
  "The tables of the workbook.",
);

const tableRowOutput = out.record("One row, with a value for each column of the table.", {
  index: out.number("The position of the row in the table, starting at 0.", 0),
  rowNumber: out.number("The row it is on in the worksheet.", 2),
});

export const newTableRowOutput = tableRowOutput;

export const tableRowsOutput = out.object(
  {
    rows: out.list(tableRowOutput, "The rows that were read."),
    count: out.number("How many rows were returned.", 25),
  },
  "The rows read from the table.",
);

export const addTableRowOutput = out.object(
  {
    rows: out.list(
      out.record("One row, with a value for each column of the table.", {
        index: out.number("The position of the row in the table, starting at 0.", 12),
      }),
      "The rows that were added.",
    ),
    count: out.number("How many rows were added.", 1),
  },
  "The rows added to the table.",
);
