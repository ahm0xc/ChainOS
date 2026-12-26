---
title: Twilio
description: Send SMS, MMS and WhatsApp messages, make calls, look up numbers, and start workflows from incoming messages and calls.
---

The Twilio plugin sends text, picture and WhatsApp messages, makes phone calls and looks up phone numbers with a Twilio account. Its triggers start workflows when a message or a call arrives, and when a message or call you started changes status.

## Set up

::steps

:::step{title="Copy your Account SID and Auth Token"}
Open the [Twilio Console](https://console.twilio.com/). On the home page, under **Account Info**, copy the **Account SID** and the **Auth Token**.

::::caution
The Auth Token can spend the account's balance. Treat it like a password.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Twilio**. Paste the **Account SID** and the **Auth Token**, choose **Test**, then **Add plugin**.
:::

::

### Use an API key

An API key can be revoked without changing the Auth Token. In the Twilio Console, open **Account**, then **API keys & tokens**, and create a **Standard** key. Paste its **SID**, which starts with `SK`, into **API key SID** and its **Secret** into **API key secret**.

When both are filled in, actions use the API key. Triggers always need the **Auth Token**, because Twilio signs the requests it sends with it. Leave the Auth Token empty only if the install is used for actions alone.

## Triggers

All four triggers receive requests from Twilio, so Twilio must be able to reach your ChainOS [public address](/self-hosted/public-address/). ChainOS checks Twilio's signature on every request with the Auth Token and refuses the ones that fail. The signature covers the URL, so the URL saved in Twilio must be exactly the **Production URL** the trigger shows.

### Incoming Message

Starts a workflow when an SMS, MMS or WhatsApp message arrives.

| Field                | Notes                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------- |
| **Messages**         | SMS, MMS and WhatsApp, only SMS and MMS, or only WhatsApp.                                              |
| **Twilio number**    | Runs only for messages to this number of yours.                                                         |
| **Set up in Twilio** | Paste the URL yourself, or let ChainOS point the number at the workflow while it is on.                 |
| **Reply right away** | No reply, a fixed text, or your own TwiML. To write the reply in the workflow, use a **Send SMS** node. |

To connect a number yourself, publish the workflow, turn it on and copy the trigger's **Production URL**. In the Twilio Console, open **Phone Numbers**, **Manage**, **Active numbers**, choose the number, and under **Messaging Configuration** paste the URL into **A message comes in** with the method **HTTP POST**. For WhatsApp, paste it into **When a message comes in** of the WhatsApp sender or the sandbox instead. For a Messaging Service, paste it under **Integration**, **Send a webhook**.

With **Point the number here when the workflow is on**, ChainOS saves the URL on the number in **Twilio number** when the workflow is turned on, and puts the previous one back when it is turned off. This works for phone numbers. WhatsApp senders and Messaging Services are set up by hand.

```json
{
  "sid": "SM1f0e8ae6ade43cb3c0ce4525424e404f",
  "from": "+14155550123",
  "to": "+14155550100",
  "body": "Where is my order?",
  "channel": "sms",
  "segments": 1,
  "media": [],
  "profileName": null,
  "whatsappId": null,
  "buttonText": null,
  "buttonPayload": null,
  "location": null,
  "fromPlace": { "city": "SAN FRANCISCO", "state": "CA", "zip": "94105", "country": "US" },
  "messagingServiceSid": null,
  "accountSid": "AC...",
  "payload": {}
}
```

`channel` is `sms` or `whatsapp`, and `from` and `to` are plain numbers without the `whatsapp:` prefix. `media` lists the `url` and `contentType` of each picture or file. `profileName`, `whatsappId`, the button fields and `location` are only set for WhatsApp. `payload` has every field Twilio sent, under Twilio's own names.

### Incoming Call

Starts a workflow when someone calls a Twilio number. Twilio needs to know at once what to do with the call, so the trigger answers it while the workflow runs.

| Field                | Notes                                                                                   |
| -------------------- | --------------------------------------------------------------------------------------- |
| **Twilio number**    | Runs only for calls to this number of yours.                                            |
| **Set up in Twilio** | Paste the URL yourself, or let ChainOS point the number at the workflow while it is on. |
| **Answer the call**  | Say a text and hang up, run your own TwiML, or do not answer.                           |
| **Voice**            | A Twilio voice for the text, such as `alice` or `Polly.Joanna-Neural`.                  |
| **Language**         | The language of the text, such as `en-GB` or `es-ES`.                                   |

To connect a number yourself, paste the **Production URL** into **A call comes in** under **Voice Configuration** of the number, with the method **HTTP POST**.

Use [TwiML](https://www.twilio.com/docs/voice/twiml) to forward the call with `<Dial>`, play a file with `<Play>`, or take a voicemail with `<Record>`. The answer is fixed in the trigger and cannot use data from the workflow.

The workflow receives `sid`, `from`, `to`, `status`, `direction`, `callerName`, `forwardedFrom`, `parentCallSid`, `fromPlace`, `accountSid` and `payload`.

### Message Status

Starts a workflow when a message you sent is delivered, read or fails. Copy this trigger's **Production URL** into **Status updates URL** of a send node, or into the status callback of a Messaging Service.

**Run when** narrows it to delivered messages, to failed and undelivered ones, or to read WhatsApp messages. The workflow receives `sid`, `status`, `from`, `to`, `channel`, `errorCode`, `errorMessage`, `messagingServiceSid`, `accountSid` and `payload`. `errorCode` is a [Twilio error code](https://www.twilio.com/docs/api/errors) such as `30007`.

### Call Status

Starts a workflow when a call you made ends. Copy this trigger's **Production URL** into **Status updates URL** of **Make Call**.

**Run when** narrows it to answered calls that ended, or to calls that were busy, failed or not answered. The workflow receives `sid`, `status`, `from`, `to`, `direction`, `duration`, `answeredBy`, `recordingUrl`, `timestamp`, `accountSid` and `payload`.

## Actions

### Messages

| Node                      | What it does                                                 |
| ------------------------- | ------------------------------------------------------------ |
| **Send SMS**              | Sends a text message to a phone number.                      |
| **Send MMS**              | Sends a message with up to 10 pictures or other media files. |
| **Send WhatsApp Message** | Sends a WhatsApp text, a media file or an approved template. |
| **Get Message**           | Reads one message, with its delivery status and media.       |
| **List Messages**         | Finds the messages sent and received, by number and date.    |

**To** takes a number with its country code, such as `+14155550123`. **From** takes one of your Twilio numbers, an alphanumeric sender name where your country allows one, or the SID of a Messaging Service, which starts with `MG`.

A message looks like this:

```json
{
  "sid": "SM1f0e8ae6ade43cb3c0ce4525424e404f",
  "to": "+14155550123",
  "from": "+14155550100",
  "body": "Your order has shipped.",
  "channel": "sms",
  "status": "queued",
  "direction": "outbound-api",
  "segments": 1,
  "mediaCount": 0,
  "price": null,
  "priceUnit": "USD",
  "errorCode": null,
  "errorMessage": null,
  "messagingServiceSid": null,
  "createdAt": "2026-12-03T09:30:00.000Z",
  "sentAt": null,
  "updatedAt": "2026-12-03T09:30:00.000Z"
}
```

A send node returns as soon as Twilio has accepted the message, so `status` is `queued` or `accepted`. To act on the outcome, use a **Message Status** trigger, or read the message again later with **Get Message**.

**Send MMS** takes one public address per line in **Media URLs**. Twilio downloads the files, so they must be reachable without signing in. MMS works to numbers in the United States and Canada.

**Send WhatsApp Message** adds the `whatsapp:` prefix for you. WhatsApp delivers free text only within 24 hours of the person's last message to you. Outside that window, choose **An approved template**, enter the template's Content SID, which starts with `HX`, and give its placeholders values as JSON, such as `{ "1": "Ada" }`.

### Calls

| Node           | What it does                                                          |
| -------------- | --------------------------------------------------------------------- |
| **Make Call**  | Calls a number and says a text, runs your TwiML or fetches it by URL. |
| **Get Call**   | Reads one call, with its status and duration.                         |
| **List Calls** | Finds the calls made and received, by number, status and date.        |

**Make Call** returns when Twilio has queued the call. **Say a text** reads the text to whoever answers and hangs up. **Dial after connecting** presses keys once the call connects, **Ring for** sets how long it rings, and **Detect answering machines** reports `human` or `machine` as `answeredBy`.

### Numbers

| Node                   | What it does                                                             |
| ---------------------- | ------------------------------------------------------------------------ |
| **Look Up Number**     | Checks that a number is valid and reads its format, line type or caller. |
| **List Phone Numbers** | Lists the phone numbers of the account, with what each can do.           |

**Look Up Number** is free for validity and format. **Line type and carrier** and **Caller name** are paid Twilio Lookup data, and caller names cover United States numbers only. A number that cannot exist returns `isValid: false` with the reason in `validationErrors`, so a **Condition** on `isValid` can stop a workflow before it sends.

## Good to know

- Twilio bills messages, calls and paid lookups to the account. A trial account can only reach numbers you have verified.
- List nodes return `count`, `hasMore` and `items`, newest first. **Most results** is 50 by default and 1000 at most.
- Dates in the list filters are read in UTC.
- `price` is `null` until Twilio has billed the message or call, which can take a few minutes.
- Times are ISO 8601, such as `2026-12-03T09:30:00.000Z`.
- Twilio sends a request again when a delivery fails. The triggers skip a message, call or status they have already seen.
- If a trigger answers `401`, check that the Auth Token on the install belongs to the same account or subaccount as the number, and that the URL in Twilio matches the **Production URL** exactly, with no extra parameters.
- Media of an incoming message is downloaded from the `url` in `media`. If **HTTP Basic Authentication for media access** is on in the Twilio account, the download needs the Account SID and Auth Token.
