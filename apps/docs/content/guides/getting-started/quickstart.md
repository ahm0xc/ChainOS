---
title: Quickstart
description: Build, run and publish your first workflow in a few minutes.
---

This guide builds a small workflow that calls an API, picks a value out of the response, and then runs by itself every morning. It takes about five minutes and touches every part you will use later.

## 1. Get an account

Pick where ChainOS runs:

- **Cloud.** Sign up at [app.chainos.run](https://app.chainos.run). See [Your account](/cloud/account/).
- **Self-hosted.** Install it, then create the first account. See [Self-hosting](/self-hosted/overview/) and [First steps](/self-hosted/first-steps/).

Either way you land in a project called **Personal**.

## 2. Create a workflow

Open the **+** menu in the sidebar and choose **New workflow**. Name it `GitHub stars`, pick the **Personal** project, and the editor opens on an empty canvas.

## 3. Add a trigger

Click the trigger placeholder and pick **Manual Trigger**. It starts the workflow when you choose **Run**, which is all you need while building.

## 4. Call an API

1. Choose **Add node** at the top left of the canvas and pick **HTTP Request**.
2. Drag from the trigger's handle to the new node to connect them.
3. In the node's settings, set **URL** to:

```text
https://api.github.com/repos/ahm0xc/ChainOS
```

Leave **Method** on `GET`. Note the node's **Key** at the top of its settings, such as `http_1`. Later nodes use it to read this node's output.

To check it, choose **Test node**. The **Output** column shows the response, with the repository's details under `body`.

## 5. Shape the result

1. Choose **Add node** and pick **Set**, then connect the HTTP Request node to it.
2. Add a field named `stars` with this value, using the key from the step before:

```text
{{ nodes.http_1.body.stargazers_count }}
```

The double braces make it an [expression](/guides/workflows/expressions/): JavaScript that reads the output of earlier nodes.

## 6. Run it

Choose **Run** in the top bar. The run starts from the Manual Trigger and works through the nodes in order.

Open the **⋮** menu in the top bar, choose **Runs** and open the newest run. Each node shows whether it passed, and selecting a step shows its input and output. The Set node's output holds the star count. See [Runs](/guides/workflows/runs/).

## 7. Put it on a schedule

1. Choose **Add node**, pick **Schedule Trigger**, and connect it to the HTTP Request node. A workflow can have several triggers.
2. Leave **Run** on **Every day**, at `09:00`.
3. Choose **Publish**. This saves the draft as version 1.
4. Turn on the **Active** switch.

The workflow now runs every morning at nine by itself. Editing it from here changes only the draft. The live version stays the same until you publish again. See [Publishing](/guides/workflows/publishing/).

## Next

- [Triggers](/guides/workflows/triggers/) covers webhooks and the other ways to start a run.
- [Plugins](/plugins/overview/) add nodes for services such as Slack, Gmail and Notion. Send the star count to one of them.
- [Errors](/guides/workflows/errors/) shows how to handle a node that fails.
- [Connect an agent](/guides/agents/connect/) lets a coding agent build workflows like this one for you.
