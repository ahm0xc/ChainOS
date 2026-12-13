---
title: Google Drive
description: Search, read, upload, organize and share files in Google Drive.
---

The Google Drive plugin works with the files and folders of a Google account, including shared drives.

## Install

| Install                  | Fields                           |
| ------------------------ | -------------------------------- |
| **Google Drive account** | **Client ID**, **Client secret** |

Drive signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/docs/general/plugins/overview/#google-plugins) and turn on the **Google Drive API**.

The default scope is `https://www.googleapis.com/auth/drive`, which gives full access to the account's Drive.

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

- A file can be up to 5 MB, or much larger when the server keeps files on disk or in a bucket. See [Limits](/docs/general/reference/limits/#files).
- Text content, and a file downloaded as text, can be up to 5 MB.
- **Search Files** returns 10 results by default and 100 at most.
- **Move to Trash** is not a permanent delete. Drive empties its trash after 30 days.
