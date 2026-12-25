---
title: PostgreSQL
description: Read and change rows in a PostgreSQL database, and start runs from new rows.
---

The PostgreSQL plugin connects to your own database. It runs SQL, reads, adds, changes and deletes rows, and starts runs when rows are added or changed.

## Set up

::steps

:::step{title="Create a database user"}
Make a user for ChainOS and grant it only the tables and actions your workflows need.
:::

:::step{title="Allow the connection"}
The database has to accept connections from your ChainOS server. A database on `localhost` or a private network needs a self-hosted server with `ALLOW_PRIVATE_NETWORK` turned on. See [Configuration](/self-hosted/configuration/#private-network).
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **PostgreSQL**. Enter the connection, choose **Test**, then **Add plugin**.
:::

::

Fill in either the connection string or the separate fields.

| Field                 | Notes                                                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Connection string** | Such as `postgresql://user:password@host:5432/database`. Percent-encode special characters in the password.                      |
| **Host**              | Used when there is no connection string.                                                                                         |
| **Port**              | 5432 when empty.                                                                                                                 |
| **Database**          | The user's name when empty.                                                                                                      |
| **User**              | The database user.                                                                                                               |
| **Password**          | The user's password.                                                                                                             |
| **SSL mode**          | **Disable**, **Require** or **Verify full**. When left on default, `sslmode` from the connection string is used, or **Require**. |

**Require** encrypts the connection without checking the server's certificate. **Verify full** also checks the certificate and the host name.

On Supabase, use the **Session pooler** connection string from **Connect** (`aws-0-<region>.pooler.supabase.com`). The direct `db.<project>.supabase.co` host only has an IPv6 address, which many servers and Docker networks cannot reach.

## Triggers

Triggers check the table on a timer. The first check records where the table ends, so rows already there do not start runs. Each new row starts one run, up to 20 per check, and the rest follow on later checks.

| Node            | Starts a run when          |
| --------------- | -------------------------- |
| **New Row**     | A row is added.            |
| **Updated Row** | A row is added or changed. |

| Field                                          | Notes                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Table**                                      | Such as `users` or `public.users`.                                                          |
| **Increasing column** or **Updated at column** | A serial ID or `created_at` for new rows. A timestamp set on every change for updated rows. |
| **Unique column**                              | Optional. Tells apart rows with the same value. The primary key is used when empty.         |
| **Check every**                                | From 1 minute to 1 hour.                                                                    |

PostgreSQL does not set `updated_at` by itself. Set it in your app or with a database trigger.

A row whose value is lower than one already seen is not picked up. This can happen when a long transaction commits after a later one.

## Actions

| Node               | What it does                                          |
| ------------------ | ----------------------------------------------------- |
| **Execute Query**  | Runs one SQL statement with parameters.               |
| **Select Rows**    | Reads rows that match your conditions.                |
| **Insert Rows**    | Adds rows, and can update or skip ones already there. |
| **Update Rows**    | Changes the rows that match your conditions.          |
| **Delete Rows**    | Deletes the rows that match your conditions.          |
| **List Tables**    | Lists the tables and views.                           |
| **Describe Table** | Lists a table's columns, types and primary key.       |

Table and column names are case sensitive, so write them as they are in the database. Quote a name that holds a dot, such as `"2026.q1"`.

A query is stopped after 30 seconds, or up to 120 with **Timeout in seconds** on Execute Query. At most 1000 rows and 5 MB come back. When there were more rows, `truncated` is `true`.

### Execute Query

Write `$1`, `$2` in the SQL and pass the values in **Parameters**, as a JSON array or as numbered values. `{{ }}` values are not allowed in the SQL itself, because a value could then change what the statement does. A parameter holding a JSON object or array as text is stored in a `json` or `jsonb` column as that object or array. To store the text itself as a JSON string, write `to_jsonb($1::text)`.

```sql
select * from users where plan = $1 and created_at > $2
```

```json
["pro", "{{ trigger.since }}"]
```

Each query runs in its own transaction, so statements that cannot run in one, such as `VACUUM`, fail.

```json
{
  "rows": [{ "id": 42, "email": "jane.doe@example.com" }],
  "rowCount": 1,
  "fields": [
    { "name": "id", "type": "int4" },
    { "name": "email", "type": "text" }
  ],
  "truncated": false
}
```

Large numbers (`bigint` and `numeric`), dates and timestamps come back as text, so nothing is rounded.

### Select Rows

**Where** keeps the rows that match every condition. A condition whose value is `{{ null }}` matches `NULL`. **Limit** is 100 by default.

### Insert Rows

**Rows** takes one object or a list of them, keyed by column name. A column left out of a row gets its default. An object or list is stored as JSON in a `json` column and as an array in an array column.

**On conflict** can **Fail**, **Skip the row** or **Update the row**. Updating needs **Conflict columns** with a unique constraint, and every row needs the same columns.

### Update Rows and Delete Rows

Both need at least one condition and refuse one without a value, so a missing value never changes a whole table. Both return the affected rows. For anything else, use Execute Query.
