import { out } from "../output.ts";

const formIdExample = "1FAIpQLSf_example_form_id";
const responseIdExample = "ACYDBNh_example_response_id";
const dateExample = "2026-01-15T09:30:00Z";
const topicExample = "projects/my-project/topics/forms-events";

const formItemShape = out.object({
  index: out.number("The zero-based position of the item in the form.", 0),
  itemId: out.nullable(out.string("The ID of the item.", "1a2b3c4d")),
  title: out.nullable(out.string("The title of the item or question.", "Your email")),
  description: out.nullable(out.string("The helper description under the title.")),
  kind: out.string(
    "The item kind: question, question_group, page_break, text, image or video.",
    "question",
  ),
  questionId: out.nullable(
    out.string("The ID of the question, if it is a question item.", "5e6f7a8b"),
  ),
  questionType: out.nullable(
    out.string("The question type, such as short_text or radio.", "short_text"),
  ),
  required: out.nullable(out.boolean("Whether the question is required.")),
  options: out.list(out.string(), "The choice values for choice questions."),
});

const questionShape = out.object({
  itemId: out.nullable(out.string("The ID of the item that holds this question.", "1a2b3c4d")),
  questionId: out.nullable(out.string("The ID of the question.", "5e6f7a8b")),
  title: out.nullable(out.string("The title of the question.", "Your email")),
  description: out.nullable(out.string("The description of the item.")),
  type: out.string(
    "The question type, such as short_text, paragraph, radio, checkbox or rating.",
    "short_text",
  ),
  required: out.boolean("Whether the question must be answered."),
  options: out.list(out.string(), "The choice labels or grid column labels."),
});

const formFields = {
  id: out.nullable(out.string("The ID of the form.", formIdExample)),
  title: out.nullable(out.string("The visible title of the form.", "Customer Feedback")),
  documentTitle: out.nullable(out.string("The file title in Google Drive.", "Customer Feedback")),
  description: out.nullable(out.string("The description shown under the title.")),
  responderUrl: out.nullable(
    out.string(
      "The link people open to fill out the form.",
      `https://docs.google.com/forms/d/e/${formIdExample}/viewform`,
    ),
  ),
  editUrl: out.nullable(
    out.string(
      "The link to edit the form.",
      `https://docs.google.com/forms/d/${formIdExample}/edit`,
    ),
  ),
  linkedSheetId: out.nullable(out.string("The ID of the linked Google Sheet, if any.")),
  revisionId: out.nullable(out.string("The revision ID of the form.")),
  isQuiz: out.boolean("Whether the form is set up as a quiz."),
  emailCollectionType: out.nullable(
    out.string("How email addresses are collected: DO_NOT_COLLECT, VERIFIED or RESPONDER_INPUT."),
  ),
  isPublished: out.nullable(out.boolean("Whether the form is published.")),
  isAcceptingResponses: out.nullable(out.boolean("Whether the form is accepting responses.")),
  items: out.list(formItemShape, "Every item on the form in order."),
  questions: out.list(questionShape, "Every question on the form."),
  warning: out.optional(out.string("Any warning from a follow-up step after form creation.")),
  form: out.record("The full form object as Google Forms returned it."),
};

export const formOutput = out.object(formFields, "The Google Form and its questions.");

const fileAnswerShape = out.object({
  fileId: out.nullable(out.string("The Google Drive file ID.")),
  fileName: out.nullable(out.string("The uploaded file name.")),
  mimeType: out.nullable(out.string("The file media type.")),
});

const gradeShape = out.nullable(
  out.object({
    score: out.nullable(out.number("The points awarded for this answer.", 5)),
    correct: out.nullable(out.boolean("Whether the answer was marked correct.")),
    feedback: out.nullable(out.string("Quiz feedback for this answer.")),
  }),
);

const answerShape = out.object({
  questionId: out.string("The ID of the question.", "5e6f7a8b"),
  title: out.nullable(out.string("The title of the question.", "Your email")),
  type: out.string("The question type.", "short_text"),
  value: out.unknown("The answer value. Multiple choices and file uploads are lists."),
  values: out.list(out.string(), "Every text answer value for the question."),
  files: out.list(fileAnswerShape, "Any uploaded files for a file upload question."),
  grade: gradeShape,
});

const responseSummaryFields = {
  id: out.nullable(out.string("The ID of the response.", responseIdExample)),
  formId: out.nullable(out.string("The ID of the form.", formIdExample)),
  createTime: out.nullable(out.string("When the response was first created.", dateExample)),
  submittedAt: out.nullable(out.string("When the response was last submitted.", dateExample)),
  respondentEmail: out.nullable(
    out.string("The respondent's email if collected.", "ada@example.com"),
  ),
  totalScore: out.nullable(out.number("The quiz score for the response.", 10)),
  answers: out.list(answerShape, "Every answer in the response."),
  byTitle: out.record("Each answer mapped by its question title."),
  byQuestionId: out.record("Each answer mapped by its question ID."),
};

export const responseOutput = out.object(
  {
    ...responseSummaryFields,
    raw: out.record("The full response object as Google Forms returned it."),
  },
  "The form response.",
);

export const responsesOutput = out.object(
  {
    count: out.number("How many responses were returned.", 12),
    hasMore: out.boolean("Whether more responses exist beyond the limit."),
    items: out.list(out.object(responseSummaryFields), "The form responses."),
  },
  "The responses of the form.",
);

export const publishSettingsOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    isPublished: out.boolean("Whether the form is published."),
    isAcceptingResponses: out.boolean("Whether the form is accepting responses."),
  },
  "The updated publish settings of the form.",
);

export const batchUpdateOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    replies: out.list(out.record(), "The replies from Google Forms for each update request."),
    writeControl: out.nullable(out.record("The updated revision information.")),
    form: out.nullable(out.object(formFields, "The updated form when requested.")),
  },
  "The result of updating the form.",
);

export const movedItemOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    fromIndex: out.number("The original zero-based index.", 2),
    toIndex: out.number("The destination zero-based index.", 0),
    form: out.nullable(out.object(formFields, "The updated form.")),
  },
  "Confirmation that the item was moved.",
);

export const deletedItemOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    index: out.number("The zero-based index of the item that was deleted.", 0),
    deleted: out.boolean("Always true once the item is removed."),
  },
  "Confirmation that the item was removed.",
);

const watchFields = {
  id: out.nullable(out.string("The ID of the watch.", "watch_123")),
  formId: out.nullable(out.string("The ID of the form.", formIdExample)),
  topicName: out.nullable(out.string("The Cloud Pub/Sub topic name.", topicExample)),
  eventType: out.nullable(out.string("The watched event type: RESPONSES or SCHEMA.", "RESPONSES")),
  createTime: out.nullable(out.string("When the watch was created.", dateExample)),
  expireTime: out.nullable(
    out.string("When the watch expires (7 days after creation/renewal).", dateExample),
  ),
  state: out.nullable(out.string("The state of the watch, such as ACTIVE.", "ACTIVE")),
  errorType: out.nullable(out.string("The error type if the watch failed.")),
};

export const watchOutput = out.object(watchFields, "The Google Forms watch.");

export const watchesOutput = out.object(
  {
    count: out.number("How many watches were returned.", 1),
    items: out.list(out.object(watchFields), "The watches on the form."),
  },
  "The active watches on the form.",
);

export const deletedWatchOutput = out.object(
  {
    formId: out.string("The ID of the form.", formIdExample),
    watchId: out.string("The ID of the deleted watch.", "watch_123"),
    deleted: out.boolean("Always true once the watch is deleted."),
  },
  "Confirmation that the watch was deleted.",
);

export const formEventOutput = out.object(
  {
    messageId: out.nullable(out.string("The Pub/Sub message ID.", "1234567890")),
    publishTime: out.nullable(out.string("When Pub/Sub published the event.", dateExample)),
    subscription: out.nullable(out.string("The Pub/Sub subscription name.")),
    formId: out.nullable(out.string("The ID of the form that changed.", formIdExample)),
    eventType: out.nullable(out.string("RESPONSES or SCHEMA.", "RESPONSES")),
    watchId: out.nullable(out.string("The watch ID from the Pub/Sub message attributes.")),
    attributes: out.record("The Pub/Sub message attributes."),
    data: out.unknown("The decoded Pub/Sub message data, if present."),
    payload: out.record("The full Pub/Sub push payload."),
  },
  "The Google Forms Pub/Sub notification that started the workflow.",
);
