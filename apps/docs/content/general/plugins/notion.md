---
title: Notion
description: Create and update pages and database entries, read and add blocks, search the workspace, and react to changes.
---

The Notion plugin reads and changes pages, databases and blocks in a Notion workspace, and starts workflows from Notion events.

## Install

Notion has two kinds of install. Actions use the first, and the trigger uses the second.

| Install              | Field                           | Where to find it                                                  |
| -------------------- | ------------------------------- | ----------------------------------------------------------------- |
| **Notion workspace** | **Internal integration secret** | On your internal integration in Notion. Starts with `ntn_`.       |
| **Notion webhook**   | **Verification token**          | Sent by Notion when you create a webhook subscription. See below. |

To create the integration, open Notion's settings, go to **Connections**, choose **Develop or manage integrations** and create an internal integration. Give it these capabilities:

- **Read content**, **Update content** and **Insert content**.
- **Read user information including email addresses**, if your workflows look people up by email.

::caution
An integration only sees pages and databases that are shared with it. Open each one in Notion, choose **•••**, then **Connections**, and add the integration. Pages inside a shared page are shared too.
::

A Notion personal access token also works for most nodes. Notion does not let it read other users, so **Get User**, **Get Many Users** and people given by email need an integration secret.

## Trigger: Notion Event

Starts a workflow when Notion sends an event. Notion only lets you create webhook subscriptions by hand, and each trigger needs its own subscription:

1. Install a **Notion webhook** with the token left empty.
2. Add a **Notion Event** trigger to a workflow, pick that install, then publish the workflow and turn it on.
3. In Notion, open your integration, go to **Webhooks** and create a subscription with the trigger's **Production URL**. Choose the events to send.
4. Notion sends a verification token. It shows up as a run of the workflow, in the trigger's output under `verificationToken`. That run stops after the trigger.
5. Paste the token into Notion's **Verify** dialog.
6. Install a second **Notion webhook** with that token, pick it in the trigger and publish again. The webhook URL stays the same.

Notion must be able to reach your ChainOS [public address](/self-hosted/public-address/).

| Field                  | Notes                                                                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Events**             | Every event in the subscription, Any page event, Page created, Page content or properties changed, Data source events, Database events, Comments, or a list. |
| **Only this database** | Runs only for pages in this database, or for events on the database itself.                                                                                  |

A list of events takes one event type on each line, such as `page.created`. End a line with `.*` for every event of a kind, such as `comment.*`.

```json
{
  "event": "page.properties_updated",
  "id": "...",
  "timestamp": "...",
  "entityId": "...",
  "entityType": "page",
  "workspaceId": "...",
  "workspaceName": "...",
  "subscriptionId": "...",
  "authors": [{ "id": "...", "type": "person" }],
  "attemptNumber": 1,
  "data": { "parent": {}, "updated_properties": [] },
  "payload": {}
}
```

An event says what changed, not the new values. Use **Get Database Page** or **Get Page as Markdown** with `{{ trigger.entityId }}` to read them.

ChainOS checks the signature of every request. Notion can deliver an event twice or out of order. Use `id` to skip repeats.

## Actions

Fields that take a page, block or database accept a link copied from Notion, or the ID.

### Database pages

| Node                        | What it does                                                       |
| --------------------------- | ------------------------------------------------------------------ |
| **Create Database Page**    | Adds an entry to a database, with properties, content and an icon. |
| **Get Database Page**       | Reads one entry, and can download the files in its properties.     |
| **Get Many Database Pages** | Lists entries, with filters and sorting.                           |
| **Update Database Page**    | Changes the properties or icon of an entry.                        |

**Properties** takes the property name and its value. ChainOS reads the database's properties to turn the value into the right type:

| Type              | Value                                                                       |
| ----------------- | --------------------------------------------------------------------------- |
| Title, Text       | Text. `**bold**`, `*italic*`, `` `code` `` and `[links](https://...)` work. |
| Number            | A number.                                                                   |
| Select, Status    | The option name.                                                            |
| Multi-select      | Option names separated by commas.                                           |
| Checkbox          | `yes` or `no`.                                                              |
| Date              | `2026-12-31`, `2026-12-31T09:00`, or `start/end` for a range.               |
| Person            | User IDs or emails, separated by commas.                                    |
| Relation          | Page links or IDs, separated by commas.                                     |
| Files             | File links, separated by commas. Use `Name\|https://...` to set a name.     |
| URL, Email, Phone | Text.                                                                       |

An empty value clears the property. For other types, use **Properties (JSON)** with values as the Notion API takes them.

**Get Many Database Pages** filters in one of two ways:

- **Conditions**: the property name, then a condition and a value, such as `equals Done`, `contains urgent`, `> 5`, `before 2026-12-31`, `is empty` or `past week`. Use `created_time` or `last_edited_time` for when entries were made or changed. Choose whether all or any condition must match.
- **Filter (JSON)**: a Notion filter object, with `and` and `or` groups. Use this for formula and rollup properties.

**Sort** takes a property name, or `created_time` or `last_edited_time`, then `ascending` or `descending`.

### Pages

| Node                     | What it does                                                       |
| ------------------------ | ------------------------------------------------------------------ |
| **Create Page**          | Adds a page inside another page, with content and an icon.         |
| **Archive Page**         | Moves a page to the trash. It can be restored from Notion.         |
| **Search Pages**         | Finds pages by title.                                              |
| **Get Page as Markdown** | Reads a page's content as markdown.                                |
| **Update Page Markdown** | Replaces the content, finds and replaces text, or adds to the end. |

### Blocks

| Node                      | What it does                                                 |
| ------------------------- | ------------------------------------------------------------ |
| **Append Blocks**         | Adds blocks at the end, at the start or after a given block. |
| **Get Child Blocks**      | Lists the blocks in a page or block, optionally every level. |
| **Get Block as Markdown** | Reads a block and everything in it as markdown.              |

Content for new pages and blocks can be:

- **Markdown**: headings, lists, to-dos (`- [ ]`), quotes, code blocks, dividers and images (`![](https://...)`).
- **Blocks of one type**: each line becomes a paragraph, heading, toggle, to-do, list item, quote, callout or image. Start a to-do line with `[x]` to tick it.
- **Blocks (JSON)**: a list of Notion block objects.

### Databases and users

| Node                    | What it does                                       |
| ----------------------- | -------------------------------------------------- |
| **Get Database**        | Reads a database and lists its data sources.       |
| **Get Data Source**     | Reads a data source and the type of each property. |
| **Search Data Sources** | Finds databases by title.                          |
| **Get User**            | Reads a person or bot.                             |
| **Get Many Users**      | Lists the people and bots in the workspace.        |

## Good to know

- Most nodes have an **Output** field. **Simplified** gives plain values, such as `{{ nodes.database_page_1.properties.Status }}`. **Everything Notion returns** gives the Notion object unchanged.
- A Notion database can hold more than one data source. When it does, use the data source ID from **Get Database** instead of the database link.
- List nodes return up to **Most results** items, 50 by default and 10000 at most.
- Notion takes up to 100 blocks per request, so longer content is sent in several requests, in order.
- **Download files** downloads files uploaded to Notion. Links to files hosted elsewhere stay links.
- Notion allows about three requests a second. ChainOS waits and tries again when Notion asks it to slow down.
