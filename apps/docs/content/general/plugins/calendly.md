---
title: Calendly
description: Start workflows from bookings and cancellations, and manage meetings and availability.
---

The Calendly plugin starts workflows when someone books, cancels or misses a meeting, or submits a routing form. It reads event types, meetings, invitees and availability, cancels and books meetings, and makes single-use booking links.

## Set up

::steps

:::step{title="Open your tokens"}
Sign in to Calendly and open [Personal access tokens](https://calendly.com/app/developer?tab=personal_access_tokens). It is also in the profile menu, under **Developer**. If you do not see it there, look on the [Integrations page](https://calendly.com/integrations).
:::

:::step{title="Create a token"}
Choose **Create personal access token** and enter a name, such as `ChainOS`. Pick the scopes. Always add `users:read`, and add the ones your nodes need, as listed below. A `:write` scope includes the matching `:read` scope.

Choose **Create**, enter the code Calendly emails you, and copy the token.

::::danger
Calendly shows the token only once.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Calendly**. Paste the token into **Personal access token**. Choose **Test**, then **Add plugin**.
:::

::

## Triggers

| Node                       | Starts the workflow when                         | Scopes                                    |
| -------------------------- | ------------------------------------------------ | ----------------------------------------- |
| **Meeting Booked**         | Someone books a meeting.                         | `scheduled_events:read`, `webhooks:write` |
| **Meeting Canceled**       | A meeting is canceled.                           | `scheduled_events:read`, `webhooks:write` |
| **Invitee Marked No-Show** | A host marks an invitee as a no-show.            | `scheduled_events:read`, `webhooks:write` |
| **Routing Form Submitted** | Someone submits a routing form.                  | `routing_forms:read`, `webhooks:write`    |
| **New Meeting**            | A check on a timer finds a newly booked meeting. | `scheduled_events:read`                   |

All but **New Meeting** use webhooks. ChainOS adds the webhook when you turn the workflow on, and removes it when you turn it off. This needs a [public address](/self-hosted/public-address/) that Calendly can reach over HTTPS. Every request is checked against the signature Calendly adds.

**Watch** picks **My meetings** or **The whole organization**. The whole organization needs the token of an owner or admin. **Routing Form Submitted** always covers the organization, so it needs that too, and a Calendly plan with routing forms.

**Event type** limits a meeting trigger to one event type.

### Reschedules

Calendly reports a reschedule as a cancellation followed by a new booking. **Reschedules** picks whether the trigger starts for them. **Meeting Booked** includes them by default and **Meeting Canceled** skips them. In the output, `isReschedule` is `true` for both halves, and `oldInviteeUri` and `newInviteeUri` link them.

### Output

```json
{
  "id": "...",
  "uri": "https://api.calendly.com/scheduled_events/.../invitees/...",
  "email": "ada@example.com",
  "name": "Ada Lovelace",
  "answers": { "Company": "Analytical Engines" },
  "cancelUrl": "...",
  "rescheduleUrl": "...",
  "isReschedule": false,
  "eventId": "...",
  "event": {
    "name": "30 Minute Meeting",
    "startTime": "2026-03-05T14:00:00.000000Z",
    "endTime": "2026-03-05T14:30:00.000000Z",
    "location": { "type": "zoom", "joinUrl": "..." },
    "hosts": [{ "name": "Grace Hopper", "email": "grace@acme.co" }]
  }
}
```

`payload` holds what Calendly sent.

### New Meeting

**New Meeting** needs no webhook or public address. It checks your upcoming meetings every 5 minutes unless **Check every** says otherwise. See [polling triggers](/general/workflows/triggers/#polling-triggers). Meetings booked while the workflow is off are skipped, and so are meetings canceled before a check. A group event starts one run when it is first booked, with its first invitee. A check reads at most 1000 upcoming meetings, the soonest first, so a meeting beyond those is seen only once it moves within them.

## Actions

| Node                       | What it does                                            | Scope                    |
| -------------------------- | ------------------------------------------------------- | ------------------------ |
| **List Event Types**       | Lists event types, yours or the organization's.         | `event_types:read`       |
| **List Scheduled Events**  | Finds meetings by status, start time and invitee email. | `scheduled_events:read`  |
| **Get Scheduled Event**    | Reads one meeting.                                      | `scheduled_events:read`  |
| **List Event Invitees**    | Lists the people booked on a meeting.                   | `scheduled_events:read`  |
| **Get Invitee**            | Reads an invitee's answers, tracking and links.         | `scheduled_events:read`  |
| **Cancel Scheduled Event** | Cancels a meeting, with an optional reason.             | `scheduled_events:write` |
| **Create Scheduling Link** | Makes a booking link that works once.                   | `scheduling_links:write` |
| **Get Available Times**    | Lists the open times of an event type, up to 31 days.   | `event_types:read`       |
| **Get Busy Times**         | Lists the times you are taken, up to 7 days.            | `availability:read`      |
| **Mark No-Show**           | Marks an invitee as a no-show.                          | `scheduled_events:write` |
| **Remove No-Show**         | Takes a no-show mark back.                              | `scheduled_events:write` |
| **Book Meeting**           | Books an open time for someone.                         | `scheduled_events:write` |

## Good to know

- Event, invitee and event type fields take an ID or the full `https://api.calendly.com/...` address. A bare invitee ID also needs the event.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 100 by default and 1000 at most.
- **From** and **To** of **Get Available Times** and **Get Busy Times** must be in the future.
- **Book Meeting** with **Answers** also needs `event_types:read`. Calendly cannot book paid event types this way. A free plan allows 5 bookings a day.
- Calendly allows 50 requests a minute on a free plan and 500 on a paid one. ChainOS waits and tries again when it is told to slow down.
- After replacing the token, turn workflows with a webhook trigger off and on again.
