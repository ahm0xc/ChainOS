---
title: Google Docs
description: Create, read and edit Google Docs, and fill in templates.
---

The Google Docs plugin creates documents, reads them as text, adds and replaces text, and makes new documents from a template with placeholders.

## Set up

Google Docs signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scopes are `https://www.googleapis.com/auth/documents` and `https://www.googleapis.com/auth/drive`. The Drive scope is what lets the plugin copy a template, export a document, find documents and watch for new or changed ones. See [Without the Drive scope](#without-the-drive-scope) if you would rather not grant it.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Google Docs API and the Google Drive API"}
Open the [Google Docs API page](https://console.cloud.google.com/apis/library/docs.googleapis.com) in the project that holds your OAuth client and choose **Enable**. Do the same on the [Google Drive API page](https://console.cloud.google.com/apis/library/drive.googleapis.com).
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Google Docs**. Keep the dialog open, since it shows the **Redirect URI**.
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
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

### Without the Drive scope

To give the plugin access to documents only, remove `https://www.googleapis.com/auth/drive` from the scopes in the install dialog before you connect. These nodes then work: **Create Document** without a folder, **Get Document**, **Append Text**, **Insert Text**, **Find and Replace**, **Insert Image** and **Update Document**. The rest stop with a message that asks for the Drive scope.

## Triggers

| Node                 | Starts the workflow when |
| -------------------- | ------------------------ |
| **New Document**     | A Google Doc is created. |
| **Document Updated** | A Google Doc changes.    |

Google Docs cannot call a webhook, so both are [polling triggers](/guides/workflows/triggers/#polling-triggers). **Check every** sets how often ChainOS looks, from 1 to 60 minutes.

Each run gets the document as `trigger`:

```json
{
  "documentId": "1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4",
  "title": "Offer letter for Jane Doe",
  "url": "https://docs.google.com/document/d/1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4/edit",
  "createdTime": "2026-01-12T09:30:00.000Z",
  "modifiedTime": "2026-01-14T16:05:00.000Z",
  "owners": ["jane.doe@example.com"],
  "modifiedBy": "john.smith@example.com"
}
```

The trigger does not carry the text. Add a **Get Document** node with `{{ trigger.documentId }}` to read it.

- **Folder** limits either trigger to documents directly inside one Drive folder. Documents in its subfolders are not included.
- **Document Updated** can watch one **Document** instead of all of them.
- **Document Updated** also starts for a document that was just created, and it starts again on every check while someone keeps editing. A longer **Check every** gives fewer runs for one editing session.
- Documents created or changed while the workflow is off are skipped.

## Actions

| Node                              | What it does                                                    |
| --------------------------------- | --------------------------------------------------------------- |
| **Create Document**               | Creates a document, with optional text and folder.              |
| **Get Document**                  | Reads a document as plain text, with its paragraphs and tables. |
| **Find Documents**                | Searches Drive for documents by name.                           |
| **Append Text**                   | Adds text at the end of a document.                             |
| **Insert Text**                   | Puts text at an index inside a document.                        |
| **Find and Replace**              | Replaces every occurrence of a piece of text.                   |
| **Insert Image**                  | Adds an image from a public link.                               |
| **Create Document from Template** | Copies a template and fills in its placeholders.                |
| **Export Document**               | Downloads a document as PDF, Word, text, Markdown or HTML.      |
| **Update Document**               | Sends your own Google Docs API requests.                        |

Every node takes the **Document** as a link or an id. **Tab** is the name or the id of a tab. Leave it empty to use the tab in the link, or the first tab when the link names none.

### Get Document

```json
{
  "documentId": "1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4",
  "title": "Offer letter for Jane Doe",
  "url": "https://docs.google.com/document/d/1mN8dQ2vXkR7pLtYw3ZbCe5FgHj9KsUa0oPiTrEyWq4/edit",
  "revisionId": "ALBJ4LsuW1xCkT0gZ3vP",
  "tabId": "t.0",
  "tabTitle": "Tab 1",
  "text": "Offer letter\nDear Jane,\n",
  "endIndex": 25,
  "paragraphs": [
    {
      "text": "Offer letter",
      "style": "TITLE",
      "startIndex": 1,
      "endIndex": 14,
      "listItem": false
    },
    {
      "text": "Dear Jane,",
      "style": "NORMAL_TEXT",
      "startIndex": 14,
      "endIndex": 25,
      "listItem": false
    }
  ],
  "tables": [],
  "tabs": [{ "tabId": "t.0", "title": "Tab 1", "index": 0, "parentTabId": null }]
}
```

- `text` is the whole tab as plain text. In a table, cells are separated by tabs and rows by line breaks.
- `paragraphs` lists the paragraphs outside tables. `style` is the named style, such as `NORMAL_TEXT`, `TITLE` or `HEADING_1`, so you can pick out the headings.
- `tables` gives each table as `rows`, a list of rows that each hold the text of their cells.
- `startIndex` and `endIndex` are the positions that **Insert Text** and **Update Document** work with.
- **Full document JSON** adds `document`, the response of the Google Docs API with every style and position. It can be large.

Headers, footers and footnotes are not part of `text`.

### Append Text and Insert Text

**Append Text** adds text at the end. **Start** is **On a new line** by default. **Style** sets the paragraph style of the added text, such as **Heading 2**. Left on **Same as the text before it**, the text takes the style of the last paragraph.

**Insert Text** puts text at an **Index**. `1` is the start of the document, and the index has to be below the `endIndex` that Get Document returns. To insert before a paragraph, use its `startIndex`.

Both nodes add plain text. A line break in the text starts a new paragraph.

### Find and Replace

Replaces every occurrence of **Find** with **Replace with** and returns `occurrencesChanged`, which is `0` when nothing matched. Leave **Replace with** empty to remove the text. It looks in every tab unless you name one.

**Find as** can be **Regular expression**, which hands **Find** to Google as a regular expression.

### Create Document from Template

Makes a copy of the **Template** called **Title**, then replaces the placeholders in the copy. The template is not changed.

Write placeholders in the template in one style, such as `{{name}}`, and choose that style under **Placeholders look like**. Then give only the names:

| Placeholder  | Value                          |
| ------------ | ------------------------------ |
| `name`       | `{{ trigger.body.name }}`      |
| `start_date` | `{{ trigger.body.startDate }}` |

Or set **Values** to **From JSON** and pass an object whose keys are the names:

```text
{{ trigger.body }}
```

The output has `occurrencesChanged`, and `missing`, the names that were not found in the template. Placeholders are matched exactly, so `{{name}}` in the template does not match `{{ name }}` with spaces.

::::note
Type each placeholder in one go. A placeholder that is partly bold, or that Docs split with a suggestion or a spelling correction, may not be found.
::::

### Export Document

Returns the document as a `file` you can pass on, for example as an email attachment or to an upload node. **File name** is the title of the document unless you set one, and the extension is added for you. Google exports at most 10 MB.

A common chain is **Create Document from Template**, then **Export Document** as PDF with `{{ nodes.template.output.documentId }}`, then an email node.

### Update Document

For anything the other nodes do not cover, such as tables, page breaks, bullets and text styles. **Requests** is the `requests` list of a [documents.batchUpdate](https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/batchUpdate) call:

```json
[
  { "insertPageBreak": { "endOfSegmentLocation": {} } },
  { "insertText": { "text": "Appendix\n", "endOfSegmentLocation": {} } }
]
```

The requests are applied in order, and together or not at all. The output has `replies`, one for each request.

## Good to know

- The plugin works with Google Docs only. A Word file stored in Drive has to be saved as a Google Doc first.
- **Insert Image** needs a public link to a PNG, JPEG or GIF, because Google fetches the image itself. **Width** and **Height** are in points, 72 to an inch.
- **Folder** on Create Document and Create Document from Template takes a Drive folder link or id. Without it the document lands in My Drive.
- To move, share, rename or delete a document, use the [Google Drive](/plugins/google-drive/) plugin with the `documentId` as the file id.
