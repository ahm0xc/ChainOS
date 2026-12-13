---
title: Code
description: Run JavaScript in a sandbox to reshape data between nodes.
---

The Code node runs JavaScript and returns the result. Reach for it when an [expression](/docs/general/workflows/expressions/) gets longer than a line.

## Write the code

Your code is the body of an async function. Use `return` to produce the node's output.

```js
const orders = nodes.http_1.body.orders;

const total = orders.reduce((sum, order) => sum + order.amount, 0);

return {
  count: orders.length,
  total,
  largest: [...orders].sort((a, b) => b.amount - a.amount)[0],
};
```

Later nodes read the result by the node's key:

```text
{{ nodes.code_1.total }}
```

## What the code can read

| Name                                         | What it holds                                                          |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| `trigger`                                    | The output of the trigger that started the run.                        |
| `nodes`                                      | The output of each earlier node, by key.                               |
| `secrets`                                    | The project's secrets, by name.                                        |
| `loop`                                       | `{ item, index }` inside a Loop, otherwise `null`.                     |
| `today`, `daysAgo`, `monthStart`, `monthEnd` | The [date helpers](/docs/general/workflows/expressions/#date-helpers). |

## The sandbox

The code runs in QuickJS, a small JavaScript engine that is separate from the ChainOS server. It has the standard language built-ins and nothing else.

- There is no `fetch`. Call APIs with an [HTTP Request](/docs/general/nodes/http-request/) node, then process the response here.
- There is no `require` or `import`, and no access to files or to the server.
- There are no timers, so `setTimeout` is not available. Use a [Wait](/docs/general/nodes/logic/#wait) node to pause.
- `console.log` does nothing. Return a value to inspect it in the run view.

The return value must be JSON. A function, a `Map` or a class instance does not survive, and `undefined` becomes `null`.

## Limits

| Limit  | Default    | Setting                |
| ------ | ---------- | ---------------------- |
| Time   | 10 seconds | `CODE_TIMEOUT_SECONDS` |
| Memory | 32 MB      | `SANDBOX_MEMORY_MB`    |

Code that goes over a limit is stopped and the node fails. Both can be changed in [Configuration](/docs/self-hosted/configuration/#limits).
