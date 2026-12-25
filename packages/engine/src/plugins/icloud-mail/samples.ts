import type { JsonValue } from "../../graph.ts";

const summary = {
  id: "INBOX:1712345678:4821",
  mailbox: "INBOX",
  from: "Jane Doe <jane.doe@example.com>",
  to: "john.smith@icloud.com",
  cc: null,
  subject: "Invoice INV-1042 for January",
  date: "Thu, 15 Jan 2026 09:30:00 -0500",
  receivedAt: "2026-01-15T14:30:04.000Z",
  snippet: null,
  isRead: false,
  flagged: false,
  answered: false,
  isDraft: false,
  size: 52810,
};

const text =
  "Hi John,\r\n\r\nPlease find attached the invoice for January. Let me know if you have any questions.\r\n\r\nThanks,\r\nJane\r\n";

const email = {
  ...summary,
  snippet:
    "Hi John, Please find attached the invoice for January. Let me know if you have any questions. Thanks, Jane",
  bcc: [],
  replyTo: [],
  messageId: "<CAF7xKq3mP9vR2tW8yZ1bN4cL6dJ0hG5sE@mail.example.com>",
  inReplyTo: null,
  references: [],
  sentAt: "2026-01-15T14:30:00.000Z",
  text,
  html: '<div dir="ltr">Hi John,<br><br>Please find attached the invoice for January. Let me know if you have any questions.<br><br>Thanks,<br>Jane</div>\r\n',
  attachments: [
    { filename: "INV-1042.pdf", mimeType: "application/pdf", size: 48213, isInline: false },
  ],
  truncated: false,
};

export const icloudMailSamples = {
  sent: {
    sent: true,
    messageId: "<8d2f6c1e-3b7a-4e19-9c55-0a4b7e2d9f13@icloud.com>",
    subject: "Your order has shipped",
    from: "john.smith@icloud.com",
    to: ["Jane Doe <jane.doe@example.com>"],
    cc: [],
    warning: null,
  },
  reply: {
    sent: true,
    messageId: "<1c9e4b2a-7f35-4d08-b6e1-5a2c9d8f0e47@icloud.com>",
    repliedTo: summary.id,
    subject: "Re: Invoice INV-1042 for January",
    to: ["Jane Doe <jane.doe@example.com>"],
    cc: [],
    warning: null,
  },
  draft: {
    id: "Drafts:1712345679:57",
    messageId: "<5b3e7a1d-9c24-4f6e-8d10-2e7b4c9a1f58@icloud.com>",
    mailbox: "Drafts",
  },
  email,
  summary,
  search: {
    emails: [
      summary,
      {
        ...summary,
        id: "INBOX:1712345678:4817",
        from: "Acme Shipping <no-reply@example.com>",
        subject: "Your order has shipped",
        date: "Wed, 14 Jan 2026 16:05:42 +0000",
        receivedAt: "2026-01-14T16:05:45.000Z",
        isRead: true,
        size: 18342,
      },
    ],
    count: 2,
    hasMore: true,
  },
  updated: { ...summary, id: "Archive:1712345690:311", mailbox: "Archive", isRead: true },
  mailboxes: {
    mailboxes: [
      { name: "INBOX", specialUse: "inbox", selectable: true, totalCount: 480, unreadCount: 12 },
      {
        name: "Sent Messages",
        specialUse: "sent",
        selectable: true,
        totalCount: 1032,
        unreadCount: 0,
      },
      { name: "Drafts", specialUse: "drafts", selectable: true, totalCount: 2, unreadCount: 0 },
      {
        name: "Deleted Messages",
        specialUse: "trash",
        selectable: true,
        totalCount: 57,
        unreadCount: 0,
      },
      { name: "Junk", specialUse: "junk", selectable: true, totalCount: 9, unreadCount: 9 },
      {
        name: "Archive",
        specialUse: "archive",
        selectable: true,
        totalCount: 2210,
        unreadCount: 0,
      },
      { name: "Clients", specialUse: null, selectable: true, totalCount: 64, unreadCount: 1 },
    ],
    count: 7,
  },
} satisfies Record<string, JsonValue>;
