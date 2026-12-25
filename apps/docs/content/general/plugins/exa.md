---
title: Exa
description: Search the web by meaning, read pages, get answers with sources, and build lists with websets.
---

The Exa plugin searches the web by meaning, reads pages as clean text, and answers questions with their sources. It can also give Exa's research agent a task, build lists of companies, people or pages with websets, and start workflows when a search finds something new or a page changes. Usage is billed to your Exa account.

## Set up

::steps

:::step{title="Open the API keys page"}
Sign in at [dashboard.exa.ai](https://dashboard.exa.ai) and open the [API Keys page](https://dashboard.exa.ai/api-keys).
:::

:::step{title="Copy a key"}
Copy a key, or create a new one for ChainOS.

::::note
Usage is billed to your Exa account.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Exa**. Paste the key into **API key**, choose **Test**, then **Add plugin**. **Test** reports `Connected to Exa.` when Exa accepts the key.
:::

::

## Triggers

| Trigger                | Starts the workflow                                                               |
| ---------------------- | --------------------------------------------------------------------------------- |
| **New Search Results** | Each time Exa runs a search again on a schedule.                                  |
| **Page Changed**       | When one of a list of pages changes.                                              |
| **Webset Event**       | When a webset adds or enriches an item, or a search or the whole webset finishes. |

The triggers run only while the workflow is published and on.

- **New Search Results** and **Page Changed** create a monitor in your Exa account when you turn the workflow on, and delete it when you turn the workflow off. Exa bills each run of the monitor.
- **Webset Event** adds a webhook to your Exa team when you turn the workflow on, and removes it when you turn the workflow off.

If turning a workflow off could not remove a monitor or webhook, for example because the key had been revoked or Exa was down, turning it on again first deletes whatever the trigger left behind in that Exa account, so an orphaned monitor does not keep running and billing.

Exa delivers events only to the live URL of a published workflow that is on. Testing a trigger in the editor shows sample data.

Exa must be able to reach your ChainOS at a [public address](/self-hosted/public-address/) over HTTPS. Exa refuses `localhost` and private network addresses, and turning the workflow on then fails with a message that says so.

Every request is checked against the signature Exa adds, so only the monitor or webhook ChainOS set up can start the workflow. Exa tries a failed delivery again up to 20 times with the same `eventId`. A delivery that repeats an `eventId` within a day does not start another run.

::note
After replacing the API key, turn the workflow off and on again.
::

### New Search Results

| Field                      | Notes                                                                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Query**                  | What to look for, in plain words.                                                                                                                      |
| **Run every**              | **Every hour**, **Every 6 hours**, **Every day** or **Every week**. Every day by default.                                                              |
| **Most results**           | 1 to 100. 10 by default.                                                                                                                               |
| **Only these sites**       | Optional. Domains to keep, separated by commas or one per line.                                                                                        |
| **Leave out these sites**  | Optional. Domains to drop.                                                                                                                             |
| **Read each result**       | **The passages that match best** by default, **The full text**, **A summary**, or **Nothing, only the title and link**. Summaries cost a little extra. |
| **Most characters**        | With **The full text**. Cuts the text of each page to this length. 5,000 by default, up to 1,000,000.                                                  |
| **Summary question**       | Optional, with **A summary**. What the summary should focus on.                                                                                        |
| **Write from the results** | **A short text** by default, or **Data that fits a schema**. Exa writes about what each run found, such as what is new.                                |
| **Schema**                 | With **Data that fits a schema**. See [Structured answers](#structured-answers).                                                                       |
| **Monitor name**           | Optional. The name of the monitor in Exa. `ChainOS:` followed by the query when empty.                                                                 |
| **Start the workflow**     | **Every run**, or **Only when there are results**.                                                                                                     |
| **When a check fails**     | **Do not start the workflow** by default, or **Start the workflow**. See [Failed runs](#failed-runs).                                                  |

```json
{
  "eventId": "event_01jk8m2x3y4z",
  "eventType": "monitor.run.completed",
  "monitorId": "mon_01jk8m2x3y4z",
  "runId": "run_01jk8m2x3y4z",
  "status": "completed",
  "failReason": null,
  "count": 1,
  "results": [
    {
      "title": "A Guide to Web Scraping",
      "url": "https://example.com/blog/web-scraping-guide",
      "id": "https://example.com/blog/web-scraping-guide",
      "publishedDate": "2026-11-02T00:00:00.000Z",
      "author": "Ada Lovelace",
      "image": null,
      "favicon": "https://example.com/favicon.ico",
      "text": null,
      "highlights": ["Collect data from websites only where the terms of use allow it."],
      "summary": null
    }
  ],
  "output": "One new guide to web scraping was published.",
  "grounding": [],
  "startedAt": "2026-12-23T09:00:00.000Z",
  "completedAt": "2026-12-23T09:00:04.000Z",
  "createdAt": "2026-12-23T09:00:05.000Z"
}
```

Each result has the same fields as in **Search**, and only what **Read each result** asked for is filled. `output` is what Exa wrote, a short text or data shaped like the schema, and `grounding` lists its sources. Read the first link with `{{ trigger.results[0].url }}`.

Exa sends every result of a run in one delivery, and ChainOS refuses a delivery larger than its webhook body limit, 1 MB by default. Exa then keeps retrying and the run is lost. With **The full text**, keep **Most results** and **Most characters** small enough that all results together stay well under the limit.

### Page Changed

| Field                         | Notes                                                                                                                                                            |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **URLs**                      | One per line, or separated by a comma and a space, up to 100. `https://` is added when it is left out. A comma inside a URL, as in `?ids=1,2`, stays part of it. |
| **Check every**               | **Every hour**, **Every 6 hours**, **Every day** or **Every week**. Every day by default.                                                                        |
| **Only report these changes** | Optional. Up to 4096 characters. Exa reports only changes that match, such as `Price changes and new plans`.                                                     |
| **Schema**                    | Optional. Each change then comes back as data with these fields.                                                                                                 |
| **Start the workflow**        | **Only when something changed** by default, or **Every check**.                                                                                                  |
| **When a check fails**        | **Do not start the workflow** by default, or **Start the workflow**. See [Failed runs](#failed-runs).                                                            |

```json
{
  "eventId": "event_01jk8m2x3y4z",
  "eventType": "monitor.run.completed",
  "monitorId": "mon_01jk8m2x3y4z",
  "runId": "run_01jk8m2x3y4z",
  "status": "completed",
  "failReason": null,
  "changed": true,
  "changedCount": 1,
  "changes": [
    {
      "url": "https://example.com/pricing",
      "content": "The Pro plan went from $20 to $25 a month.",
      "diff": "- Pro: $20 a month\n+ Pro: $25 a month",
      "fetchedAt": "2026-12-23T09:00:02.000Z",
      "previousFetchedAt": "2026-12-22T09:00:02.000Z"
    }
  ],
  "pages": [
    {
      "url": "https://example.com/pricing",
      "hasChange": true,
      "statusCode": 200,
      "fetchedAt": "2026-12-23T09:00:02.000Z",
      "previousFetchedAt": "2026-12-22T09:00:02.000Z",
      "error": null
    }
  ],
  "hasMore": false,
  "completedAt": "2026-12-23T09:00:04.000Z",
  "createdAt": "2026-12-23T09:00:05.000Z"
}
```

`changes` lists only the pages that changed. `content` is what changed as Exa describes it, or data shaped like the schema. `pages` lists every page that was checked, and `error` says why Exa could not read one. The monitor in Exa is named after the first URL.

Exa sends at most 25 pages per check. With more, `hasMore` is `true`, and the workflow starts even when none of the 25 listed pages changed.

### Failed runs

Exa can fail a run of a monitor, for example when the account runs out of credits or the key stops working. Exa turns a monitor off by itself after 10 runs in a row fail on the key. By default a failed run does not start the workflow. Set **When a check fails** to **Start the workflow** to hear about it: `status` is then `failed` or `cancelled`, `failReason` says why, such as `insufficient_credits` or `api_key_invalid`, and the results or changes are empty. A failed run starts the workflow even when **Start the workflow** asks only for results or changes. `failReason` is `null` when the run succeeded.

### Webset Event

| Field                | Notes                                                                                                     |
| -------------------- | --------------------------------------------------------------------------------------------------------- |
| **Event**            | **An item is added** by default, **An item is enriched**, **A webset finishes** or **A search finishes**. |
| **Only this webset** | Optional. The webset ID, not the external ID. Empty starts the workflow for every webset of the Exa team. |

The webhook hears every webset of your Exa team, including ones made outside ChainOS. Use **Only this webset** to pick one. Item and search events carry only the webset ID, so put the ID there, such as `{{ nodes.webset_1.id }}`. The external ID matches only **A webset finishes**.

```json
{
  "eventId": "event_01jk8m2x3y4z",
  "eventType": "webset.item.created",
  "websetId": "webset_01jk8m2x3y4z",
  "createdAt": "2026-12-23T09:00:05.000Z",
  "item": {
    "id": "witem_01jk8m2x3y4z",
    "type": "company",
    "url": "https://example.com/",
    "name": "Example Inc",
    "description": "Example Inc builds open source workflow tools.",
    "content": null,
    "properties": { "name": "Example Inc", "location": "Berlin, Germany", "industry": "Software" },
    "enrichments": { "wenrich_01jk8m2x3y4z": "Ada Lovelace" },
    "enrichmentList": [
      {
        "id": "wenrich_01jk8m2x3y4z",
        "title": "wenrich_01jk8m2x3y4z",
        "format": "text",
        "status": "completed",
        "result": ["Ada Lovelace"],
        "value": "Ada Lovelace",
        "reasoning": "The about page names Ada Lovelace as the founder.",
        "references": []
      }
    ],
    "criteria": [
      {
        "criterion": "Builds workflow automation software",
        "satisfied": "yes",
        "reasoning": "The home page describes a workflow automation product."
      }
    ],
    "matched": true,
    "createdAt": "2026-12-23T09:00:00.000Z"
  },
  "webset": null,
  "search": null
}
```

Only one of `item`, `webset` and `search` is filled, depending on the event:

- `item`, for the item events, has the same fields as an item from [List Webset Items](#list-webset-items). An event does not carry the titles of the enrichments, so `enrichments` holds each value by the enrichment's ID, such as `{{ trigger.item.enrichments["wenrich_01jk8m2x3y4z"] }}`. The IDs are in the `enrichments` of **Create Webset** or **Get Webset**.
- `webset`, for **A webset finishes**, has the same fields as the output of **Cancel Webset**: `{ id, status, finished, title, externalId, metadata, dashboardUrl, searches, enrichments, createdAt, updatedAt }`.
- `search`, for **A search finishes**, is `{ id, status, query, entityType, criteria, count, found, analyzed, completion, canceledReason, createdAt, updatedAt }`, the same as each of a webset's `searches`. Each criterion has its `description` and its `successRate`, the share of checked candidates that met it, from 0 to 100.

## Actions

| Node                      | What it does                                                         |
| ------------------------- | -------------------------------------------------------------------- |
| **Search**                | Searches the web by meaning, and reads or summarizes each result.    |
| **Get Contents**          | Reads pages as clean text, matching passages or summaries.           |
| **Answer**                | Answers a question from a web search, with its sources.              |
| **Run Agent**             | Gives Exa's research agent a task and returns its findings.          |
| **Get Agent Run**         | Checks on an agent run and reads its findings.                       |
| **Cancel Agent Run**      | Stops an agent run that is still going.                              |
| **Create Webset**         | Finds a list of companies, people or pages that match your criteria. |
| **Get Webset**            | Checks on a webset and reads its first items.                        |
| **List Webset Items**     | Reads the items of a webset, with the details Exa filled in.         |
| **Add Webset Enrichment** | Adds a detail for Exa to fill in for every item of a webset.         |
| **Cancel Webset**         | Stops the searches and enrichments still running in a webset.        |
| **Delete Webset**         | Deletes a webset and its items.                                      |

Most results include `costDollars`, Exa's estimate of what the request cost in US dollars, and `requestId`, which Exa support can look up.

### Search

| Field                                    | Notes                                                                                                                                                  |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Query**                                | What to look for, in plain words. Exa searches by meaning, not only by keywords.                                                                       |
| **Search type**                          | **Balanced** by default, **Fastest**, **Deeper** or **Deepest**. See [Search types](#search-types).                                                    |
| **Most results**                         | 1 to 100. 10 by default.                                                                                                                               |
| **Only these sites**                     | Optional. Domains to keep, separated by commas or one per line.                                                                                        |
| **Leave out these sites**                | Optional. Domains to drop.                                                                                                                             |
| **Published after**                      | Optional. A date such as `2026-01-31`, or an ISO date and time.                                                                                        |
| **Published before**                     | Optional. The same.                                                                                                                                    |
| **Read each result**                     | **The passages that match best** by default, **The full text**, **A summary**, or **Nothing, only the title and link**. Summaries cost a little extra. |
| **Most characters**                      | Optional, with passages or full text. Up to 1,000,000. Cuts the passages or the text of each page to this length.                                      |
| **Summary question**                     | Optional, with **A summary**. What the summary should focus on.                                                                                        |
| **Accept a cached copy up to, in hours** | Optional. Up to 720. Exa reads the page again when its copy is older. `0` always reads live, `-1` uses only the cache. Empty accepts any age.          |
| **Country**                              | Optional. A two-letter code such as `US`, so results suit someone there.                                                                               |
| **Write from the results**               | **No** by default, **A short text**, or **Data that fits a schema**. Exa writes from what it found, such as an answer. It adds a couple of seconds.    |
| **Schema**                               | With **Data that fits a schema**. At most 10 properties in all and 2 levels of nesting, and every array needs `items`.                                 |
| **Safe search**                          | Off by default. Leaves out unsafe content.                                                                                                             |

```json
{
  "count": 1,
  "results": [
    {
      "title": "A Guide to Web Scraping",
      "url": "https://example.com/blog/web-scraping-guide",
      "id": "https://example.com/blog/web-scraping-guide",
      "publishedDate": "2026-11-02T00:00:00.000Z",
      "author": "Ada Lovelace",
      "image": "https://example.com/images/scraping.png",
      "favicon": "https://example.com/favicon.ico",
      "text": null,
      "highlights": ["Collect data from websites only where the terms of use allow it."],
      "summary": null
    }
  ],
  "output": null,
  "grounding": [],
  "searchTimeMs": 812,
  "costDollars": 0.007,
  "requestId": "b5947044c4b78efa9552a7c89b306d95"
}
```

Only what **Read each result** asked for is filled: `highlights` is a list of passages, `text` the page text and `summary` the summary. `output` holds what Exa wrote when **Write from the results** is on, and `grounding` lists the sources of each part of it as `{ field, citations, confidence }`. Read the first link with `{{ nodes.search_1.results[0].url }}`.

#### Search types

| Type                          | Use it for                                                   |
| ----------------------------- | ------------------------------------------------------------ |
| **Balanced, about a second**  | Most searches. ChainOS waits up to 60 seconds.               |
| **Fastest, under a second**   | Quick lookups. ChainOS waits up to 15 seconds.               |
| **Deeper, a few seconds**     | Harder questions, where more searching finds better results. |
| **Deepest, up to 15 seconds** | The hardest questions. ChainOS waits up to 2 minutes.        |

**Fastest** reads only Exa's cache. It cannot write summaries, write from the results, or use **Accept a cached copy up to** while it reads the pages. The node will not run with those set, so pick another type or turn them off.

### Get Contents

| Field                                    | Notes                                                                                                                                                                               |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **URLs**                                 | One per line, or separated by a comma and a space, up to 100. `https://` is added when it is left out, and repeats are dropped. A comma inside a URL stays part of it.              |
| **Read the full text**                   | On by default.                                                                                                                                                                      |
| **Most characters**                      | Optional, with the full text. Up to 5,000,000. Cuts the text of each page to this length.                                                                                           |
| **Pick out the best passages**           | Off by default.                                                                                                                                                                     |
| **Passages about**                       | Optional. What the passages should be about.                                                                                                                                        |
| **Write a summary**                      | Off by default.                                                                                                                                                                     |
| **Summary question**                     | Optional. What the summary should focus on.                                                                                                                                         |
| **Summary schema**                       | Optional. A JSON Schema, so each `summary` comes back as data. See [Structured answers](#structured-answers).                                                                       |
| **Accept a cached copy up to, in hours** | The same as in **Search**.                                                                                                                                                          |
| **Live read timeout, in seconds**        | Optional. Up to 90. How long Exa may spend reading a page live. 10 by default.                                                                                                      |
| **Also read linked pages**               | Optional. How many pages linked from each URL to read too. Exa reads at most 100 linked pages in one request, counting every URL, so keep this times the number of URLs within 100. |
| **Linked pages about**                   | Optional. Words that pick which linked pages to read, separated by commas.                                                                                                          |

Turn on at least one of the full text, the passages and the summary.

```json
{
  "count": 1,
  "results": [
    {
      "title": "A Guide to Web Scraping",
      "url": "https://example.com/blog/web-scraping-guide",
      "text": "# A Guide to Web Scraping\n\nCollect data from websites only where the terms of use allow it.",
      "highlights": [],
      "summary": null
    }
  ],
  "failed": [
    { "url": "https://example.com/missing", "error": "CRAWL_NOT_FOUND", "httpStatus": 404 }
  ],
  "costDollars": 0.001,
  "requestId": "b5947044c4b78efa9552a7c89b306d95"
}
```

Each result has the same fields as in **Search**. A page Exa could not read does not fail the node. It is listed in `failed` with Exa's error tag and the status the site answered with.

### Answer

| Field                   | Notes                                                                                          |
| ----------------------- | ---------------------------------------------------------------------------------------------- |
| **Question**            | What to answer.                                                                                |
| **Model**               | **Exa** by default, **Exa Fast**, **Exa Pro** or **Exa Research**. Exa Research takes longest. |
| **Instructions**        | Optional. How the answer should be written, such as `Answer in one sentence.`                  |
| **Schema**              | Optional. A JSON Schema, so `answer` comes back as data with these fields.                     |
| **Include source text** | Off by default. Adds the text of each source to its citation.                                  |

```json
{
  "answer": "Web scraping is collecting data from websites with a program instead of by hand.",
  "citations": [
    {
      "title": "A Guide to Web Scraping",
      "url": "https://example.com/blog/web-scraping-guide",
      "publishedDate": "2026-11-02T00:00:00.000Z",
      "author": "Ada Lovelace",
      "text": null
    }
  ],
  "costDollars": 0.005,
  "requestId": "b5947044c4b78efa9552a7c89b306d95"
}
```

### Run Agent

Exa's research agent searches, reads and reasons over many steps to finish a task, such as building a list or filling in missing details.

| Field                          | Notes                                                                                                                                              |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Instructions**               | What the agent should find out or do, in plain words.                                                                                              |
| **Effort**                     | **Automatic** by default, **Minimal**, **Low**, **Medium**, **High** or **Extra high**. More effort searches more, takes longer and costs more.    |
| **System prompt**              | Optional. Rules the agent should follow, such as `Only use official company websites as sources.`                                                  |
| **Schema**                     | Optional. A JSON Schema, so the findings also come back as data in `data`.                                                                         |
| **Records to work on**         | Optional. A JSON list of objects to research or enrich, such as rows from a sheet. A single object also works.                                     |
| **Spend at most, in dollars**  | Optional. 1 to 100. With **Automatic** effort the run stops at $5 when this is empty. With the other efforts it caps only email and phone lookups. |
| **Wait for the run to finish** | On by default. **No** returns the id right away.                                                                                                   |
| **Wait up to, in seconds**     | 300 by default, 600 at most.                                                                                                                       |

```json
{
  "id": "agent_run_01jx0q0b0d6xhhp7m5vfw6r1g0",
  "status": "completed",
  "finished": true,
  "stopReason": "schema_satisfied",
  "text": "Acme and Globex are open source workflow startups in Berlin.",
  "data": { "companies": [{ "name": "Acme", "website": "https://acme.example" }] },
  "grounding": [
    {
      "field": "companies[0].website",
      "citations": [{ "url": "https://acme.example", "title": "Acme" }],
      "confidence": "high"
    }
  ],
  "error": null,
  "costDollars": 0.1,
  "usage": { "agentComputeUnits": 1, "searches": 12, "emails": 0, "phoneNumbers": 0 },
  "createdAt": "2026-12-01T10:00:00.000Z",
  "completedAt": "2026-12-01T10:01:30.000Z"
}
```

`status` is `queued`, `running`, `completed`, `failed` or `cancelled`, and `finished` is `true` once it is one of the last three. `text` and `data` stay `null` until the run is over. A run that fails stops the node when the node waited for it. See [Waiting for long jobs](#waiting-for-long-jobs).

### Get Agent Run

Takes the **Run ID** from a **Run Agent** node, such as `{{ nodes.agent_1.id }}`, and returns the same output. **Wait for the run to finish** is off by default here, so the node reports the run as it is. A failed run then comes back with `status` set to `failed` and Exa's message in `error`. Turn the wait on to wait up to 600 seconds, and the node fails when the run does.

### Cancel Agent Run

Takes the **Run ID** and stops the run. It returns the same output, with `status` set to `cancelled`. A cancelled run keeps no findings, and what it used so far is still billed. A run that was already over comes back as it is.

### Create Webset

| Field                             | Notes                                                                                                                                                                                          |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **What to find**                  | A description of the list, such as `AI startups in Europe that raised a Series A this year`.                                                                                                   |
| **How many**                      | 1 to 10,000. 10 by default. Exa aims for this many but may find fewer. Each item costs credits.                                                                                                |
| **Kind of result**                | **Let Exa decide** by default, **Companies**, **People**, **Articles**, **Research papers**, or **Something else**.                                                                            |
| **Describe the kind of result**   | With **Something else**. 2 to 200 characters, such as `Open source GitHub repositories`.                                                                                                       |
| **Criteria**                      | Optional. What every result must meet, one per line, up to 5 of up to 1000 characters each. Exa works them out from the query when empty.                                                      |
| **Enrichments**                   | Optional. Details Exa fills in for each result, one per line. See [Websets](#websets).                                                                                                         |
| **Title**                         | Optional. The name shown in Exa.                                                                                                                                                               |
| **External ID**                   | Optional. Your own ID for the webset, up to 300 characters. Exa refuses a second webset with the same one, and **Get Webset** and **List Webset Items** accept it in place of the webset's ID. |
| **Wait for the webset to finish** | Off by default. Websets often take many minutes.                                                                                                                                               |
| **Wait up to, in seconds**        | 300 by default, 600 at most.                                                                                                                                                                   |

```json
{
  "id": "webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
  "status": "idle",
  "finished": true,
  "title": "AI startups in Europe",
  "externalId": null,
  "metadata": {},
  "dashboardUrl": "https://websets.exa.ai/webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
  "searches": [
    {
      "id": "wsearch_01jx0q0b0d6xhhp7m5vfw6r1g4",
      "status": "completed",
      "query": "AI startups in Europe",
      "entityType": "company",
      "criteria": [{ "description": "Is based in Europe", "successRate": 40 }],
      "count": 10,
      "found": 10,
      "analyzed": 42,
      "completion": 100,
      "canceledReason": null,
      "createdAt": "2026-12-01T10:00:00.000Z",
      "updatedAt": "2026-12-01T10:05:00.000Z"
    }
  ],
  "enrichments": [
    {
      "id": "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3",
      "status": "completed",
      "title": "CEO email",
      "description": "Work email of the CEO",
      "format": "email"
    }
  ],
  "count": 1,
  "items": [],
  "createdAt": "2026-12-01T10:00:00.000Z",
  "updatedAt": "2026-12-01T10:05:00.000Z"
}
```

`status` is `idle` once every search and enrichment is done, and `pending`, `running` or `paused` before. `finished` is `true` when it is `idle`. `dashboardUrl` opens the webset in Exa, and `metadata` holds the metadata the webset has in Exa. Each search has its criteria, how many items it aims for, has found and has checked, and how far along it is. Without the wait, the node returns right away with no items. When it waits, `items` holds the first 100 items, each shaped as in [List Webset Items](#list-webset-items).

### Get Webset

Takes the **Webset ID**, such as `{{ nodes.webset_1.id }}`, or the external ID you gave the webset, and returns the same output as **Create Webset**. **Include items** is on by default and adds the first 100 items. Read more with **List Webset Items**. **Wait for the webset to finish** is off by default, and waits up to 600 seconds when on.

### List Webset Items

| Field             | Notes                                                                                                     |
| ----------------- | --------------------------------------------------------------------------------------------------------- |
| **Webset ID**     | The id from **Create Webset**, or its external ID.                                                        |
| **Most items**    | 1 to 1000. 100 by default.                                                                                |
| **Continue from** | Optional. The `nextCursor` of an earlier **List Webset Items**, such as `{{ nodes.items_1.nextCursor }}`. |

```json
{
  "count": 1,
  "items": [
    {
      "id": "witem_01jx0q0b0d6xhhp7m5vfw6r1g2",
      "type": "company",
      "url": "https://acme.example",
      "name": "Acme",
      "description": "Acme builds open source workflow tools for small teams.",
      "content": null,
      "properties": { "name": "Acme", "location": "Berlin, Germany", "employees": 42 },
      "enrichments": { "CEO email": "ada@acme.example", "Employees": 42 },
      "enrichmentList": [
        {
          "id": "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g3",
          "title": "CEO email",
          "format": "email",
          "status": "completed",
          "result": ["ada@acme.example"],
          "value": "ada@acme.example",
          "reasoning": "The about page lists Ada as CEO with this address.",
          "references": [
            { "title": "About Acme", "snippet": null, "url": "https://acme.example/about" }
          ]
        }
      ],
      "criteria": [
        { "criterion": "Is based in Europe", "satisfied": "yes", "reasoning": "Based in Berlin." }
      ],
      "matched": true,
      "createdAt": "2026-12-01T10:02:00.000Z"
    }
  ],
  "hasMore": false,
  "nextCursor": null
}
```

Items come oldest first. Each item has:

- `type`: `company`, `person`, `article`, `research_paper` or `custom`.
- `name`: the name of the company or person, or the title of the article.
- `content`: the text of the page, for companies, articles and papers.
- `properties`: everything Exa knows about the item, such as a company's location or a person's position.
- `enrichments`: each enrichment's value by its title. A `number` enrichment is a number, and a value is `null` until Exa fills it in. When two enrichments share a title, the second is listed by its ID.
- `enrichmentList`: every enrichment with its `status`, all its values in `result`, the `reasoning` and the `references` it comes from.
- `criteria`: whether the item met each criterion, as `yes`, `no` or `unclear`. `matched` is `false` when it failed one.

When `hasMore` is `true`, put `nextCursor` in **Continue from** of another **List Webset Items** to read on.

### Add Webset Enrichment

| Field               | Notes                                                                                                                                        |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| **Webset ID**       | The id from **Create Webset**. The external ID does not work here.                                                                           |
| **What to fill in** | A description, such as `The company's latest funding stage`.                                                                                 |
| **Format**          | **Let Exa decide** by default, **Text**, **Date**, **Number**, **One of a list of options**, **Email address**, **Phone number** or **URL**. |
| **Options**         | With **One of a list of options**. One per line, up to 150.                                                                                  |

```json
{
  "id": "wenrich_01jx0q0b0d6xhhp7m5vfw6r1g6",
  "status": "pending",
  "websetId": "webset_01jx0q0b0d6xhhp7m5vfw6r1g1",
  "title": "Funding stage",
  "description": "The company's latest funding stage",
  "format": "options",
  "options": ["Seed", "Series A", "Series B"],
  "createdAt": "2026-12-01T10:10:00.000Z"
}
```

Exa fills the enrichment in for every item in the background. **Get Webset** shows when it is done, and **List Webset Items** reads the values.

### Cancel Webset

Takes the **Webset ID**, not the external ID, and stops every search and enrichment still running in it. It returns the webset like **Create Webset**, without `count` and `items`. The webset keeps the items it found so far.

### Delete Webset

Takes the **Webset ID**, not the external ID, and deletes the webset and its items. It returns `{ id, deleted, title, externalId }`, and `deleted` is always `true`.

## Structured answers

**Search** with **Write from the results**, **Get Contents** with **Summary schema**, **Answer**, **Run Agent** and the **New Search Results** and **Page Changed** triggers can return data instead of text. Give them a JSON Schema, and the result follows it, so later nodes can rely on its fields:

```json
{
  "type": "object",
  "properties": {
    "companies": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": { "name": { "type": "string" }, "website": { "type": "string" } }
      }
    }
  },
  "required": ["companies"]
}
```

The data lands in `output` for **Search** and **New Search Results**, in each result's `summary` for **Get Contents**, in `answer` for **Answer**, in `data` for **Run Agent**, and in each change's `content` for **Page Changed**. Read it with an expression such as `{{ nodes.answer_1.answer.companies[0].website }}`.

The schema must be a JSON object. For **Search**, **New Search Results** and **Page Changed** it must describe an object: leave `type` out or set it to `"object"`, and any other `type` is refused before Exa is called. **Search** accepts at most 10 properties in all and 2 levels of nesting, and every array needs `items`.

## Waiting for long jobs

Agent runs and websets can take minutes. **Run Agent** waits by default, and **Create Webset** returns right away by default.

- With the wait on, the node checks every few seconds until the job is over or **Wait up to** passes, 600 seconds at most. A job that is not over by then does not fail the node. It returns with `finished` set to `false`, and the job keeps running at Exa.
- With the wait off, the node returns the `id` right away with `finished` set to `false`.

Either way, pick the result up later with **Get Agent Run** or **Get Webset**, using the `id`. For a job that takes longer than the node can wait, turn the wait off, add a [Wait](/general/nodes/logic/#wait) node set to the time the job usually needs, then the **Get** node with its own wait on. Follow it with an [If](/general/nodes/logic/#if) on `{{ nodes.agent_2.finished }}`, the key of the **Get** node, to handle a job that is still not over. A run is stopped after 15 minutes of work by default, and time spent at a **Wait** node does not count. See [Limits](/general/reference/limits/).

For websets, the **Webset Event** trigger with **A webset finishes** is another way: a second workflow starts when the webset is done.

## Websets

A webset is a list of companies, people, articles or other pages that Exa finds and checks for you. Criteria are the conditions every item must meet, and enrichments are the details Exa then looks up for each item, such as an email address or a headcount.

In **Create Webset**, write each enrichment on its own line. Start a line with `text:`, `date:`, `number:`, `email:`, `phone:` or `url:` to pick its format, or leave the prefix out and Exa picks:

```text
email: Work email of the CEO
number: Number of employees
What the company sells
```

Only these prefixes are recognised. Any other line, including one that starts with another word and a colon such as `Note: the founder`, is used whole as the description. For a list of options, add the enrichment with **Add Webset Enrichment** instead.

To use the items, loop over `{{ nodes.items_1.items }}` with a [Loop](/general/nodes/logic/#loop) node and read each item's fields inside it:

```text
{{ loop.item.name }}
{{ loop.item.url }}
{{ loop.item.enrichments["CEO email"] }}
```

The key in `enrichments` is the enrichment's title as Exa shows it, which can differ from the line you wrote. Check `enrichments` in a test run of **Get Webset** for the exact titles.

## Good to know

- **Run every** and **Check every** run at most every hour. Exa may start a run up to 30 minutes late.
- ChainOS rejects a delivery whose signature is more than 5 minutes old, so keep the server clock right.
- **Search**, **Answer** and **Get Contents** can take from seconds to a few minutes. **Answer** with **Exa Research** can take up to 5 minutes, and a node that waits up to 10.
- A rejected key, running out of credits, a spending limit on the key or the team, and a plan that does not include a feature each fail the node with a message that says so.
- When Exa asks ChainOS to slow down for up to 5 seconds, ChainOS waits and tries once more. Longer rate limits fail the node.
- An external ID works in place of a **Webset ID** in **Get Webset** and **List Webset Items**. **Add Webset Enrichment**, **Cancel Webset** and **Delete Webset** need the webset's ID.
- To read a list of URLs one at a time, put **Get Contents** inside a **Loop**, or give it up to 100 URLs at once.
- A response from Exa can be at most as large as the [HTTP response limit](/general/reference/limits/), 5 MB by default. Use **Most characters** or fewer results when pages are long.
