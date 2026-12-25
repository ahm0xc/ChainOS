---
title: Meilisearch
description: Search and manage your indexes and documents, and react to finished and failed tasks.
---

The Meilisearch plugin works with one Meilisearch instance, either a Meilisearch Cloud project or your own server. It searches, keeps documents and indexes up to date, and can start a workflow when a task finishes.

::caution
An admin key can read, change and delete everything in the instance. Check where the filters, document IDs and documents in your workflows come from, especially when they come from a webhook or a form.
::

## Set up

::steps

:::step{title="Copy the instance URL"}
In [Meilisearch Cloud](https://cloud.meilisearch.com), open your project to find its URL, such as `https://ms-abc123.meilisearch.io`. For your own server, use the address ChainOS can reach it at.

::::caution
A server on `localhost` or a private network only works on a self-hosted ChainOS with `ALLOW_PRIVATE_NETWORK` turned on. See [Configuration](/self-hosted/configuration/#private-network). ChainOS in Docker cannot reach the host's `localhost`, so use an address such as `http://host.docker.internal:7700`. Over plain `http` the API key is not encrypted, so an `http://` address is only accepted for a private network or this machine. A server on the internet needs `https://`.
::::

:::

:::step{title="Copy an API key"}
Copy the **Default Admin API Key**, or create a key with only what your workflows need. Do not use the master key. The **Default Search API Key** can only search.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Meilisearch**. Paste the URL and the key, choose **Test**, then **Add plugin**.

::::note
**Test** calls `GET /version`, or lists one index when the key may not read the version.
::::

:::

::

### Actions a custom key needs

| Nodes                                                     | Key actions                                       |
| --------------------------------------------------------- | ------------------------------------------------- |
| **Search**, **Multi Search**, **Find Similar Documents**  | `search`                                          |
| **Get Document**, **List Documents**                      | `documents.get`                                   |
| **Add or Update Documents**                               | `documents.add`                                   |
| **Delete Documents**                                      | `documents.delete`                                |
| **List Indexes**, **Create Index**, **Delete Index**      | `indexes.get`, `indexes.create`, `indexes.delete` |
| **Swap Indexes**                                          | `indexes.swap`                                    |
| **Get Index Stats**                                       | `stats.get`                                       |
| **Get Settings**, **Update Settings**                     | `settings.get`, `settings.update`                 |
| **Get Task**, both triggers and **Wait until it is done** | `tasks.get`                                       |

## Triggers

| Trigger           | When it runs                                |
| ----------------- | ------------------------------------------- |
| **Task Finished** | A task succeeded, failed or was canceled.   |
| **Task Failed**   | A task failed, such as a rejected document. |

Meilisearch reports changes as [tasks](https://www.meilisearch.com/docs/reference/api/tasks/get-tasks), so there is no trigger for single documents. ChainOS checks the tasks on a timer.

| Field                      | Notes                                                                            |
| -------------------------- | -------------------------------------------------------------------------------- |
| **Only this index**        | Optional. Index swaps belong to no index, so they are left out when this is set. |
| **Status**                 | Task Finished only. Any, succeeded, failed or canceled.                          |
| **Only this kind of task** | Such as `documentAdditionOrUpdate` or `settingsUpdate`.                          |
| **Check every**            | 1, 5, 15, 30 or 60 minutes. Your plan may set a longer minimum.                  |

The first check notes the newest finished task and starts no runs. Later checks start one run for each task that finished after it, oldest first.

```json
{
  "uid": 42,
  "taskUid": 42,
  "indexUid": "movies",
  "status": "failed",
  "type": "documentAdditionOrUpdate",
  "details": { "receivedDocuments": 1, "indexedDocuments": 0 },
  "error": {
    "message": "Document doesn't have a `id` attribute.",
    "code": "missing_document_id",
    "type": "invalid_request",
    "link": "https://docs.meilisearch.com/errors#missing_document_id"
  },
  "duration": "PT0.120S",
  "enqueuedAt": "2026-01-15T09:30:00.000000Z",
  "startedAt": "2026-01-15T09:30:00.100000Z",
  "finishedAt": "2026-01-15T09:30:00.220000Z"
}
```

## Waiting for changes

Meilisearch applies changes in the background and answers with a task. Nodes that change something have **Wait until it is done**, which is on by default, so the next node can search the new data. The node waits up to 60 seconds, or up to 600 when you raise **Wait up to, in seconds**.

- A task that fails or is canceled stops the workflow with Meilisearch's message.
- A task that is still running after the wait is returned with its `status`. Pass its `taskUid` to **Get Task**.
- With waiting off, the node returns as soon as the task is queued.

## Search actions

| Node                       | What it does                             |
| -------------------------- | ---------------------------------------- |
| **Search**                 | Searches one index.                      |
| **Multi Search**           | Runs a list of searches in one request.  |
| **Find Similar Documents** | Finds documents close in meaning to one. |

### Search

| Field                | Notes                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Query**            | Optional. Without one, every document matches.                                                                                           |
| **Filter**           | A [filter expression](https://www.meilisearch.com/docs/capabilities/filtering_sorting_faceting/getting_started), or a JSON list of them. |
| **Sort**             | `attribute:asc` or `attribute:desc`, separated by commas or lines.                                                                       |
| **Most results**     | 20 by default, 1000 at most.                                                                                                             |
| **Skip results**     | For the next page.                                                                                                                       |
| **Fields to return** | Separated by commas.                                                                                                                     |
| **Embedder**         | Turns on hybrid search. **Semantic ratio** is 0.5 by default.                                                                            |
| **Extra options**    | A JSON object of other search parameters, such as `facets` or `matchingStrategy`.                                                        |

The result is `{ hits, count, estimatedTotalHits, totalHits, processingTimeMs, query, facetDistribution }`. `totalHits` replaces `estimatedTotalHits` when **Extra options** sets `page` or `hitsPerPage`.

An attribute must be in `filterableAttributes` before you can filter on it, and in `sortableAttributes` before you can sort by it. Add it with **Update Settings**:

```json
{ "filterableAttributes": ["genres"], "sortableAttributes": ["release_date"] }
```

### Values in filters

A value filled in by `{{ }}` stays one value in a filter. ChainOS quotes it when needed, so text from outside cannot add conditions of its own. This applies to **Filter** in every node, and to the filters inside **Queries** and **Extra options**.

An expression that is the whole filter is used as the filter itself, so never fill it with text from outside. In **Delete Documents** that could delete every document.

### Multi Search

**Queries** is a list, and each query names its `indexUid`.

```json
[
  { "indexUid": "movies", "q": "batman", "limit": 5 },
  { "indexUid": "books", "q": "batman" }
]
```

The result is `{ results, count }`. Fill in **Federation**, for example with `{ "limit": 10 }` or `{}`, to get one ranked list with the same result as **Search**.

### Find Similar Documents

Give a document ID and the name of an embedder from the index settings. **Filter** and **Most results** work as in Search.

## Document actions

| Node                        | What it does                                 | Result                                       |
| --------------------------- | -------------------------------------------- | -------------------------------------------- |
| **Add or Update Documents** | Indexes one object or a list of objects.     | The task                                     |
| **Get Document**            | Looks up one document.                       | `{ found, document }`                        |
| **List Documents**          | Reads one page, optionally filtered.         | `{ documents, count, total, limit, offset }` |
| **Delete Documents**        | Deletes by ID, by filter, or every document. | The task                                     |

**Add or Update Documents** replaces a document that already exists. Choose **Update only the given fields** to keep its other fields. **Primary key** is only needed when the index has none and Meilisearch cannot guess it.

## Index actions

| Node                | What it does                                 | Result                                                           |
| ------------------- | -------------------------------------------- | ---------------------------------------------------------------- |
| **List Indexes**    | Lists one page of indexes.                   | `{ indexes, count, total }`                                      |
| **Create Index**    | Makes an empty index.                        | The task                                                         |
| **Delete Index**    | Deletes an index and everything in it.       | The task                                                         |
| **Get Index Stats** | Counts documents and attributes.             | `{ indexUid, numberOfDocuments, isIndexing, fieldDistribution }` |
| **Get Settings**    | Reads every setting.                         | `{ indexUid, settings }`                                         |
| **Update Settings** | Changes only the settings you give.          | The task                                                         |
| **Swap Indexes**    | Exchanges pairs of indexes in one step.      | The task                                                         |
| **Get Task**        | Reads a task, and can wait for it to finish. | The task                                                         |

To reindex without downtime, fill a new index such as `movies_new`, then use **Swap Indexes** to exchange it with `movies`.
