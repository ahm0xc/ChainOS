---
title: Airtable
description: Read, search and change Airtable records, and react to new and changed ones.
---

The Airtable plugin works with the records in your bases. It can list, search, create, update, upsert and delete them, and it can start a workflow when a record is added or changed.

## Set up

::steps

:::step{title="Create a token"}
Open [airtable.com/create/tokens](https://airtable.com/create/tokens), choose **Create new token** and give it a name such as `ChainOS`.
:::

:::step{title="Add its scopes"}
Add `data.records:read` to read records and use the triggers, `data.records:write` to change records, and `schema.bases:read` for **List Bases** and **Get Base Schema**.
:::

:::step{title="Give it access"}
Under **Access**, add each base your workflows use. Then create the token and copy it. Airtable shows it only once.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Airtable**. Paste the token into **Personal access token**, choose **Test**, then **Add plugin**.
:::

::

## Base and table

**Base** takes the base ID, which starts with `app`, or a link copied from the browser. **Table** takes the table name or ID. Leave **Table** empty when the link in **Base** already points to the table.

## Triggers

| Node               | Starts the workflow when                  |
| ------------------ | ----------------------------------------- |
| **New Record**     | A record is added to the table.           |
| **Record Updated** | A record in the table is added or edited. |

Both check Airtable on a timer, every 5 minutes unless **Check every** says otherwise. See [polling triggers](/general/workflows/triggers/#polling-triggers). Every check counts towards the API calls of your Airtable plan.

You can narrow either trigger with a **View** or a **Filter formula**. A record that was added before the last one seen, and only later starts to match, does not start **New Record**.

**New Record** reads up to 500 records at a time. When more are waiting, such as after a large import, it works through them in shorter stretches of time, so their runs can take several checks to start.

**Record Updated** needs a field of the type **Last modified time** in the table, with **Include time** turned on. Put its name in **Last modified time field**.

```json
{
  "id": "recA1b2C3d4E5f6G7",
  "createdTime": "2026-01-15T09:30:00.000Z",
  "fields": { "Name": "Ada Lovelace", "Email": "ada@example.com" }
}
```

## Actions

| Node                | What it does                                                      |
| ------------------- | ----------------------------------------------------------------- |
| **List Records**    | Gets records, filtered by a view or formula and sorted.           |
| **Get Record**      | Gets one record by its ID.                                        |
| **Search Records**  | Finds records where a field is, or contains, a value.             |
| **Create Records**  | Adds one or more records.                                         |
| **Update Records**  | Changes fields of records by ID. Other fields are kept.           |
| **Upsert Records**  | Updates the records that match on some fields, and adds the rest. |
| **Delete Records**  | Deletes records by ID.                                            |
| **List Bases**      | Lists the bases the token can access.                             |
| **Get Base Schema** | Lists the tables, fields and views of a base.                     |

### Reading records

**List Records** and **Search Records** return `{ records, count, hasMore }`. **Most results** is 100 by default and 10000 at most. Airtable leaves empty fields out of `fields`.

Use **Search Records** to match a value that comes from earlier in the workflow. It escapes the value, so quotes in it cannot change the formula. An expression typed into **Filter formula** is inserted as it is.

### Writing records

Choose **Set each field** for one record, or **From JSON** for one object or a list of objects:

```json
[
  { "Name": "Ada", "Email": "ada@example.com" },
  { "Name": "Grace", "Email": "grace@example.com" }
]
```

For **Update Records** with several records, give each one as `{ "id": "rec…", "fields": { … } }` and leave **Record ID** empty.

Turn on **Convert values** to let Airtable turn text into numbers, dates, select options and linked records.

Airtable takes 10 records in a request, so longer lists are sent in several. If one fails, the error says how many records were already saved or deleted.

## Rate limits

Airtable allows 5 requests a second for each base. ChainOS spaces out its requests, and when Airtable answers that there were too many, it waits 30 seconds and tries again.
