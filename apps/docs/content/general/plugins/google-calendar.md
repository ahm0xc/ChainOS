---
title: Google Calendar
description: List calendars, search and manage events, respond to invites, and check availability.
---

The Google Calendar plugin reads and updates calendars and events in a Google account.

## Install

| Install                     | Fields                           |
| --------------------------- | -------------------------------- |
| **Google Calendar account** | **Client ID**, **Client secret** |

Google Calendar signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/general/plugins/overview/#google-plugins) and turn on the **Google Calendar API**.

The default scope is `https://www.googleapis.com/auth/calendar`, which covers every node.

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

- There is no trigger for calendar changes yet. To act on new or upcoming events, run **List Events** on a [schedule](/general/workflows/triggers/#schedule-trigger) and track handled events in [Storage](/general/nodes/data/#storage).
- **List Events** returns up to 250 events per call. When `hasMore` is `true`, pass `nextPageToken` into **Page token** on the next call.
- Sorting **List Events** by start time requires expanding recurring events.
- **Check Availability** checks up to 50 calendars per request.
