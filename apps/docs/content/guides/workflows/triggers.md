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

| Field      | Default         | Options                                             |
| ---------- | --------------- | --------------------------------------------------- |
| **Method** | `ANY`           | `ANY`, `GET`, `POST`, `PUT`, `PATCH`, `DELETE`      |
| **Reply**  | **Immediately** | **Immediately**, **With a Respond to Webhook node** |

### URLs

Each webhook trigger has two URLs, shown in its settings once the workflow has saved.

| URL                | Address                   | What it runs                                                                   |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------ |
| **Production URL** | `/api/hooks/<token>`      | The published version, while the workflow is Active. Otherwise it returns 404. |
| **Test URL**       | `/api/hooks/test/<token>` | The draft, once, after you choose **Listen for a test request**.               |

Listening for a test request lasts two minutes.

::caution
The token in the URL is the only thing protecting a webhook. Treat the URL like a password. To check a caller yourself, compare a header against a [secret](/guides/projects/secrets/) in an If node.
::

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
- `headers` never includes `cookie`, `authorization` or `proxy-authorization`. To have a caller prove who it is, ask it to send a header of your own, such as `x-api-key`.
- `body` is an object for JSON and form posts, text for anything else, and `null` when the request has no body.

### Replies

With **Reply** set to **Immediately**, the caller gets `202` and the run id straight away:

```json
{ "runId": "..." }
```

With **Reply** set to **With a Respond to Webhook node**, ChainOS holds the request for up to 30 seconds while the workflow runs. See [Webhook replies](/guides/nodes/webhook-replies/).

### Responses to expect

| Status | Meaning                                                                         |
| ------ | ------------------------------------------------------------------------------- |
| `202`  | The run was queued.                                                             |
| `404`  | The workflow is not published and Active, or nobody is listening on a test URL. |
| `405`  | The request used a method the trigger does not accept.                          |
| `413`  | The body is larger than the limit, 1024 KB by default.                          |
| `429`  | The workflow already has too many queued runs. Try again after 5 seconds.       |
| `504`  | The workflow did not reply within 30 seconds. The run itself continues.         |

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

A service that cannot call a webhook gets a polling trigger instead. ChainOS checks the service on a timer, every 5 minutes unless the trigger says otherwise, and the trigger's settings show how often. The **New Email** trigger of the [iCloud Mail](/plugins/icloud-mail/) plugin works this way, as do **New Record** and **Record Updated** of the [Airtable](/plugins/airtable/) plugin, **New Document** and **Document Updated** of the [Google Docs](/plugins/google-docs/) plugin, and **Task Finished** and **Task Failed** of the [Meilisearch](/plugins/meilisearch/) plugin.
A service that cannot call a webhook gets a polling trigger instead. ChainOS checks the service on a timer, every 5 minutes unless the trigger says otherwise, and the trigger's settings show how often. The **New Email** trigger of the [iCloud Mail](/plugins/icloud-mail/) plugin works this way, as do **New Record** and **Record Updated** of the [Airtable](/plugins/airtable/) and [HubSpot](/plugins/hubspot/) plugins, and **Task Finished** and **Task Failed** of the [Meilisearch](/plugins/meilisearch/) plugin.

- Each new item starts one run, with that item as `trigger`. A check that finds nothing starts no run.
- Checking starts when the workflow is published and Active. Items from before that are skipped, and so are items that arrive while the workflow is off.
- Changing the trigger's settings and publishing again starts over from that moment.
- One check starts at most 20 runs and stops when the workflow's queue is full. The rest are picked up on the next check.
- If a check fails, the next check starts from the same place, so nothing is lost. A run can occasionally start twice for the same item after a failure.

Polling triggers run on the same timer as schedules, so a host that sleeps needs the cron endpoint described in [Scheduling](/self-hosted/scheduling/).
