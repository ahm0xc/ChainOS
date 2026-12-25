---
title: Usage and limits
description: What counts toward your plan, and the limits on the hosted version.
---

This page covers what your plan includes. For the limits that apply everywhere, such as nodes in a workflow or the size of a response, see [Limits](/guides/reference/limits/).

## What counts as a run

Every time a workflow starts, that is one run. It counts however it started:

- A webhook, form, schedule or plugin trigger
- A manual run or a test run from the editor
- A run started by a coding agent

A run counts when it starts, so failed and canceled runs count too. The number of nodes and how long the run takes make no difference.

A workflow started by a [Run Workflow](/guides/nodes/run-workflow/) node does not count. Only the run that called it does.

Runs are counted per calendar month and reset on the first day of each month, in UTC. This is the same for monthly and yearly plans, whatever day you subscribed.

## Plan limits

| Limit            | Free             | Basic        | Pro          | Scale        |
| ---------------- | ---------------- | ------------ | ------------ | ------------ |
| Runs per month   | 500              | 10,000       | 50,000       | 250,000      |
| Active workflows | 3                | 20           | Unlimited    | Unlimited    |
| Concurrent runs  | 1                | 5            | 20           | 50           |
| Fastest schedule | Every 15 minutes | Every minute | Every minute | Every minute |
| Run history      | 3 days           | 14 days      | 30 days      | 90 days      |

The limits belong to your account and are shared by all your projects.

### Runs per month

On Free, runs stop when you reach 500 in a month, and start again on the first of the next month:

- A webhook answers with status `429`.
- A form shows an error instead of accepting the answer.
- A schedule skips its turn.
- A manual run shows an error.

Upgrade at any time to start running again straight away.

### Past your allowance

Paid plans never stop. Runs past the allowance are billed on your next invoice:

| Plan  | Extra runs      |
| ----- | --------------- |
| Basic | $1.50 per 1,000 |
| Pro   | $1 per 1,000    |
| Scale | $0.60 per 1,000 |

You pay for the runs you use, not for whole thousands.

### Active workflows

This is the number of workflows that are published and Active at once. Drafts and workflows that are turned off do not count, so you can build as many as you like. At the limit, turn one off before turning another on. See [Publishing](/guides/workflows/publishing/).

### Concurrent runs

This is how many of your runs can be in progress at the same moment. Runs past it wait in a queue and start as others finish. Each workflow can have up to 100 runs waiting.

### Fastest schedule

On Free, a schedule set to run more often than every 15 minutes runs once every 15 minutes. See [Triggers](/guides/workflows/triggers/).

### Run history

Finished runs are deleted after this many days. You can set a shorter time with **Keep runs for** in Settings, but not a longer one. See [Runs](/guides/workflows/runs/#how-long-runs-are-kept).

## The Usage page

Open **Usage** in the sidebar to see where you stand.

| Section               | What it shows                                                                                                                                  |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runs this month**   | Runs used, runs remaining, the reset date, and where you will be by month end at this pace. On a paid plan, the cost of any extra runs so far. |
| **Active workflows**  | How many are on, against your limit.                                                                                                           |
| **Running now**       | Runs in progress, against your concurrent runs.                                                                                                |
| **Runs per day**      | Succeeded and failed runs for the last 30 days.                                                                                                |
| **Runs per month**    | Billed runs for the last six months.                                                                                                           |
| **How runs start**    | Runs by trigger for the last 30 days.                                                                                                          |
| **Busiest workflows** | The five workflows with the most runs in the last 30 days.                                                                                     |

## Limits that are the same on every plan

Cloud runs with the default limits of ChainOS. On a self-hosted install these can be changed. On Cloud they are fixed.

| Limit                        | Value      |
| ---------------------------- | ---------- |
| Length of a run              | 15 minutes |
| Length of a Code node        | 10 seconds |
| Memory for code in a run     | 32 MB      |
| Passes of a Loop             | 1000       |
| Webhook request body         | 1024 KB    |
| Size of a file between nodes | 5 MB       |

Workflows on Cloud cannot call addresses on a private network.

Every other limit, such as nodes in a workflow or the size of a response, is on the [Limits](/guides/reference/limits/#fixed-limits) page.

If you need higher limits than these, you can [host ChainOS yourself](/self-hosted/overview/).
