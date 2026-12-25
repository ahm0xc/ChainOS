import type { JsonValue } from "../../graph.ts";

const organizer = { email: "jane.doe@icloud.com", name: "Jane Doe" };

const event = {
  id: "7C1E0A52-9B3D-4F6A-8E21-5D0C3B9A7F14",
  calendarId: "work",
  uid: "7C1E0A52-9B3D-4F6A-8E21-5D0C3B9A7F14",
  summary: "Weekly sync",
  description: "Roadmap review and open questions.",
  location: "Room 4B",
  url: null,
  status: "confirmed",
  allDay: false,
  start: "2026-01-15T09:00:00-05:00",
  end: "2026-01-15T10:00:00-05:00",
  timeZone: "America/New_York",
  created: "2026-01-08T14:22:31Z",
  updated: "2026-01-08T14:25:02Z",
  organizer,
  attendees: [
    { ...organizer, responseStatus: "accepted", optional: false },
    {
      email: "john.smith@example.com",
      name: "John Smith",
      responseStatus: "needsAction",
      optional: false,
    },
  ],
  recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=TH"],
  recurring: true,
  transparency: "opaque",
  etag: '"mk3s9x2a"',
  unexpandedSeries: false,
};

const allDayEvent = {
  ...event,
  id: "2A9D4C71-0E5B-4B8F-9C36-1F7E8D2A6B40",
  uid: "2A9D4C71-0E5B-4B8F-9C36-1F7E8D2A6B40",
  summary: "Company offsite",
  description: null,
  location: "Hudson Hall",
  status: null,
  allDay: true,
  start: "2026-01-16",
  end: "2026-01-17",
  timeZone: null,
  created: "2026-01-02T18:04:11Z",
  updated: "2026-01-02T18:04:11Z",
  organizer: null,
  attendees: [],
  recurrence: [],
  recurring: false,
  etag: '"mk1b7q4d"',
};

export const icloudSamples = {
  list_calendars: {
    calendars: [
      {
        id: "home",
        name: "Home",
        color: "#1BADF8FF",
        readOnly: false,
        ctag: "HwoQEgwAAAh4yw8ntwAAAAEYAhgA",
      },
      {
        id: "work",
        name: "Work",
        color: "#CC73E1FF",
        readOnly: false,
        ctag: "HwoQEgwAAAh5zA9otwAAAAEYAhgA",
      },
      {
        id: "E4B1C8D2-6A3F-4E97-B05C-9D2F7A1E3C68",
        name: "Team Releases",
        color: "#FF9500FF",
        readOnly: true,
        ctag: "HwoQEgwAAAh2xQ5ktwAAAAEYAhgA",
      },
    ],
    count: 3,
  },
  list_events: {
    events: [event, allDayEvent],
    count: 2,
    hasMore: false,
    calendarId: "work",
    calendarName: "Work",
    from: "2026-01-15T00:00:00.000Z",
    until: "2026-02-14T00:00:00.000Z",
  },
  event,
  delete_event: { deleted: true, calendarId: "work", eventId: event.id },
} satisfies Record<string, JsonValue>;
