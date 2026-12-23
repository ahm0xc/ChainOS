import { out } from "../output.ts";

const personFields = {
  email: out.nullable(out.string("The email address.", "ada@example.com")),
  name: out.nullable(out.string("The display name.", "Ada Lovelace")),
};

const eventFields = {
  id: out.nullable(out.string("The Outlook ID of the event.", "AAMkAGI2TGuLAAA=")),
  subject: out.nullable(out.string("The title of the event.", "Weekly sync")),
  preview: out.nullable(out.string("A short preview of the event description.")),
  description: out.nullable(out.string("The event description as plain text.")),
  location: out.nullable(out.string("Where the event takes place.", "Room 4B")),
  webLink: out.nullable(out.string("A link that opens the event in Outlook on the web.")),
  onlineMeetingUrl: out.nullable(
    out.string("The link to join the online meeting, if the event has one."),
  ),
  allDay: out.boolean("Whether the event lasts all day."),
  start: out.nullable(
    out.string(
      "When the event starts, in ISO 8601. All-day events give a date such as 2026-01-15.",
      "2026-01-15T09:00:00Z",
    ),
  ),
  end: out.nullable(
    out.string(
      "When the event ends, in ISO 8601. All-day events give the day after the last day.",
      "2026-01-15T10:00:00Z",
    ),
  ),
  createdAt: out.nullable(out.string("When the event was created, in ISO 8601.")),
  updatedAt: out.nullable(out.string("When the event was last changed, in ISO 8601.")),
  organizer: out.nullable(out.object(personFields, "Who organizes the event.")),
  attendees: out.list(
    out.object(
      {
        ...personFields,
        type: out.nullable(out.string("Either required, optional or resource.", "required")),
        response: out.nullable(
          out.string(
            "One of none, organizer, tentativelyAccepted, accepted, declined or notResponded.",
            "accepted",
          ),
        ),
      },
      "One person invited to the event.",
    ),
    "The people invited to the event.",
  ),
  isOrganizer: out.boolean("Whether the connected account organizes the event."),
  isCancelled: out.boolean("Whether the event has been cancelled."),
  response: out.nullable(
    out.string(
      "How the connected account answered: none, organizer, tentativelyAccepted, accepted, declined or notResponded.",
      "accepted",
    ),
  ),
  showAs: out.nullable(
    out.string("One of free, tentative, busy, oof, workingElsewhere or unknown.", "busy"),
  ),
  sensitivity: out.nullable(
    out.string("One of normal, personal, private or confidential.", "normal"),
  ),
  importance: out.nullable(out.string("Either low, normal or high.", "normal")),
  categories: out.list(out.string("The name of a category.", "Clients"), "The event's categories."),
  type: out.nullable(
    out.string("One of singleInstance, occurrence, exception or seriesMaster.", "singleInstance"),
  ),
  seriesMasterId: out.nullable(
    out.string("The ID of the repeating event this one is an occurrence of."),
  ),
  iCalUId: out.nullable(out.string("The ID the event has on every calendar it is on.")),
  hasAttachments: out.boolean("Whether the event has attached files."),
};

export const eventOutput = out.object(eventFields, "The Outlook calendar event.");

export const eventsOutput = out.object(
  {
    events: out.list(out.object(eventFields, "One event."), "The events that were found."),
    count: out.number("How many events were returned.", 10),
    hasMore: out.boolean("Whether more events match than were returned."),
    from: out.string("The start of the time range, in ISO 8601.", "2026-01-15T00:00:00Z"),
    until: out.string("The end of the time range, in ISO 8601.", "2026-01-22T00:00:00Z"),
  },
  "The events in the time range.",
);

export const deletedOutput = out.object(
  {
    deleted: out.boolean("Whether the event was removed."),
    eventId: out.string("The ID of the removed event.", "AAMkAGI2TGuLAAA="),
    notified: out.boolean("Whether a cancellation message was sent to the attendees."),
  },
  "Confirmation of the removed event.",
);

export const responseOutput = out.object(
  {
    eventId: out.string("The ID of the event that was answered.", "AAMkAGI2TGuLAAA="),
    response: out.string("Either accepted, tentative or declined.", "accepted"),
    organizerNotified: out.boolean("Whether the organizer was sent the response."),
  },
  "The response that was given.",
);

export const availabilityOutput = out.object(
  {
    from: out.string("The start of the checked time range, in ISO 8601.", "2026-01-15T09:00:00Z"),
    until: out.string("The end of the checked time range, in ISO 8601.", "2026-01-15T17:00:00Z"),
    available: out.boolean("True when nobody is busy in the range and every lookup worked."),
    busyCount: out.number("How many busy blocks were found in total.", 1),
    schedules: out.list(
      out.object(
        {
          person: out.string("The email address that was checked.", "ada@example.com"),
          busy: out.list(
            out.object(
              {
                start: out.string("When the busy block starts.", "2026-01-15T10:00:00Z"),
                end: out.string("When the busy block ends.", "2026-01-15T11:00:00Z"),
                status: out.string("One of tentative, busy, oof or workingElsewhere.", "busy"),
              },
              "One busy block.",
            ),
            "The times this person is busy.",
          ),
          error: out.nullable(out.string("Why this person could not be checked.")),
        },
        "The availability of one person.",
      ),
      "The availability of each person.",
    ),
  },
  "The busy times in the range.",
);

export const calendarsOutput = out.object(
  {
    calendars: out.list(
      out.object(
        {
          id: out.nullable(out.string("The ID of the calendar.", "AQMkADAwATM3ZmYAZS0yAAA=")),
          name: out.nullable(out.string("The name of the calendar.", "Calendar")),
          isDefault: out.boolean("Whether this is the account's default calendar."),
          canEdit: out.boolean("Whether the account can change events on this calendar."),
          color: out.nullable(out.string("The colour of the calendar.", "#0078d4")),
          owner: out.nullable(out.string("The email address of the calendar's owner.")),
        },
        "One calendar.",
      ),
      "The calendars in the account.",
    ),
    count: out.number("How many calendars there are.", 3),
  },
  "The calendars in the Outlook account.",
);

export const changeOutput = out.object(
  {
    changeType: out.string("Either created, updated or deleted.", "created"),
    eventId: out.nullable(out.string("The ID of the event that changed.", "AAMkAGI2TGuLAAA=")),
    changes: out.list(
      out.object(
        {
          changeType: out.string("Either created, updated or deleted.", "created"),
          eventId: out.nullable(
            out.string("The ID of the event that changed.", "AAMkAGI2TGuLAAA="),
          ),
        },
        "One change.",
      ),
      "Every change Outlook delivered together. It is usually one.",
    ),
    count: out.number("How many changes were delivered.", 1),
  },
  "The change to the calendar.",
);
