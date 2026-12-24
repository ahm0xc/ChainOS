---
title: Webhook replies
description: Send a status, headers and a body back to whoever called a webhook.
---

By default a webhook answers `202` as soon as the run is queued. To answer with data from the workflow, use a Respond to Webhook node.

## Set it up

1. In the **Webhook Trigger**, set **Reply** to **With a Respond to Webhook node**.
2. Add a **Respond to Webhook** node where the answer is ready.

ChainOS holds the request open while the workflow runs. The first Respond to Webhook node that runs sends the reply. The run then carries on with any nodes that come after it.

## Fields

| Field           | Default | Notes                     |
| --------------- | ------- | ------------------------- |
| **Status code** | `200`   | A number from 200 to 599. |
| **Headers**     |         | Name and value pairs.     |
| **Body**        |         | Text, or an expression.   |

The node's output is `{ "status": 200 }`.

## The body

- A body that is a single expression giving an object or a list is sent as JSON.
- A text body is sent as `text/plain`, unless you set a `Content-Type` header.
- An empty body sends no content.
- An HTML page is shown in a sandbox, so its scripts cannot use cookies or local storage. ChainOS also leaves out a `Set-Cookie` header.

To reply with JSON, pass an object:

```text
{{ { ok: true, id: nodes.http_1.body.id } }}
```

## When no reply is sent

| What happens                                           | The caller gets                      |
| ------------------------------------------------------ | ------------------------------------ |
| The run finishes without reaching a Respond to Webhook | `200` with the run id and its status |
| The workflow takes longer than 30 seconds to reply     | `504`. The run keeps going.          |

Keep slow work after the Respond to Webhook node, so the caller is not kept waiting.

## In a workflow called by another

A Respond to Webhook node in a workflow started by [Run Workflow](/general/nodes/run-workflow/) answers the request that started the first workflow. When no request is waiting, the node does nothing.
