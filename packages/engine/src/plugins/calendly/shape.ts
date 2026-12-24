import type { JsonValue } from "../../graph.ts";
import { listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export function idFromUri(value: JsonValue | undefined) {
  return stringOf(value)?.split("/").filter(Boolean).pop() ?? null;
}

function referenceOf(prefix: string, value: JsonValue | undefined) {
  return { [`${prefix}Id`]: idFromUri(value), [`${prefix}Uri`]: stringOf(value) };
}

function cancellationOf(value: JsonValue | undefined) {
  if (!value) return null;
  const cancellation = recordOf(value);
  return {
    canceledBy: stringOf(cancellation.canceled_by),
    reason: stringOf(cancellation.reason),
    cancelerType: stringOf(cancellation.canceler_type),
    createdAt: stringOf(cancellation.created_at),
  };
}

function trackingOf(value: JsonValue | undefined) {
  const tracking = recordOf(value);
  return {
    utmSource: stringOf(tracking.utm_source),
    utmMedium: stringOf(tracking.utm_medium),
    utmCampaign: stringOf(tracking.utm_campaign),
    utmContent: stringOf(tracking.utm_content),
    utmTerm: stringOf(tracking.utm_term),
    salesforceUuid: stringOf(tracking.salesforce_uuid),
  };
}

function answerMapOf(items: { question: string | null; answer: string | null }[]) {
  return Object.fromEntries(
    items.flatMap(({ question, answer }) => (question ? [[question, answer]] : [])),
  );
}

export function noShowOf(value: JsonValue | undefined) {
  if (!value) return null;
  const noShow = recordOf(value);
  return {
    id: idFromUri(noShow.uri),
    uri: stringOf(noShow.uri),
    createdAt: stringOf(noShow.created_at),
  };
}

export function inviteeOf(value: JsonValue | undefined): JsonRecord {
  const invitee = recordOf(value);
  const questionsAndAnswers = listOf(invitee.questions_and_answers).map((item) => {
    const entry = recordOf(item);
    return {
      question: stringOf(entry.question),
      answer: stringOf(entry.answer),
      position: numberOf(entry.position),
    };
  });
  const payment = invitee.payment ? recordOf(invitee.payment) : null;
  return {
    id: idFromUri(invitee.uri),
    uri: stringOf(invitee.uri),
    ...referenceOf("event", invitee.event),
    email: stringOf(invitee.email),
    name: stringOf(invitee.name),
    firstName: stringOf(invitee.first_name),
    lastName: stringOf(invitee.last_name),
    status: stringOf(invitee.status),
    timezone: stringOf(invitee.timezone),
    questionsAndAnswers,
    answers: answerMapOf(questionsAndAnswers),
    tracking: trackingOf(invitee.tracking),
    textReminderNumber: stringOf(invitee.text_reminder_number),
    rescheduled: invitee.rescheduled === true,
    ...referenceOf("oldInvitee", invitee.old_invitee),
    ...referenceOf("newInvitee", invitee.new_invitee),
    cancelUrl: stringOf(invitee.cancel_url),
    rescheduleUrl: stringOf(invitee.reschedule_url),
    routingFormSubmissionUri: stringOf(invitee.routing_form_submission),
    cancellation: cancellationOf(invitee.cancellation),
    noShow: noShowOf(invitee.no_show),
    payment: payment
      ? {
          provider: stringOf(payment.provider),
          amount: numberOf(payment.amount) ?? stringOf(payment.amount),
          currency: stringOf(payment.currency),
          successful: payment.successful === true,
        }
      : null,
    createdAt: stringOf(invitee.created_at),
    updatedAt: stringOf(invitee.updated_at),
  };
}

function locationOf(value: JsonValue | undefined) {
  if (!value) return null;
  const location = recordOf(value);
  return {
    type: stringOf(location.type),
    location: stringOf(location.location),
    joinUrl: stringOf(location.join_url),
    additionalInfo: stringOf(location.additional_info),
  };
}

export function eventOf(value: JsonValue | undefined): JsonRecord {
  const event = recordOf(value);
  const counter = recordOf(event.invitees_counter);
  return {
    id: idFromUri(event.uri),
    uri: stringOf(event.uri),
    name: stringOf(event.name),
    status: stringOf(event.status),
    startTime: stringOf(event.start_time),
    endTime: stringOf(event.end_time),
    ...referenceOf("eventType", event.event_type),
    location: locationOf(event.location),
    hosts: listOf(event.event_memberships).map((item) => {
      const host = recordOf(item);
      return {
        ...referenceOf("user", host.user),
        name: stringOf(host.user_name),
        email: stringOf(host.user_email),
      };
    }),
    guests: listOf(event.event_guests).flatMap((item) => stringOf(recordOf(item).email) ?? []),
    inviteesTotal: numberOf(counter.total),
    inviteesActive: numberOf(counter.active),
    inviteesLimit: numberOf(counter.limit),
    meetingNotes: stringOf(event.meeting_notes_plain),
    cancellation: cancellationOf(event.cancellation),
    createdAt: stringOf(event.created_at),
    updatedAt: stringOf(event.updated_at),
  };
}

export function meetingOf(
  invitee: JsonValue | undefined,
  event: JsonValue | undefined,
  isReschedule: boolean,
  payload: JsonValue,
): JsonRecord {
  const shaped = inviteeOf(invitee);
  const scheduled = event ? eventOf(event) : null;
  return {
    ...shaped,
    eventId: scheduled?.id ?? shaped.eventId ?? null,
    eventUri: scheduled?.uri ?? shaped.eventUri ?? null,
    event: scheduled,
    isReschedule,
    payload,
  };
}

export function eventTypeOf(value: JsonValue) {
  const type = recordOf(value);
  return {
    id: idFromUri(type.uri),
    uri: stringOf(type.uri),
    name: stringOf(type.name),
    active: type.active === true,
    slug: stringOf(type.slug),
    schedulingUrl: stringOf(type.scheduling_url),
    duration: numberOf(type.duration),
    kind: stringOf(type.kind),
    poolingType: stringOf(type.pooling_type),
    description: stringOf(type.description_plain),
    secret: type.secret === true,
    questions: listOf(type.custom_questions).map((item) => {
      const question = recordOf(item);
      return {
        name: stringOf(question.name),
        type: stringOf(question.type),
        position: numberOf(question.position),
        required: question.required === true,
        enabled: question.enabled === true,
      };
    }),
    createdAt: stringOf(type.created_at),
    updatedAt: stringOf(type.updated_at),
  };
}

export function submissionOf(value: JsonValue | undefined, payload: JsonValue): JsonRecord {
  const submission = recordOf(value);
  const questionsAndAnswers = listOf(submission.questions_and_answers).map((item) => {
    const entry = recordOf(item);
    return {
      questionId: stringOf(entry.question_uuid),
      question: stringOf(entry.question),
      answer: stringOf(entry.answer),
    };
  });
  const result = submission.result ? recordOf(submission.result) : null;
  return {
    id: idFromUri(submission.uri),
    uri: stringOf(submission.uri),
    ...referenceOf("routingForm", submission.routing_form),
    questionsAndAnswers,
    answers: answerMapOf(questionsAndAnswers),
    tracking: trackingOf(submission.tracking),
    result: result ? { type: stringOf(result.type), value: result.value ?? null } : null,
    ...referenceOf("submitter", submission.submitter),
    submitterType: stringOf(submission.submitter_type),
    createdAt: stringOf(submission.created_at),
    updatedAt: stringOf(submission.updated_at),
    payload,
  };
}

export function availableTimeOf(value: JsonValue) {
  const time = recordOf(value);
  return {
    startTime: stringOf(time.start_time),
    status: stringOf(time.status),
    inviteesRemaining: numberOf(time.invitees_remaining),
    schedulingUrl: stringOf(time.scheduling_url),
  };
}

export function busyTimeOf(value: JsonValue) {
  const time = recordOf(value);
  return {
    type: stringOf(time.type),
    startTime: stringOf(time.start_time),
    endTime: stringOf(time.end_time),
    bufferedStartTime: stringOf(time.buffered_start_time),
    bufferedEndTime: stringOf(time.buffered_end_time),
    ...referenceOf("event", recordOf(time.event).uri),
  };
}
