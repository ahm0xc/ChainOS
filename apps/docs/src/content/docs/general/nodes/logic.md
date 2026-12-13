---
title: Logic
description: Branch with If and Switch, repeat with Loop, and pause with Wait.
---

The logic nodes decide which path a run takes.

## If

Follows one of two connections.

| Field         | Notes                                                       |
| ------------- | ----------------------------------------------------------- |
| **Condition** | An expression, such as `{{ nodes.http_1.status === 200 }}`. |

The node has two outputs, **True** and **False**. Its own output is:

```json
{ "result": true }
```

A condition counts as false when it is `false`, `0`, `null`, `undefined` or an empty value. The texts `"false"`, `"0"`, `"null"` and `"undefined"` count as false too, so a condition built from text behaves the way it reads.

## Switch

Follows the connection of the first case that matches a value.

| Field     | Notes                                     |
| --------- | ----------------------------------------- |
| **Value** | The value to test, usually an expression. |
| **Cases** | Up to 20 values to compare against.       |

The node has one output for each case, plus **Default** for when nothing matches. Values are compared as text, so the number `1` matches the case `1`.

```json
{ "value": "paid", "matched": "default" }
```

## Loop

Runs a set of nodes once for each item in a list.

| Field     | Notes                                                                       |
| --------- | --------------------------------------------------------------------------- |
| **Items** | An expression that gives an array, such as `{{ nodes.http_1.body.items }}`. |

The node has two outputs:

- **Each** leads to the nodes that run for every item. Inside them, read `loop.item` and `loop.index`.
- **Done** is followed once, after the last item.

Items are processed one after another, not at the same time.

After the loop, the node's output is a list with the output of the last node of each pass:

```text
{{ nodes.loop_1 }}
```

Loops can be nested. A loop stops with an error after 1000 passes by default. See [Limits](/docs/general/reference/limits/).

## Wait

Pauses the run.

| Field       | Default | Notes                         |
| ----------- | ------- | ----------------------------- |
| **Seconds** | `5`     | 0 to 300, which is 5 minutes. |

```json
{ "waitedSeconds": 5 }
```

A waiting run still counts toward the number of runs that can be in progress at once.
