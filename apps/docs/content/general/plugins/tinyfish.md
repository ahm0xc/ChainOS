---
title: TinyFish
description: Run AI web agents on real websites, search the web and read pages as Markdown.
---

The TinyFish plugin works with the web for you. Its agent opens a real browser, follows a goal you write in plain words and returns the result as JSON. It can also search the web and read pages as Markdown. Agent runs are billed to your TinyFish wallet. Search and fetch are free within a daily allowance.

## Set up

::steps

:::step{title="Open the API keys page"}
Sign in at [tinyfish.ai](https://tinyfish.ai) and open the [API keys page](https://agent.tinyfish.ai/api-keys).
:::

:::step{title="Create a key"}
Choose **Create API Key** and copy it. TinyFish shows the key only once.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **TinyFish**. Paste the key into **API key**, choose **Test**, then **Add plugin**.
:::

::

## Actions

| Node            | What it does                                                         |
| --------------- | -------------------------------------------------------------------- |
| **Run Agent**   | Gives an AI agent a goal and a website, and returns the result.      |
| **Search**      | Searches the web, news or research papers, and can read each result. |
| **Fetch Pages** | Reads up to 10 pages as Markdown, HTML or a JSON document tree.      |

### Run Agent

| Field                           | Notes                                                                                   |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| **URL**                         | The website the agent starts on.                                                        |
| **Goal**                        | What the agent should do, in plain words. Say what to return.                           |
| **Output schema**               | Optional. A JSON Schema the result must match.                                          |
| **Browser**                     | **Standard**, or **Stealth** for sites that block bots.                                 |
| **Mode**                        | **Default**, or **Strict**, which gives up as soon as something goes wrong.             |
| **Most steps**                  | Optional. From 1 to 500. 150 when empty.                                                |
| **Timeout in seconds**          | 300 by default, 1800 at most. The node itself waits no longer than 13 minutes.          |
| **Proxy country**               | Optional. A two-letter code to browse from that country.                                |
| **Use a saved browser profile** | Reuses the sign-ins saved in a TinyFish browser profile. **Profile ID** picks one.      |
| **Use vault credentials**       | Lets the agent log in with credentials from the password manager connected to TinyFish. |

A failed run stops the workflow with the reason TinyFish gave. When the agent is still working after the node stops waiting, the node fails and reports the run ID. The run is not stopped at TinyFish.

```json
{
  "runId": "a1b2c3d4-e5f6-7890-abcd-ef1234567890",
  "status": "COMPLETED",
  "result": {
    "plans": [
      { "name": "Starter", "price": 0 },
      { "name": "Pro", "price": 29 }
    ]
  },
  "steps": 7,
  "startedAt": "2026-01-15T09:30:00Z",
  "finishedAt": "2026-01-15T09:30:41Z"
}
```

### Search

| Field                         | Notes                                                              |
| ----------------------------- | ------------------------------------------------------------------ |
| **Query**                     | Up to 2000 characters.                                             |
| **Search in**                 | **The web**, **News** or **Research papers**.                      |
| **Country**                   | Optional. A two-letter code for local results.                     |
| **Language**                  | Optional. A code such as `en` or `de`.                             |
| **Only these sites**          | Optional. Domains to keep, separated by commas.                    |
| **Leave out these sites**     | Optional. Domains to drop, separated by commas.                    |
| **From the past, in minutes** | Optional. Only results this recent. Cannot be combined with dates. |
| **After** and **Before**      | Optional. Dates such as `2026-06-01`.                              |
| **Page**                      | Optional. From 0 to 10, for results past the first page.           |
| **Read the pages**            | Also reads each result as Markdown into `content`.                 |

```json
{
  "query": "open source workflow automation",
  "page": 0,
  "count": 1,
  "results": [
    {
      "position": 1,
      "title": "Example Domain",
      "url": "https://example.com/",
      "snippet": "This domain is for use in documentation examples.",
      "siteName": "example.com",
      "date": null,
      "publisher": null,
      "authors": [],
      "year": null,
      "content": null,
      "contentError": null
    }
  ]
}
```

### Fetch Pages

| Field               | Notes                                                            |
| ------------------- | ---------------------------------------------------------------- |
| **URLs**            | Up to 10, one per line or separated by commas. A list works too. |
| **Format**          | **Markdown**, **HTML** or **JSON document tree**.                |
| **List the links**  | Fills `links` with the links on each page.                       |
| **List the images** | Fills `imageLinks` with the images on each page.                 |

Pages that could not be read are listed in `errors` and do not stop the workflow.

```json
{
  "pages": [
    {
      "url": "https://example.com",
      "finalUrl": "https://example.com/",
      "title": "Example Domain",
      "description": null,
      "language": "en",
      "author": null,
      "publishedDate": null,
      "text": "# Example Domain\n\nThis domain is for use in documentation examples.",
      "links": [],
      "imageLinks": []
    }
  ],
  "errors": []
}
```
