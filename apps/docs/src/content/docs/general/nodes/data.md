---
title: Data
description: Shape values with Set, and keep them between runs with Storage.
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

## Storage

Reads and writes the project's [storage](/docs/general/projects/storage/), a key-value store that outlasts a run.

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
