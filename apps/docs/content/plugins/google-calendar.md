---
title: Google Calendar
description: List calendars, search and manage events, respond to invites, and check availability.
---

The Google Calendar plugin reads and updates calendars and events in a Google account.

## Set up

Google Calendar signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scope is `https://www.googleapis.com/auth/calendar`, which covers every node.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Google Calendar API"}
Open the [Google Calendar API page](https://console.cloud.google.com/apis/library/calendar-json.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Google Calendar**. Keep the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Google"}
In Google Cloud, open **Google Auth platform**, then **Clients**, and open your client. Under **Authorized redirect URIs**, choose **Add URI**, paste the **Redirect URI** and choose **Save**. Skip this step if an earlier Google plugin already added it. The URI is the same for all of them.
:::

:::step{title="Paste the client"}
Paste the **Client ID** and **Client secret** into the dialog, or choose **Import from** to copy them from a Google plugin you already added.
:::

:::step{title="Connect"}
Choose **Connect with Google**, pick the account and allow the access it asks for.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

::::caution
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

## Triggers

| Node                | Starts the workflow when                              |
| ------------------- | ----------------------------------------------------- |
| **New Event**       | An event is added to a calendar.                      |
| **Event Updated**   | An event is created or changed.                       |
| **Event Cancelled** | An event is cancelled or deleted.                     |
| **Event Start**     | An event is a chosen number of minutes from starting. |

All four are [polling triggers](/guides/workflows/triggers/#polling-triggers). **Check every** sets how often ChainOS looks, from 1 to 60 minutes.

Each run gets the event as `trigger`, in the same shape **Get Event** returns, so later nodes can use `{{ trigger.summary }}`, `{{ trigger.start }}` or pass `{{ trigger.id }}` to **Update Event**.

- **Calendar** is your primary calendar unless you give another calendar's id.
- **Search** keeps only events with that text in the title, description, location or guests.
- **New Event**, **Event Updated** and **Event Cancelled** treat a repeating event as one event. They start one run for the series, not one for each time it repeats.
- **Event Updated** also starts for an event that was just created, and when a guest answers the invitation.
- **New Event** goes by when the event was created. An invitation to an event that already existed may only start **Event Updated**.
- **Event Cancelled** gets what Google keeps of the event, with `status` set to `cancelled`. Some fields can be empty.
- **Event Start** starts each time a repeating event repeats. **Minutes before** is 15 by default and 1440 at most. Because the calendar is checked on a timer, a run can start up to one check late, so pick a short **Check every** when the timing matters. All-day events start nothing.
- Events added or changed while the workflow is off are skipped. **Event Start** skips events that began more than an hour ago.

## Actions

| Node                   | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| **List Calendars**     | Lists the calendars in the account.                        |
| **Create Calendar**    | Creates a new secondary calendar.                          |
| **List Events**        | Searches or lists events in a calendar.                    |
| **Get Event**          | Reads one event by ID.                                     |
| **Create Event**       | Creates a timed or all-day event, with optional Meet link. |
| **Quick Add Event**    | Creates an event from plain-text natural language.         |
| **Update Event**       | Updates an event's details, schedule, guests or Meet link. |
| **Delete Event**       | Deletes an event from a calendar.                          |
| **Respond to Event**   | Accepts, declines or marks tentative an event invitation.  |
| **Check Availability** | Queries free/busy blocks across one or more calendars.     |

Leave **Calendar** empty to target your `primary` calendar, or pass a calendar ID returned by **List Calendars**.

### Dates and time zones

- **List Events** (**From** / **Until**) and **Check Availability** accept `YYYY-MM-DD`, local date-times when **Time zone** is set, or full RFC3339 timestamps such as `2026-01-15T09:00:00Z`.
- **Create Event** and **Update Event** take `YYYY-MM-DD` for all-day events, or a date and time for timed events. Timed events without a UTC offset (`Z` or `+02:00`) require **Time zone**.
- Google Calendar uses an **exclusive** end date for all-day events. Leave **End** empty on **Create Event** to create a single-day all-day event.
- Timed repeating events require **Time zone**.

### Guests and Meet links

**Attendees** accepts comma- or newline-separated addresses (`ada@example.com, Grace Hopper <grace@example.com>`) or a JSON list. On **Update Event**, **Add to existing** and **Replace all** preserve existing guests' response statuses.

Set **Google Meet** to **Add a Google Meet link** to generate a Meet link on the event (`meetLink` in the output).

## Good to know

- **List Events** returns up to 250 events per call. When `hasMore` is `true`, pass `nextPageToken` into **Page token** on the next call.
- Sorting **List Events** by start time requires expanding recurring events.
- **Check Availability** checks up to 50 calendars per request.
