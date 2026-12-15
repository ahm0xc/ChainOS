---
title: Google Sheets
description: Read, add, update and clear rows in Google Sheets spreadsheets.
---

The Google Sheets plugin works with the rows of a spreadsheet. It treats one row of a sheet as the header row and uses its cells as column names.

## Install

| Install                   | Fields                           |
| ------------------------- | -------------------------------- |
| **Google Sheets account** | **Client ID**, **Client secret** |

Sheets signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/general/plugins/overview/#google-plugins) and turn on the **Google Sheets API**.

The default scope is `https://www.googleapis.com/auth/spreadsheets`, which gives full access to every spreadsheet the account can open.

## Actions

| Node                       | What it does                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------- |
| **Get Rows**               | Reads every row of a sheet, or the rows that match filters.                         |
| **Append Row**             | Adds one or more rows at the end of a sheet.                                        |
| **Update Row**             | Changes the rows that match a column value or a row number.                         |
| **Append or Update Row**   | Updates the rows that match a column value, or adds them if none do.                |
| **Clear**                  | Empties a whole sheet, the rows under the header, some rows or columns, or a range. |
| **Delete Rows or Columns** | Removes rows or columns. The cells after them move up or left.                      |
| **Create Sheet**           | Adds a tab to a spreadsheet, with optional column names.                            |
| **Create Spreadsheet**     | Creates a spreadsheet in My Drive.                                                  |

Every node takes the **Spreadsheet** as a link or an id. **Sheet** is the name of a tab. Leave it empty to use the tab in the link, or the first tab when the link names none.

### Rows

Get Rows, Append Row, Update Row and Append or Update Row return rows as objects. Each one has a key for every column of the header row, plus `rowNumber`, the row it sits on:

```json
{
  "rows": [{ "Name": "Ada", "Email": "ada@example.com", "Status": "Paid", "rowNumber": 2 }],
  "count": 1
}
```

**Header row** is `1` by default. Data starts on the row below it.

### Values

The nodes that write rows take their values in one of two ways:

- **Set each column**: pairs of a column name and its value.
- **From JSON**: an object whose keys are column names, or a list of objects to write several rows at once.

```text
{{ trigger.body.orders }}
```

**Columns not in the sheet** decides what happens to a key with no matching column: add it as a new column (the default), leave it out, or stop with an error.

**Cell format** is **As if typed in Sheets** by default, so `3.5` becomes a number, `2026-01-31` a date and `=SUM(A:A)` a formula. **Exactly as given** stores the text as it is.

### Update Row

**Find rows by** is one of:

- **A column value**: every row whose value in **Column to match on** equals the value you give for that column is updated.
- **Row number**: the row named by `rowNumber` in the values, as Get Rows returns it.

Only the columns you give are written. The other cells of the row keep their values. The output adds `unmatched`, the number of given rows that found no row to update.

### Append or Update Row

Matches on a column value like Update Row. Rows that match are updated, and the rest are added at the end. The output has `updated` and `appended` counts.

### Get Rows

| Field               | Notes                                                                            |
| ------------------- | -------------------------------------------------------------------------------- |
| **Filters**         | Optional pairs of a column and a value. A row matches when the values are equal. |
| **Rows must match** | **Every filter** or **Any filter**.                                              |
| **Return**          | **All matching rows** or **The first matching row**.                             |
| **Values as**       | **Shown in the sheet**, **Unformatted numbers** or **Formulas**.                 |

Empty rows are left out.

## Good to know

- **Clear** only removes values. Formatting stays.
- **Delete Rows or Columns** removes them for good. Use the spreadsheet's version history in Google Sheets to get them back. The plugin cannot delete a tab or a spreadsheet.
- To search for spreadsheets by name, use the [Google Drive](/general/plugins/google-drive/) plugin's **Search Files** with `mimeType = 'application/vnd.google-apps.spreadsheet'`.
- There is no trigger for new rows yet.
