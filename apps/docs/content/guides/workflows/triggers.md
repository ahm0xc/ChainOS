---
title: Triggers
description: Start a workflow by hand, from a webhook or on a schedule.
---

A trigger is the node a run starts from. Its output is available to every later node as `trigger`.

## Manual Trigger

Starts the workflow from the **Run** button, from a [Run Workflow](/guides/nodes/run-workflow/) node in another workflow, or from a coding agent.

| Field     | Default | Notes                                    |
| --------- | ------- | ---------------------------------------- |
| **Input** | `{}`    | JSON that the run receives as `trigger`. |

A workflow can have only one Manual Trigger.

## Webhook Trigger

Starts the workflow when an HTTP request arrives.

| Field                      | Default         | Options                                                                             |
| -------------------------- | --------------- | ----------------------------------------------------------------------------------- |
| **Method**                 | `ANY`           | `ANY`, `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, `HEAD`                              |
| **Authentication**         | **None**        | **None**, **Basic auth**, **Header**, **JWT**, **HMAC signature**                   |
| **IP allowlist**           | Empty           | Addresses and CIDR ranges, separated by commas or new lines                         |
| **Ignore bots**            | **No**          | **No**, **Yes**                                                                     |
| **Accept files**           | **No**          | **No**, **Yes**                                                                     |
| **Raw body**               | **No**          | **No**, **Yes**                                                                     |
| **Allowed origins (CORS)** | Empty           | Origins separated by commas, or `*`                                                 |
| **Reply**                  | **Immediately** | **Immediately**, **When the workflow finishes**, **With a Respond to Webhook node** |

`ANY` accepts `GET`, `POST`, `PUT`, `PATCH` and `DELETE`. A `HEAD` request starts a run only when **Method** is `HEAD`, so that an uptime check or a link preview does not start one by accident.

A webhook made before these settings existed keeps working as it did: no authentication, any address, no files, and an immediate reply.

### URLs

Each webhook trigger has two URLs, shown in its settings once the workflow has saved.

| URL                | Address                   | What it runs                                                                   |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------ |
| **Production URL** | `/api/hooks/<token>`      | The published version, while the workflow is Active. Otherwise it returns 404. |
| **Test URL**       | `/api/hooks/test/<token>` | The draft, once, after you choose **Listen for a test request**.               |

Listening for a test request lasts two minutes. The test URL makes every check the production URL makes, with the settings of the draft, so you can try your authentication before you publish. A request that fails a check does not use up the listener.

::caution
With **Authentication** set to **None**, the token in the URL is the only thing protecting a webhook. Treat the URL like a password, or turn authentication on.
::

### Authentication

A request that fails the check gets `401` with the body `{ "error": "Unauthorized." }` and starts no run. The reply is the same whatever was wrong, so a caller cannot learn whether the name or the password was the mistake.

A password, key or signing secret is never written into the workflow. Save it as a [secret](/guides/projects/secrets/) in the project and put its name in the field, as `{{ secrets.WEBHOOK_SECRET }}`. The field takes one secret and nothing else. Because the workflow holds only the name, the value does not appear in the editor, in run data, in a shared template, or to a coding agent.

| Type               | The caller sends                              | Fields                                                                                             |
| ------------------ | --------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| **Basic auth**     | `Authorization: Basic ...`                    | **Username** (text or a secret), **Password** (a secret)                                           |
| **Header**         | A header you name, such as `X-Api-Key`        | **Header name**, **Header value** (a secret)                                                       |
| **JWT**            | `Authorization: Bearer <token>`               | **Algorithm**, **Secret or public key** (a secret), **Issuer** and **Audience** (both optional)    |
| **HMAC signature** | A header holding the HMAC of the request body | **Signing secret** (a secret), **Signature header**, **Algorithm**, **Signature encoding**, prefix |

**JWT.** Choose the algorithm the tokens are signed with: `HS256`, `HS384` or `HS512` with a shared secret, or `RS`, `PS` and `ES` at the same three sizes with a PEM public key. A token that names any other algorithm is refused, as is one whose `exp` has passed or whose `nbf` is still ahead. When **Issuer** or **Audience** is filled in, the token's `iss` or `aud` has to match. The claims reach the workflow as `trigger.jwt`.

**HMAC signature.** This is how most services sign the webhooks they send. ChainOS computes the HMAC of the exact bytes of the body with your signing secret and compares it with the header. Set **Signature prefix** when the sender puts text before the signature, such as `sha256=` for GitHub. To sign a request yourself:

```bash
BODY='{"event":"paid"}'
SIGNATURE=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$SIGNING_SECRET" | sed 's/^.* //')
curl -X POST "$URL" -H "X-Signature: $SIGNATURE" -d "$BODY"
```

The check covers the body only. A sender that also signs a timestamp or the URL, such as Stripe or Slack, needs its own plugin trigger, or **Raw body** and a check in a Code node.

### IP allowlist

With addresses in **IP allowlist**, a request from any other address gets `403` and starts no run. IPv4 and IPv6 both work, alone or as a range such as `198.51.100.0/24`.

Behind a reverse proxy every request seems to come from the proxy. Set [`TRUSTED_PROXY_COUNT`](/self-hosted/configuration/#reverse-proxies) to the number of proxies in front of ChainOS, and the address is taken from the entry that your own proxy added to `X-Forwarded-For`. While that number is not set, the header is ignored for the allowlist, because a caller could write any address into it. An allowlist behind a proxy then refuses everyone until you set it.

### Ignore bots

Chat apps and search engines open a URL when they see one. With **Ignore bots** on, a request whose `User-Agent` belongs to a link previewer, a crawler or an uptime monitor gets `403` and starts no run. This is a convenience and not a protection, because a caller can send any `User-Agent`.

### What the workflow receives

```json
{
  "method": "POST",
  "headers": { "content-type": "application/json" },
  "query": { "source": "signup" },
  "body": { "email": "ada@example.com" }
}
```

- Header names are lowercase.
- `headers` never includes `cookie`, `authorization` or `proxy-authorization`, and with **Header** authentication it leaves out that header too.
- `body` is an object for JSON and form posts, text for anything else, and `null` when the request has no body.
- `rawBody` is added when **Raw body** is on. It is the body as the exact text that was sent, for a workflow that checks a signature itself. It is empty for a file upload.
- `jwt` is added with **JWT** authentication and holds the token's claims.
- `files` is added when **Accept files** is on.

### Files

With **Accept files** on, the trigger reads uploads as files that later nodes can use, in the same way as a file from a node such as Google Drive's **Download File**.

| The request                                    | `body`                        | `files`                                   |
| ---------------------------------------------- | ----------------------------- | ----------------------------------------- |
| A `multipart/form-data` form                   | The text fields, as an object | One file for each file field, by its name |
| Any body that is not JSON, a form post or text | `null`                        | One file, under `data`                    |
| JSON, a form post, text, or no body            | As without **Accept files**   | Empty                                     |

```json
{
  "body": { "note": "Q3 report" },
  "files": {
    "report": { "name": "q3.pdf", "mimeType": "application/pdf", "size": 48213, "id": "..." }
  }
}
```

Pass a file on with an expression such as `{{ trigger.files.report }}`. Two files sent under the same field name become `report` and `report_2`. A binary body takes its name from a `Content-Disposition` header when the request has one.

A file can be used only during the run it started. The files of one request together may be as large as [`BINARY_DATA_MAX_MB`](/self-hosted/configuration/#files) allows: 5 MB when files are kept in memory, 250 MB on disk and 500 MB in S3, unless you change it. The text fields of a form share the normal body limit. A form may have up to 100 parts and 20 files, and a field name up to 200 characters. A request that passes a limit is dropped as soon as it does, without being read to its end, and gets `413`.

With **Accept files** off, a multipart form or a binary body is read as text, as before.

### Calling from a browser

A page on another site can only call the webhook when its origin is listed in **Allowed origins (CORS)**, for example `https://app.example.com`. Use `*` to allow any origin. ChainOS then answers the browser's `OPTIONS` preflight and adds `Access-Control-Allow-Origin` to its replies. Cookies are never allowed, and a preflight starts no run.

### Replies

With **Reply** set to **Immediately**, the caller gets `202` and the run id straight away:

```json
{ "runId": "..." }
```

With **When the workflow finishes**, ChainOS holds the request for up to 30 seconds and replies `200` with the output of the last node that ran. With **With a Respond to Webhook node**, a node in the workflow writes the reply. See [Webhook replies](/guides/nodes/webhook-replies/) for both.

For the first two, **Status code** and **Reply headers** change the status and add headers, and for an immediate reply **Reply body** replaces the run id with text of your own.

### Responses to expect

| Status | Meaning                                                                                     |
| ------ | ------------------------------------------------------------------------------------------- |
| `202`  | The run was queued.                                                                         |
| `204`  | The answer to an `OPTIONS` request.                                                         |
| `400`  | A multipart form could not be read.                                                         |
| `401`  | The request failed the authentication check.                                                |
| `403`  | The caller's address is not in the allowlist, or the caller is a bot and bots are ignored.  |
| `404`  | The workflow is not published and Active, or nobody is listening on a test URL.             |
| `405`  | The request used a method the trigger does not accept.                                      |
| `413`  | The body is larger than the limit, 1024 KB by default, or its files are larger than theirs. |
| `429`  | The workflow already has too many queued runs. Try again after 5 seconds.                   |
| `500`  | With **When the workflow finishes**, the run failed.                                        |
| `503`  | The trigger's settings are not valid, such as a password typed in place of a secret.        |
| `504`  | The workflow did not reply within 30 seconds. The run itself continues.                     |

## Schedule Trigger

Starts the workflow on a timetable.

| Field         | Default                  | Options                                                                                               |
| ------------- | ------------------------ | ----------------------------------------------------------------------------------------------------- |
| **Run**       | **Every day**            | **Every few minutes**, **Every few hours**, **Every day**, **Every week**, **Custom cron expression** |
| **Time zone** | Your browser's time zone | Any IANA time zone, such as `Europe/Berlin`                                                           |

The other fields depend on **Run**:

- **Every few minutes**: every 1, 2, 5, 10, 15, 20 or 30 minutes.
- **Every few hours**: every 1, 2, 3, 4, 6, 8 or 12 hours, at a minute past the hour that you choose.
- **Every day**: at a time, `09:00` by default.
- **Every week**: on a day, at a time.
- **Custom cron expression**: five fields, such as `0 9 * * 1-5` for 9 am on weekdays.

The settings show the next three run times, so you can check a schedule before you publish it.

### Cron expressions

A cron expression has five fields: minute, hour, day of month, month and day of week. Ranges (`1-5`), lists (`1,15`) and steps (`*/10`) work. There is no seconds field, so a schedule can run once a minute at most.

### What the workflow receives

```json
{
  "scheduledAt": "2026-01-05T09:00:00.000Z",
  "firedAt": "2026-01-05T09:00:02.114Z",
  "cron": "0 9 * * 1-5",
  "timezone": "Europe/Berlin"
}
```

### When schedules run

- A schedule only runs while the workflow is published and Active. After changing a schedule, publish again.
- If the server was down past a scheduled time, the workflow runs once when it comes back, not once for every missed time.
- A schedule skips a time when its previous run is still queued or running.

On a host that stops the process between requests, schedules need an outside cron service. See [Scheduling](/self-hosted/scheduling/).

## Plugin triggers

Some plugins add triggers for their own events. The [Clerk](/plugins/clerk/), [ClickUp](/plugins/clickup/), [GitHub](/plugins/github/), [Google Forms](/plugins/google-forms/), [Jira](/plugins/jira/), [Linear](/plugins/linear/), [Notion](/plugins/notion/), [Resend](/plugins/resend/), [RevenueCat](/plugins/revenuecat/), [SendGrid](/plugins/sendgrid/), [Shopify](/plugins/shopify/), [Slack](/plugins/slack/), [Stripe](/plugins/stripe/), [Todoist](/plugins/todoist/) and [Typeform](/plugins/typeform/) plugins each have one, and the [Vercel](/plugins/vercel/) plugin has two. The [Twilio](/plugins/twilio/) plugin has four.

### Polling triggers

A service that cannot call a webhook gets a polling trigger instead. ChainOS checks the service on a timer, every 5 minutes unless the trigger says otherwise, and the trigger's settings show how often. The **New Email** trigger of the [Gmail](/plugins/gmail/), [Outlook](/plugins/outlook/) and [iCloud Mail](/plugins/icloud-mail/) plugins works this way, as do **New Row** and **New or Updated Row** of the [Google Sheets](/plugins/google-sheets/) plugin, **New File** and **File Updated** of the [Google Drive](/plugins/google-drive/) plugin, the four event triggers of the [Google Calendar](/plugins/google-calendar/) plugin, **New Record** and **Record Updated** of the [Airtable](/plugins/airtable/) and [HubSpot](/plugins/hubspot/) plugins, **New Document** and **Document Updated** of the [Google Docs](/plugins/google-docs/) plugin, **New Row** and **New Table Row** of the [Microsoft Excel](/plugins/microsoft-excel/) plugin, and **Task Finished** and **Task Failed** of the [Meilisearch](/plugins/meilisearch/) plugin.

- Each new item starts one run, with that item as `trigger`. A check that finds nothing starts no run.
- Checking starts when the workflow is published and Active. Items from before that are skipped, and so are items that arrive while the workflow is off.
- Changing the trigger's settings and publishing again starts over from that moment.
- One check starts at most 20 runs and stops when the workflow's queue is full. The rest are picked up on the next check.
- If a check fails, the next check starts from the same place, so nothing is lost. A run can occasionally start twice for the same item after a failure.

Polling triggers run on the same timer as schedules, so a host that sleeps needs the cron endpoint described in [Scheduling](/self-hosted/scheduling/).
