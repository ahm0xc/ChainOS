---
title: Logic
description: Branch with If and Switch, repeat with Loop and Stop Loop, and pause with Wait.
---

The logic nodes decide which path a run takes.

## If

Follows one of two connections.

| Field     | Default         | Notes                                                                   |
| --------- | --------------- | ----------------------------------------------------------------------- |
| **Check** | `An expression` | **An expression** or **A list of conditions**. Each is described below. |

The node has two outputs, **True** and **False**. Its own output is:

```json
{ "result": true }
```

### An expression

| Field         | Notes                                                       |
| ------------- | ----------------------------------------------------------- |
| **Condition** | An expression, such as `{{ nodes.http_1.status === 200 }}`. |

A condition counts as false when it is `false`, `0`, `null`, `undefined` or an empty value. The texts `"false"`, `"0"`, `"null"` and `"undefined"` count as false too, so a condition built from text behaves the way it reads.

### A list of conditions

Build the check from up to 20 conditions without writing JavaScript.

| Field                    | Default                         | Notes                                                                          |
| ------------------------ | ------------------------------- | ------------------------------------------------------------------------------ |
| **Conditions**           |                                 | Each has a value, a type, an operator and, for most operators, a second value. |
| **True when**            | `All conditions are true (AND)` | Or **Any condition is true (OR)**.                                             |
| **Upper and lower case** | `Must match`                    | **Ignore** makes `Paid` equal to `paid` in text and list comparisons.          |
| **Convert types**        | `No`                            | **Yes** converts the first value to the chosen type before comparing.          |

Both values accept expressions. The type decides which operators are offered:

| Type        | Operators                                                                                                           |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| **Text**    | is equal to, is not equal to, contains, does not contain, starts with, ends with and their opposites, matches regex |
| **Number**  | is equal to, is not equal to, is greater than, is less than, is greater than or equal to, is less than or equal to  |
| **Date**    | is equal to, is not equal to, is after, is before, is after or equal to, is before or equal to                      |
| **Boolean** | is true, is false, is equal to, is not equal to                                                                     |
| **List**    | contains, does not contain, and comparisons of its length                                                           |
| **Object**  | the four below                                                                                                      |

Every type also has **exists**, **does not exist**, **is empty** and **is not empty**. A value exists when it is not `null` or `undefined`. It is empty when it is missing, `""`, `[]` or `{}`.

- The second value is read as the type of the condition, so `100` typed into a number condition is the number 100.
- The first value must already have that type. With **Convert types** set to **No**, comparing the text `"20"` as a number fails the node with a message that names the condition. Set it to **Yes** to convert instead.
- A missing first value makes a condition false, and true for the opposites such as **is not equal to**.
- A date is any text JavaScript can read as a date, such as `2027-01-31` or `2027-01-31T09:00:00Z`.
- A regex is written as `^ord-\d+$` or with flags as `/^ord-\d+$/i`.

The step in the [run view](/guides/workflows/runs/) shows both values and the result of each condition.

## Switch

Follows one of several connections.

| Field                    | Default                          | Notes                                                              |
| ------------------------ | -------------------------------- | ------------------------------------------------------------------ |
| **Route by**             | `Matching a value against cases` | The three ways to choose an output, below.                         |
| **Send to**              | `The first output that matches`  | **Every output that matches** follows all of them at once.         |
| **When nothing matches** | `Follow the Default output`      | **Follow no output** removes **Default** and ends the branch here. |

### Matching a value against cases

| Field     | Notes                                     |
| --------- | ----------------------------------------- |
| **Value** | The value to test, usually an expression. |
| **Cases** | Up to 20 values to compare against.       |

The node has one output for each case. Values are compared as text, so the number `1` matches the case `1`.

```json
{ "value": "paid", "matched": "default" }
```

### Rules with their own conditions

Each rule is one output with its own [conditions](#a-list-of-conditions), joined by AND or OR. Give a rule a name to label its output on the canvas. **Upper and lower case** and **Convert types** apply to every rule. Up to 20 rules.

```json
{ "matched": "k3x9aa" }
```

### An expression that gives the output number

| Field                 | Notes                                                               |
| --------------------- | ------------------------------------------------------------------- |
| **Output number**     | An expression that returns the output to follow, counting from `0`. |
| **Number of outputs** | How many numbered outputs the node has, from 1 to 20.               |

A result that is not one of the output numbers counts as no match.

```json
{ "value": 1, "matched": "1" }
```

### The result

`matched` is the ID of the output that was followed, `default` when nothing matched, or `null` when nothing matched and there is no **Default** output. With **Every output that matches**, `matched` is the first of them and `outputs` lists them all:

```json
{ "matched": "k3x9aa", "outputs": ["k3x9aa", "p07dqz"] }
```

## Loop

Runs a set of nodes again and again.

| Field      | Default                   | Notes                                                      |
| ---------- | ------------------------- | ---------------------------------------------------------- |
| **Repeat** | `For each item in a list` | Or **Until a condition is true**. Each is described below. |

The node has two outputs:

- **Each** leads to the nodes that run on every pass.
- **Done** is followed once, after the last pass.

Passes run one after another, not at the same time.

After the loop, the node's output is a list with the output of the last node of each pass:

```text
{{ nodes.loop_1 }}
```

### For each item in a list

| Field          | Default | Notes                                                                       |
| -------------- | ------- | --------------------------------------------------------------------------- |
| **Items**      |         | An expression that gives an array, such as `{{ nodes.http_1.body.items }}`. |
| **Batch size** | `1`     | How many items each pass handles.                                           |

Inside the loop, read:

| Value        | What it holds                                                        |
| ------------ | -------------------------------------------------------------------- |
| `loop.item`  | The item of this pass. With a batch, the first item of the batch.    |
| `loop.items` | Every item of this pass, as a list. One item unless you set a batch. |
| `loop.index` | The number of the pass, starting at `0`.                             |

With a batch size of 50, a list of 120 items runs three passes of 50, 50 and 20 items. Use it to send items to an API that accepts several at once:

```text
{{ loop.items.map((item) => item.email) }}
```

### Until a condition is true

| Field              | Default | Notes                                                                                       |
| ------------------ | ------- | ------------------------------------------------------------------------------------------- |
| **Stop when**      |         | An expression checked after each pass, such as `{{ nodes.http_1.body.status === "done" }}`. |
| **Maximum passes** | `100`   | The loop ends after this many passes even when the condition is still false.                |

The nodes after **Each** always run at least once. The condition can read what they returned on the pass that just ended. Inside the loop, `loop.index` counts the passes and `loop.item` is `null`.

- Leave **Stop when** empty to repeat a set number of times.
- To poll something, put a [Wait](#wait) inside the loop.
- The loop ends the same way whether the condition became true or the maximum was reached. Check the condition again after **Done** when you need to tell the two apart.

### Stopping a loop early

Add a **Stop Loop** node after **Each**, usually behind an [If](#if). When it runs, the current pass finishes, no further pass starts, and **Done** is followed with the results so far. It works in both kinds of loop and has no settings.

In a nested loop, **Stop Loop** ends the innermost loop it is in. The outer loop carries on with its next pass.

### Limits

Loops can be nested. A loop fails before its first pass when it would need more than 1000 passes by default. A batch counts as one pass. See [Limits](/guides/reference/limits/).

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

A **Date and time** without a time zone, such as `2027-01-31 09:00`, is read in the [project's time zone](/guides/projects/overview/#time-zone).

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

A pause of up to 60 seconds holds the run in place. A longer one saves the run and frees its slot, so it does not count toward the runs in progress at once and survives a restart. The run shows as **Waiting** and can be resumed early or stopped from the [run view](/guides/workflows/runs/).

- **Give up after** left empty waits as long as the server allows, which is 365 days by default.
- When the limit passes, the run carries on with `resumedBy` set to `timeout`.
- The time limit of a run counts only the time it is working, not the time it waits.
- A workflow started by [Run Workflow](/guides/nodes/run-workflow/) can wait too. The workflow that called it waits with it and gets the result when it ends.
- When a Wait sits on one of several branches, the other branches carry on until they have nothing left to do, and then the run pauses. A run waits for one thing at a time, so two branches that each wait are waited for one after the other. A timed wait still ends at its own time.
- Nodes before the Wait do not run again when the run carries on.

See [Limits](/guides/reference/limits/).
