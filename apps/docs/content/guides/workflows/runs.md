---
title: Runs
description: Follow a run live, read each step, and control how long history is kept.
---

Every time a workflow runs, ChainOS records a run with one step for each node that ran.

## Find a run

- **Runs** in the sidebar lists runs across every project, newest first.
- The **Runs** tab of a project lists that project's runs, and can filter by workflow.
- **Runs** in the **⋮** menu of the editor's top bar lists the runs of the workflow you have open.

Each row shows the status, the workflow, what started the run, when it started and how long it took.

## Statuses

| Status        | Meaning                                |
| ------------- | -------------------------------------- |
| **Queued**    | Waiting for a free slot.               |
| **Running**   | In progress.                           |
| **Waiting**   | Paused at a Wait node.                 |
| **Succeeded** | Every node that ran finished.          |
| **Failed**    | A node failed, or the run hit a limit. |
| **Canceled**  | Someone stopped it.                    |

A run is started by one of: **Manual**, **Webhook**, **Schedule**, **Form**, **Poll**, **Another workflow**, **AI agent** or **API**. **Poll** is a [polling trigger](/guides/workflows/triggers/#polling-triggers) that found a new item.

## The run view

Open a run to see it on a read-only copy of the canvas. The view updates live while the run is in progress.

- The header shows whether the run used the **Draft copy** or a numbered **Version**.
- Each node shows whether it passed, failed or did not run.
- The **Steps** list shows the nodes in the order they ran, with how long each took.
- Select a step to see its input and its output.
- A step that took more than one [try](/guides/workflows/errors/#retries) shows how many, such as **3 tries**. Selecting it lists each try with its error, its duration and the wait before the next one.
- With nothing selected, the panel shows the trigger input and, for a failed run, the error.

A waiting run shows what it is waiting for, with the address to call or the form to open. **Resume now** carries on without waiting. A run waiting to [retry a node](/guides/workflows/errors/#long-waits) shows each try so far and when the next one starts, with **Try again now**.

A run that waits for a person to approve an [AI Agent tool call](/plugins/ai-agent/#ask-for-approval) shows the tool and the arguments the agent chose, with **Approve** and **Reject**. Afterwards the tool's step shows who decided, what they decided and when.

**Stop** cancels a run that is queued, running or waiting. **Open in editor** takes you to the workflow.

## Replay a run

**Replay** starts a new run with the same trigger data as the run you are looking at. Use it to retry a webhook, a form submission or a plugin event without waiting for it to happen again.

- The first option runs the workflow exactly as it was in that run. Use it when the failure came from outside, such as a service that was down.
- **With the current draft** runs the draft as it is now. Use it to check a fix before you publish.

The new run is listed as **Manual**. A replayed webhook has no caller waiting, so a webhook reply is not sent anywhere. Replay counts as a run.

## What is recorded

- Secret values and plugin credentials are replaced with `[secret]` in step input, output and error messages. See [Secrets](/guides/projects/secrets/#in-run-history).
- Step data larger than the **Step data size** setting is cut down to a preview.
- File contents are not recorded, only their size.
- A run records at most 500 successful steps. Failed steps are always recorded.

## The queue

ChainOS runs 3 workflows at once by default. Other runs wait as **Queued** and start in the order they arrived.

Each workflow can have 100 runs queued. Past that, webhooks answer `429` and schedules skip their time. Both numbers are [settings](/self-hosted/configuration/#limits).

## How long runs are kept

Open **Settings** in the sidebar. The **Workflow** card applies to all your workflows, in every project.

| Setting                    | Default | Range      |
| -------------------------- | ------- | ---------- |
| **Keep runs for**          | 14 days | 1 to 90    |
| **Runs kept per workflow** | 500     | 10 to 5000 |
| **Step data size**         | 64 KB   | 4 to 1024  |

Finished runs past either limit are deleted. ChainOS checks once an hour.
