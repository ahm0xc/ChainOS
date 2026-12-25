import { out } from "../output.ts";

const idOutput = out.string(
  "The iCloud Mail ID of the email: its mailbox, the mailbox's UIDVALIDITY and its UID.",
  "INBOX:1712345678:4821",
);

const recipientsOutput = (description: string) =>
  out.list(out.string("One recipient.", "Ada Lovelace <ada@example.com>"), description);

const sentWarningOutput = out.nullable(
  out.string("Why no copy was saved in Sent Messages, when the email was sent without one."),
);

const summaryFields = {
  id: idOutput,
  mailbox: out.string("The mailbox the email is in.", "INBOX"),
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
  receivedAt: out.nullable(
    out.string("When iCloud received the email, in ISO 8601.", "2026-01-15T09:30:04.000Z"),
  ),
  snippet: out.nullable(
    out.string("A short preview of the email text. Empty when only the headers were read."),
  ),
  isRead: out.boolean("Whether the email has been read."),
  flagged: out.boolean("Whether the email is flagged."),
  answered: out.boolean("Whether the email has been replied to."),
  isDraft: out.boolean("Whether the email is a draft that was not sent."),
  size: out.number("The size of the email in bytes.", 48213),
};

export const emailSummaryOutput = out.object(summaryFields, "One email, without its full text.");

export const updatedOutput = out.object(
  {
    ...summaryFields,
    id: out.nullable(idOutput),
  },
  "The email after the change.",
);

export const emailOutput = out.object(
  {
    ...summaryFields,
    snippet: out.string("A short preview of the email text."),
    bcc: recipientsOutput("Who was blind copied. Only drafts and sent email show this."),
    replyTo: recipientsOutput("Where replies should go, when it differs from the sender."),
    messageId: out.nullable(
      out.string("The Message-ID header of the email.", "<CAF123abc@example.com>"),
    ),
    inReplyTo: out.nullable(
      out.string("The Message-ID of the email this one answers.", "<CAF120xyz@example.com>"),
    ),
    references: out.list(
      out.string("One Message-ID.", "<CAF120xyz@example.com>"),
      "The Message-IDs of the earlier emails in the conversation.",
    ),
    sentAt: out.nullable(
      out.string("When the email was sent, in ISO 8601.", "2026-01-15T09:30:00.000Z"),
    ),
    text: out.string("The plain text of the email. Empty when it has none."),
    html: out.string("The HTML of the email. Empty when it has none."),
    attachments: out.list(
      out.object(
        {
          filename: out.string("The name of the attached file.", "invoice.pdf"),
          mimeType: out.string("The media type of the attached file.", "application/pdf"),
          size: out.number("The size in bytes.", 48213),
          isInline: out.boolean("Whether the file is shown inside the body, such as a logo."),
        },
        "One attached file.",
      ),
      "The files attached to the email.",
    ),
    truncated: out.boolean(
      "Whether the email was too large to read, so only its headers were read.",
    ),
  },
  "The email with its full content.",
);

export const sentOutput = out.object(
  {
    sent: out.boolean("Whether iCloud Mail accepted the email for sending."),
    messageId: out.string("The Message-ID header of the email.", "<4f1c2a9e@icloud.com>"),
    subject: out.string("The subject line.", "Your order has shipped"),
    from: out.string("Who the email was sent from.", "jane.doe@icloud.com"),
    to: recipientsOutput("The people the email was sent to."),
    cc: recipientsOutput("The people copied on the email."),
    warning: sentWarningOutput,
  },
  "The email that was sent. iCloud Mail does not return an ID for sent email.",
);

export const replyOutput = out.object(
  {
    sent: out.boolean("Whether iCloud Mail accepted the reply for sending."),
    messageId: out.string("The Message-ID header of the reply.", "<4f1c2a9e@icloud.com>"),
    repliedTo: out.string("The ID of the email that was answered.", "INBOX:1712345678:4821"),
    subject: out.string("The subject line of the reply.", "Re: Your order"),
    to: recipientsOutput("The people the reply was sent to."),
    cc: recipientsOutput("The people copied on the reply."),
    warning: sentWarningOutput,
  },
  "The reply that was sent.",
);

export const draftOutput = out.object(
  {
    id: out.nullable(out.string("The iCloud Mail ID of the draft.", "Drafts:1712345679:57")),
    messageId: out.string("The Message-ID header of the draft.", "<4f1c2a9e@icloud.com>"),
    mailbox: out.string("The mailbox the draft was saved in.", "Drafts"),
  },
  "The draft that was saved.",
);

export const searchOutput = out.object(
  {
    emails: out.list(emailSummaryOutput, "The emails that were found, newest first."),
    count: out.number("How many emails were returned.", 10),
    hasMore: out.boolean("Whether more emails match than were returned."),
  },
  "The emails that match the search.",
);

export const mailboxesOutput = out.object(
  {
    mailboxes: out.list(
      out.object(
        {
          name: out.string("The name of the mailbox, with the folders above it.", "Clients/Acme"),
          specialUse: out.nullable(
            out.string("Either inbox, sent, drafts, trash, junk or archive.", "sent"),
          ),
          selectable: out.boolean("Whether the mailbox can hold emails."),
          totalCount: out.nullable(out.number("How many emails the mailbox has.", 120)),
          unreadCount: out.nullable(out.number("How many unread emails the mailbox has.", 3)),
        },
        "One mailbox.",
      ),
      "The mailboxes in the account.",
    ),
    count: out.number("How many mailboxes there are.", 8),
  },
  "The mailboxes in the iCloud Mail account.",
);
