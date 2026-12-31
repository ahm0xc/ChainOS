---
title: Data
description: Shape values with Set, work with dates, CSV, JSON and hashes, and keep values between runs with Storage.
---

## Set

Builds an object for later nodes to use. It is the simplest way to rename fields or gather values from several nodes in one place.

| Field      | Default    | Notes                                          |
| ---------- | ---------- | ---------------------------------------------- |
| **Mode**   | **Fields** | **Fields** or **JSON**.                        |
| **Fields** |            | Name and value pairs. Used in **Fields** mode. |
| **JSON**   | `{}`       | A JSON document. Used in **JSON** mode.        |

In **Fields** mode, a value that is a single expression keeps its type:

| Name    | Value                          |
| ------- | ------------------------------ |
| `email` | `{{ trigger.body.email }}`     |
| `tags`  | `{{ nodes.http_1.body.tags }}` |

In **JSON** mode, write the whole object and put expressions where values go:

```json
{
  "email": {{ trigger.body.email }},
  "source": "signup-form"
}
```

Each expression is written into the document as JSON, so text gets its quotes for you.

The node's output is the object you built.

### Change an existing object

In **Fields** mode, **Start from** takes an object, or a list of objects, to change instead of building a new one.

| Field          | Notes                                                                      |
| -------------- | -------------------------------------------------------------------------- |
| **Start from** | An expression that gives an object or a list of objects. Empty by default. |
| **Rename**     | Pairs of a field and its new name. A dot reaches a nested field.           |
| **Remove**     | Fields to drop, separated by commas.                                       |

The node renames first, then removes, then sets **Fields** on top. Every other field is kept. With a list, the same change is made to every object, and the output is a list.

Values in **Fields** are worked out once, not once per object. To give each object its own value, use a [Loop](/guides/nodes/logic/#loop) or a [Code](/guides/nodes/code/) node.

## Date & Time

Formats a date, moves it, or compares it with another.

| Field             | Default           | Notes                                                   |
| ----------------- | ----------------- | ------------------------------------------------------- |
| **Operation**     | **Format a date** | See the table below.                                    |
| **Date**          | Now               | An ISO date, or a Unix time in seconds or milliseconds. |
| **Output format** | **ISO**           | For the operations that give a date.                    |
| **Time zone**     | The project's     | An IANA name such as `Europe/Berlin`.                   |

| Operation                       | Extra fields                    | Output                                                                                        |
| ------------------------------- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| **Format a date**               |                                 | The date in the output format.                                                                |
| **Add time**, **Subtract time** | **Amount**, **Unit**            | The moved date in the output format.                                                          |
| **Time between two dates**      | **End date**, **Unit**          | A whole number of units from **Date** to **End date**. Negative when the end date is earlier. |
| **Extract a part**              | **Part**                        | A number, such as the year or the day of the week.                                            |
| **Round a date**                | **Round to the**, **Direction** | The rounded date in the output format.                                                        |

A date written without a zone, such as `2026-01-31 09:00`, is read as a time in the node's time zone. A date that does not exist, such as 31 February, fails the node. A time the clock skips when it moves forward is read as the same time after the change, and a time that happens twice when it moves back is read as the first one. The time zone also decides the day a date falls on, where a day or a month starts, and the offset in the output.

Adding days, weeks, months or years keeps the time of day, even across a clock change, and the time between two dates in days or weeks is counted the same way. Adding a month to 31 January gives the last day of February. Seconds, minutes and hours are added as exact time.

Weeks start on Monday, and the day of the week runs from 1 for Monday to 7 for Sunday.

| Output format     | Example                    |
| ----------------- | -------------------------- |
| **ISO**           | `2026-01-31T09:00:00.000Z` |
| **Date**          | `2026-01-31`               |
| **Time**          | `09:00:00`                 |
| **Date and time** | `2026-01-31 09:00:00`      |
| **Unix time**     | `1769850000`, as a number  |
| **Custom**        | Whatever the format says   |

A custom format is built from these tokens. Put any other text in single quotes, as in `d MMM yyyy 'at' HH:mm`.

| Token                       | Meaning                              |
| --------------------------- | ------------------------------------ |
| `yyyy`, `yy`                | Year, as 2026 or 26.                 |
| `MMMM`, `MMM`, `MM`, `M`    | Month, as January, Jan, 01 or 1.     |
| `dd`, `d`                   | Day of the month, as 05 or 5.        |
| `EEEE`, `EEE`               | Day of the week, as Monday or Mon.   |
| `HH`, `H`                   | Hour from 0 to 23.                   |
| `hh`, `h`, `a`              | Hour from 1 to 12, and AM or PM.     |
| `mm`, `m`, `ss`, `s`, `SSS` | Minutes, seconds and milliseconds.   |
| `ZZ`, `Z`                   | Offset from UTC, as +01:00 or +0100. |

Month and day names are in English.

## Convert

Reads CSV or JSON text into data, or writes data as CSV or JSON text.

| Operation                | Input    | Output                          |
| ------------------------ | -------- | ------------------------------- |
| **CSV text to a list**   | **Text** | A list with one object per row. |
| **A list to CSV text**   | **Data** | Text.                           |
| **JSON text to a value** | **Text** | The parsed value.               |
| **A value to JSON text** | **Data** | Text.                           |

**Text** can also be a file, such as one an HTTP Request node downloaded.

CSV has these settings:

| Field                                      | Default   | Notes                                                                           |
| ------------------------------------------ | --------- | ------------------------------------------------------------------------------- |
| **Delimiter**                              | **Comma** | Or semicolon, tab or pipe.                                                      |
| **First row holds the column names**       | **Yes**   | With **No**, reading gives one list per row, and writing leaves the header out. |
| **Read numbers, true and false as values** | **Yes**   | With **No**, every value stays text.                                            |
| **Columns**                                | All       | For writing: the fields to write, in order.                                     |

When reading, a column without a name is called `column_2` after its position, and a repeated name gets a number, as in `email_2`. Text stays text when a number could not hold it exactly, such as `007`, `1.50` or an id longer than 15 digits. Empty lines are skipped. A CSV can have up to 100,000 rows.

When writing, the columns are every field found in the list, in the order they first appear. A value that is a list or an object is written as JSON.

## Crypto

Hashes a value, signs it with a secret, or makes a random value. The output is text.

| Operation        | Fields                                            | Output                           |
| ---------------- | ------------------------------------------------- | -------------------------------- |
| **Hash**         | **Algorithm**, **Value**, **Write the result as** | The digest of the value.         |
| **HMAC**         | The same, plus **Secret**                         | The signature of the value.      |
| **Random value** | **Kind**, **Length**                              | A new random value on every run. |

The algorithms are MD5, SHA-1, SHA-256, SHA-384 and SHA-512. The result is written as hex or Base64. **Value** can also be a file.

Keep the secret in a [project secret](/guides/projects/secrets/) and read it with `{{ secrets.SIGNING_KEY }}`.

A random value is a UUID, random bytes as hex or Base64, or letters and digits. **Length** is the number of bytes for hex and Base64 and the number of characters for letters and digits, from 1 to 1024.

Use SHA-256 or stronger for anything that protects data. MD5 and SHA-1 are there for services that still ask for them.

## Storage

Reads and writes the project's [storage](/guides/projects/storage/), a key-value store that outlasts a run.

| Field         | Default | Notes                                          |
| ------------- | ------- | ---------------------------------------------- |
| **Operation** | **Get** | **Get**, **Set**, **Delete** or **Increment**. |
| **Key**       |         | Required. Up to 200 characters.                |
| **Value**     |         | For **Set** and **Increment**.                 |

| Operation     | Output                                                                  |
| ------------- | ----------------------------------------------------------------------- |
| **Get**       | The stored value, or `null` when the key does not exist.                |
| **Set**       | The value that was stored.                                              |
| **Delete**    | `null`.                                                                 |
| **Increment** | The new number. The amount to add is 1 unless **Value** says otherwise. |

A stored value can be any JSON, up to 256 KB.

### Remember where you left off

A common use is to skip items a workflow has already handled:

1. A **Storage** node with **Get** reads the key `last_order_id`.
2. An **HTTP Request** node fetches orders newer than `{{ nodes.storage_1 }}`.
3. After the work, a **Storage** node with **Set** saves the newest id under the same key.

### Count things

**Increment** adds to a number in one step, so two runs at the same moment cannot lose a count. Using it on a value that is not a number fails the node.
