---
title: Google Sheets
description: Read, add, update and clear rows in Google Sheets spreadsheets.
---

The Google Sheets plugin works with the rows of a spreadsheet. It treats one row of a sheet as the header row and uses its cells as column names.

## Set up

Google Sheets signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scope is `https://www.googleapis.com/auth/spreadsheets`, which gives full access to every spreadsheet the account can open.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/general/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Google Sheets API"}
Open the [Google Sheets API page](https://console.cloud.google.com/apis/library/sheets.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Google Sheets**. Keep the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Google"}
In Google Cloud, open **Google Auth platform**, then **Clients**, and open your client. Under **Authorized redirect URIs**, choose **Add URI**, paste the **Redirect URI** and choose **Save**. Skip this step if an earlier Google plugin already added it. The URI is the same for all of them.
:::

:::step{title="Paste the client"}
Paste the **Client ID** and **Client secret** into the dialog, or choose **Import from** to copy them from a Google plugin you already added.
:::

:::step{title="Connect"}
Choose **Connect with Google**, pick the account and allow the access it asks for.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

::::caution
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/general/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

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

`rowNumber` is always the row's place in the sheet. A column of your own called `rowNumber` comes back as `rowNumber_column`, and you write to it under that name.

### Values

The nodes that write rows take their values in one of two ways:

- **Set each column**: pairs of a column name and its value.
- **From JSON**: an object whose keys are column names, or a list of objects to write several rows at once.

```text
{{ trigger.body.orders }}
```

**Columns not in the sheet** decides what happens to a key with no matching column: add it as a new column (the default), leave it out, or stop with an error.

**Cell format** is **As if typed in Sheets** by default, so `3.5` becomes a number, `2026-01-31` a date and a formula you write in the node, such as `=SUM(A:A)`, a formula. A formula that comes from data, such as a form answer, is kept as text, because it could send the contents of the sheet elsewhere. So a formula only runs when you typed its leading `=`, `+` or `-` yourself, and every value filled in by `{{ }}` is empty, a number, `true` or `false`, or sits inside double quotes you wrote and has no double quote of its own. Choose **As if typed, formulas from data too** only when you trust where the data comes from. **Exactly as given** stores the text as it is.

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
