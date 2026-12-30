---
title: API reference
description: Every endpoint of the ChainOS API, with the permission each one needs.
---

This page lists the endpoints of the [ChainOS API](/guides/api/overview/). Paths are relative to your ChainOS address followed by `/api/v1`.

In the tables, the permissions are shortened to `read` (See your work), `write` (Change your work) and `run` (Run workflows).

Request and response bodies are JSON. Times are ISO 8601 strings in UTC. The exact shape of every body is in the [OpenAPI file](/guides/api/overview/#openapi-file).

## Projects

| Endpoint                             | Permission | What it does                                            |
| ------------------------------------ | ---------- | ------------------------------------------------------- |
| `GET /projects`                      | `read`     | Lists the projects the key can use.                     |
| `GET /projects/{project}/node-types` | `read`     | Lists the node types a workflow in the project can use. |

Read the node types before writing a graph. Each one comes with the JSON Schema of its `config` and a guide to [expressions](/guides/workflows/expressions/). A plugin's nodes are listed only when the plugin is installed in the project.

## Workflows

| Endpoint                                  | Permission | What it does                                             |
| ----------------------------------------- | ---------- | -------------------------------------------------------- |
| `GET /workflows`                          | `read`     | Lists workflows, most recently changed first.            |
| `POST /workflows`                         | `write`    | Creates a workflow, with a graph if you send one.        |
| `GET /workflows/{workflowId}`             | `read`     | Reads a workflow with its draft graph.                   |
| `PATCH /workflows/{workflowId}`           | `write`    | Changes the name, the error workflow or the draft graph. |
| `DELETE /workflows/{workflowId}`          | `write`    | Moves the workflow to the trash.                         |
| `POST /workflows/{workflowId}/duplicate`  | `write`    | Copies the draft into a new workflow.                    |
| `POST /workflows/{workflowId}/publish`    | `run`      | Publishes the draft as a new version.                    |
| `POST /workflows/{workflowId}/activate`   | `run`      | Turns a published workflow on.                           |
| `POST /workflows/{workflowId}/deactivate` | `run`      | Turns a workflow off.                                    |

`GET /workflows` takes `project` to list one project only.

### Create a workflow

```sh
curl -X POST http://localhost:5690/api/v1/workflows \
  -H "Authorization: Bearer $CHAINOS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "project": "personal",
    "name": "Nightly report",
    "graph": {
      "nodes": [
        {
          "id": "start",
          "type": "manual_trigger",
          "key": "start",
          "position": { "x": 0, "y": 0 },
          "config": {}
        }
      ],
      "edges": []
    }
  }'
```

The workflow starts as an unpublished draft that is off. The answer holds the workflow, including `issues`, which lists problems in the graph. Some issues stop the workflow from being published.

### Change a graph

A graph is sent whole: the nodes, the connections between them and any notes and sections. To change one, read the workflow, change the graph and send it back with the `revision` you read.

```sh
curl -X PATCH http://localhost:5690/api/v1/workflows/$WORKFLOW_ID \
  -H "Authorization: Bearer $CHAINOS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "revision": 3, "graph": { "nodes": [], "edges": [] } }'
```

The revision goes up by one each time the graph is saved. If someone changed the workflow after you read it, the request gets a `409` and nothing is saved. Read the workflow again and reapply your change.

A node's `retry` holds `maxTries` (2 to 10) and `waitMs` (up to 24 hours), and can hold `backoff` (`fixed`, `linear` or `exponential`), `maxWaitMs`, `jitter` and `on` (`transient`, `rejected` or `any`). See [Retries](/guides/workflows/errors/#retries). A `retry` without `on` keeps the behavior of nodes saved before these settings: every error is retried after the wait, and `Retry-After` is not read. Send `on` to get the new behavior.

A changed graph is a draft. Triggers keep using the published version until you [publish](/guides/workflows/publishing/) again.

To rename a workflow, send only `name`. To set the workflow that runs when this one fails, send `errorWorkflowId`, or `null` to clear it.

## Runs

| Endpoint                            | Permission | What it does                                                                                       |
| ----------------------------------- | ---------- | -------------------------------------------------------------------------------------------------- |
| `POST /workflows/{workflowId}/runs` | `run`      | Starts a run.                                                                                      |
| `GET /runs`                         | `read`     | Lists runs, newest first.                                                                          |
| `GET /runs/{runId}`                 | `read`     | Reads a run with every step.                                                                       |
| `POST /runs/{runId}/cancel`         | `run`      | Stops a queued, running or waiting run.                                                            |
| `POST /runs/{runId}/replay`         | `run`      | Starts a new run with the trigger data of a past run.                                              |
| `POST /runs/{runId}/resume`         | `run`      | Resumes a run paused at a Wait node, or approves or rejects an AI Agent tool call with `decision`. |

### Start a run

```sh
curl -X POST http://localhost:5690/api/v1/workflows/$WORKFLOW_ID/runs \
  -H "Authorization: Bearer $CHAINOS_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{ "input": { "customer": "ada@example.com" }, "waitSeconds": 30 }'
```

| Field         | Default     | Meaning                                                                                  |
| ------------- | ----------- | ---------------------------------------------------------------------------------------- |
| `mode`        | `published` | `published` runs the published version. `draft` runs the current draft.                  |
| `trigger`     |             | The id or key of the trigger node to start from.                                         |
| `input`       |             | The data the trigger hands to the workflow.                                              |
| `waitSeconds` | `0`         | How long to wait for the run to finish before answering, up to 120. `0` answers at once. |

Without `trigger`, the run starts from the Manual Trigger, or from the only trigger the workflow has. For a Webhook Trigger, `input` becomes the request body.

A published workflow can be run over the API whether it is on or off. Turning a workflow on only decides whether its own triggers start runs.

### List runs

`GET /runs` takes these in the query string:

| Parameter    | Meaning                                                                  |
| ------------ | ------------------------------------------------------------------------ |
| `project`    | Only runs in this project.                                               |
| `workflowId` | Only runs of this workflow.                                              |
| `status`     | One of `queued`, `running`, `waiting`, `success`, `error` or `canceled`. |
| `limit`      | How many runs to return, from 1 to 100. The default is 20.               |
| `cursor`     | The `nextCursor` of the page before.                                     |

The answer holds `runs` and `nextCursor`. Send `nextCursor` back as `cursor` to get the next page. It is `null` on the last page.

The list leaves out steps. Read one run to get its steps, each with its input and output. A step of a node that took more than one try, or whose failure was not retried, has `attempts`: each try with `startedAt`, `finishedAt`, `error`, `waitMs`, `retryAfter` and `notRetried`. A run waiting for a node's next try has `waitingFor.kind` set to `retry` and the tries so far in `waitingFor.retry`. How much step data is kept is set by **Step data size** in [Settings](/guides/workflows/runs/#how-long-runs-are-kept).

### Replay a run

`POST /runs/{runId}/replay` takes `version`. `same`, the default, reruns the workflow as it was in that run. `draft` runs the current draft with the same trigger data, to check a fix. It also takes `waitSeconds`.
