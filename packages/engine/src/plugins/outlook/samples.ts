import type { JsonValue } from "../../graph.ts";

const conversationId = "AAQkAGI2THVSAAA=";

const summary = {
  id: "AAMkAGI2THVSAAA=",
  conversationId,
  subject: "Invoice INV-1042 for January",
  from: "Jane Doe <jane.doe@example.com>",
  to: ["john.smith@example.com"],
  cc: [],
  receivedAt: "2026-01-15T14:30:00Z",
  isRead: false,
  isDraft: false,
  hasAttachments: true,
  importance: "normal",
  flagged: false,
  categories: [],
  folderId: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgAuAAADinbox==",
  preview: "Hi John, please find attached the invoice for January. Let me know if you have any",
  webLink:
    "https://outlook.office365.com/owa/?ItemID=AAMkAGI2THVSAAA%3D&exvsurl=1&viewmodel=ReadMessageItem",
};

export const outlookSamples = {
  summary,
  sent: {
    sent: true,
    subject: "Your order has shipped",
    to: ["Jane Doe <jane.doe@example.com>"],
    cc: [],
  },
  reply: {
    sent: true,
    messageId: summary.id,
    conversationId,
    subject: "RE: Invoice INV-1042 for January",
    to: ["Jane Doe <jane.doe@example.com>"],
    cc: [],
  },
  draft: {
    id: "AAMkAGI2THVSBBB=",
    conversationId: "AAQkAGI2THVSBBB=",
    webLink:
      "https://outlook.office365.com/owa/?ItemID=AAMkAGI2THVSBBB%3D&exvsurl=1&viewmodel=ReadMessageItem",
  },
  email: {
    ...summary,
    bcc: [],
    replyTo: [],
    messageId: "<CAF7xKq3mP9vR2tW8yZ1bN4cL6dJ0hG5sE@mail.example.com>",
    sentAt: "2026-01-15T14:29:48Z",
    body: "Hi John,\r\n\r\nPlease find attached the invoice for January. Let me know if you have any questions.\r\n\r\nThanks,\r\nJane\r\n",
    bodyFormat: "text",
    attachments: [
      {
        id: "AAMkAGI2THVSAAABEgAQAKx=",
        name: "INV-1042.pdf",
        contentType: "application/pdf",
        size: 48213,
        isInline: false,
      },
    ],
  },
  search: {
    emails: [
      summary,
      {
        ...summary,
        id: "AAMkAGI2THVSCCC=",
        conversationId: "AAQkAGI2THVSCCC=",
        subject: "Your order has shipped",
        from: "Acme Shipping <no-reply@example.com>",
        receivedAt: "2026-01-14T16:05:42Z",
        hasAttachments: false,
        preview: "Good news! Your order #58213 is on its way and should arrive by Friday.",
      },
    ],
    count: 2,
    hasMore: true,
  },
  updated: { ...summary, isRead: true },
  folders: {
    folders: [
      {
        id: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgAuAAADinbox==",
        name: "Inbox",
        path: "Inbox",
        unreadCount: 12,
        totalCount: 480,
      },
      {
        id: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgAuAAADclient==",
        name: "Clients",
        path: "Inbox/Clients",
        unreadCount: 0,
        totalCount: 64,
      },
      {
        id: "AQMkADAwATM3ZmYAZS0yMDRhLTFkZDQtMDACLTAwCgAuAAADsent==",
        name: "Sent Items",
        path: "Sent Items",
        unreadCount: 0,
        totalCount: 1032,
      },
    ],
    count: 3,
  },
} satisfies Record<string, JsonValue>;
