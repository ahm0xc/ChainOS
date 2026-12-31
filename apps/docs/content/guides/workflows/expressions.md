---
title: Expressions
description: Use data from the trigger, earlier nodes and secrets in any field.
---

An expression is JavaScript inside double braces. You can put one in almost any field of a node.

```text
Hello {{ trigger.body.name }}
```

## What you can read

| Name                                    | What it holds                                                                                                   |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `trigger`                               | The output of the trigger that started the run.                                                                 |
| `nodes.<key>`                           | The output of an earlier node, by its key. For example `nodes.http_1`.                                          |
| `secrets.NAME`                          | A [secret](/guides/projects/secrets/) of the project.                                                           |
| `loop.item`, `loop.index`, `loop.items` | The current item, the number of the pass and the batch of the pass, inside a [Loop](/guides/nodes/logic/#loop). |
| `run.resumeUrl` and `run.resumeFormUrl` | The addresses that resume this run at its next [Wait](/guides/nodes/logic/#wait). `run.id` is the run's id.     |

A node has output only after it has run. If a node was skipped, for example on the other side of an If, its entry in `nodes` is `undefined`.

## Types

When a field holds a single expression and nothing else, the result keeps its type. This passes a whole array to a Loop:

```text
{{ nodes.http_1.body.items }}
```

When an expression is mixed with text, each result is turned into text. An object becomes JSON, and `null` becomes an empty string.

```text
https://api.example.com/users/{{ trigger.body.id }}
```

Fields that hold JSON, such as **Body content** of an [HTTP Request](/guides/nodes/http-request/) set to **JSON**, work a little differently. A value inside quotes is escaped as part of that string. A value outside quotes is written as JSON, so text gets its own quotes and a list stays a list:

```text
{ "greeting": "Hello {{ trigger.body.name }}", "email": {{ trigger.body.email }} }
```

## Examples

Read a field from a webhook body:

```text
{{ trigger.body.email }}
```

Build a header from a secret:

```text
Bearer {{ secrets.API_KEY }}
```

Write a condition for an If node:

```text
{{ nodes.http_1.status === 200 }}
```

Filter and reshape a list:

```text
{{ nodes.http_1.body.items.filter(i => i.active).map(i => i.id) }}
```

Use the current item in a Loop:

```text
{{ loop.item.name.toUpperCase() }} #{{ loop.index + 1 }}
```

## Date helpers

Each helper returns a date as `YYYY-MM-DD`.

| Helper                  | Returns                                                          |
| ----------------------- | ---------------------------------------------------------------- |
| `today()`               | Today.                                                           |
| `daysAgo(n)`            | The date `n` days ago.                                           |
| `monthStart(monthsAgo)` | The first day of a month. `monthStart()` is this month.          |
| `monthEnd(monthsAgo)`   | The last day of a month. `monthEnd(1)` is the end of last month. |

In a run started by a schedule, "today" is the scheduled day in the schedule's time zone. In any other run it is the current date in the [project's time zone](/guides/projects/overview/#time-zone).

## What works inside the braces

Expressions run in the same sandbox as the [Code node](/guides/nodes/code/). The standard JavaScript built-ins work, including `JSON`, `Math`, `Date` and the string and array methods. There is no `fetch` and no way to import a package.

For anything longer than a line, use a Code node and read its result with `nodes.<key>`.

## When an expression fails

The node fails, and the error names the expression:

```text
{{ trigger.body.user.email }} failed: <what went wrong>
```

Open the step in the [run view](/guides/workflows/runs/) to see the input the node had.
