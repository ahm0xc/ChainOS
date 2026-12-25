---
title: Redis
description: Cache values, run queues, limit rates and react to data in Redis.
---

The Redis plugin reads and writes a Redis database. It works with Redis itself and compatible servers such as Upstash, Redis Cloud, Valkey and Dragonfly. It connects over the Redis protocol, with or without TLS.

## Set up

::steps

:::step{title="Find your connection URL"}
It looks like `redis://username:password@host:6379/0`. Use `rediss://` for TLS. The port is 6379 and the database is 0 when left out.

- **Upstash**: open the database in the [console](https://console.upstash.com/redis) and copy the URL that starts with `rediss://` from its connection details, without the `redis-cli` command around it.
- **Redis Cloud**: open the database, choose **Connect** and use the public endpoint with the user `default` and the database password.
- **Your own server**: use its host, port and password. Leave out the username and password if it has none.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Redis**. Paste the URL into **Connection URL**, choose **Test**, then **Add plugin**.
:::

::

Percent-encode characters such as `@`, `#`, `/` and `?` in the password. `@` becomes `%40`.

ChainOS only connects to ports from 1024 to 65535. A Redis on a private network or on the same machine only works on a self-hosted server with `ALLOW_PRIVATE_NETWORK` turned on. See [Configuration](/self-hosted/configuration/#private-network).

## Triggers

Redis is checked every minute while the workflow is published and on. Your plan may set a longer minimum. One check starts at most 20 runs.

| Node                 | Starts when                           | Output                                   |
| -------------------- | ------------------------------------- | ---------------------------------------- |
| **New Stream Entry** | An entry is added to a stream.        | `{ id, stream, fields, tooLarge }`       |
| **New List Item**    | A list holds an item.                 | `{ list, value }`                        |
| **Key Changed**      | A key is created, changed or deleted. | `{ key, value, exists, previousExists }` |

**New Stream Entry** leaves entries in the stream. Entries added before the workflow was turned on are skipped. An entry over 5 MB arrives without its fields and with `tooLarge` set to true.

**New List Item** treats a list as a queue: **each item is removed from the list when it is picked up**. Items already in the list are picked up too, starting on the second check. Items taken from the list wait in a holding list until their runs have been started. Each trigger has its own, with a name that starts with `{your-list}:chainos:pending:`. A trigger that has not checked for an hour, for example because it was turned off or removed, has its waiting items put back in the list by another trigger on that list. If a run cannot be started, for example because a limit was reached, its item is handed out again on the next check, so an item can occasionally start two runs. An item is not put back if its run starts and then fails. **New List Item** and **Pop from List** need a server that allows scripts (`EVAL`).

**Key Changed** works with strings, hashes, lists, sets and sorted sets. It compares the value once a minute, so a value that changes and changes back in between is not noticed.

There is no trigger for publish and subscribe channels. Add the message to a list or a stream instead.

## Actions

| Node                       | What it does                                                  |
| -------------------------- | ------------------------------------------------------------- |
| **Get Value**              | Reads a key, optionally as JSON.                              |
| **Set Value**              | Writes a key, with an optional expiry and NX or XX condition. |
| **Delete Keys**            | Deletes one or more keys.                                     |
| **Increment**              | Adds to or subtracts from a counter.                          |
| **Get Key Info**           | Tells whether a key exists, its type and when it expires.     |
| **Set Expiry**             | Sets or removes the expiry of a key.                          |
| **Find Keys**              | Lists keys that match a pattern, using `SCAN`.                |
| **Get Hash**               | Reads all or some fields of a hash.                           |
| **Set Hash Fields**        | Writes fields of a hash.                                      |
| **Delete Hash Fields**     | Removes fields of a hash.                                     |
| **Push to List**           | Adds items to a list, with an optional length limit.          |
| **Pop from List**          | Takes items off a list.                                       |
| **Get List Items**         | Reads a range of a list without removing anything.            |
| **Add to Set**             | Adds members and tells whether any were new.                  |
| **Remove from Set**        | Removes members.                                              |
| **Get Set Members**        | Lists a set and can check for one member.                     |
| **Add to Sorted Set**      | Sets or raises the score of a member.                         |
| **Get Sorted Set Range**   | Reads the highest or lowest scores.                           |
| **Remove from Sorted Set** | Removes members.                                              |
| **Publish Message**        | Sends a message to a channel.                                 |
| **Add to Stream**          | Appends an entry to a stream.                                 |
| **Rate Limit**             | Splits the workflow into **Allowed** and **Limited**.         |
| **Run Command**            | Runs any other command and returns its reply.                 |

Fields that take several values accept one per line, or a list from another node. The lines are the ones you type: a value filled in by `{{ }}` stays one item, even when it holds line breaks. Objects and lists from expressions are stored as JSON. A node can read at most 5 MB in one reply.

### Skip duplicates

Use **Add to Set** with an ID such as an order number, then an **If** node on `isNew`. To forget IDs after a while, use **Set Value** with **Only if the key does not exist** and an expiry, and check `set`. The same setting works as a lock.

```json
{ "key": "seen", "added": 1, "isNew": true }
```

### Rate Limit

Counts runs for a key in a fixed window that starts with the first run. Runs up to **Limit** leave through **Allowed**, the rest through **Limited**.

```json
{ "allowed": true, "count": 3, "limit": 10, "remaining": 7, "resetInSeconds": 42 }
```

### Run Command

Enter the command name, then one argument per line. Commands that wait for data or change the connection are refused, such as `SUBSCRIBE`, `MONITOR`, `BLPOP`, `XREAD` with `BLOCK`, `SELECT` and `MULTI`.

```json
{ "command": "HINCRBY", "reply": 2 }
```
