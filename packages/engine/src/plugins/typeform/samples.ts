import type { JsonRecord } from "./api.ts";
import { fieldsOf, formOf, formSummaryOf, responseOf, titlesOf, workspaceOf } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const formId = "lT4Z3j";

const copyId = "Yb8Kq2";

const workspaceId = "a1b2c3";

const responseId = "21085286190ffad1248d17c4135ee56f";

const apiBase = "https://api.typeform.com";

const formFields: JsonRecord[] = [
  {
    id: "JwWggjAKtOkA",
    ref: "name",
    title: "What is your first name?",
    type: "short_text",
    validations: { required: true },
  },
  {
    id: "SMEUb7VJz92Q",
    ref: "email",
    title: "What is your email?",
    type: "email",
    validations: { required: true },
  },
  {
    id: "k6TP9oLGgHjl",
    ref: "plan",
    title: "Which plan are you on?",
    type: "multiple_choice",
    validations: { required: false },
    properties: {
      choices: [
        { id: "4WIlUvKOl0UB", ref: "free", label: "Free" },
        { id: "eXnU3oA141Cg", ref: "pro", label: "Pro" },
        { id: "aTZmZGYV6liX", ref: "team", label: "Team" },
      ],
    },
  },
  {
    id: "Q7M2XAwY04dW",
    ref: "rating",
    title: "How likely are you to recommend us?",
    type: "opinion_scale",
    validations: { required: false },
  },
];

function rawFormOf(id: string, title: string): JsonRecord {
  return {
    id,
    type: "form",
    title,
    workspace: { href: `${apiBase}/workspaces/${workspaceId}` },
    settings: { language: "en", is_public: true },
    hidden: ["utm_source"],
    fields: formFields,
    created_at: "2026-11-02T10:15:00+00:00",
    last_updated_at: "2026-12-01T09:30:00+00:00",
    _links: { display: `https://acme.typeform.com/to/${id}` },
  };
}

const rawForm = rawFormOf(formId, "Customer feedback");

const answers: JsonRecord[] = [
  {
    type: "text",
    text: "Jane",
    field: { id: "JwWggjAKtOkA", ref: "name", type: "short_text" },
  },
  {
    type: "email",
    email: "jane.doe@example.com",
    field: { id: "SMEUb7VJz92Q", ref: "email", type: "email" },
  },
  {
    type: "choice",
    choice: { id: "eXnU3oA141Cg", ref: "pro", label: "Pro" },
    field: { id: "k6TP9oLGgHjl", ref: "plan", type: "multiple_choice" },
  },
  {
    type: "number",
    number: 9,
    field: { id: "Q7M2XAwY04dW", ref: "rating", type: "opinion_scale" },
  },
];

const titles = titlesOf(fieldsOf(formFields));

const response = responseOf(
  {
    landing_id: responseId,
    token: responseId,
    response_id: responseId,
    landed_at: "2026-12-01T09:27:41Z",
    submitted_at: "2026-12-01T09:30:00Z",
    metadata: {
      user_agent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
      platform: "other",
      referer: `https://acme.typeform.com/to/${formId}`,
      network_id: "c8e5f1a2b3",
      browser: "default",
    },
    hidden: { utm_source: "newsletter" },
    calculated: { score: 9 },
    variables: [{ key: "score", type: "number", number: 9 }],
    answers,
  },
  titles,
);

const event = eventPayloadOf({
  event_id: "01HGW2N7EHJVJ4XKMP5QYR3T8B",
  event_type: "form_response",
  form_response: {
    form_id: formId,
    token: responseId,
    landed_at: "2026-12-01T09:27:41Z",
    submitted_at: "2026-12-01T09:30:00Z",
    calculated: { score: 9 },
    variables: [{ key: "score", type: "number", number: 9 }],
    hidden: { utm_source: "newsletter" },
    definition: {
      id: formId,
      title: "Customer feedback",
      fields: formFields.map((field) => ({
        id: field.id ?? null,
        ref: field.ref ?? null,
        title: field.title ?? null,
        type: field.type ?? null,
      })),
      endings: [{ id: "dN5FLyFpCMFo", ref: "thanks", title: "Thanks!", type: "thankyou_screen" }],
    },
    answers,
    ending: { id: "dN5FLyFpCMFo", ref: "thanks" },
  },
});

export const typeformSamples = {
  response: event,
  list_responses: { count: 1, total: 1, hasMore: false, items: [response] },
  get_response: response,
  delete_responses: { formId, responseIds: [responseId], count: 1 },
  list_forms: {
    count: 1,
    hasMore: false,
    items: [formSummaryOf(rawForm)],
  },
  get_form: formOf(rawForm),
  create_form: formOf(rawForm),
  duplicate_form: formOf(rawFormOf(copyId, "Customer feedback (copy)")),
  update_form: { formId, changed: ["title"] },
  set_choices: {
    formId,
    fieldId: "k6TP9oLGgHjl",
    title: "Which plan are you on?",
    choices: ["Free", "Pro", "Team"],
  },
  delete_form: { formId, deleted: true },
  list_workspaces: {
    count: 1,
    hasMore: false,
    items: [
      workspaceOf({
        id: workspaceId,
        name: "Marketing",
        account_id: "ABCD1234",
        shared: false,
        forms: { count: 12, href: `${apiBase}/workspaces/${workspaceId}/forms` },
        self: { href: `${apiBase}/workspaces/${workspaceId}` },
      }),
    ],
  },
};
