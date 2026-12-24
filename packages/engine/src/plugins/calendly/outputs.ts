import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const text = (description: string, example?: string) =>
  out.nullable(out.string(description, example));

const count = (description: string, example?: number) =>
  out.nullable(out.number(description, example));

const id = "b1c2d3e4-5f6a-7b8c-9d0e-1f2a3b4c5d6e";

const tracking = out.object(
  {
    utmSource: text("The utm_source of the booking link."),
    utmMedium: text("The utm_medium of the booking link."),
    utmCampaign: text("The utm_campaign of the booking link."),
    utmContent: text("The utm_content of the booking link."),
    utmTerm: text("The utm_term of the booking link."),
    salesforceUuid: text("The Salesforce record ID."),
  },
  "Where the booking came from.",
);

const cancellation = out.nullable(
  out.object(
    {
      canceledBy: text("Who canceled it."),
      reason: text("The reason given."),
      cancelerType: text("host or invitee.", "invitee"),
      createdAt: text("When it was canceled."),
    },
    "The cancellation, if there is one.",
  ),
);

const noShow = out.nullable(
  out.object(
    {
      id: text("The no-show ID.", id),
      uri: text("The no-show address."),
      createdAt: text("When the invitee was marked."),
    },
    "The no-show mark, if there is one.",
  ),
);

const inviteeFields: Record<string, OutputShape> = {
  id: text("The invitee ID.", id),
  uri: text("The invitee address."),
  eventId: text("The event ID.", id),
  eventUri: text("The event address."),
  email: text("The invitee's email.", "ada@example.com"),
  name: text("The invitee's name.", "Ada Lovelace"),
  firstName: text("The first name, when the event type asks for it."),
  lastName: text("The last name, when the event type asks for it."),
  status: text("active or canceled.", "active"),
  timezone: text("The invitee's time zone.", "Europe/London"),
  questionsAndAnswers: out.list(
    out.object(
      {
        question: text("The question."),
        answer: text("The answer."),
        position: count("The position of the question.", 0),
      },
      "One answer.",
    ),
    "The answers on the booking form.",
  ),
  answers: out.record("The answers, keyed by question."),
  tracking,
  textReminderNumber: text("The phone number for text reminders."),
  rescheduled: out.boolean("Whether this booking was moved to a new time."),
  oldInviteeId: text("The invitee this booking replaces."),
  oldInviteeUri: text("The address of the invitee this booking replaces."),
  newInviteeId: text("The invitee that replaces this booking."),
  newInviteeUri: text("The address of the invitee that replaces this booking."),
  cancelUrl: text("The link the invitee can cancel with."),
  rescheduleUrl: text("The link the invitee can reschedule with."),
  routingFormSubmissionUri: text("The routing form submission that led to the booking."),
  cancellation,
  noShow,
  payment: out.nullable(
    out.object(
      {
        provider: text("stripe or paypal."),
        amount: out.nullable(out.unknown("The amount paid.")),
        currency: text("The currency."),
        successful: out.boolean("Whether the payment went through."),
      },
      "The payment, for paid event types.",
    ),
  ),
  createdAt: text("When the invitee booked."),
  updatedAt: text("When the invitee last changed."),
};

const eventFields: Record<string, OutputShape> = {
  id: text("The event ID.", id),
  uri: text("The event address."),
  name: text("The event name.", "30 Minute Meeting"),
  status: text("active or canceled.", "active"),
  startTime: text("When it starts, as an ISO date."),
  endTime: text("When it ends, as an ISO date."),
  eventTypeId: text("The event type ID.", id),
  eventTypeUri: text("The event type address."),
  location: out.nullable(
    out.object(
      {
        type: text("The kind of location.", "zoom"),
        location: text("The place or phone number."),
        joinUrl: text("The meeting link."),
        additionalInfo: text("Extra details."),
      },
      "Where the meeting takes place.",
    ),
  ),
  hosts: out.list(
    out.object(
      {
        userId: text("The user ID.", id),
        userUri: text("The user address."),
        name: text("The host's name."),
        email: text("The host's email."),
      },
      "One host.",
    ),
    "The hosts.",
  ),
  guests: out.list(out.string("A guest's email."), "The guests the invitee added."),
  inviteesTotal: count("How many invitees booked, including canceled ones.", 1),
  inviteesActive: count("How many invitees are active.", 1),
  inviteesLimit: count("How many invitees the event can hold.", 1),
  meetingNotes: text("The host's meeting notes."),
  cancellation,
  createdAt: text("When it was booked."),
  updatedAt: text("When it last changed."),
};

export const inviteeOutput = out.object(inviteeFields, "The invitee.");

export const eventOutput = out.object(eventFields, "The event.");

export const meetingOutput = out.object({
  ...inviteeFields,
  event: out.nullable(out.object(eventFields, "The scheduled meeting.")),
  isReschedule: out.boolean("Whether this is part of a reschedule."),
  payload: out.record("The data Calendly sent."),
});

export const submissionOutput = out.object({
  id: text("The submission ID.", id),
  uri: text("The submission address."),
  routingFormId: text("The routing form ID.", id),
  routingFormUri: text("The routing form address."),
  questionsAndAnswers: out.list(
    out.object(
      {
        questionId: text("The question ID."),
        question: text("The question."),
        answer: text("The answer."),
      },
      "One answer.",
    ),
    "The answers.",
  ),
  answers: out.record("The answers, keyed by question."),
  tracking,
  result: out.nullable(
    out.object(
      {
        type: text("event_type, external_url or custom_message.", "event_type"),
        value: out.nullable(out.unknown("Where the respondent was sent.")),
      },
      "What the form did next.",
    ),
  ),
  submitterId: text("The invitee ID, when the respondent booked."),
  submitterUri: text("The invitee address, when the respondent booked."),
  submitterType: text("Invitee, when the respondent booked."),
  createdAt: text("When the form was submitted."),
  updatedAt: text("When the submission last changed."),
  payload: out.record("The data Calendly sent."),
});

function listOutput(item: OutputShape, description: string) {
  return out.object({
    count: out.number("How many came back.", 1),
    hasMore: out.boolean("Whether more matched than Most results."),
    items: out.list(item, description),
  });
}

export const eventTypesOutput = listOutput(
  out.object(
    {
      id: text("The event type ID.", id),
      uri: text("The event type address."),
      name: text("The name.", "30 Minute Meeting"),
      active: out.boolean("Whether it can be booked."),
      slug: text("The end of the booking link."),
      schedulingUrl: text("The booking link."),
      duration: count("The length in minutes.", 30),
      kind: text("solo or group.", "solo"),
      poolingType: text("round_robin, collective or empty."),
      description: text("The description."),
      secret: out.boolean("Whether it is hidden from your public page."),
      questions: out.list(
        out.object(
          {
            name: text("The question."),
            type: text("The kind of answer."),
            position: count("The position.", 0),
            required: out.boolean("Whether an answer is needed."),
            enabled: out.boolean("Whether the question is shown."),
          },
          "One question.",
        ),
        "The booking form questions.",
      ),
      createdAt: text("When it was created."),
      updatedAt: text("When it last changed."),
    },
    "One event type.",
  ),
  "The event types.",
);

export const eventsOutput = listOutput(eventOutput, "The events.");

export const inviteesOutput = listOutput(inviteeOutput, "The invitees.");

export const canceledOutput = out.object({
  eventId: out.string("The event ID.", id),
  canceled: out.boolean("Always true."),
  canceledBy: text("Who canceled it."),
  reason: text("The reason given."),
  cancelerType: text("host or invitee.", "host"),
  createdAt: text("When it was canceled."),
});

export const linkOutput = out.object({
  bookingUrl: text("A link that can be used to book once."),
  eventTypeId: out.string("The event type ID.", id),
  eventTypeUri: out.string("The event type address."),
});

export const availableTimesOutput = out.object({
  count: out.number("How many times came back.", 1),
  items: out.list(
    out.object(
      {
        startTime: text("When the slot starts, as an ISO date."),
        status: text("available.", "available"),
        inviteesRemaining: count("How many invitees can still book it.", 1),
        schedulingUrl: text("A link that books this time."),
      },
      "One time.",
    ),
    "The open times.",
  ),
});

export const busyTimesOutput = out.object({
  count: out.number("How many times came back.", 1),
  items: out.list(
    out.object(
      {
        type: text("calendly, external or reserved.", "calendly"),
        startTime: text("When it starts."),
        endTime: text("When it ends."),
        bufferedStartTime: text("The start including buffer time."),
        bufferedEndTime: text("The end including buffer time."),
        eventId: text("The Calendly event ID."),
        eventUri: text("The Calendly event address."),
      },
      "One busy time.",
    ),
    "The busy times.",
  ),
});

export const noShowOutput = out.object({
  id: text("The no-show ID.", id),
  uri: text("The no-show address."),
  inviteeId: out.string("The invitee ID.", id),
  inviteeUri: out.string("The invitee address."),
  createdAt: text("When the invitee was marked."),
});

export const removedNoShowOutput = out.object({
  id: out.string("The no-show ID.", id),
  removed: out.boolean("Always true."),
});
