import { out } from "../output.ts";

const formIdExample = "abc123";
const responseIdExample = "21085286190ffad1248d17c4135ee56f";
const dateExample = "2026-01-15T09:30:00Z";
const formUrlExample = "https://acme.typeform.com/to/abc123";

const hasMore = out.boolean("Whether there are more results than were returned.");

const answer = out.object({
  fieldId: out.nullable(out.string("The ID of the question.", "f1")),
  ref: out.nullable(out.string("The ref of the question.", "name")),
  title: out.nullable(out.string("The title of the question.", "Your name")),
  type: out.nullable(out.string("The type of the question.", "short_text")),
  value: out.unknown("The answer. A choice is its label and several choices are a list."),
});

const metadata = out.nullable(
  out.object(
    {
      userAgent: out.nullable(out.string("The browser details of the person.")),
      platform: out.nullable(out.string("The kind of device the person used.", "mobile")),
      browser: out.nullable(out.string("The browser the person used.")),
      referer: out.nullable(out.string("The address the person opened the form from.")),
      networkId: out.nullable(out.string("An ID Typeform gives the person's network.")),
    },
    "Details about how the person opened the form.",
  ),
);

const responseFields = {
  id: out.nullable(out.string("The ID of the response.", responseIdExample)),
  landedAt: out.nullable(out.string("When the person opened the form.", dateExample)),
  submittedAt: out.nullable(
    out.string("When the person submitted the form. Empty for a partial response.", dateExample),
  ),
  answers: out.list(answer, "Every answer, in the order of the form."),
  byRef: out.record("Each answer under its question's ref."),
  byTitle: out.record("Each answer under its question's title."),
  hidden: out.record("The hidden fields of the response."),
  variables: out.record("The variables of the form and their values."),
  score: out.nullable(out.number("The quiz score of the response.", 8)),
  metadata,
};

export const responseOutput = out.object(responseFields, "The response.");

export const responsesOutput = out.object(
  {
    count: out.number("How many responses were returned.", 25),
    total: out.number("How many responses match in total.", 140),
    hasMore,
    items: out.list(out.object(responseFields), "The responses."),
  },
  "The responses of the form.",
);

export const responseEventOutput = out.object(
  {
    eventId: out.nullable(
      out.string("The ID of this delivery. Use it to skip repeats.", "01HGW2N7EHJVJ4XKMP5QYR3T8B"),
    ),
    eventType: out.nullable(
      out.string("form_response, or form_response_partial for a partial one.", "form_response"),
    ),
    isPartial: out.boolean("Whether the person left without submitting."),
    formId: out.nullable(out.string("The ID of the form.", formIdExample)),
    formTitle: out.nullable(out.string("The title of the form.", "Customer feedback")),
    ...responseFields,
    ending: out.nullable(
      out.object(
        {
          id: out.nullable(out.string("The ID of the ending.")),
          ref: out.nullable(out.string("The ref of the ending.")),
        },
        "The ending the person saw.",
      ),
    ),
    payload: out.record("Everything Typeform sent, unchanged.", {
      event_id: out.optional(out.string("The ID of this delivery.")),
      event_type: out.optional(out.string("The kind of event.", "form_response")),
      form_response: out.record("The response as Typeform sent it."),
    }),
  },
  "The response that started the workflow.",
);

export const deletedResponsesOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    responseIds: out.list(out.string(), "The IDs of the responses that were deleted."),
    count: out.number("How many response IDs were sent for deletion.", 1),
  },
  "The responses that were deleted.",
);

export const fileOutput = out.object(
  { file: out.file("The downloaded file. Pass it to any node that takes a file.") },
  "The file from the response.",
);

const formSummaryFields = {
  id: out.nullable(out.string("The ID of the form.", formIdExample)),
  title: out.nullable(out.string("The title of the form.", "Customer feedback")),
  url: out.nullable(out.string("The address people fill the form in at.", formUrlExample)),
  isPublic: out.nullable(out.boolean("Whether the form is open for responses.")),
  createdAt: out.nullable(out.string("When the form was created.", dateExample)),
  lastUpdatedAt: out.nullable(out.string("When the form was last changed.", dateExample)),
};

export const formsOutput = out.object(
  {
    count: out.number("How many forms were returned.", 12),
    hasMore,
    items: out.list(out.object(formSummaryFields), "The forms."),
  },
  "The forms of the account.",
);

const formField = out.object({
  id: out.nullable(out.string("The ID of the question.", "f1")),
  ref: out.nullable(out.string("The ref of the question.", "name")),
  title: out.nullable(out.string("The title of the question.", "Your name")),
  type: out.nullable(out.string("The type of the question.", "short_text")),
  required: out.boolean("Whether the question must be answered."),
  choices: out.list(out.string(), "The labels of a choice question."),
  group: out.nullable(out.string("The title of the question group it sits in.")),
});

export const formOutput = out.object(
  {
    ...formSummaryFields,
    type: out.nullable(out.string("The kind of form.", "quiz")),
    language: out.nullable(out.string("The language of the form.", "en")),
    workspaceId: out.nullable(out.string("The ID of the workspace the form is in.", "a1b2c3")),
    fields: out.list(formField, "Every question of the form, as a flat list."),
    hiddenFields: out.list(out.string(), "The names of the form's hidden fields."),
    form: out.record("The full form as Typeform returned it.", {
      id: out.optional(out.string("The ID of the form.", formIdExample)),
      title: out.optional(out.string("The title of the form.")),
      type: out.optional(out.string("The kind of form.", "quiz")),
      settings: out.optional(out.record("The settings of the form.")),
      fields: out.optional(out.list(out.record(), "The questions as Typeform stores them.")),
    }),
  },
  "The form and its questions.",
);

export const updatedFormOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    changed: out.list(out.string(), "What was changed, from title, isPublic and workspace."),
  },
  "The form and what was changed.",
);

export const choicesOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    fieldId: out.nullable(out.string("The ID of the question.", "f2")),
    title: out.nullable(out.string("The title of the question.", "Which plan are you on?")),
    choices: out.list(out.string(), "The new list of choice labels."),
  },
  "The question and its new choices.",
);

export const deletedFormOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    deleted: out.boolean("Always true once the form is deleted."),
  },
  "The form that was deleted.",
);

const statsFields = {
  responsesCount: out.nullable(out.number("How many responses were submitted.", 120)),
  totalVisits: out.nullable(out.number("How many times the form was opened.", 480)),
  uniqueVisits: out.nullable(out.number("How many different people opened the form.", 350)),
  completionRate: out.nullable(
    out.number("The share of visitors who submitted, as a percentage.", 34.3),
  ),
  averageTime: out.nullable(out.number("The average time to finish, in seconds.", 95)),
};

export const insightsOutput = out.object(
  {
    ...statsFields,
    platforms: out.list(
      out.object({
        platform: out.nullable(out.string("The kind of device.", "desktop")),
        ...statsFields,
      }),
      "The same numbers for each kind of device.",
    ),
    questions: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the question.", "f1")),
        ref: out.nullable(out.string("The ref of the question.", "name")),
        title: out.nullable(out.string("The title of the question.", "Your name")),
        type: out.nullable(out.string("The type of the question.", "short_text")),
        views: out.nullable(out.number("How many people saw the question.", 300)),
        dropoffs: out.nullable(out.number("How many people left the form at this question.", 18)),
      }),
      "The views and drop-offs of each question.",
    ),
  },
  "The visit and completion numbers of the form.",
);

export const workspacesOutput = out.object(
  {
    count: out.number("How many workspaces were returned.", 3),
    hasMore,
    items: out.list(
      out.object({
        id: out.nullable(out.string("The ID of the workspace.", "a1b2c3")),
        name: out.nullable(out.string("The name of the workspace.", "Marketing")),
        formCount: out.nullable(out.number("How many forms the workspace holds.", 7)),
        isShared: out.boolean("Whether the workspace is shared with other people."),
        isDefault: out.boolean("Whether it is the account's default workspace."),
      }),
      "The workspaces.",
    ),
  },
  "The workspaces of the account.",
);
