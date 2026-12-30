import { out } from "../output.ts";

const spreadsheetId = out.string(
  "The ID of the spreadsheet.",
  "1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms",
);

const sheetTitle = out.string("The name of the tab.", "Sheet1");

export const rowOutput = out.record(
  "One row, with a value for each column name in the header row.",
  {
    rowNumber: out.number("The row it is on in the sheet.", 2),
  },
);

function rowsOf(description: string) {
  return out.list(rowOutput, description);
}

export const getRowsOutput = out.object(
  {
    rows: rowsOf("The rows that were read."),
    count: out.number("How many rows were returned.", 25),
  },
  "The rows read from the sheet.",
);

export const appendOutput = out.object(
  {
    rows: rowsOf("The rows that were added."),
    count: out.number("How many rows were added.", 1),
  },
  "The rows added to the sheet.",
);

export const updateOutput = out.object(
  {
    rows: rowsOf("The updated rows with their new values."),
    count: out.number("How many rows were updated.", 1),
    unmatched: out.number("How many of the given rows found no row to update.", 0),
  },
  "The rows updated in the sheet.",
);

export const upsertOutput = out.object(
  {
    rows: rowsOf("The updated rows, followed by the added ones."),
    count: out.number("How many rows were updated or added.", 1),
    updated: out.number("How many rows were updated.", 1),
    appended: out.number("How many rows were added.", 0),
  },
  "The rows updated in or added to the sheet.",
);

export const clearOutput = out.object(
  {
    spreadsheetId,
    sheet: sheetTitle,
    clearedRange: out.string("The range that was emptied.", "Sheet1!A2:Z1000"),
  },
  "What was cleared.",
);

export function deleteOutput(config: { dimension: "rows" | "columns" }) {
  const isRows = config.dimension === "rows";
  return out.object(
    {
      spreadsheetId,
      sheet: sheetTitle,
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

const tabFields = {
  sheetId: out.number("The ID of the tab.", 1298374650),
  title: sheetTitle,
  index: out.number("The position of the tab, starting at 0.", 0),
};

export const sheetOutput = out.object(
  {
    spreadsheetId,
    ...tabFields,
    url: out.string(
      "A link that opens the tab.",
      "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=1298374650",
    ),
  },
  "The new tab.",
);

export const spreadsheetOutput = out.object(
  {
    spreadsheetId,
    title: out.string("The title of the spreadsheet.", "Sales report"),
    url: out.string(
      "A link that opens the spreadsheet.",
      "https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit",
    ),
    sheets: out.list(out.object(tabFields, "One tab."), "The tabs in the spreadsheet."),
  },
  "The new spreadsheet.",
);
