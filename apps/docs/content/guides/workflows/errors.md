---
title: Errors
description: What happens when a node fails, and how to keep a run going.
---

When a node fails, the run stops there and is marked **Failed**. You can change that for each node.

## On error

Every node that is not a trigger has an **On error** field.

| Option           | What happens when the node fails                                  |
| ---------------- | ----------------------------------------------------------------- |
| **Stop the run** | The run ends as Failed at this node. This is the default.         |
| **Continue**     | The node's output becomes an error value, and the run carries on. |

With **Continue**, the node's output looks like this:

```json
{ "error": "The request timed out." }
```

## Handle a failure

Set the node to **Continue**, then branch on its output with an If node:

```text
{{ nodes.http_1.error !== undefined }}
```

Connect **True** to the steps that deal with the failure, such as sending yourself a message, and **False** to the normal path.

::note
When an If, Switch or Loop node fails with **Continue**, its named branches are not followed. Only its plain output connection is.

A [Merge](/guides/nodes/merge/#when-an-input-does-not-arrive) node leaves out an input whose node failed with **Continue**, so an error value never ends up among the merged items.
::

## Retries

ChainOS does not retry a failed run or a failed node. The one exception is the [HTTP Request](/guides/nodes/http-request/) node, which has a **Retries** field for network errors, `429` responses and `5xx` responses.

To retry something else, wrap it in a [Loop](/guides/nodes/logic/#loop) with a [Wait](/guides/nodes/logic/#wait), or let the calling service send its webhook again.

## Failures that are not a node's fault

| Message                                                             | Cause                                                                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The run took longer than 15 minutes and was stopped.                | The run hit the run timeout.                                                                                        |
| The server restarted while this run was in progress.                | ChainOS stopped or restarted mid-run. The run is not picked up again.                                               |
| Requests to … are blocked because it is a private or local address. | A node called an address on your private network. See [Configuration](/self-hosted/configuration/#private-network). |

The limits behind these are listed in [Limits](/guides/reference/limits/).
