import { out } from "../output.ts";

const personFields = {
  email: out.nullable(out.string("The email address.", "jane.doe@icloud.com")),
  name: out.nullable(out.string("The display name.", "Jane Doe")),
};

const eventFields = {
  id: out.string("The event ID, used by Get, Update and Delete Event.", "7C1E0A52-9B3D-4F6A"),
  calendarId: out.string("The ID of the calendar that holds the event.", "home"),
  uid: out.nullable(out.string("The iCalendar UID shared across copies of the event.")),
  summary: out.nullable(out.string("The title of the event.", "Weekly sync")),
  description: out.nullable(out.string("The notes on the event.")),
  location: out.nullable(out.string("The event location.", "Room 4B")),
  url: out.nullable(out.string("The link attached to the event.", "https://example.com/agenda")),
  status: out.nullable(out.string("The status: confirmed, tentative or cancelled.", "confirmed")),
  allDay: out.boolean("Whether the event is an all-day event."),
  start: out.nullable(
    out.string(
      "The start time (RFC3339) or date (YYYY-MM-DD for all-day events).",
      "2026-01-15T09:00:00-05:00",
    ),
  ),
  end: out.nullable(
    out.string(
      "The end time (RFC3339) or exclusive end date (YYYY-MM-DD for all-day events).",
      "2026-01-15T10:00:00-05:00",
    ),
  ),
  timeZone: out.nullable(out.string("The time zone of the event.", "America/New_York")),
  created: out.nullable(out.string("When the event was created (RFC3339).")),
  updated: out.nullable(out.string("When the event was last changed (RFC3339).")),
  organizer: out.nullable(out.object(personFields, "The person who organizes the event.")),
  attendees: out.list(
    out.object(
      {
        ...personFields,
        responseStatus: out.nullable(
          out.string("The response: needsAction, accepted, declined or tentative.", "accepted"),
        ),
        optional: out.boolean("Whether attendance is optional."),
      },
      "One invited person.",
    ),
    "The people invited to the event.",
  ),
  recurrence: out.list(
    out.string("An RRULE, RDATE or EXDATE line.", "RRULE:FREQ=WEEKLY;COUNT=5"),
    "The rules of the series this event belongs to.",
  ),
  recurring: out.boolean("Whether the event is part of a repeating series."),
  transparency: out.nullable(
    out.string("Whether the event blocks time: opaque or transparent.", "opaque"),
  ),
  etag: out.nullable(out.string("The version of the event on iCloud. It changes on every edit.")),
  unexpandedSeries: out.boolean(
    "Whether this is a repeating series whose rule cannot be expanded, so start and end are those of its first occurrence.",
  ),
};

export const calendarsOutput = out.object(
  {
    calendars: out.list(
      out.object(
        {
          id: out.string("The calendar ID.", "home"),
          name: out.string("The name of the calendar.", "Home"),
          color: out.nullable(out.string("The color of the calendar.", "#1BADF8FF")),
          readOnly: out.boolean("Whether the account can only read this calendar."),
          ctag: out.nullable(
            out.string("A value that changes whenever anything in the calendar changes."),
          ),
        },
        "One calendar in the account.",
      ),
      "The calendars found in the account.",
    ),
    count: out.number("How many calendars were returned.", 3),
  },
  "The calendars in the iCloud account.",
);

export const eventOutput = out.object(eventFields, "The iCloud Calendar event.");

export const eventsOutput = out.object(
  {
    events: out.list(out.object(eventFields, "One event."), "The events in the time range."),
    count: out.number("How many events were returned.", 10),
    hasMore: out.boolean("Whether more events match than were returned."),
    calendarId: out.string("The ID of the calendar.", "home"),
    calendarName: out.string("The name of the calendar.", "Home"),
    from: out.string("The start of the searched range (RFC3339).", "2026-01-15T00:00:00.000Z"),
    until: out.string("The end of the searched range (RFC3339).", "2026-02-14T00:00:00.000Z"),
  },
  "The events returned from iCloud Calendar.",
);

export const deleteEventOutput = out.object(
  {
    deleted: out.boolean("Whether the event was deleted."),
    calendarId: out.string("The ID of the calendar.", "home"),
    eventId: out.string("The ID of the deleted event.", "7C1E0A52-9B3D-4F6A"),
  },
  "Confirmation of the deleted event.",
);
