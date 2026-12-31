---
title: Errors
description: What happens when a node fails, how to retry it, and how to keep a run going.
---

When a node fails, the run stops there and is marked **Failed**. You can change that for each node: try it again with **Retry on fail**, give it a **Time limit**, and choose what happens after the last try with **On error**.

## On error

Every node that is not a trigger has an **On error** field. It applies once the node has failed for good, after its last try.

| Option               | What happens when the node fails                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Stop the run**     | The run ends as Failed at this node, and the [error workflow](#error-workflows) runs if one is set. The default.  |
| **Continue**         | The node's output becomes an error value, and the run carries on through its normal output.                       |
| **Use error output** | The node gets an **Error** output. A failure follows it with the error value, and the normal outputs are skipped. |

The error value looks like this:

```json
{ "error": "The request timed out." }
```

## Handle a failure

Set the node to **Use error output** and connect the **Error** output to the steps that deal with the failure, such as sending yourself a message.

With **Continue**, branch on the output with an If node instead:

```text
{{ nodes.http_1.error !== undefined }}
```

::note
When an If, Switch or Loop node fails with **Continue**, its named branches are not followed. Only its plain output connection is.

A [Merge](/guides/nodes/merge/#when-an-input-does-not-arrive) node leaves out an input whose node failed with **Continue**, so an error value never ends up among the merged items.
::

## Retries

Turn on **Retry on fail** in a node's settings to try it again when it fails. Retries are off until you turn them on.

| Setting                | What it does                                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------- |
| **Retry on**           | Which failures are retried. See [What is retried](#what-is-retried).                                                |
| **Max tries**          | How many tries in all, counting the first. 2 to 10.                                                                 |
| **Wait between tries** | **The same each time**, **Longer each time** (1×, 2×, 3× the wait) or **Doubling each time** (1×, 2×, 4× the wait). |
| **Wait**               | The wait before the second try, from 0 to 24 hours. Called **First wait** when the wait grows.                      |
| **Longest wait**       | The most a single wait can grow to. Shown when the wait grows.                                                      |
| **Spread out waits**   | Waits a random time between half and all of each wait, so runs that failed together do not all try again at once.   |

The panel shows the waits these settings give, such as _Waits up to 1 second, then 2 seconds, then 4 seconds._

New retries start as 3 tries, doubling from 1 second up to 1 minute, with **Spread out waits** on. Plugin actions and HTTP Requests that are not `GET` start on **Refused requests only**, because they may send, create or change something; other nodes start on **Temporary errors**. Changing a node later does not change the mode of retries it already has.

### What is retried

| Retry on                  | Retried                                                                                                                                                                                                 | Not retried                                                                                                                                          |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Temporary errors**      | Network errors, timeouts, the node's own time limit, `408`, `425`, `429` and `5xx` responses (except `501` and `505`), and database deadlocks and dropped connections.                                  | Other `4xx` responses such as `400`, `401`, `403` and `404`, and any error ChainOS cannot tell is temporary, such as an error thrown in a Code node. |
| **Refused requests only** | Failures where the service turned the request away before acting on it: `429`, `503`, `408` and `425` responses, refused connections, failed address lookups, and database deadlocks and lock timeouts. | Everything else, including timeouts, `500`, `502` and `504`, when the service may already have acted.                                                |
| **Any error**             | Every failure.                                                                                                                                                                                          | Nothing.                                                                                                                                             |

A `403` that says the rate limit is used up, with an `X-RateLimit-Remaining: 0` header, counts as a rate limit.

ChainOS sorts a failure from what went wrong in the node's last request, so this works for every plugin. When a plugin turns a failed request into an error of its own, the status of that request still decides.

### Actions that must not happen twice

A retry runs the node again. When a try times out after the service already acted, the next try does it again: a second email, a second payment, a second row. **Refused requests only** is the default for nodes like these. It only retries when the service is known to have done nothing: a try in which an earlier request went through, or an AI Agent called a tool, is not repeated, even if its last request was refused. Requests that only read, such as `GET`, do not count. The settings panel warns about this on plugin nodes and on HTTP Requests that are not `GET`.

### Retry-After and rate limits

When a failed request says how long to wait, with a `Retry-After` header or a rate limit header such as `X-RateLimit-Reset` or `RateLimit-Reset`, the node waits that long when it is longer than its own wait. A wait longer than 24 hours is not waited for, and the node fails.

### Long waits

A wait of up to 60 seconds holds the run in place, and counts toward the run's time limit. A longer wait saves the run and frees its slot, the same way a long [Wait](/guides/nodes/logic/#long-pauses) does:

- The run shows as **Waiting**, with each try so far and when the next one starts. **Try again now** starts it at once, and **Stop** cancels the run.
- The wait does not count toward the run time limit, and the run carries on after a restart.
- Nodes that already ran do not run again.
- A saved run counts toward the waiting runs a workflow may have, which is 1000 by default. When the run cannot be saved, because that many runs already wait or the run holds more than 5 MB of step results, the node fails with its last error, the step says why, and **On error** applies.

### Time limit

**Time limit** fails a try that runs longer than the time you set, from 1 second to 1 hour. With retries on it applies to each try, and a try that runs out of time is retried as a temporary error.

### Each try in the run view

A step that took more than one try has a badge in the **Steps** list, such as **3 tries**. Select it to see each try with its error, how long it took, and how long the node waited before the next one, and whether that wait came from the service. A node that keeps needing retries is a flaky one worth looking at.

When a failure is not retried, the step says why, for example _Not retried, because a 404 response will not change on another try._

A node that fails for good shows the last error, followed by how many tries it made, such as `The request failed with status 503. (failed after 3 tries)`. **On error** then decides what happens.

### Where retries apply

- **HTTP Request.** The node's own **Retries** field is not used while **Retry on fail** is on, so each try sends the request once. Requests are never retried at two levels.
- **Loop.** A Loop node has no retry settings. Nodes inside it retry for each item.
- **Run Workflow.** The called workflow's own nodes retry on their own. The Run Workflow node retries the whole called workflow only with **Any error**, since its failures are not sorted.
- **AI Agent tools.** A node an agent uses as a tool retries too, but its waits stay in place. A tool whose next try is more than 60 seconds away fails instead, and the agent gets the error.
- **Test node.** [Testing a single node](/guides/workflows/editor/#test-a-single-node) runs it once, without retries.

### Nodes saved before these settings

A node that had **Retry on fail** before these settings keeps working as it did: it retries every error after the same wait, does not read `Retry-After`, and an HTTP Request still uses its own **Retries** too. Its **Retry on** shows **Any error, as saved before**. Pick another option to use the new behavior.

## Error workflows

A workflow with an Error Trigger can be set as another workflow's error workflow. It runs when that workflow fails, except for runs started by hand. A node that fails after all its tries counts as a failure only if its **On error** is **Stop the run**.

## Failure emails

ChainOS emails you when one of your workflows fails, so you hear about a broken workflow without watching the runs page. A workflow that keeps failing does not send an email for every run. Its failures are grouped into one problem:

- One email when it first fails.
- Reminders 1 hour, 6 hours and 24 hours later if it is still failing, then one a day until 7 days have passed.
- One email when it runs successfully again.

You get at most 5 failure emails an hour across all your workflows. Past that, alerts pause and one summary email follows.

Only runs started by a trigger count: webhooks, schedules, forms, plugin triggers that check for new items, and the API. Runs you start by hand, and test runs from a connected app, never send an email.

To stop these emails, turn off **Email me when a workflow fails** in **Settings**. Any problem still open is forgotten, so turning it back on later starts fresh.

::note
On a self-hosted server, failure emails need an email provider. Set `LOOPS_API_KEY` and `LOOPS_TRANSACTIONAL_ID`, or `RESEND_API_KEY` and `RESEND_FROM`, as described in [Configuration](/self-hosted/configuration/#sign-in-with-an-email-code). Without one, the setting is greyed out and no emails are sent.
::

## Failures that are not a node's fault

| Message                                                             | Cause                                                                                                               |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| The run took longer than 15 minutes and was stopped.                | The run hit the run timeout.                                                                                        |
| The server restarted while this run was in progress.                | ChainOS stopped or restarted mid-run. The run is not picked up again. A run waiting for its next try is.            |
| Requests to … are blocked because it is a private or local address. | A node called an address on your private network. See [Configuration](/self-hosted/configuration/#private-network). |

The limits behind these are listed in [Limits](/guides/reference/limits/).
