import type { JsonValue } from "../../graph.ts";

const event = {
  eventType: "message",
  messageId: "wamid.HBgLMTU1NTAxMDAwMDAVAgASGBQzQTRB",
  from: "15550100000",
  fromUserId: "US.13491208655302741918",
  name: "Jane Doe",
  type: "text",
  text: "Where is my order?",
  buttonId: null,
  buttonTitle: null,
  file: null,
  location: null,
  replyToMessageId: null,
  timestamp: "2026-01-15T09:30:00.000Z",
  status: null,
  recipient: null,
  errorCode: null,
  errorMessage: null,
  conversation: null,
  pricing: null,
} satisfies JsonValue;

const message = {
  messageId: "wamid.HBgLMTU1NTAxMDAwMDAVAgARGBI1RjQy",
  to: "15550100000",
  waId: "15550100000",
  messageStatus: null,
} satisfies JsonValue;

export const whatsappSamples = {
  event: {
    ...event,
    events: [event],
    raw: { object: "whatsapp_business_account", entry: [] },
  },
  message,
  reaction: {
    messageId: event.messageId,
    emoji: "👍",
    reactionMessageId: message.messageId,
  },
  read: { messageId: event.messageId, read: true, typing: false },
  download: {
    mediaId: "1013859600285441",
    file: { name: "photo.jpg", mimeType: "image/jpeg", size: 18234 },
  },
  templates: {
    templates: [
      {
        id: "1667192013751005",
        name: "order_update",
        language: "en_US",
        status: "APPROVED",
        category: "UTILITY",
        components: [{ type: "BODY", text: "Your order {{1}} is on its way." }],
      },
    ],
    count: 1,
    hasMore: false,
  },
} satisfies Record<string, JsonValue>;
