---
title: Run Workflow
description: Call one workflow from another and use its result.
---

The Run Workflow node starts another workflow as a step, waits for it and returns its output. Use it to share a set of steps between workflows.

## Fields

| Field        | Notes                                                            |
| ------------ | ---------------------------------------------------------------- |
| **Workflow** | Another workflow in the same project.                            |
| **Input**    | What the other workflow receives as `trigger`. Empty means `{}`. |

## What the other workflow needs

- A **Manual Trigger**. That is where the call starts.
- A published version. The call runs the published version, not the draft.

It does not need to be Active.

## Output

The node's output is the output of the last node that ran in the other workflow.

```text
{{ nodes.workflow_1.total }}
```

If the other workflow fails, this node fails with its error.

## How the call runs

- The called workflow runs straight away as part of the calling run. It does not wait in the queue.
- It appears in run history as its own run, started by **Another workflow**.
- Workflows can call each other up to 5 levels deep.

## Example

A workflow named "Notify team" has a Manual Trigger and a Discord node that sends `{{ trigger.message }}`.

Any other workflow in the project can then send a message with one node:

| Field        | Value                                                    |
| ------------ | -------------------------------------------------------- |
| **Workflow** | Notify team                                              |
| **Input**    | `{{ { message: "New signup: " + trigger.body.email } }}` |
