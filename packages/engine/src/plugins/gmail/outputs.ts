import { out } from "../output.ts";

const sentFields = {
  id: out.nullable(out.string("The Gmail ID of the email.", "18c2f4a9b7d3e610")),
  threadId: out.nullable(
    out.string("The ID of the conversation the email belongs to.", "18c2f4a9b7d3e610"),
  ),
  labelIds: out.list(
    out.string("The ID of a label.", "INBOX"),
    "The IDs of the labels on the email.",
  ),
};

const summaryFields = {
  id: sentFields.id,
  threadId: sentFields.threadId,
  from: out.nullable(out.string("Who sent the email.", "Ada Lovelace <ada@example.com>")),
  to: out.nullable(out.string("Who the email was sent to.", "grace@example.com")),
  cc: out.nullable(out.string("Who was copied on the email.", "team@example.com")),
  subject: out.nullable(out.string("The subject line.", "Your order has shipped")),
  date: out.nullable(
    out.string(
      "When the email was sent, as written in the email.",
      "Thu, 15 Jan 2026 09:30:00 +0000",
    ),
  ),
  snippet: out.nullable(out.string("A short preview of the email text.")),
  labelIds: sentFields.labelIds,
};

export const sentOutput = out.object(sentFields, "The email after Gmail handled it.");

export const replyOutput = out.object(
  {
    ...sentFields,
    to: out.list(
      out.string("One recipient.", "Ada Lovelace <ada@example.com>"),
      "The people the reply was sent to.",
    ),
    cc: out.list(
      out.string("One copied recipient.", "team@example.com"),
      "The people copied on the reply.",
    ),
  },
  "The reply that was sent.",
);

export const draftOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the draft.", "r-4821937465019283746")),
    messageId: out.nullable(
      out.string("The Gmail ID of the email inside the draft.", "18c2f4a9b7d3e610"),
    ),
    threadId: out.nullable(
      out.string("The ID of the conversation the draft belongs to.", "18c2f4a9b7d3e610"),
    ),
  },
  "The draft that was saved.",
);

const receivedAt = out.nullable(
  out.number("When Gmail received the email, in milliseconds since 1970.", 1768469400000),
);

export const emailSummaryOutput = out.object(
  { ...summaryFields, receivedAt },
  "The email without its text, HTML and attachment list.",
);

export const attachmentOutput = out.object(
  {
    filename: out.string("The name of the file.", "invoice.pdf"),
    mimeType: out.string("The media type of the file.", "application/pdf"),
    size: out.number("The size in bytes.", 48213),
    file: out.file("The attached file, ready to pass to other nodes."),
  },
  "The downloaded attachment.",
);

export const emailOutput = out.object(
  {
    ...summaryFields,
    messageId: out.nullable(
      out.string("The Message-Id header of the email.", "<CAF123abc@mail.gmail.com>"),
    ),
    text: out.string("The plain text of the email. Empty when it has none."),
    html: out.string("The HTML of the email. Empty when it has none."),
    attachments: out.list(
      out.object(
        {
          filename: out.string("The name of the attached file.", "invoice.pdf"),
          mimeType: out.string("The media type of the attached file.", "application/pdf"),
          size: out.number("The size in bytes.", 48213),
          attachmentId: out.string("The ID Gmail uses to fetch the attached file."),
        },
        "One attached file.",
      ),
      "The files attached to the email.",
    ),
    receivedAt,
  },
  "The email with its full content.",
);

export const searchOutput = out.object(
  {
    emails: out.list(
      out.object(summaryFields, "One email, without its full text."),
      "The emails that were found, newest first.",
    ),
    count: out.number("How many emails were returned.", 10),
    hasMore: out.boolean("Whether more emails match than were returned."),
  },
  "The emails that match the search.",
);

export const labelsOutput = out.object(
  {
    labels: out.list(
      out.object(
        {
          id: out.string("The ID of the label.", "Label_12"),
          name: out.string("The name of the label.", "Receipts"),
          type: out.string("Either system or user.", "user"),
        },
        "One label.",
      ),
      "The labels in the Gmail account.",
    ),
    count: out.number("How many labels there are.", 14),
  },
  "The labels in the Gmail account.",
);
