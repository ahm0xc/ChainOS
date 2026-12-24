import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const text = (description?: string, example?: string) =>
  out.nullable(out.string(description, example));

const eventFields: Record<string, OutputShape> = {
  eventType: out.string("message or status.", "message"),
  messageId: text("The ID of the message. Use it to skip repeats.", "wamid.HBgLMTU1NTAxMDAwMDAV"),
  from: text("The sender's number, digits only.", "15550100000"),
  fromUserId: text("The sender's business-scoped user ID.", "US.13491208655302741918"),
  name: text("The sender's profile name.", "Jane Doe"),
  type: text("text, image, audio, document, location, interactive and so on.", "text"),
  text: text("The text, caption or title of the pressed button.", "Where is my order?"),
  buttonId: text("The ID of the pressed button or chosen row.", "approve"),
  buttonTitle: text("The title of the pressed button or chosen row.", "Approve"),
  file: out.nullable(
    out.object(
      {
        mediaId: out.string("Pass this to Download Media."),
        type: out.string("image, video, audio, document or sticker.", "image"),
        name: text("The file name of a document."),
        mimeType: text("The media type.", "image/jpeg"),
        sha256: text("The checksum of the file."),
      },
      "The attached file, or null.",
    ),
  ),
  location: out.nullable(
    out.object(
      {
        latitude: out.nullable(out.number("The latitude.", 37.44)),
        longitude: out.nullable(out.number("The longitude.", -122.16)),
        name: text("The name of the place."),
        address: text("The address of the place."),
      },
      "The shared location, or null.",
    ),
  ),
  replyToMessageId: text("The message being replied or reacted to."),
  timestamp: text("When it happened, as an ISO date.", "2026-01-15T09:30:00.000Z"),
  status: text("For status events: sent, delivered, read or failed.", "delivered"),
  recipient: text("For status events: who the message went to."),
  errorCode: out.nullable(out.number("The error code of a failed message.", 131047)),
  errorMessage: text("Why a message failed."),
  conversation: out.nullable(out.record("Conversation info of a status, when Meta sends it.")),
  pricing: out.nullable(out.record("Pricing info of a status, when Meta sends it.")),
};

export const eventOutput = out.object(
  {
    ...eventFields,
    events: out.list(out.object(eventFields), "Every matching event in this delivery."),
    raw: out.record("The body exactly as Meta sent it."),
  },
  "The WhatsApp event.",
);

export const messageOutput = out.object(
  {
    messageId: text("The ID of the sent message.", "wamid.HBgLMTU1NTAxMDAwMDAV"),
    to: out.string("Who it was sent to.", "15550100000"),
    waId: text("The WhatsApp ID of the recipient.", "15550100000"),
    messageStatus: text("Set for templates, such as accepted.", "accepted"),
  },
  "The message WhatsApp accepted.",
);

export const reactionOutput = out.object(
  {
    messageId: out.string("The message that was reacted to."),
    emoji: out.string("The emoji, empty when removed.", "👍"),
    reactionMessageId: text("The ID of the reaction itself."),
  },
  "The reaction.",
);

export const readOutput = out.object(
  {
    messageId: out.string("The message that was marked."),
    read: out.boolean("Whether it was marked as read."),
    typing: out.boolean("Whether the typing indicator was shown."),
  },
  "The read receipt.",
);

export const downloadOutput = out.object(
  {
    mediaId: out.string("The ID of the media in WhatsApp."),
    file: out.file("The downloaded file."),
  },
  "The downloaded media.",
);

export const templatesOutput = out.object(
  {
    templates: out.list(
      out.object({
        id: text("The ID of the template."),
        name: text("Its name.", "order_update"),
        language: text("Its language code.", "en_US"),
        status: text("APPROVED, PENDING, REJECTED and so on.", "APPROVED"),
        category: text("UTILITY, MARKETING or AUTHENTICATION.", "UTILITY"),
        components: out.list(
          out.record("A part of the template."),
          "Header, body, footer and buttons.",
        ),
      }),
      "The templates.",
    ),
    count: out.number("How many templates are listed.", 1),
    hasMore: out.boolean("Whether the account has more than the limit."),
  },
  "The message templates.",
);
