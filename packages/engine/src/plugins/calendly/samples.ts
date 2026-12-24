import { apiBase } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  availableTimeOf,
  busyTimeOf,
  eventOf,
  eventTypeOf,
  inviteeOf,
  meetingOf,
  submissionOf,
} from "./shape.ts";

const userUri = `${apiBase}/users/AAAAAAAAAAAAAAAA`;

const eventTypeId = "0b1d2c3e-4f5a-6b7c-8d9e-0f1a2b3c4d5e";

const eventTypeUri = `${apiBase}/event_types/${eventTypeId}`;

const eventId = "5f6a7b8c-9d0e-1f2a-3b4c-5d6e7f8a9b0c";

const eventUri = `${apiBase}/scheduled_events/${eventId}`;

const inviteeId = "c1d2e3f4-a5b6-7c8d-9e0f-1a2b3c4d5e6f";

const inviteeUri = `${eventUri}/invitees/${inviteeId}`;

const noShowId = "d2e3f4a5-b6c7-8d9e-0f1a-2b3c4d5e6f7a";

const at = "2026-03-02T10:15:00.000000Z";

const invitee: JsonRecord = {
  uri: inviteeUri,
  event: eventUri,
  email: "ada@example.com",
  name: "Ada Lovelace",
  first_name: "Ada",
  last_name: "Lovelace",
  status: "active",
  timezone: "Europe/London",
  questions_and_answers: [{ question: "Company", answer: "Analytical Engines", position: 0 }],
  tracking: { utm_source: "newsletter" },
  rescheduled: false,
  old_invitee: null,
  new_invitee: null,
  cancel_url: `https://calendly.com/cancellations/${inviteeId}`,
  reschedule_url: `https://calendly.com/reschedulings/${inviteeId}`,
  created_at: at,
  updated_at: at,
};

const event: JsonRecord = {
  uri: eventUri,
  name: "30 Minute Meeting",
  status: "active",
  start_time: "2026-03-05T14:00:00.000000Z",
  end_time: "2026-03-05T14:30:00.000000Z",
  event_type: eventTypeUri,
  location: { type: "zoom", join_url: "https://zoom.us/j/1234567890" },
  event_memberships: [{ user: userUri, user_name: "Grace Hopper", user_email: "grace@acme.co" }],
  event_guests: [],
  invitees_counter: { total: 1, active: 1, limit: 1 },
  created_at: at,
  updated_at: at,
};

const canceled: JsonRecord = {
  ...invitee,
  status: "canceled",
  cancellation: {
    canceled_by: "Ada Lovelace",
    reason: "Something came up",
    canceler_type: "invitee",
    created_at: at,
  },
};

const missed: JsonRecord = {
  ...invitee,
  no_show: { uri: `${apiBase}/invitee_no_shows/${noShowId}`, created_at: at },
};

function deliveryOf(name: string, payload: JsonRecord) {
  return { event: name, created_at: at, created_by: userUri, payload };
}

function sampleMeetingOf(name: string, person: JsonRecord, status = "active") {
  const scheduled = { ...event, status };
  return meetingOf(
    person,
    scheduled,
    false,
    deliveryOf(name, { ...person, scheduled_event: scheduled }),
  );
}

const eventType: JsonRecord = {
  uri: eventTypeUri,
  name: "30 Minute Meeting",
  active: true,
  slug: "30min",
  scheduling_url: "https://calendly.com/grace/30min",
  duration: 30,
  kind: "solo",
  pooling_type: null,
  custom_questions: [{ name: "Company", type: "string", position: 0, enabled: true }],
  created_at: at,
  updated_at: at,
};

const submission: JsonRecord = {
  uri: `${apiBase}/routing_form_submissions/e3f4a5b6`,
  routing_form: `${apiBase}/routing_forms/f4a5b6c7`,
  questions_and_answers: [{ question_uuid: "q1", question: "Team size", answer: "11-50" }],
  tracking: {},
  result: { type: "event_type", value: eventTypeUri },
  submitter: inviteeUri,
  submitter_type: "Invitee",
  created_at: at,
  updated_at: at,
};

export const calendlySamples = {
  booked: sampleMeetingOf("invitee.created", invitee),
  canceled: sampleMeetingOf("invitee.canceled", canceled, "canceled"),
  noShowed: sampleMeetingOf("invitee_no_show.created", missed),
  submission: submissionOf(submission, deliveryOf("routing_form_submission.created", submission)),
  list_event_types: { count: 1, hasMore: false, items: [eventTypeOf(eventType)] },
  list_events: { count: 1, hasMore: false, items: [eventOf(event)] },
  get_event: eventOf(event),
  list_invitees: { count: 1, hasMore: false, items: [inviteeOf(invitee)] },
  get_invitee: inviteeOf(invitee),
  cancel_event: {
    eventId,
    canceled: true,
    canceledBy: "Grace Hopper",
    reason: "Out sick",
    cancelerType: "host",
    createdAt: at,
  },
  create_link: {
    bookingUrl: "https://calendly.com/d/abc-123/30min",
    eventTypeId,
    eventTypeUri,
  },
  available_times: {
    count: 1,
    items: [
      availableTimeOf({
        start_time: "2026-03-05T14:00:00Z",
        status: "available",
        invitees_remaining: 1,
        scheduling_url: "https://calendly.com/grace/30min/2026-03-05T14:00:00Z",
      }),
    ],
  },
  busy_times: {
    count: 1,
    items: [
      busyTimeOf({
        type: "calendly",
        start_time: "2026-03-05T14:00:00Z",
        end_time: "2026-03-05T14:30:00Z",
        event: { uri: eventUri },
      }),
    ],
  },
  mark_no_show: {
    id: noShowId,
    uri: `${apiBase}/invitee_no_shows/${noShowId}`,
    inviteeId,
    inviteeUri,
    createdAt: at,
  },
  remove_no_show: { id: noShowId, removed: true },
  book_meeting: inviteeOf(invitee),
};
