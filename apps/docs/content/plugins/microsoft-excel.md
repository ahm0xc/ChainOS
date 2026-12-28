---
title: Microsoft Excel
description: Read, add, update and clear rows, ranges and tables in Excel workbooks stored in OneDrive, and react to new rows.
---

The Microsoft Excel plugin works with the `.xlsx` workbooks in the OneDrive of a Microsoft account, through the Microsoft Graph API. It treats one row of a worksheet as the header row and uses its cells as column names, and it can also work with Excel tables.

::caution
Microsoft only offers the Excel API for work or school accounts, which keep their files in OneDrive for work or school and in SharePoint. Workbooks in a personal OneDrive, such as one that belongs to an `outlook.com` account, cannot be opened.
::

## Set up

Microsoft Excel signs in with Microsoft through an app registration you own. It is free and takes about five minutes.

::note
Already set up the [Outlook](/plugins/outlook/) or [Outlook Calendar](/plugins/outlook-calendar/) plugin? You can use the same app registration, with the same client ID and client secret. Start at step 6.
::

::steps

:::step{title="Register an app"}
Open the [Microsoft Entra admin center](https://entra.microsoft.com) and sign in. Go to **Entra ID**, then **App registrations**, and choose **New registration**.
:::

:::step{title="Name it and choose who can sign in"}
Enter a **Name**, such as `ChainOS`. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.
:::

:::step{title="Add the redirect URI"}
Open the install dialog first, as in step 6, and copy its **Redirect URI**. It is your ChainOS address followed by `/api/plugins/oauth/callback`. Back in Entra, under **Redirect URI (optional)**, choose the platform **Web**, paste the URI and choose **Register**.
:::

:::step{title="Copy the client ID"}
The app's **Overview** page shows **Application (client) ID**. Copy it.
:::

:::step{title="Create a client secret"}
In the app's menu, choose **Certificates & secrets**, then **New client secret**. Enter a description, pick how long it lasts and choose **Add**. Copy the **Value** right away.

::::danger
Microsoft shows the secret **Value** only once. The **Secret ID** next to it does not work.
::::

::::caution
Client secrets expire, after 24 months at most. When one does, create a new secret and add a new install.
::::

:::

:::step{title="Add the plugin in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Microsoft Excel**. Paste the **Application (client) ID** into **Client ID** and the secret **Value** into **Client secret**.
:::

:::step{title="Connect"}
Choose **Connect with Microsoft**, sign in with a work or school account and accept the permissions it lists.

::::note
A work or school tenant can require an administrator to approve the app first. If Microsoft says **Need admin approval**, send your administrator the app's name. If ChainOS says Microsoft did not return a refresh token, open [myapps.microsoft.com](https://myapps.microsoft.com), remove the app, then connect again.
::::

:::

::

The default scope is `Files.ReadWrite`, which covers the triggers and every node for the files in the account's own OneDrive. `offline_access` and `User.Read` are always added. Turn on **Use custom scopes** and ask for `Files.ReadWrite.All` to also open workbooks that other people shared with the account.

## Choose a workbook

Every node takes a **Workbook**, in one of three ways:

- **A path** in the account's OneDrive, such as `/Reports/Budget.xlsx`.
- **A sharing link**, copied with **Share**, then **Copy link** in Excel or OneDrive.
- **An ID**, as **List Workbooks** returns it.

**Worksheet** is the name of a tab. Leave it empty to use the first one.

## Triggers

Both triggers are [polling triggers](/guides/workflows/triggers/#polling-triggers). ChainOS reads the workbook every 5 minutes, or as often as **Check every** says.

| Trigger           | Starts a workflow when                        |
| ----------------- | --------------------------------------------- |
| **New Row**       | A row is added below the rows of a worksheet. |
| **New Table Row** | A row is added to the end of an Excel table.  |

Each new row starts one run, with the row as `trigger`:

```json
{ "Name": "Ada", "Email": "ada@example.com", "Status": "Paid", "rowNumber": 14 }
```

- Only rows added at the end are noticed. A row inserted in the middle, or a change to an existing row, starts nothing.
- A row is picked up as soon as one of its cells has a value, so a row that someone is still typing can arrive half filled. Let people fill rows in through a form, or add a [Wait](/guides/nodes/logic/#wait) node before reading the row again with **Get Rows**.
- After rows are deleted, the trigger counts from the new last row.

## Actions

| Node                       | What it does                                                                            |
| -------------------------- | --------------------------------------------------------------------------------------- |
| **List Workbooks**         | Finds the workbooks in OneDrive, all of them or the ones a search finds.                |
| **List Worksheets**        | Lists the worksheets of a workbook.                                                     |
| **Get Range**              | Reads the cells of a range, or of everything that is filled in.                         |
| **Update Range**           | Writes a block of cells, starting at the cell you choose.                               |
| **Get Rows**               | Reads every row of a worksheet, or the rows that match filters.                         |
| **Append Row**             | Adds one or more rows below the last filled row of a worksheet.                         |
| **Update Row**             | Changes the rows that match a column value or a row number.                             |
| **Append or Update Row**   | Updates the rows that match a column value, or adds them if none do.                    |
| **Clear**                  | Empties a whole worksheet, the rows under the header, some rows or columns, or a range. |
| **Delete Rows or Columns** | Removes rows or columns. The cells after them move up or left.                          |
| **Create Worksheet**       | Adds a worksheet to a workbook, with optional column names.                             |
| **List Tables**            | Lists the tables of a workbook or of one worksheet.                                     |
| **Get Table Rows**         | Reads every row of a table, or the rows that match filters.                             |
| **Add Table Row**          | Adds one or more rows to the end of a table.                                            |
| **Create Table**           | Turns a range of a worksheet into a table.                                              |

### Rows

Get Rows, Append Row, Update Row and Append or Update Row return rows as objects. Each one has a key for every column of the header row, plus `rowNumber`, the row it sits on:

```json
{
  "rows": [{ "Name": "Ada", "Email": "ada@example.com", "Status": "Paid", "rowNumber": 2 }],
  "count": 1
}
```

**Header row** is `1` by default. Data starts on the row below it.

`rowNumber` is always the row's place in the worksheet. A column of your own called `rowNumber` comes back as `rowNumber_column`, and you write to it under that name.

### Values

The nodes that write rows take their values in one of two ways:

- **Set each column**: pairs of a column name and its value.
- **From JSON**: an object whose keys are column names, or a list of objects to write several rows at once.

**Columns not in the worksheet** decides what happens to a key with no matching column: add it as a new column (the default), leave it out, or stop with an error.

Excel reads every value as if you typed it into a cell, so `3.5` becomes a number, `2026-01-31` a date and a formula you write in the node, such as `=SUM(A:A)`, a formula. A formula that comes from data, such as a form answer, is kept as text, because it could pull other data into the workbook. So a formula only runs when you typed its leading `=`, `+` or `-` yourself, and every value filled in by `{{ }}` is empty, a number, `true` or `false`, or sits inside double quotes you wrote and has no double quote of its own. Set **Formulas** to **From data too** only when you trust where the data comes from.

### Update Row

**Find rows by** is one of:

- **A column value**: every row whose value in **Column to match on** equals the value you give for that column is updated.
- **Row number**: the row named by `rowNumber` in the values, as Get Rows returns it.

Only the columns you give are written. The other cells of the row keep their values. The output adds `unmatched`, the number of given rows that found no row to update.

**Append or Update Row** matches on a column value in the same way. Rows that match are updated, and the rest are added at the end. Its output has `updated` and `appended` counts.

### Get Rows and Get Table Rows

| Field               | Notes                                                                            |
| ------------------- | -------------------------------------------------------------------------------- |
| **Filters**         | Optional pairs of a column and a value. A row matches when the values are equal. |
| **Rows must match** | **Every filter** or **Any filter**.                                              |
| **Return**          | **All matching rows** or **The first matching row**.                             |
| **Values as**       | **Shown in the worksheet**, **Unformatted values** or **Formulas**.              |

Empty rows are left out.

### Ranges

**Get Range** returns the cells as a list of rows. Leave **Range** empty to read every cell that is filled in.

```json
{
  "worksheet": "Sheet1",
  "address": "Sheet1!A1:B2",
  "values": [
    ["Name", "Plan"],
    ["Ada", "Pro"]
  ],
  "rowCount": 2,
  "columnCount": 2
}
```

**Update Range** takes the **Start cell** and the **Values** as a list of rows. The values fill the cells to the right of the start cell and below it. A `null` leaves that cell as it is.

```json
[
  ["Ada", 3],
  ["Grace", null]
]
```

### Tables

An Excel table is a range you turned into a table with **Insert**, then **Table**, or with **Create Table**. **Table** takes its name, such as `Orders`, or its ID.

**Get Table Rows** returns rows keyed by the table's column names. Each row has `index`, its position in the table starting at 0, and `rowNumber`, the row it sits on in the worksheet.

**Add Table Row** takes its values like Append Row. A key that is not a column of the table stops the node with an error, unless you choose to leave such keys out.

## Good to know

- Prefer **Add Table Row** over **Append Row** when several runs can add rows at the same time. Excel adds a table row in one step. Append Row first reads where the worksheet ends, so two runs at the same moment can write to the same row.
- **Clear** only removes values. Formatting stays.
- **Delete Rows or Columns** removes them for good. Use the workbook's version history in OneDrive to get them back. The plugin cannot delete a worksheet, a table or a workbook, and it cannot create a workbook.
- A workbook that is open in the Excel desktop app without **AutoSave** is locked, and the nodes that write to it fail until it is closed.
- Only `.xlsx` workbooks work. Convert an `.xls` or `.csv` file in Excel first.
- The first node of a run that touches a large workbook can take several seconds, because Excel has to open it.
