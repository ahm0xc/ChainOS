import type { JsonValue } from "../../graph.ts";

const threadId = "19a3c5e7f9b1d2a4";

const summary = {
  id: threadId,
  threadId,
  from: "Jane Doe <jane.doe@example.com>",
  to: "john.smith@example.com",
  cc: null,
  subject: "Invoice INV-1042 for January",
  date: "Thu, 15 Jan 2026 09:30:00 -0500",
  snippet: "Hi John, please find attached the invoice for January. Let me know if you have any",
  labelIds: ["IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
};

export const gmailSamples = {
  sent: { id: "19a3c6f0b2d4e8a1", threadId: "19a3c6f0b2d4e8a1", labelIds: ["SENT"] },
  reply: {
    id: "19a3c8a2d4f6b0c3",
    threadId,
    labelIds: ["SENT"],
    to: ["Jane Doe <jane.doe@example.com>"],
    cc: [],
  },
  draft: {
    id: "r-4821937465019283746",
    messageId: "19a3c9b4e6a8c2d5",
    threadId: "19a3c9b4e6a8c2d5",
  },
  email: {
    ...summary,
    messageId: "<CAF7xKq3mP9vR2tW8yZ1bN4cL6dJ0hG5sE@mail.gmail.com>",
    text: "Hi John,\r\n\r\nPlease find attached the invoice for January. Let me know if you have any questions.\r\n\r\nThanks,\r\nJane\r\n",
    html: '<div dir="ltr">Hi John,<br><br>Please find attached the invoice for January. Let me know if you have any questions.<br><br>Thanks,<br>Jane</div>\r\n',
    attachments: [
      {
        filename: "INV-1042.pdf",
        mimeType: "application/pdf",
        size: 48213,
        attachmentId:
          "ANGjdJ8wK3mP9vR2tW8yZ1bN4cL6dJ0hG5sE7fA2qX9uV3iO1pM6nB8kT4rY0eW5zC2xD7jH1gF3sL9aQ",
      },
    ],
    receivedAt: 1768487400000,
  },
  summary: { ...summary, receivedAt: 1768487400000 },
  attachment: {
    filename: "INV-1042.pdf",
    mimeType: "application/pdf",
    size: 17,
    file: {
      name: "INV-1042.pdf",
      mimeType: "application/pdf",
      size: 17,
      base64: btoa("%PDF-1.7 INV-1042"),
    },
  },
  search: {
    emails: [
      summary,
      {
        id: "19a2f1d3b5c7e9a0",
        threadId: "19a2f1d3b5c7e9a0",
        from: "Acme Shipping <no-reply@example.com>",
        to: "john.smith@example.com",
        cc: null,
        subject: "Your order has shipped",
        date: "Wed, 14 Jan 2026 16:05:42 +0000",
        snippet: "Good news! Your order #58213 is on its way and should arrive by Friday.",
        labelIds: ["UNREAD", "CATEGORY_UPDATES", "INBOX"],
      },
    ],
    count: 2,
    hasMore: true,
  },
  updated: {
    id: threadId,
    threadId,
    labelIds: ["IMPORTANT", "CATEGORY_PERSONAL", "INBOX"],
  },
  labels: {
    labels: [
      { id: "INBOX", name: "INBOX", type: "system" },
      { id: "SENT", name: "SENT", type: "system" },
      { id: "UNREAD", name: "UNREAD", type: "system" },
      { id: "STARRED", name: "STARRED", type: "system" },
      { id: "Label_12", name: "Receipts", type: "user" },
      { id: "Label_27", name: "Clients/Acme", type: "user" },
    ],
    count: 6,
  },
} satisfies Record<string, JsonValue>;
