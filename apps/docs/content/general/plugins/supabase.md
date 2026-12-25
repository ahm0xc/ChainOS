---
title: Supabase
description: Read and write your database, files, users and Edge Functions, and react to changed rows.
---

The Supabase plugin works with one Supabase project: its database, Storage, Auth users and Edge Functions. It can also start a workflow when a row changes.

::caution
The plugin uses a secret or `service_role` key. These keys **bypass Row Level Security**, so every node can read and change all of your data. Check where the values in your filters and rows come from, especially when they come from a webhook or a form.
::

## Set up

::steps

:::step{title="Copy the project URL"}
Open your project in the [Supabase Dashboard](https://supabase.com/dashboard) and choose **Connect**, or **Project Settings** then **Data API**. The URL looks like `https://abcdefgh.supabase.co`. A self-hosted `https` URL works too. A server on a private network also needs ChainOS to allow private network requests.
:::

:::step{title="Copy a secret key"}
Choose **Project Settings**, then **API Keys**, and copy a **secret** key (`sb_secret_...`) or the legacy **service_role** key. A publishable or `anon` key does not work.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Supabase**. Choose **Supabase project**, paste the URL and the key, choose **Test**, then **Add plugin**.
:::

::

## Triggers

| Trigger         | When it runs                                                                |
| --------------- | --------------------------------------------------------------------------- |
| **Row Changed** | Supabase sends a Database Webhook. Runs within moments of the change.       |
| **New Row**     | ChainOS checks a table on a timer. Use it when you cannot set up a webhook. |

### Row Changed

| Field                                           | Notes                                                      |
| ----------------------------------------------- | ---------------------------------------------------------- |
| **Only this table**                             | Optional. `orders` or `public.orders`.                     |
| **Run on inserts**, **updates** and **deletes** | Which changes start the workflow. At least one must be on. |

```json
{
  "type": "UPDATE",
  "table": "orders",
  "schema": "public",
  "record": { "id": 42, "status": "shipped" },
  "old_record": { "id": 42, "status": "paid" }
}
```

`record` is `null` for a delete and `old_record` is `null` for an insert. To react to new sign-ups, send inserts on `auth.users` to this trigger and set **Only this table** to `auth.users`.

### Add the Database Webhook

The trigger uses its own plugin, **Supabase webhook**, which holds a secret that proves a request comes from your project.

::steps

:::step{title="Add the webhook plugin"}
Make up a long random secret of at least 16 characters, for example with `openssl rand -hex 32`. In ChainOS, add a **Supabase** plugin of the type **Supabase webhook** and paste it in.
:::

:::step{title="Copy the trigger's URL"}
Add the **Row Changed** trigger to a workflow, choose that plugin and copy the **Production URL**. Publish the workflow and turn it on.
:::

:::step{title="Create the hook in Supabase"}
Choose **Database**, then **Webhooks**, then **Create a new hook**. Pick the table and the events, choose **HTTP Request**, set the method to **POST** and paste the URL.
:::

:::step{title="Add the secret header"}
Under **HTTP Headers**, add a header named `x-chainos-secret` with your secret as its value, then save.
:::

::

Requests without the right header are refused with status 401.

### New Row

| Field               | Notes                                                                            |
| ------------------- | -------------------------------------------------------------------------------- |
| **Table**           | The table or view to watch.                                                      |
| **Schema**          | `public` by default.                                                             |
| **Ordering column** | A column that only grows for new rows, such as an identity `id` or `created_at`. |
| **Filters**         | Optional. Only rows that match.                                                  |
| **Check every**     | 1, 5, 15, 30 or 60 minutes. Your plan may set a longer minimum.                  |

The first check remembers the newest value and starts no runs. Later checks start one run for each row with a larger value, oldest first. The run's data is the row itself. Do not order by a random ID such as a UUID. Rows with the same value as the last one seen, or saved later with a smaller value, are not picked up.

## Database actions

| Node              | What it does                                         | Result            |
| ----------------- | ---------------------------------------------------- | ----------------- |
| **Select Rows**   | Reads rows with filters, sorting and paging.         | `{ rows, count }` |
| **Insert Rows**   | Adds one object or a list of objects.                | `{ rows, count }` |
| **Upsert Rows**   | Inserts rows, or updates the ones that exist.        | `{ rows, count }` |
| **Update Rows**   | Changes the rows that match. Needs a filter.         | `{ rows, count }` |
| **Delete Rows**   | Deletes the rows that match. Needs a filter.         | `{ rows, count }` |
| **Call Function** | Runs a database function with a JSON object of args. | `{ result }`      |

When the rows that **Insert Rows**, **Upsert Rows**, **Update Rows** or **Delete Rows** would return are over 5 MB, the change is still made and the node succeeds, with `rows` empty, `count` set to `null` and `tooLarge` set to `true`. Do not run it again.

**Schema** is `public` by default. Any other schema must be listed under **Exposed schemas** in the Data API settings.

### Filters

Filters are a JSON list, and a row must match all of them.

```json
[
  { "column": "status", "operator": "in", "value": ["paid", "shipped"] },
  { "column": "total", "operator": "gte", "value": 100 },
  { "column": "deleted_at", "operator": "is", "value": null }
]
```

The operators are `eq` (the default), `neq`, `gt`, `gte`, `lt`, `lte`, `like`, `ilike`, `is` and `in`. In `like` and `ilike`, `*` or `%` matches any text. `is` takes `null`, `true`, `false` or `unknown`.

**Update Rows** and **Delete Rows** refuse to run without a filter, so they cannot change a whole table by accident.

### Select Rows

Choose **Columns** separated by commas, **Order by** with a **Direction**, **Most rows** (100 by default, 1000 at most) and **Skip rows**. With **Return a single row** on, the result is `{ found, row }`, and `row` is `null` when nothing matched.

### Upsert Rows

**Conflict columns** names the unique columns that decide whether a row already exists. The primary key is used when it is empty. **Ignore duplicates** leaves existing rows unchanged.

## Storage actions

| Node                  | What it does                                           | Result                                 |
| --------------------- | ------------------------------------------------------ | -------------------------------------- |
| **Upload File**       | Saves a file from an earlier node, such as a download. | `{ bucket, path, id, size, mimeType }` |
| **Download File**     | Gets a file that later nodes can use.                  | `{ bucket, path, file }`               |
| **Create Signed URL** | Makes a temporary link. 3600 seconds by default.       | `{ url, expiresIn }`                   |
| **List Files**        | Lists one folder of a bucket.                          | `{ files, count }`                     |
| **Delete File**       | Deletes one file.                                      | `{ deleted, bucket, path }`            |

**Upload File** fails when a file already exists at the path, unless **Replace an existing file** is on. It takes files up to 5 MB and refuses larger ones before sending anything.

## Auth actions

| Node            | What it does                                                              |
| --------------- | ------------------------------------------------------------------------- |
| **Create User** | Adds a user with an email, and optionally a password and `user_metadata`. |
| **Get User**    | Looks up a user by ID.                                                    |
| **List Users**  | Returns one page of users, 50 by default.                                 |
| **Delete User** | Deletes a user by ID.                                                     |

```json
{
  "id": "3f2b9c1e-7a4d-4e8b-9c6a-1d5e2f8a0b47",
  "email": "ada@example.com",
  "phone": null,
  "role": "authenticated",
  "userMetadata": { "name": "Ada" },
  "appMetadata": { "provider": "email" },
  "emailConfirmedAt": "2026-01-15T09:30:00Z",
  "lastSignInAt": null,
  "createdAt": "2026-01-15T09:30:00Z",
  "updatedAt": "2026-01-15T09:30:00Z"
}
```

## Edge Functions

**Invoke Edge Function** calls a function by name with the chosen method, an optional JSON body and extra headers. The result is `{ status, body }`, and an error status stops the workflow.

The key is sent as the `Authorization` header. If your function verifies JWTs and you use a new `sb_secret_` key, either use the `service_role` key or turn off JWT verification for that function and check the `apikey` header inside it.
