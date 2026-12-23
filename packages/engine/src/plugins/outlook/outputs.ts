import { out } from "../output.ts";

const summaryFields = {
  id: out.nullable(out.string("The Outlook ID of the email.", "AAMkAGI2TGuLAAA=")),
  conversationId: out.nullable(
    out.string("The ID of the conversation the email belongs to.", "AAQkAGI2TGuLAAA="),
  ),
  subject: out.nullable(out.string("The subject line.", "Your order has shipped")),
  from: out.nullable(out.string("Who sent the email.", "Ada Lovelace <ada@example.com>")),
  to: out.list(out.string("One recipient.", "grace@example.com"), "Who the email was sent to."),
  cc: out.list(out.string("One copied recipient.", "team@example.com"), "Who was copied."),
  receivedAt: out.nullable(
    out.string("When Outlook received the email, in ISO 8601.", "2026-01-15T14:30:00Z"),
  ),
  isRead: out.nullable(out.boolean("Whether the email has been read.")),
  isDraft: out.nullable(out.boolean("Whether the email is a draft that was not sent.")),
  hasAttachments: out.boolean("Whether the email has attached files."),
  importance: out.nullable(out.string("Either low, normal or high.", "normal")),
  flagged: out.boolean("Whether the email is flagged for follow-up."),
  categories: out.list(
    out.string("The name of a category.", "Receipts"),
    "The email's categories.",
  ),
  folderId: out.nullable(out.string("The ID of the folder the email is in.")),
  preview: out.nullable(out.string("A short preview of the email text.")),
  webLink: out.nullable(out.string("A link that opens the email in Outlook on the web.")),
};

const recipientsOutput = (description: string) =>
  out.list(out.string("One recipient.", "Ada Lovelace <ada@example.com>"), description);

export const emailSummaryOutput = out.object(summaryFields, "The email after Outlook handled it.");

export const sentOutput = out.object(
  {
    sent: out.boolean("Whether Outlook accepted the email for sending."),
    subject: out.nullable(out.string("The subject line.", "Your order has shipped")),
    to: recipientsOutput("The people the email was sent to."),
    cc: recipientsOutput("The people copied on the email."),
  },
  "The email that was sent. Outlook does not return an ID for sent email.",
);

export const replyOutput = out.object(
  {
    sent: out.boolean("Whether Outlook accepted the reply for sending."),
    messageId: out.string("The ID of the email that was answered.", "AAMkAGI2TGuLAAA="),
    conversationId: out.nullable(
      out.string("The ID of the conversation the reply belongs to.", "AAQkAGI2TGuLAAA="),
    ),
    subject: out.nullable(out.string("The subject line of the reply.", "RE: Your order")),
    to: recipientsOutput("The people the reply was sent to."),
    cc: recipientsOutput("The people copied on the reply."),
  },
  "The reply that was sent.",
);

export const draftOutput = out.object(
  {
    id: out.nullable(out.string("The ID of the draft.", "AAMkAGI2TGuLAAA=")),
    conversationId: out.nullable(
      out.string("The ID of the conversation the draft belongs to.", "AAQkAGI2TGuLAAA="),
    ),
    webLink: out.nullable(out.string("A link that opens the draft in Outlook on the web.")),
  },
  "The draft that was saved.",
);

export const emailOutput = out.object(
  {
    ...summaryFields,
    bcc: recipientsOutput("Who was blind copied. Only drafts and sent email show this."),
    replyTo: recipientsOutput("Where replies should go, when it differs from the sender."),
    messageId: out.nullable(
      out.string("The Message-Id header of the email.", "<CAF123abc@example.com>"),
    ),
    sentAt: out.nullable(out.string("When the email was sent, in ISO 8601.")),
    body: out.string("The body of the email, in the chosen format."),
    bodyFormat: out.string("Either text or html.", "text"),
    attachments: out.list(
      out.object(
        {
          id: out.nullable(out.string("The ID Outlook uses to fetch the attached file.")),
          name: out.string("The name of the attached file.", "invoice.pdf"),
          contentType: out.string("The media type of the attached file.", "application/pdf"),
          size: out.number("The size in bytes.", 48213),
          isInline: out.boolean("Whether the file is shown inside the body, such as a logo."),
        },
        "One attached file.",
      ),
      "The files attached to the email.",
    ),
  },
  "The email with its full content.",
);

export const searchOutput = out.object(
  {
    emails: out.list(
      out.object(summaryFields, "One email, without its full text."),
      "The emails that were found.",
    ),
    count: out.number("How many emails were returned.", 10),
    hasMore: out.boolean("Whether more emails match than were returned."),
  },
  "The emails that match the search.",
);

export const foldersOutput = out.object(
  {
    folders: out.list(
      out.object(
        {
          id: out.string("The ID of the folder.", "AAMkAGI2TGuLAAA="),
          name: out.string("The name of the folder.", "Clients"),
          path: out.string("The folder with the folders above it.", "Inbox/Clients"),
          unreadCount: out.number("How many unread emails the folder has.", 3),
          totalCount: out.number("How many emails the folder has.", 120),
        },
        "One folder.",
      ),
      "The folders in the mailbox.",
    ),
    count: out.number("How many folders there are.", 8),
  },
  "The folders in the mailbox.",
);
