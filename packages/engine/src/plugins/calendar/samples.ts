import type { JsonValue } from "../../graph.ts";

const self = { email: "jane.doe@example.com", displayName: "Jane Doe", self: true };

const colleague = { email: "john.smith@example.com", displayName: "John Smith", self: false };

const primaryCalendar = {
  id: "jane.doe@example.com",
  summary: "jane.doe@example.com",
  description: null,
  location: null,
  timeZone: "America/New_York",
};

const teamCalendar = {
  id: "c_8f3b2a1d6e5c4b7a9f0e1d2c3b4a5f6e7d8c9b0a1f2e3d4c5b6a7f8e9d0c1b2a@group.calendar.google.com",
  summary: "Team Releases",
  description: "Release dates and freeze windows.",
  location: null,
  timeZone: "America/New_York",
};

const event = {
  id: "3q7k1m9v2n5p8r0t4u6s",
  status: "confirmed",
  summary: "Weekly sync",
  description: "Roadmap review and open questions.",
  location: "Room 4B",
  htmlLink:
    "https://www.google.com/calendar/event?eid=M3E3azFtOXYybjVwOHIwdDR1NnMgamFuZS5kb2VAZXhhbXBsZS5jb20",
  hangoutLink: "https://meet.google.com/abc-defg-hij",
  meetLink: "https://meet.google.com/abc-defg-hij",
  allDay: false,
  start: "2026-01-15T09:00:00-05:00",
  end: "2026-01-15T10:00:00-05:00",
  timeZone: "America/New_York",
  created: "2026-01-08T14:22:31.000Z",
  updated: "2026-01-08T14:25:02.417Z",
  creator: self,
  organizer: self,
  attendees: [
    {
      ...self,
      responseStatus: "accepted",
      organizer: true,
      optional: false,
      comment: null,
    },
    {
      ...colleague,
      responseStatus: "needsAction",
      organizer: false,
      optional: false,
      comment: null,
    },
  ],
  recurrence: [],
  recurringEventId: null,
  visibility: null,
  transparency: null,
  iCalUID: "3q7k1m9v2n5p8r0t4u6s@google.com",
};

const allDayEvent = {
  ...event,
  id: "0h2j4l6n8p1r3t5v7a9c",
  summary: "Company offsite",
  description: null,
  location: "Hudson Hall",
  htmlLink:
    "https://www.google.com/calendar/event?eid=MGgyajRsNm44cDFyM3Q1djdhOWMgamFuZS5kb2VAZXhhbXBsZS5jb20",
  hangoutLink: null,
  meetLink: null,
  allDay: true,
  start: "2026-01-16",
  end: "2026-01-17",
  timeZone: null,
  created: "2026-01-02T18:04:11.000Z",
  updated: "2026-01-02T18:04:11.902Z",
  attendees: [],
  transparency: "transparent",
  iCalUID: "0h2j4l6n8p1r3t5v7a9c@google.com",
};

const quickAddEvent = {
  ...event,
  summary: "Lunch with Sam",
  description: null,
  location: null,
  hangoutLink: null,
  meetLink: null,
  start: "2026-01-16T12:00:00-05:00",
  end: "2026-01-16T13:00:00-05:00",
  attendees: [],
};

const invitedEvent = {
  ...event,
  creator: colleague,
  organizer: colleague,
  attendees: [
    {
      ...colleague,
      responseStatus: "accepted",
      organizer: true,
      optional: false,
      comment: null,
    },
    {
      ...self,
      responseStatus: "accepted",
      organizer: false,
      optional: false,
      comment: null,
    },
  ],
};

export const calendarSamples = {
  list_calendars: {
    calendars: [
      {
        ...primaryCalendar,
        primary: true,
        accessRole: "owner",
        backgroundColor: "#9fe1e7",
        foregroundColor: "#000000",
        selected: true,
        hidden: false,
      },
      {
        ...teamCalendar,
        primary: false,
        accessRole: "owner",
        backgroundColor: "#f83a22",
        foregroundColor: "#000000",
        selected: true,
        hidden: false,
      },
      {
        id: "en.usa#holiday@group.v.calendar.google.com",
        summary: "Holidays in United States",
        description: "Holidays and Observances in United States",
        location: null,
        timeZone: "America/New_York",
        primary: false,
        accessRole: "reader",
        backgroundColor: "#16a765",
        foregroundColor: "#000000",
        selected: true,
        hidden: false,
      },
    ],
    count: 3,
    hasMore: false,
  },
  create_calendar: teamCalendar,
  cancelled_event: { ...event, status: "cancelled", updated: "2026-01-14T16:40:09.115Z" },
  list_events: {
    events: [event, allDayEvent],
    count: 2,
    hasMore: false,
    nextPageToken: null,
    summary: "jane.doe@example.com",
    timeZone: "America/New_York",
  },
  event,
  quick_add_event: quickAddEvent,
  respond_to_event: invitedEvent,
  delete_event: { deleted: true, calendarId: "primary", eventId: "3q7k1m9v2n5p8r0t4u6s" },
  check_availability: {
    timeMin: "2026-01-15T14:00:00.000Z",
    timeMax: "2026-01-15T22:00:00.000Z",
    available: false,
    busyCount: 1,
    calendars: [
      {
        calendarId: "primary",
        busy: [{ start: "2026-01-15T14:00:00Z", end: "2026-01-15T15:00:00Z" }],
        errors: [],
      },
    ],
  },
} satisfies Record<string, JsonValue>;
