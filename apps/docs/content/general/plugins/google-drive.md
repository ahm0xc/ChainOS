---
title: Google Drive
description: Search, read, upload, organize and share files in Google Drive.
---

The Google Drive plugin works with the files and folders of a Google account, including shared drives.

## Set up

Google Drive signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scope is `https://www.googleapis.com/auth/drive`, which gives full access to the account's Drive.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/general/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Google Drive API"}
Open the [Google Drive API page](https://console.cloud.google.com/apis/library/drive.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Google Drive**. Keep the dialog open, since it shows the **Redirect URI**.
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

| Node                    | What it does                                                     |
| ----------------------- | ---------------------------------------------------------------- |
| **Search Files**        | Finds files with a Drive search query.                           |
| **Get File**            | Reads the details of a file or folder.                           |
| **Download File**       | Downloads a file, or exports a Google Doc, Sheet or Slides file. |
| **Create File**         | Uploads a new file from text or from a file value.               |
| **Update File Content** | Replaces the content of a file.                                  |
| **Create Folder**       | Creates a folder.                                                |
| **Copy File**           | Copies a file.                                                   |
| **Update File**         | Renames, moves, stars or trashes a file.                         |
| **Share File**          | Shares a file, lists who has access, or removes access.          |

Fields that take a file or folder id also accept a Drive link.

### Download File

| Field                      | Notes                                                             |
| -------------------------- | ----------------------------------------------------------------- |
| **File ID**                | The id of the file, or a link to it.                              |
| **Return**                 | **A file** to pass on to another node, or **Text** to read it.    |
| **Export Google files as** | The format for Docs, Sheets and Slides. **Automatic** by default. |

With **Automatic**, Docs and Slides come back as text, Sheets as CSV and Drawings as PNG. You can also pick plain text, Markdown, HTML, CSV, PDF, Word, Excel, PowerPoint, PNG or SVG.

```json
{
  "id": "...",
  "name": "report.pdf",
  "mimeType": "application/pdf",
  "size": 48213,
  "file": {}
}
```

With **Return** set to **Text**, the output has `text` in place of `file`.

### Create File

| Field            | Notes                                                      |
| ---------------- | ---------------------------------------------------------- |
| **File name**    |                                                            |
| **Content**      | Text, or a file value from another node.                   |
| **Content type** | Such as `text/csv`.                                        |
| **Folder ID**    | Optional. The file goes to the top of My Drive without it. |
| **Convert to**   | **Keep as uploaded**, **Google Doc** or **Google Sheet**.  |

To copy a file from one node into Drive, pass the file value as **Content**:

```text
{{ nodes.drive_download_1.file }}
```

### Share File

**Action** is one of: Share with a person, Anyone with the link, List who has access, Remove access.

People can be given **Viewer**, **Commenter** or **Editor** access. A link can only give Viewer or Commenter access.

## Good to know

- A file can be up to 5 MB, or much larger when the server keeps files on disk or in a bucket. See [Limits](/general/reference/limits/#files).
- Text content, and a file downloaded as text, can be up to 5 MB.
- **Update File Content** needs new content. A blank value fails the node instead of emptying the file.
- **Search Files** returns 10 results by default and 100 at most.
- **Move to Trash** is not a permanent delete. Drive empties its trash after 30 days.
