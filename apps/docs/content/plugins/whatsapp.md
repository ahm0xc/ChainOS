---
title: WhatsApp Business
description: Receive and send WhatsApp messages, templates, media and buttons.
---

The WhatsApp Business plugin connects a phone number on Meta's WhatsApp Business Cloud API to your workflows. It starts a workflow when someone writes to the number or a message changes status, and it sends messages, templates, media and buttons back.

## Set up

::steps

:::step{title="Create a Meta app"}
Sign in to [Meta for Developers](https://developers.facebook.com/apps/) with a Facebook account and accept the developer terms if asked. Choose **My Apps** > **Create App**, pick the use case **Connect with customers through WhatsApp**, and choose or create a business portfolio for your business.
:::

:::step{title="Copy the two WhatsApp IDs"}
In the app, open **WhatsApp** > **API Setup**. Meta gives you a free test number there. Copy its **Phone number ID** and the **WhatsApp Business Account ID**. A test number can only message the recipients you add on that page. To use your own number, add it there and verify it.
:::

:::step{title="Create a permanent access token"}
In [Business settings](https://business.facebook.com/settings/system-users), open **Users** > **System users** and add one with the **Admin** role. Choose **Assign assets** and give it full control of your app and of your WhatsApp account. Then choose **Generate token**, pick your app, set the expiry to **Never**, tick `whatsapp_business_messaging` and `whatsapp_business_management`, and copy the token. The token on the API Setup page expires within hours, so do not use that one.
:::

:::step{title="Copy the app secret"}
In the app, open **App settings** > **Basic** and choose **Show** next to **App secret**.
:::

:::step{title="Publish the app"}
On the same page, add a privacy policy address, then switch the app to **Live** with **Publish**. An unpublished app only receives test events.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **WhatsApp Business**. Paste the access token, both IDs and the app secret, choose **Test**, which shows the number and its verified name, then **Add plugin**.
:::

::

## The 24 hour window

After a person writes to you, you have 24 hours to answer with any kind of message. Outside that window, WhatsApp only accepts an approved template, sent with **Send Template**. This includes the first message to someone who has never written to you.

WhatsApp often accepts a message sent outside the window and reports the failure a little later, as a status update with error code 131047. To catch it, run a workflow on **Message status updates** and check `status` for `failed`.

## Trigger

**WhatsApp Event** starts the workflow when something happens on your number.

| Field                  | Notes                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| **Events**             | **Incoming messages**, **Button and list replies**, **Message status updates** or **Everything**. |
| **Only these senders** | Optional. Phone numbers separated by commas or lines, in any common form. Others are skipped.     |

**Incoming messages** includes button and list replies. For status updates, **Only these senders** matches the recipient.

- It runs only while the workflow is published and on. You do not enter an address in the Meta dashboard. Turning it on points your phone number at the workflow, and turning it off removes that. The first time, if your app has no WhatsApp webhook yet, ChainOS also sets one up and subscribes it to `messages`.
- A phone number sends its events to one address. Only one trigger can use each number. Turning on a second one fails with a message, and so does a number that another service already uses.
- Meta needs a public HTTPS address of up to 200 characters. If you host ChainOS yourself, set `BETTER_AUTH_URL` to an `https://` address that the internet can reach.
- The test address is not registered with Meta. Test with a published workflow and its run history.
- Meta can deliver an event twice. Use `messageId` to skip repeats. For status updates, use `messageId` together with `status`.

### Batched deliveries

Meta can put several messages or status updates in one request. One request starts one run. The top fields describe the first event that matches your filters, and `events` lists every matching event in order, the first included. If you expect bursts, loop over `{{ trigger.events }}`.

```json
{
  "eventType": "message",
  "messageId": "wamid.HBgLMTU1NTAxMDAwMDAVAgASGBQzQTRB",
  "from": "15550100000",
  "fromUserId": "US.13491208655302741918",
  "name": "Jane Doe",
  "type": "text",
  "text": "Where is my order?",
  "buttonId": null,
  "buttonTitle": null,
  "file": null,
  "location": null,
  "replyToMessageId": null,
  "timestamp": "2026-01-15T09:30:00.000Z",
  "status": null,
  "recipient": null,
  "errorCode": null,
  "errorMessage": null,
  "conversation": null,
  "pricing": null,
  "events": [],
  "raw": { "object": "whatsapp_business_account" }
}
```

`text` is the message, the caption of a file, the title of a pressed button or the emoji of a reaction. When there is a file, `file` is `{ mediaId, type, name, mimeType, sha256 }`. A status update has `eventType` set to `status`, with `status` being `sent`, `delivered`, `read` or `failed`, and `recipient`.

People who use a WhatsApp username may have no phone number in events. Then `from` is `null` and `fromUserId` identifies them. **To** also accepts that ID.

## Actions

| Node                 | What it does                                              |
| -------------------- | --------------------------------------------------------- |
| **Send Message**     | Sends text.                                               |
| **Send Template**    | Sends an approved template, also outside the 24 hours.    |
| **Send Media**       | Sends an image, video, audio, document or sticker.        |
| **Send Buttons**     | Sends reply buttons, a list or a link button.             |
| **Send Location**    | Sends a place on the map.                                 |
| **React to Message** | Puts an emoji on a message, or removes it.                |
| **Mark as Read**     | Marks a message read and can show the typing indicator.   |
| **Download Media**   | Turns a file sent to you into a file other nodes can use. |
| **List Templates**   | Lists your templates with their status and parts.         |

**To** is a phone number with its country code, in any common form. To reply to the sender, use `{{ trigger.from }}`.

### Send Message

| Field                 | Notes                                           |
| --------------------- | ----------------------------------------------- |
| **Message**           | Up to 4096 characters.                          |
| **Show link preview** | Adds a preview card for the first link.         |
| **Reply to message**  | Optional. The ID of a message in the same chat. |

The result is `{ messageId, to, waId, messageStatus }`. A result means WhatsApp accepted the message, not that it arrived.

### Send Template

Create templates in WhatsApp Manager and wait for approval. **List Templates** shows their names, language codes and parts.

| Field                | Notes                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| **Template name**    | Such as `order_update`.                                                                        |
| **Language code**    | Such as `en_US`. It has to match the template.                                                 |
| **Body variables**   | One per line in order. For named variables, a JSON object such as `{"name": "Jane"}`.          |
| **Header variable**  | **Text**, **Image**, **Video** or **Document**, with the value or the file.                    |
| **Button variables** | One per line as `position \| url, quick_reply or copy_code \| value`. The first button is `0`. |

`0 | 1042` is short for `0 | url | 1042`. The value of a `quick_reply` button comes back as `buttonId`.

The lines and the `|` that split variables are the ones you type, so a value filled in by `{{ }}` stays inside its own variable. An expression that is the whole field gives a list, or one variable for **Body variables** and **Header variable**. A line you leave blank is skipped, but a variable that comes out blank among other lines or in a list is an error.

### Send Media

**File** takes a file from an earlier node, a public link or a media ID. Limits are 5 MB for images, 16 MB for video and audio, 100 MB for documents and 500 KB for stickers, and no more than the server's request limit. Stickers are WebP. **Caption** is for images, videos and documents, up to 1024 characters.

### Send Buttons

| Type              | Limits                                                                            |
| ----------------- | --------------------------------------------------------------------------------- |
| **Reply buttons** | Up to 3, titles up to 20 characters. One per line as `Title \| ID`.               |
| **List**          | Up to 10 rows, titles up to 24 characters. One per line as `Title \| ID \| text`. |
| **Link button**   | One button with a link, text up to 20 characters.                                 |

For **Reply buttons** and **List**, the lines and the `|` that split them are the ones you type. A value filled in by `{{ }}` stays inside the title, ID or text you put it in. An expression that is the whole field gives the whole list.

**Header** and **Footer** take up to 60 characters. The message takes up to 1024 characters, or 4096 for a list. Without an ID, the title is the ID. The ID comes back in `buttonId`.

### Download Media

**Media** takes `{{ trigger.file }}` or `{{ trigger.file.mediaId }}`. The result is `{ mediaId, file }`:

```text
{{ nodes.whatsapp_download_1.file }}
```

Media IDs from incoming messages work for 7 days.
