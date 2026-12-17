import { out } from "../output.ts";

const calendarBaseFields = {
  id: out.nullable(out.string("The calendar ID.", "primary")),
  summary: out.nullable(out.string("The title of the calendar.", "Work")),
  description: out.nullable(out.string("The description of the calendar.")),
  location: out.nullable(out.string("The geographic location of the calendar.")),
  timeZone: out.nullable(out.string("The IANA time zone of the calendar.", "America/New_York")),
};

const calendarEntryFields = {
  ...calendarBaseFields,
  primary: out.boolean("Whether this is the account's primary calendar."),
  accessRole: out.nullable(
    out.string("The account's access level: owner, writer, reader or freeBusyReader.", "owner"),
  ),
  backgroundColor: out.nullable(out.string("The background color of the calendar.", "#039be5")),
  foregroundColor: out.nullable(out.string("The foreground color of the calendar.", "#ffffff")),
  selected: out.boolean("Whether the calendar is selected in the Google Calendar UI."),
  hidden: out.boolean("Whether the calendar is hidden from the list."),
};

const personShape = out.nullable(
  out.object(
    {
      email: out.nullable(out.string("The email address.", "ada@example.com")),
      displayName: out.nullable(out.string("The display name.", "Ada Lovelace")),
      self: out.boolean("Whether this is the connected calendar's account."),
    },
    "A calendar user.",
  ),
);

const attendeeShape = out.object(
  {
    email: out.nullable(out.string("The attendee's email address.", "grace@example.com")),
    displayName: out.nullable(out.string("The attendee's display name.", "Grace Hopper")),
    responseStatus: out.nullable(
      out.string("The response: needsAction, declined, tentative or accepted.", "accepted"),
    ),
    organizer: out.boolean("Whether this attendee is the organizer."),
    optional: out.boolean("Whether attendance is optional."),
    self: out.boolean("Whether this attendee is the connected calendar's account."),
    comment: out.nullable(out.string("The attendee's response comment.")),
  },
  "One event attendee.",
);

const eventFields = {
  id: out.nullable(out.string("The event ID.", "7k9p2m4n8q1r")),
  status: out.nullable(
    out.string("The event status: confirmed, tentative or cancelled.", "confirmed"),
  ),
  summary: out.nullable(out.string("The title of the event.", "Weekly sync")),
  description: out.nullable(out.string("The event description.")),
  location: out.nullable(out.string("The event location.", "Room 4B")),
  htmlLink: out.nullable(
    out.string(
      "A link to open the event in Google Calendar.",
      "https://www.google.com/calendar/event?eid=...",
    ),
  ),
  hangoutLink: out.nullable(
    out.string("The Meet or Hangouts link returned by Google Calendar, if present."),
  ),
  meetLink: out.nullable(
    out.string("The Google Meet video link, if present.", "https://meet.google.com/abc-defg-hij"),
  ),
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
  timeZone: out.nullable(out.string("The IANA time zone of the event.", "America/New_York")),
  created: out.nullable(out.string("When the event was created (RFC3339).")),
  updated: out.nullable(out.string("When the event was last modified (RFC3339).")),
  creator: personShape,
  organizer: personShape,
  attendees: out.list(attendeeShape, "The attendees on the event."),
  recurrence: out.list(
    out.string("An RRULE, EXRULE, RDATE or EXDATE line.", "RRULE:FREQ=WEEKLY;COUNT=5"),
    "The recurrence rules for a repeating event.",
  ),
  recurringEventId: out.nullable(
    out.string("The parent event ID when this is an instance of a recurring event."),
  ),
  visibility: out.nullable(out.string("The visibility: default, public, private or confidential.")),
  transparency: out.nullable(out.string("Whether the event blocks time: opaque or transparent.")),
  iCalUID: out.nullable(out.string("The iCalendar UID shared across copies of the event.")),
};

export const calendarOutput = out.object(calendarBaseFields, "The Google Calendar.");

export const calendarsOutput = out.object(
  {
    calendars: out.list(
      out.object(calendarEntryFields, "One calendar in the account."),
      "The calendars found in the account.",
    ),
    count: out.number("How many calendars were returned.", 3),
    hasMore: out.boolean("Whether more calendars exist past the limit."),
  },
  "The calendars in the Google account.",
);

export const eventOutput = out.object(eventFields, "The Google Calendar event.");

export const eventsOutput = out.object(
  {
    events: out.list(out.object(eventFields, "One event."), "The events that match the request."),
    count: out.number("How many events were returned.", 10),
    hasMore: out.boolean("Whether more events match than were returned."),
    nextPageToken: out.nullable(out.string("Token to fetch the next page of results.")),
    summary: out.nullable(out.string("The title of the calendar.", "Work")),
    timeZone: out.nullable(out.string("The time zone of the calendar.", "America/New_York")),
  },
  "The events returned from Google Calendar.",
);

export const deleteEventOutput = out.object(
  {
    deleted: out.boolean("Whether the event was deleted."),
    calendarId: out.string("The ID of the calendar.", "primary"),
    eventId: out.string("The ID of the deleted event.", "7k9p2m4n8q1r"),
  },
  "Confirmation of the deleted event.",
);

export const availabilityOutput = out.object(
  {
    timeMin: out.string("The start of the checked interval (RFC3339).", "2026-01-15T09:00:00Z"),
    timeMax: out.string("The end of the checked interval (RFC3339).", "2026-01-15T17:00:00Z"),
    available: out.boolean(
      "True when none of the checked calendars have busy blocks or lookup errors in the range.",
    ),
    busyCount: out.number("Total number of busy blocks across all checked calendars.", 1),
    calendars: out.list(
      out.object(
        {
          calendarId: out.string("The calendar ID.", "primary"),
          busy: out.list(
            out.object(
              {
                start: out.string("Start of the busy block (RFC3339).", "2026-01-15T10:00:00Z"),
                end: out.string("End of the busy block (RFC3339).", "2026-01-15T11:00:00Z"),
              },
              "One busy interval.",
            ),
            "Busy intervals in this calendar.",
          ),
          errors: out.list(
            out.object(
              {
                domain: out.nullable(out.string("The error domain.")),
                reason: out.nullable(out.string("The error reason.")),
              },
              "One free/busy lookup error.",
            ),
            "Any errors Google Calendar reported for this calendar.",
          ),
        },
        "Availability for one calendar.",
      ),
      "Availability per calendar.",
    ),
  },
  "Free/busy availability across the requested calendars.",
);
