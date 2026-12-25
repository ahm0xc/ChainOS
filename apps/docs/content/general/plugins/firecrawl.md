---
title: Firecrawl
description: Scrape pages, search the web, and crawl whole sites into Markdown or data.
---

The Firecrawl plugin reads web pages for you. It turns a page into clean Markdown, pulls structured data out of it, searches the web, lists the pages of a site and crawls whole sites. Usage is billed to your Firecrawl credits.

## Set up

::steps

:::step{title="Open the API keys page"}
Sign in at [firecrawl.dev](https://www.firecrawl.dev) and open the [API keys page](https://www.firecrawl.dev/app/api-keys).
:::

:::step{title="Copy a key"}
Copy your key, or choose **Create** to make a new one for ChainOS. It starts with `fc-`.

::::note
Usage is billed to your Firecrawl credits.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Firecrawl**. Paste the key into **API key**, choose **Test**, then **Add plugin**. **Test** reports the credits left.
:::

::

## Actions

| Node                 | What it does                                                 |
| -------------------- | ------------------------------------------------------------ |
| **Scrape**           | Reads one page as Markdown, HTML, links or a screenshot.     |
| **Extract Data**     | Pulls structured data out of a page with a prompt or schema. |
| **Search**           | Searches the web, news or images, and can read each result.  |
| **Map**              | Lists the pages of a website without reading them.           |
| **Crawl**            | Follows the links of a website and reads every page.         |
| **Get Crawl**        | Checks on a crawl and reads the pages it has scraped.        |
| **Cancel Crawl**     | Stops a crawl that is still running.                         |
| **Get Credit Usage** | Reads how many credits are left in this billing period.      |

### Scrape

| Field                                      | Notes                                                                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| **URL**                                    | The page to read. `https://` is added when it is left out.                                                                    |
| **Formats**                                | Separated by commas. Any of `markdown`, `summary`, `html`, `rawHtml`, `links`, `images`, `screenshot`. `markdown` by default. |
| **Only the main content**                  | On by default. Leaves out headers, navigation and footers.                                                                    |
| **Only these tags**                        | Optional. Tags, classes or ids to keep, separated by commas.                                                                  |
| **Leave out these tags**                   | Optional. Tags, classes or ids to remove.                                                                                     |
| **Wait before reading, in milliseconds**   | Optional. Up to 60000. For pages that load their content with JavaScript.                                                     |
| **Load as a phone**                        | Off by default.                                                                                                               |
| **Accept a cached copy up to, in seconds** | Optional. Firecrawl uses a cached copy this fresh. `0` always loads the page. Empty means 2 days.                             |
| **Country**                                | Optional. A two-letter code such as `US` to load the page from.                                                               |
| **Proxy**                                  | **Automatic**, **Basic** or **Enhanced**. Enhanced costs more credits.                                                        |
| **Timeout in seconds**                     | 60 by default, 300 at most.                                                                                                   |

```json
{
  "url": "https://example.com/",
  "markdown": "# Example Domain\n\nThis domain is for use in documentation examples.",
  "summary": null,
  "html": null,
  "rawHtml": null,
  "links": [],
  "images": [],
  "screenshot": null,
  "metadata": {
    "title": "Example Domain",
    "description": null,
    "language": "en",
    "sourceUrl": "https://example.com",
    "statusCode": 200
  },
  "warning": null
}
```

Only the formats you asked for are filled. The rest are `null`, or an empty list for `links` and `images`. `metadata` also carries any other tags the page has, such as `ogImage`. `screenshot` is a link that expires after a day.

### Extract Data

Takes a **URL** and a **Prompt**, a **Schema**, or both. The prompt says what to pull out in plain words. The schema is a JSON Schema that the data must follow, so later nodes can rely on its fields:

```json
{
  "type": "object",
  "properties": {
    "plans": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": { "name": { "type": "string" }, "pricePerMonth": { "type": "number" } }
      }
    }
  }
}
```

The other fields are the same as in **Scrape**. The result is in `data`:

```json
{
  "url": "https://example.com/pricing",
  "data": { "plans": [{ "name": "Starter", "pricePerMonth": 0 }] },
  "metadata": { "title": "Pricing", "statusCode": 200 },
  "warning": null
}
```

### Search

| Field                     | Notes                                                                    |
| ------------------------- | ------------------------------------------------------------------------ |
| **Query**                 | Up to 500 characters. Operators such as `site:` and quotes work.         |
| **Most results**          | 1 to 100. 10 by default.                                                 |
| **Sources**               | Separated by commas. Any of `web`, `news`, `images`. `web` by default.   |
| **From the past**         | **Any time**, **Hour**, **Day**, **Week**, **Month** or **Year**.        |
| **Location**              | Optional. A place to search from, such as `Berlin, Germany`.             |
| **Country**               | Optional. A two-letter country code.                                     |
| **Only these sites**      | Optional. Domains to keep, separated by commas.                          |
| **Leave out these sites** | Optional. Domains to drop. Cannot be combined with **Only these sites**. |
| **Read the pages**        | Off by default. Also scrapes each web result into `markdown`.            |
| **Timeout in seconds**    | 60 by default, 300 at most.                                              |

The output has the results in `web`, `news` and `images`, with `count` for all of them together and `creditsUsed`. Each web result has `url`, `title`, `description`, `position` and `markdown`.

### Map

Takes the **URL** of a site and returns up to **Most links** of its pages, 500 by default. **Search** puts the pages that match a text first. Each link has `url`, `title` and `description`. Map does not read the pages, so it is the quick way to find the ones worth scraping.

### Crawl

| Field                                         | Notes                                                                           |
| --------------------------------------------- | ------------------------------------------------------------------------------- |
| **URL**                                       | Where the crawl starts. Only pages under this address are followed by default.  |
| **Most pages**                                | 1 to 10000. 50 by default. Each page costs at least one credit.                 |
| **Prompt**                                    | Optional. Describes what to crawl in plain words. The fields below win over it. |
| **Only these paths**                          | Optional. Regular expressions matched against the path, one per line.           |
| **Leave out these paths**                     | Optional. Regular expressions, one per line.                                    |
| **Most links deep**                           | Optional. How many links away from the start a page may be.                     |
| **Sitemap**                                   | Use it along with the links, ignore it, or use only the sitemap.                |
| **Also follow links above the start address** | Off by default.                                                                 |
| **Follow links to subdomains**                | Off by default.                                                                 |
| **Follow links to other sites**               | Off by default.                                                                 |
| **Formats** and the page fields               | The same as in **Scrape**, applied to every page.                               |
| **Wait for the crawl to finish**              | On by default. **No** returns the id right away.                                |
| **Wait up to, in seconds**                    | 300 by default, 600 at most.                                                    |

```json
{
  "id": "4f1c9d2e-7a3b-4c5d-9e8f-0a1b2c3d4e5f",
  "status": "completed",
  "finished": true,
  "total": 2,
  "completed": 2,
  "creditsUsed": 2,
  "expiresAt": "2027-01-15T09:30:00.000Z",
  "count": 2,
  "hasMore": false,
  "nextCursor": null,
  "pages": [{ "url": "https://example.com/", "markdown": "# Example Domain" }]
}
```

Each page in `pages` has the same fields as the output of **Scrape**. Loop over them with a **Loop** node.

A crawl that is not over when the wait ends does not fail the node. It returns with `finished` set to `false` and the pages scraped so far, and the crawl keeps running at Firecrawl. Read it later with **Get Crawl**, for example after a **Wait** node.

A crawl that fails after it read some pages returns them with `status` set to `failed`. The node only fails when there are no pages.

### Get Crawl

Takes the **Crawl ID** from a **Crawl** node and returns the same output. It reads up to **Most pages** pages, 100 by default, and `hasMore` is true when the crawl holds more. **Wait for the crawl to finish** is off by default here, so the node reports the status as it is.

When `hasMore` is true, `nextCursor` says where to read on. Pass it to **Continue from** in another **Get Crawl** node, such as `{{ nodes.crawl_1.nextCursor }}`, to get the pages after those.

Firecrawl keeps the results of a crawl for 24 hours.

### Cancel Crawl

Takes the **Crawl ID** and stops the crawl. Pages scraped before the cancel still cost credits, and **Get Crawl** can still read them.

### Get Credit Usage

Returns the credits left in `remainingCredits`, the credits the plan includes in `planCredits`, and the billing period in `billingPeriodStart` and `billingPeriodEnd`, as ISO dates.

## Good to know

- A scrape costs one credit per page. **Extract Data**, the **Enhanced** proxy and **Read the pages** in a search cost more.
- A response from Firecrawl can be at most as large as the [HTTP response limit](/general/reference/limits/), 5 MB by default. Keep **Most pages** low when the pages are long, or ask for fewer formats.
- **Scrape** and **Extract Data** can run for up to 5 minutes and a **Crawl** can wait for up to 10, longer than other nodes.
- To scrape a list of URLs, put **Scrape** inside a **Loop**.
- A rejected key, running out of credits and rate limits each fail the node with a message that says so.
