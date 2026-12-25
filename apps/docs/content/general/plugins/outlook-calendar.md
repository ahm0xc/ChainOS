---
title: Outlook Calendar
description: React to calendar changes, and list, create, update and answer events in an Outlook or Microsoft 365 calendar.
---

The Outlook Calendar plugin reads and manages the calendar of a Microsoft account, through the Microsoft Graph API. It works with Outlook.com calendars and with work or school calendars on Microsoft 365.

## Set up

Outlook Calendar signs in with Microsoft through an app registration you own. It is free and takes about five minutes.

::note
Already set up the [Outlook](/general/plugins/outlook/) plugin? You can use the same app registration, with the same client ID and client secret. Start at step 6.
::

::steps

:::step{title="Register an app"}
Open the [Microsoft Entra admin center](https://entra.microsoft.com) and sign in. Go to **Entra ID**, then **App registrations**, and choose **New registration**.
:::

:::step{title="Name it and choose who can sign in"}
Enter a **Name**, such as `ChainOS`. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.

::::note
This is the option that lets personal `outlook.com` and `hotmail.com` accounts sign in as well as work accounts.
::::

:::

:::step{title="Add the redirect URI"}
Open the install dialog first, as in step 6, and copy its **Redirect URI**. It is your ChainOS address followed by `/api/plugins/oauth/callback`. Back in Entra, under **Redirect URI (optional)**, choose the platform **Web**, paste the URI and choose **Register**.
:::

:::step{title="Copy the client ID"}
The app's **Overview** page shows **Application (client) ID**. Copy it.
:::

:::step{title="Create a client secret"}
In the app's menu, choose **Certificates & secrets**, then **New client secret**. Enter a description, pick how long it lasts and choose **Add**. Copy the **Value** right away.

::::danger
Microsoft shows the secret **Value** only once. The **Secret ID** next to it does not work.
::::

::::caution
Client secrets expire, after 24 months at most. When one does, create a new secret and add a new install.
::::

:::

:::step{title="Add the plugin in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Outlook Calendar**. Paste the **Application (client) ID** into **Client ID** and the secret **Value** into **Client secret**.
:::

:::step{title="Connect"}
Choose **Connect with Microsoft**, sign in and accept the permissions it lists.

::::note
A work or school tenant can require an administrator to approve the app first. If Microsoft says **Need admin approval**, send your administrator the app's name. If ChainOS says Microsoft did not return a refresh token, open [myapps.microsoft.com](https://myapps.microsoft.com), remove the app, then connect again.
::::

:::

::

The default scope is `Calendars.ReadWrite`, which covers the trigger and every node. `offline_access` and `User.Read` are always added. Turn on **Use custom scopes** to ask for less, for example `Calendars.Read` for an install that only reads. A node whose scope you left out fails with a message when it runs.

## Trigger: Calendar Event

Starts a workflow when an event is created, changed or removed in the account's calendars. An invitation you receive counts as a created event.

ChainOS subscribes to the calendar when you turn the workflow on, and unsubscribes when you turn it off. Microsoft must be able to reach your ChainOS [public address](/self-hosted/public-address/) over HTTPS. Microsoft ends a subscription after a week, so ChainOS renews it by itself while the workflow is on.

| Field        | Notes                                                                                 |
| ------------ | ------------------------------------------------------------------------------------- |
| **Run when** | Any change, or only events that are created, changed, created or changed, or removed. |

```json
{
  "changeType": "created",
  "eventId": "AAMkAGI2...",
  "changes": [{ "changeType": "created", "eventId": "AAMkAGI2..." }],
  "count": 1
}
```

Outlook says which event changed, not what it looks like now. Add a **Get Event** node with `{{ trigger.eventId }}` to read the title, time and attendees. An event that was removed can no longer be read.

- Outlook can deliver several changes together. `changeType` and `eventId` are the first one, and `changes` lists them all.
- Outlook often sends `updated` right after `created`, and again for small changes such as a dismissed reminder. Choose **An event is created** when you only want new events.
- After you reconnect the plugin, turn the workflow off and on again.

## Actions

| Node                   | What it does                                                 |
| ---------------------- | ------------------------------------------------------------ |
| **List Events**        | Lists the events in a time range.                            |
| **Get Event**          | Reads one event, with its description and attendees.         |
| **Create Event**       | Adds a timed or all-day event and invites people to it.      |
| **Update Event**       | Changes the title, time, location, description or attendees. |
| **Delete Event**       | Removes an event, or cancels a meeting you organize.         |
| **Respond to Event**   | Accepts, tentatively accepts or declines an invitation.      |
| **Check Availability** | Shows when you or other people are busy in a time range.     |
| **List Calendars**     | Lists the account's calendars.                               |

### Times and time zones

A time is a date and time with an offset, such as `2026-01-15T09:00:00Z` or `2026-01-15T09:00:00-05:00`. Set **Time zone** to enter times without one, such as `2026-01-15T09:00`. A date such as `2026-01-15` means the start of that day.

Times in a result are in the chosen **Time zone**, and in UTC when it is empty. An all-day event gives dates instead, and its `end` is the day after its last day.

### List Events

| Field           | Notes                                                                       |
| --------------- | --------------------------------------------------------------------------- |
| **Calendar**    | A calendar name or ID. Leave empty for your default calendar.               |
| **From**        | The start of the time range. Leave empty for now.                           |
| **Until**       | The end of the time range. Leave empty for 7 days after **From**.           |
| **Time zone**   | Optional.                                                                   |
| **Search**      | Keeps only events with this text in the title, location, preview or people. |
| **Max results** | 25 by default and 100 at most.                                              |

Events come back sorted by start time, and a repeating event comes back once for each time it happens in the range. `hasMore` is `true` when there are more events than were returned, or when the range holds too many to read them all.

```json
{
  "events": [
    {
      "id": "AAMkAGI2...",
      "subject": "Project kickoff",
      "location": "Room 4B",
      "allDay": false,
      "start": "2026-01-15T09:00:00-05:00",
      "end": "2026-01-15T10:00:00-05:00",
      "organizer": { "email": "john.smith@example.com", "name": "John Smith" },
      "attendees": [
        {
          "email": "jane.doe@example.com",
          "name": "Jane Doe",
          "type": "required",
          "response": "accepted"
        }
      ],
      "onlineMeetingUrl": "https://teams.microsoft.com/l/meetup-join/...",
      "showAs": "busy"
    }
  ],
  "count": 1,
  "hasMore": false,
  "from": "2026-01-15T00:00:00-05:00",
  "until": "2026-01-22T00:00:00-05:00"
}
```

### Create Event

| Field              | Notes                                                                                    |
| ------------------ | ---------------------------------------------------------------------------------------- |
| **Calendar**       | A calendar name or ID. Leave empty for your default calendar.                            |
| **Title**          |                                                                                          |
| **All-day event**  | **No, specific time** or **Yes, all day**.                                               |
| **Start**, **End** | Times, or dates for an all-day event. An all-day event with no **End** lasts one day.    |
| **Time zone**      | Optional for timed events. Set it for all-day events, which Outlook pins to a time zone. |
| **Description**    | Optional. Plain text.                                                                    |
| **Location**       | Optional.                                                                                |
| **Attendees**      | Optional. Email addresses separated by commas, or a JSON list.                           |
| **Teams meeting**  | Adds a Teams link. Needs a work or school account with Teams.                            |
| **Show as**        | Free, Tentative, Busy, Out of office or Working elsewhere.                               |
| **Private**        | Hides the details from people who can see your calendar.                                 |

Outlook emails an invitation to every attendee. To make an attendee optional, pass a JSON list such as `[{ "email": "ada@example.com", "optional": true }]`.

### Update Event

Fields you leave empty keep their current value. **Attendees** can keep, add to, replace or remove the people on the event. Enter **Start** and **End** as dates to turn the event into an all-day one.

When you change a meeting you organize, Outlook emails the attendees the update.

### Delete Event

Without a **Cancellation message** the event is removed from this calendar. With one, the meeting is cancelled and the message is emailed to the attendees, which only the organizer of the meeting can do.

### Respond to Event

**Response** is **Accept**, **Tentative** or **Decline**. **Note** is sent to the organizer with the response, and **Tell the organizer** can be turned off to only update your own calendar. Declining removes the event from the calendar.

### Check Availability

Leave **People** empty to check your own default calendar in the time range. Enter email addresses to check other people or rooms in your organization, which needs a work or school account.

Events shown as free do not count as busy. `available` is true when nobody is busy and every lookup worked. If your own calendar has too many events in the range to check them all, its `error` says so and `available` is `false`. Use a shorter range.

```json
{
  "from": "2026-01-15T09:00:00-05:00",
  "until": "2026-01-15T17:00:00-05:00",
  "available": false,
  "busyCount": 1,
  "schedules": [
    {
      "person": "john.smith@example.com",
      "busy": [
        {
          "start": "2026-01-15T09:00:00-05:00",
          "end": "2026-01-15T10:00:00-05:00",
          "status": "busy"
        }
      ],
      "error": null
    }
  ]
}
```

## Good to know

- To run something before an event starts, run **List Events** on a [schedule](/general/workflows/triggers/#schedule-trigger) with a short time range, and keep track of what you have handled with [Storage](/general/nodes/data/#storage).
- Repeating events cannot be created. **List Events** returns each time an existing one happens, with `seriesMasterId` pointing at the series.
- The trigger covers every calendar in the account. It cannot be limited to one calendar.
- Events missed while ChainOS was unreachable for more than a few hours are not delivered later.
- Microsoft ends a connection that goes unused for 90 days, or after the account's password changes. Choose **Reconnect** on the installed plugin to sign in again.
