import type { JsonValue } from "../../graph.ts";
import { formOf, questionMapOf, responseOf, watchOf } from "./shape.ts";

const formId = "1mVhE6yL2xQ8nR4tK7pW3sZ9bC0dF5gH1jA2kL3mN4oP";
const watchId = "892515d1-a902-444f-a2fe-42b718fe8159";

const nameItem = {
  itemId: "4a7c1e2f",
  title: "Full name",
  questionItem: {
    question: { questionId: "1f3b5d7a", required: true, textQuestion: {} },
  },
};

const emailItem = {
  itemId: "6b8d0f2a",
  title: "Email address",
  description: "We only use this to follow up on your feedback.",
  questionItem: {
    question: { questionId: "2c4e6a8b", required: true, textQuestion: {} },
  },
};

const ratingItem = {
  itemId: "7e9a1c3d",
  title: "How satisfied are you with our service?",
  questionItem: {
    question: {
      questionId: "3d5f7b9c",
      required: true,
      choiceQuestion: {
        type: "RADIO",
        options: [
          { value: "Very satisfied" },
          { value: "Satisfied" },
          { value: "Neutral" },
          { value: "Dissatisfied" },
        ],
      },
    },
  },
};

const commentsItem = {
  itemId: "0f2b4d6e",
  title: "Anything else you would like to tell us?",
  questionItem: {
    question: { questionId: "4e6a8c0d", textQuestion: { paragraph: true } },
  },
};

const rawForm = {
  formId,
  info: {
    title: "Customer Feedback",
    documentTitle: "Customer Feedback",
    description: "Tell us how we did. It takes about two minutes.",
  },
  settings: { quizSettings: {}, emailCollectionType: "DO_NOT_COLLECT" },
  revisionId: "00000007",
  responderUri:
    "https://docs.google.com/forms/d/e/1FAIpQLSd8kXv2Qw9Lr7Tq3Zp8Vb1Hn6Mc5Jf0Ys2Ud4Ge7Ka9Ro/viewform",
  linkedSheetId: "1tY7uI8oP9aS0dF1gH2jK3lZ4xC5vB6nM7qW8eR9tY0u",
  publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } },
  items: [nameItem, emailItem, ratingItem, commentsItem],
};

const rawResponse = {
  formId,
  responseId: "ACYDBNi4k2Xw9Lr7Tq3Zp8Vb1Hn6Mc5Jf0Ys2Ud4Ge7Ka9RoXq1Tz",
  createTime: "2026-01-15T09:30:12.418Z",
  lastSubmittedTime: "2026-01-15T09:30:12.418Z",
  answers: {
    "1f3b5d7a": { questionId: "1f3b5d7a", textAnswers: { answers: [{ value: "Jane Doe" }] } },
    "2c4e6a8b": {
      questionId: "2c4e6a8b",
      textAnswers: { answers: [{ value: "jane.doe@example.com" }] },
    },
    "3d5f7b9c": {
      questionId: "3d5f7b9c",
      textAnswers: { answers: [{ value: "Very satisfied" }] },
    },
    "4e6a8c0d": {
      questionId: "4e6a8c0d",
      textAnswers: { answers: [{ value: "Delivery was quick and support was friendly." }] },
    },
  },
};

const rawWatch = {
  id: watchId,
  target: { topic: { topicName: "projects/my-project/topics/forms-events" } },
  eventType: "RESPONSES",
  createTime: "2026-01-15T09:00:00.000Z",
  expireTime: "2026-01-22T09:00:00.000Z",
  state: "ACTIVE",
};

const pushPayload = {
  message: {
    attributes: { eventType: "RESPONSES", formId, watchId },
    messageId: "767437830649",
    message_id: "767437830649",
    publishTime: "2026-01-15T09:30:13.053Z",
    publish_time: "2026-01-15T09:30:13.053Z",
  },
  subscription: "projects/my-project/subscriptions/forms-events-push",
};

const questions = questionMapOf(rawForm);
const form = formOf(rawForm);
const watch = watchOf(rawWatch, formId);

export const formsSamples = {
  form,
  publish_settings: { formId, isPublished: true, isAcceptingResponses: true },
  move_item: {
    formId,
    fromIndex: 3,
    toIndex: 0,
    form: formOf({
      ...rawForm,
      revisionId: "00000008",
      items: [commentsItem, nameItem, emailItem, ratingItem],
    }),
  },
  delete_item: { formId, index: 3, deleted: true },
  response: responseOf(rawResponse, questions, { formId, includeRaw: true }),
  responses: {
    count: 1,
    hasMore: false,
    items: [responseOf(rawResponse, questions, { formId, includeRaw: false })],
  },
  watch,
  watches: { count: 1, items: [watch] },
  deleted_watch: { formId, watchId, deleted: true },
  form_event: {
    messageId: pushPayload.message.messageId,
    publishTime: pushPayload.message.publishTime,
    subscription: pushPayload.subscription,
    formId,
    eventType: "RESPONSES",
    watchId,
    attributes: pushPayload.message.attributes,
    data: null,
    payload: pushPayload,
  },
} satisfies Record<string, JsonValue>;
