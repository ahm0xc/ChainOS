---
title: MySQL
description: Read and change rows in a MySQL or MariaDB database, and start runs from new rows.
---

The MySQL plugin connects to your own MySQL or MariaDB database. It runs SQL, reads, adds, changes and deletes rows, and starts runs when rows are added or changed.

## Set up

::steps

:::step{title="Create a database user"}
Make a user for ChainOS that may sign in from your ChainOS server, and grant it only the tables and actions your workflows need.
:::

:::step{title="Allow the connection"}
The database has to accept connections from your ChainOS server. A database on `localhost` or a private network needs a self-hosted server with `ALLOW_PRIVATE_NETWORK` turned on. See [Configuration](/self-hosted/configuration/#private-network).
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **MySQL**. Enter the connection, choose **Test**, then **Add plugin**.
:::

::

Fill in either the connection string or the separate fields.

| Field                 | Notes                                                                                                                             |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Connection string** | Such as `mysql://user:password@host:3306/database`. Percent-encode special characters in the password.                            |
| **Host**              | Used when there is no connection string.                                                                                          |
| **Port**              | 3306 when empty.                                                                                                                  |
| **Database**          | Optional. Without one, write table names with their database, such as `app.users`.                                                |
| **User**              | The database user.                                                                                                                |
| **Password**          | The user's password.                                                                                                              |
| **SSL mode**          | **Disable**, **Require** or **Verify full**. When left on default, `ssl-mode` from the connection string is used, or **Require**. |

**Require** encrypts the connection without checking the server's certificate. **Verify full** also checks the certificate and the host name against public certificate authorities, so it does not work with a self-signed certificate. A server with TLS turned off, which is the default on older MariaDB versions, needs **Disable**. With **Disable**, nothing is encrypted, and someone on the network path can read your data and recover the password.

A connection string can set the mode with `ssl-mode` or `sslmode` (`DISABLED`, `PREFERRED`, `REQUIRED`, `VERIFY_CA` or `VERIFY_IDENTITY`), `ssl=true` or `sslaccept=strict`. `PREFERRED` falls back to an unencrypted connection when the server has no TLS.

## Triggers

Triggers check the table on a timer. The first check records where the table ends, so rows already there do not start runs. Each new row starts one run, up to 20 per check, and the rest follow on later checks.

| Node            | Starts a run when          |
| --------------- | -------------------------- |
| **New Row**     | A row is added.            |
| **Updated Row** | A row is added or changed. |

| Field                                          | Notes                                                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Table**                                      | Such as `users` or `app.users`.                                                                        |
| **Increasing column** or **Updated at column** | An `AUTO_INCREMENT` ID or `created_at` for new rows. A timestamp set on every change for updated rows. |
| **Unique column**                              | Optional. Tells apart rows with the same value. The primary key is used when empty.                    |
| **Check every**                                | From 1 minute to 1 hour.                                                                               |

MySQL keeps a timestamp up to date for you when the column is declared with `ON UPDATE CURRENT_TIMESTAMP`:

```sql
alter table users add updated_at timestamp not null default current_timestamp on update current_timestamp
```

A row whose value is lower than one already seen is not picked up. This can happen when a long transaction commits after a later one.

## Actions

| Node               | What it does                                                    |
| ------------------ | --------------------------------------------------------------- |
| **Execute Query**  | Runs one SQL statement with parameters.                         |
| **Select Rows**    | Reads rows that match your conditions.                          |
| **Insert Rows**    | Adds rows, and can update or skip ones already there.           |
| **Update Rows**    | Changes the rows that match your conditions.                    |
| **Delete Rows**    | Deletes the rows that match your conditions.                    |
| **List Tables**    | Lists the tables and views.                                     |
| **Describe Table** | Lists a table's columns, types, primary key and auto increment. |

Write table and column names as they are in the database. Put backticks around a name that holds a dot, such as `` `2026.q1` ``.

A query is stopped after 30 seconds, or up to 120 with **Timeout in seconds** on Execute Query. At most 1000 rows and 5 MB come back. When there were more rows, `truncated` is `true`.

### Execute Query

Write `?` for each value in the SQL and pass the values in **Parameters**, in the same order, as a JSON array or as numbered values. `{{ }}` values are not allowed in the SQL itself, because a value could then change what the statement does. The values are sent to the server apart from the SQL, as a prepared statement.

```sql
select * from users where plan = ? and created_at > ?
```

```json
["pro", "{{ trigger.since }}"]
```

One statement runs at a time. A few statements, such as `USE` and `LOCK TABLES`, cannot take parameters in MySQL. To call a stored procedure, write `call my_procedure(?, ?)`. The rows of its first result come back.

```json
{
  "rows": [{ "id": 42, "email": "jane.doe@example.com" }],
  "rowCount": 1,
  "fields": [
    { "name": "id", "type": "int" },
    { "name": "email", "type": "varchar" }
  ],
  "truncated": false,
  "insertId": null
}
```

After an `INSERT`, `UPDATE` or `DELETE`, `rows` is empty, `rowCount` is the number of rows the statement touched and `insertId` is the `AUTO_INCREMENT` ID of the first row added.

Dates, times and `DECIMAL` values come back as text, and so does a `BIGINT` too large for a number, so nothing is rounded. `TINYINT(1)` comes back as `0` or `1`. Binary values come back as hex text that starts with `0x`. A parameter that is a list or an object is sent as JSON text, which a `JSON` column stores as that list or object.

### Select Rows

**Where** keeps the rows that match every condition. A condition whose value is `{{ null }}` matches `NULL`. **Limit** is 100 by default.

### Insert Rows

**Rows** takes one object or a list of them, keyed by column name. A column left out of a row gets its default. The result is `{ rowCount, insertId }`. MySQL does not return the rows it saved, so read them back with Select Rows when you need them.

**On duplicate key** decides what happens to a row with the same primary key or unique value as one already there. It can **Fail**, **Skip the row** or **Update the row**. Updating needs every row to have the same columns. MySQL counts an updated row twice in `rowCount`, and counts a skipped row once.

### Update Rows and Delete Rows

Both need at least one condition and refuse one without a value, so a missing value never changes a whole table. Both return `{ rowCount }`. For Update Rows it counts the rows that matched, including ones that already had the new values. For anything else, use Execute Query.
