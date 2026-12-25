---
title: iCloud
description: List calendars, and search, create, update and delete iCloud Calendar events.
---

The iCloud plugin reads and updates the calendars and events of an Apple Account. It talks to iCloud Calendar over CalDAV, the same way a calendar app does.

## Set up

iCloud does not accept your normal Apple Account password here. You make a separate app-specific password that only works for ChainOS, and you can revoke it at any time.

::steps

:::step{title="Turn on two-factor authentication"}
App-specific passwords need it. Check that it is on for your Apple Account.
:::

:::step{title="Create an app-specific password"}
Sign in at [account.apple.com](https://account.apple.com), choose **Sign-In and Security**, then **App-Specific Passwords**. Choose the **+** button, enter a name such as `ChainOS` and choose **Create**. Apple asks for your Apple Account password. Copy the new password. It looks like `abcd-efgh-ijkl-mnop`.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **iCloud**. Enter your Apple Account email in **Apple Account email** and paste the password into **App-specific password**. Choose **Test**, then **Add plugin**. **Test** signs in and reports how many calendars it found.

::::caution
Changing your Apple Account password revokes every app-specific password. Create a new one and add the plugin again.
::::

:::

::

## Actions

| Node               | What it does                                           |
| ------------------ | ------------------------------------------------------ |
| **List Calendars** | Lists the calendars in the account.                    |
| **List Events**    | Searches or lists the events of a calendar in a range. |
| **Get Event**      | Reads one event by ID.                                 |
| **Create Event**   | Creates a timed or all-day event.                      |
| **Update Event**   | Changes the title, time, location or notes.            |
| **Delete Event**   | Deletes an event from a calendar.                      |

**Calendar** takes the name of a calendar, such as `Home`, or a calendar ID returned by **List Calendars**. Use the ID when two calendars share a name.

### Dates and time zones

- **List Events** searches from **From** until **Until**. Both accept `YYYY-MM-DD`, local date-times when **Time zone** is set, or full RFC3339 timestamps such as `2026-01-15T09:00:00Z`. An empty **From** means now, and an empty **Until** means 30 days after **From**.
- **Create Event** and **Update Event** take `YYYY-MM-DD` for all-day events, or a date and time for timed events. Timed events without a UTC offset (`Z` or `+02:00`) require **Time zone**.
- The end date of an all-day event is **exclusive**. Leave **End** empty on **Create Event** to create a single-day all-day event.
- An event created with **Time zone** stays at the same local time across daylight saving changes. Without it, the event is stored in UTC.
- Timed repeating events require **Time zone**.

### Repeating events

**List Events** returns one event for each occurrence in the range, with moved and cancelled occurrences applied. Every occurrence of a series has the same `id`. Set **Expand recurring events** to **No** to get each series once, with its rules in `recurrence`.

Daily, weekly, monthly and yearly rules are expanded. A series with a rule outside that, such as an hourly one, is returned once, with `unexpandedSeries` set to `true` and the start and end of its first occurrence. `hasMore` is then `true`. A listing expands at most about 5,000 occurrences, and also sets `hasMore` when it stops early.

**Update Event** and **Delete Event** act on the whole series.

## Good to know

- There is no trigger for calendar changes yet. To act on new or upcoming events, run **List Events** on a [schedule](/general/workflows/triggers/#schedule-trigger) and track handled events in [Storage](/general/nodes/data/#storage). The `ctag` of a calendar from **List Calendars** changes whenever anything in it changes.
- **List Events** returns up to 250 events per call. When `hasMore` is `true`, narrow the range or move **From** forward.
- Guests of an event are returned in `attendees`, and kept when you update it. Inviting guests is not supported.
- Shared calendars you can only view are listed with `readOnly` set to `true`, and cannot be changed.
- Reminders lists are not calendars and are left out.
- **Update Event** saves only if the event has not changed on iCloud since it was read. If it has, the step fails and can be run again.
