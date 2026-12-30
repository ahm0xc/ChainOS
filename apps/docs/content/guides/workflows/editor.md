---
title: The editor
description: Build a workflow on the canvas, and find your way around the top bar.
---

Open a workflow to edit it on the canvas. A new workflow starts empty, with a placeholder where the trigger goes.

## Create a workflow

Open the **+** menu in the sidebar and choose **New workflow**. Give it a name of up to 80 characters and pick a project.

Inside a project, **New workflow** skips the dialog. It creates "Untitled workflow" and opens the editor.

## Add nodes

1. Click the trigger placeholder and pick a trigger.
2. Choose **Add node** at the top left of the canvas and pick a node. Nodes are grouped as **Actions**, **Logic** and **Data**, followed by the nodes of the plugins installed in the project.
3. Drag from one node's handle to another node to connect them.

A workflow can have several triggers, but only one Manual Trigger.

## Notes and sections

Notes and sections explain a workflow to the people who open it. They never run, and they do not change what the workflow does.

- **Note** adds a sticky note. Double-click it to write. Markdown works, so you can use headings, lists and links. Click away, or press Ctrl+Enter (⌘+Enter on a Mac), to finish.
- **Section** adds a titled frame for one part of the workflow, such as "Authentication" or "Emailing". Select the nodes first and the frame is drawn around them. Double-click the title to rename it.

Both buttons are at the top left of the canvas. Select a note or section to change its colour, resize it from its edges, or delete it. Deleting a section keeps the nodes inside it.

A node belongs to a section when it sits inside the frame. Drag a section by its title and everything inside moves with it. Drag a node out of the frame to take it out of the section.

**Tidy up nodes**, at the bottom left, keeps sections and notes in mind: each section gets its own space so frames do not overlap, and a note stays above or below the node or section it was next to.

Notes and sections are saved with the workflow, are part of each published version, and travel with [templates](/guides/workflows/templates/).

## Node settings

Select a node to open its settings panel. Every node that is not a trigger has these fields in common:

| Field             | What it does                                                                                                   |
| ----------------- | -------------------------------------------------------------------------------------------------------------- |
| **Key**           | The name other nodes use to read this node's output, as in `nodes.http_1`. Letters, numbers, underscores.      |
| **On error**      | **Stop the run** (the default), **Continue** or **Use error output**. See [Errors](/guides/workflows/errors/). |
| **Retry on fail** | Tries the node again when it fails, with a growing wait. See [Retries](/guides/workflows/errors/#retries).     |
| **Time limit**    | Fails a try that runs too long. See [Time limit](/guides/workflows/errors/#time-limit).                        |

Renaming a key rewrites the expressions in other nodes that use it.

The panel also shows **Available data**: the trigger, the nodes that run before this one, the project's secrets and the date helpers. Click an entry to copy its expression.

## Test a single node

To try one node without running the whole workflow, click it and choose **Test node** in its settings panel. Triggers cannot be tested this way.

The test window has three columns:

| Column       | What it shows                                                                                                                                      |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Input**    | The data the node reads: `trigger`, `nodes` (the outputs of earlier nodes by key) and `loop`. You can edit it before testing.                      |
| **Settings** | The node's settings. Changes here are changes to the workflow, the same as in the settings panel.                                                  |
| **Output**   | The result: **Succeeded**, **Failed** or **Canceled**, how long it took, the branch taken, the output and the settings with expressions filled in. |

The input starts as an empty template with a place for each earlier node. Fill it in by hand, or choose **Import from**:

- **Example data** fills it with example outputs of the earlier nodes. Check them before you test, since they are not real values.
- **A run** fills it with what the earlier nodes produced in a past run. Pick the run from the list of finished runs.

Choose **Test node**, or press Ctrl+Enter (⌘+Enter on a Mac). The draft is saved first, and the test uses the settings as they are at that moment.

Testing a Loop node shows the list of items it would go through, grouped into batches when it has a batch size above 1. A loop that repeats until a condition is true shows an empty list. The nodes inside the loop do not run, so in a real run its output, the list of what each pass returned, can look different.

The node runs for real: HTTP requests are sent, messages go out and storage is written. Tests are free, do not count as runs and do not appear in the run history.

## The top bar

| Control           | What it does                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Workflow name     | Click to rename. Enter saves, Escape reverts.                                               |
| **Runs**          | Opens the run history, filtered to this workflow.                                           |
| **Active** switch | Turns the published version on or off. It is disabled until you publish.                    |
| **Run**           | Runs the draft. With a webhook trigger or several triggers, it opens a menu of ways to run. |
| **Publish**       | Saves the draft as a new version. It is disabled when nothing has changed.                  |

While a run is in progress, the bar shows its status with **View run** and **Stop**.

## Saving

The draft saves by itself a moment after each change. The status next to the name reads **Saved**, **Saving…** or **Not saved**.

If the same workflow is changed somewhere else, for example by a coding agent, the editor shows **Autosave stopped** and a **Reload** button. Reload to get the latest copy.

## How a run moves through the graph

- Only nodes that can be reached from the trigger that started the run take part.
- Branches run side by side, with up to 10 nodes working at once. When several nodes are ready together, the one further left starts first, then the one further up.
- A node with several incoming connections runs once. It waits until every one of them has either been followed or been skipped, then runs if at least one was followed. A node whose incoming connections were all skipped is skipped too.
- Such a node does not receive the data of its connections. It reads `nodes.<key>` as usual, and a node on a skipped branch has no output. To combine what the branches returned, use a [Merge](/guides/nodes/merge/) node.
- A workflow cannot contain a cycle. Use a [Loop](/guides/nodes/logic/#loop) node to repeat steps.

## Next

- [Triggers](/guides/workflows/triggers/)
- [Expressions](/guides/workflows/expressions/)
