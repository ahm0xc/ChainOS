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

Loops can be nested. A loop stops with an error after 1000 passes by default. See [Limits](/general/reference/limits/).

## Wait

Pauses the run, then carries on from the same place.

| Field      | Default                 | Notes                                                       |
| ---------- | ----------------------- | ----------------------------------------------------------- |
| **Resume** | `After a time interval` | What ends the pause. Each choice has its own fields, below. |

| Resume                    | Fields                                                   | The run carries on when                          |
| ------------------------- | -------------------------------------------------------- | ------------------------------------------------ |
| **After a time interval** | **Wait for** and **Unit**                                | The time has passed.                             |
| **At a set time**         | **Date and time**, such as `2027-01-31T09:00:00Z`        | That moment arrives. A past time does not pause. |
| **On a webhook call**     | **Method**, **Give up after**                            | Something calls the run's resume address.        |
| **On a form submission**  | The form's title, fields and messages, **Give up after** | Someone submits the run's form.                  |

A **Date and time** without a time zone, such as `2027-01-31 09:00`, is read as UTC.

```json
{ "resumedBy": "time", "waitedSeconds": 7200 }
```

`resumedBy` is `time`, `webhook`, `form`, `timeout` or `manual`. After a webhook call the result also holds `method`, `headers`, `query` and `body`, where `headers` leaves out `cookie`, `authorization` and `proxy-authorization`. After a form it holds the submitted values by field name.

### Resume addresses

Each webhook or form Wait of a run has its own two addresses. Any node can read the ones for the next such Wait:

```text
{{ run.resumeUrl }}
{{ run.resumeFormUrl }}
```

Send one from a node before the Wait, for example in an email or a chat message. Anyone with the address can resume that run, so treat it like a password. It works only while the run is paused at the Wait it is for, of the matching kind. Once that Wait is over, the address does not resume a later one, so send the new one before each Wait, including each pass of a Loop.

### Long pauses

A pause of up to 60 seconds holds the run in place. A longer one saves the run and frees its slot, so it does not count toward the runs in progress at once and survives a restart. The run shows as **Waiting** and can be resumed early or stopped from the [run view](/general/workflows/runs/).

- **Give up after** left empty waits as long as the server allows, which is 365 days by default.
- When the limit passes, the run carries on with `resumedBy` set to `timeout`.
- The time limit of a run counts only the time it is working, not the time it waits.
- A workflow started by [Run Workflow](/general/nodes/run-workflow/) can wait too. The workflow that called it waits with it and gets the result when it ends.
- When a Wait sits on one of several branches, the other branches carry on until they have nothing left to do, and then the run pauses. A run waits for one thing at a time, so two branches that each wait are waited for one after the other. A timed wait still ends at its own time.
- Nodes before the Wait do not run again when the run carries on.

See [Limits](/general/reference/limits/).
