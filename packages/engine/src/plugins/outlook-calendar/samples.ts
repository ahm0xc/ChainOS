import type { JsonValue } from "../../graph.ts";

const event = {
  id: "AAMkAGI2THVSAAA=",
  subject: "Project kickoff",
  preview: "Agenda: goals, timeline and owners.",
  description: "Agenda: goals, timeline and owners.\r\n",
  location: "Room 4B",
  webLink:
    "https://outlook.office365.com/owa/?itemid=AAMkAGI2THVSAAA%3D&exvsurl=1&path=/calendar/item",
  onlineMeetingUrl: "https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0",
  allDay: false,
  start: "2026-01-15T09:00:00-05:00",
  end: "2026-01-15T10:00:00-05:00",
  createdAt: "2026-01-12T16:20:11.4130000Z",
  updatedAt: "2026-01-12T16:20:12.0260000Z",
  organizer: { email: "john.smith@example.com", name: "John Smith" },
  attendees: [
    {
      email: "jane.doe@example.com",
      name: "Jane Doe",
      type: "required",
      response: "accepted",
    },
    {
      email: "grace.hopper@example.com",
      name: "Grace Hopper",
      type: "optional",
      response: "none",
    },
  ],
  isOrganizer: true,
  isCancelled: false,
  response: "organizer",
  showAs: "busy",
  sensitivity: "normal",
  importance: "normal",
  categories: [],
  type: "singleInstance",
  seriesMasterId: null,
  iCalUId: "040000008200E00074C5B7101A82E00800000000A1B2C3D4E5F6DC01000000000000000010000000",
  hasAttachments: false,
};

export const outlookCalendarSamples = {
  event,
  events: {
    events: [
      event,
      {
        ...event,
        id: "AAMkAGI2THVSBBB=",
        subject: "Company holiday",
        preview: "",
        description: "",
        location: null,
        onlineMeetingUrl: null,
        allDay: true,
        start: "2026-01-19",
        end: "2026-01-20",
        attendees: [],
        showAs: "free",
      },
    ],
    count: 2,
    hasMore: false,
    from: "2026-01-15T00:00:00-05:00",
    until: "2026-01-22T00:00:00-05:00",
  },
  deleted: { deleted: true, eventId: event.id, notified: false },
  response: { eventId: event.id, response: "accepted", organizerNotified: true },
  availability: {
    from: "2026-01-15T09:00:00-05:00",
    until: "2026-01-15T17:00:00-05:00",
    available: false,
    busyCount: 1,
    schedules: [
      {
        person: "john.smith@example.com",
        busy: [
          {
            start: "2026-01-15T09:00:00-05:00",
            end: "2026-01-15T10:00:00-05:00",
            status: "busy",
          },
        ],
        error: null,
      },
      { person: "jane.doe@example.com", busy: [], error: null },
    ],
  },
  calendars: {
    calendars: [
      {
        id: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgBGAAADcal==",
        name: "Calendar",
        isDefault: true,
        canEdit: true,
        color: "#0078d4",
        owner: "john.smith@example.com",
      },
      {
        id: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgBGAAADwrk==",
        name: "Work",
        isDefault: false,
        canEdit: true,
        color: "#498205",
        owner: "john.smith@example.com",
      },
    ],
    count: 2,
  },
  change: {
    changeType: "created",
    eventId: event.id,
    changes: [{ changeType: "created", eventId: event.id }],
    count: 1,
  },
} satisfies Record<string, JsonValue>;
