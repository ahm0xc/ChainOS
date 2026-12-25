---
title: Dropbox
description: Watch, read, upload, organize and share files in Dropbox.
---

The Dropbox plugin works with the files and folders of a Dropbox account. It can start a workflow when files change, and it can list, search, download, upload, move and share them.

## Set up

Dropbox signs in through an app you own. It is free and takes about five minutes.

::steps

:::step{title="Create a Dropbox app"}
Open the [Dropbox App Console](https://www.dropbox.com/developers/apps) and choose **Create app**. Choose **Scoped access**, then **Full Dropbox**, enter a name such as `ChainOS` and choose **Create app**.

::::note
**App folder** also works. The plugin then only sees one folder, `Apps/<your app name>`, and every path is inside it.
::::

:::

:::step{title="Turn on the permissions"}
Open the app's **Permissions** tab, tick these and choose **Submit**:

- `account_info.read`
- `files.metadata.read`
- `files.content.read`
- `files.content.write`
- `sharing.read`
- `sharing.write`

::::caution
Do this before you connect. A permission you tick later only counts after you choose **Reconnect** on the installed plugin.
::::

:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Dropbox**. Keep the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Dropbox"}
On the app's **Settings** tab, under **OAuth 2**, paste the **Redirect URI** into **Redirect URIs** and choose **Add**.
:::

:::step{title="Paste the app key and secret"}
The **Settings** tab shows the **App key**. Choose **Show** next to **App secret**. Paste both into the dialog.
:::

:::step{title="Connect"}
Choose **Connect with Dropbox**, sign in and choose **Allow**.

::::note
A new app is in development mode, which is enough for your own account and up to 500 others. You do not need to apply for production.
::::

:::

::

The default scopes are the five `files` and `sharing` permissions above, which cover every node. `account_info.read` is always added. Turn on **Use custom scopes** to ask for fewer, for example only `files.metadata.read` and `files.content.read` for a read-only install. A node whose scope you left out fails with a message when it runs.

### Set up the trigger

Do this only for the **Files Changed** trigger. Dropbox must be able to reach your ChainOS [public address](/self-hosted/public-address/). If it cannot, use **List Changes** on a schedule, which needs no webhook.

::steps

:::step{title="Start the trigger"}
Add a **Files Changed** trigger to a workflow, pick the Dropbox install, then publish the workflow and turn it on. Copy the trigger's **Production URL**.
:::

:::step{title="Add the webhook in Dropbox"}
On the app's **Settings** tab, under **Webhooks**, paste the URL into **Webhook URIs** and choose **Add**. Dropbox checks the address right away, and its status turns to **Enabled**.
:::

::

::::caution
Dropbox only accepts the URL while the workflow is published and on. If the status says the check failed, turn the workflow on and add the URL again.
::::

## Trigger: Files Changed

Starts a workflow when something is added, changed or deleted in the Dropbox account. See [Set up the trigger](#set-up-the-trigger).

Dropbox only says that the account changed, not which files. Put a **List Changes** node right after the trigger to get them.

```json
{
  "accounts": ["dbid:AAH4f99T0taONIb-OurWxbNQ6ywGRopQngc"],
  "count": 1,
  "payload": {}
}
```

The request is checked against the app secret of the install, so only Dropbox can start the workflow.

## Actions

| Node                   | What it does                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| **List Changes**       | Returns what was added, changed or deleted since the node last ran. |
| **List Folder**        | Lists the files and folders inside a folder.                        |
| **Search Files**       | Finds files and folders by name or content.                         |
| **Get File**           | Reads the details of a file or folder.                              |
| **Download File**      | Downloads a file, or exports a Dropbox Paper doc.                   |
| **Upload File**        | Uploads text or a file value to a folder.                           |
| **Create Folder**      | Creates a folder, or returns it when it is already there.           |
| **Copy File**          | Copies a file or folder.                                            |
| **Move File**          | Moves a file or folder, renames it, or both.                        |
| **Delete File**        | Deletes a file or folder.                                           |
| **Share File**         | Gets a shared link, lists the links, or removes one.                |
| **Get Temporary Link** | Gets a direct link to a file's content that works for four hours.   |
| **Save URL**           | Has Dropbox download a URL straight into a folder.                  |
| **Get Account**        | Reads the account and how much of its storage is used.              |

### Paths

A file or folder is named by its path, such as `/Reports/2026/summary.pdf`. Paths are not case sensitive. A field that takes a path also accepts the `id` that another Dropbox node returned, such as `id:a4ayc_80_OEAAAAAAAAAXw`. An id keeps working after the file is renamed or moved.

Leave a **Folder** field empty for the top of the Dropbox.

Every node that returns a file or folder returns it in this form:

```json
{
  "id": "id:a4ayc_80_OEAAAAAAAAAXw",
  "name": "summary.pdf",
  "type": "file",
  "isFolder": false,
  "path": "/Reports/2026/summary.pdf",
  "pathLower": "/reports/2026/summary.pdf",
  "parentPath": "/Reports/2026",
  "size": 48213,
  "rev": "015f9a2c3b4d5e0000000123456",
  "contentHash": "...",
  "clientModified": "2026-01-15T09:30:00Z",
  "serverModified": "2026-01-15T09:30:05Z",
  "isDownloadable": true
}
```

`type` is `file`, `folder` or `deleted`.

### List Changes

| Field                | Notes                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------- |
| **Folder**           | The folder to watch. Leave empty for the whole Dropbox.                                  |
| **Subfolders**       | **Include** by default.                                                                  |
| **Return**           | New and changed files, files and folders, or everything with deletions.                  |
| **On the first run** | **Start watching, and return nothing**, or **Return what is already in the folder**.     |
| **Max changes**      | 100 by default and 1000 at most. The rest waits for the next run, and `hasMore` says so. |

The node remembers where it stopped, so each change comes back once. The first run only starts watching, unless you set it to return what is already there.

```json
{
  "changes": [
    { "id": "...", "name": "summary.pdf", "type": "file", "path": "/Reports/2026/summary.pdf" }
  ],
  "count": 1,
  "hasMore": false,
  "started": false
}
```

To handle each new file, connect a [Loop](/general/nodes/logic/) over `changes`, and pass `path` or `id` to **Download File**.

There are two ways to run it:

- After a **Files Changed** trigger, to react within seconds.
- After a [Schedule Trigger](/general/workflows/triggers/#schedule-trigger), to check on a timer. This needs no webhook, so it also works when Dropbox cannot reach your server.

Good to know:

- The position is kept per workflow and node. Two **List Changes** nodes each get every change, and so does a duplicated workflow.
- Running the node in the editor moves its position forward too, so the live workflow does not see those changes again.
- Changing **Folder** or **Subfolders** starts watching again.
- Dropbox can notify several times in a row. A run with no new changes returns `count` 0, so add an [If](/general/nodes/logic/) node when later steps should be skipped.

### Download File

| Field                    | Notes                                                          |
| ------------------------ | -------------------------------------------------------------- |
| **File path**            | The path or the id of the file.                                |
| **Return**               | **A file** to pass on to another node, or **Text** to read it. |
| **Export Paper docs as** | **Automatic**, **Markdown**, **HTML** or **Plain text**.       |

```json
{
  "id": "...",
  "name": "summary.pdf",
  "path": "/Reports/2026/summary.pdf",
  "mimeType": "application/pdf",
  "size": 48213,
  "file": {}
}
```

With **Return** set to **Text**, the output has `text` in place of `file`. Dropbox does not store a media type, so `mimeType` is worked out from the file name.

### Upload File

| Field                  | Notes                                                                |
| ---------------------- | -------------------------------------------------------------------- |
| **Folder**             | Where the file goes. Folders that are missing are created.           |
| **File name**          | Optional when the content is a file value that already has a name.   |
| **Content**            | Text, or a file value from another node.                             |
| **If the file exists** | **Keep both, and add a number to the name**, **Replace it** or stop. |

To copy a file from another node into Dropbox, pass the file value as **Content**:

```text
{{ nodes.drive_download_1.file }}
```

### Copy File and Move File

**Destination folder** and **New name** are both optional. Leave the folder empty to stay in the same folder, and use `/` for the top of the Dropbox. Leave the name empty to keep it. **Move File** with only a new name renames the file.

### Share File

**Action** is one of: Get a link, List links, Remove a link.

**Get a link** returns the link the file already has when there is one, with `created` set to `false`. The existing link has to match the audience you asked for, and the expiry when you set **Expires**. Otherwise the node fails, so remove that link first or change the fields to match it. `directUrl` is the same link set to download the file instead of showing a preview page.

```json
{
  "url": "https://www.dropbox.com/scl/fi/.../summary.pdf?rlkey=...&dl=0",
  "directUrl": "https://www.dropbox.com/scl/fi/.../summary.pdf?rlkey=...&dl=1",
  "name": "summary.pdf",
  "visibility": "public",
  "expires": null,
  "created": true
}
```

**Expires** needs a paid Dropbox plan.

### Get Temporary Link

Returns `{ link, file }`. The link opens the content itself, with no sign-in and no preview page, and stops working after four hours. Use it to hand a file to another service, such as an AI model or a transcription node, without sharing the file and without downloading it first.

### Save URL

Dropbox fetches the URL itself, so the file never passes through your server and can be larger than a node can hold.

| Field         | Notes                                                          |
| ------------- | -------------------------------------------------------------- |
| **URL**       | The address of the file.                                       |
| **Folder**    | Where the file goes.                                           |
| **File name** | Optional. Taken from the end of the URL when left empty.       |
| **Wait**      | How many seconds to wait for Dropbox to finish. 60 by default. |

The result is `{ completed, jobId, file }`. When Dropbox needs longer than the wait, `completed` is `false` and `file` is empty, and Dropbox carries on in the background.

## Good to know

- A file can be up to 5 MB, or much larger when the server keeps files on disk or in a bucket. See [Limits](/general/reference/limits/#files). A large upload is sent in parts.
- Text content, and a file downloaded as text, can be up to 5 MB.
- **Search Files** returns 10 results by default and 100 at most. Searching inside files needs a paid Dropbox plan.
- **Delete File** is not a permanent delete. Dropbox keeps deleted files for 30 days or longer, depending on the plan, and they can be restored on dropbox.com.
- Files in the team space of a Dropbox team account are not reachable. The plugin works in the member's own folder.
- A Dropbox connection does not expire. It ends when you disconnect the app under **Apps** in your Dropbox account settings.
