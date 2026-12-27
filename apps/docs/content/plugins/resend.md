---
title: Resend
description: Send emails, manage contacts and segments, and react to deliveries, bounces, opens and clicks.
---

The Resend plugin sends email through your Resend team, manages its contacts and segments, and starts workflows from Resend events.

## Set up

Resend has two kinds of install. Actions use the first, and the trigger uses the second.

### Set up an API key

::steps

:::step{title="Create an API key"}
Open [API Keys](https://resend.com/api-keys) in the Resend dashboard and choose **Create API Key**. Enter a name such as `ChainOS`. Pick **Full access** to use every node, or **Sending access** if the key should only send emails.
:::

:::step{title="Copy the key"}
Copy the key. It starts with `re_` and Resend shows it only once.

::::danger
A key with full access can send email from your domains and read your contacts. Never share it or put it in a public repository.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Resend**. Keep the **Resend API key** tab. Paste the key into **API key**, choose **Test**, then **Add plugin**. **Test** reports how many of your domains are verified, or that the key can only send.
:::

:::step{title="Verify a domain"}
Emails can only be sent from a domain that is verified under [Domains](https://resend.com/domains) in Resend. Until then, Resend only lets you send from `onboarding@resend.dev` to your own address.
:::

::

### Set up a webhook

Do this only for the **Resend Event** trigger. Each trigger needs its own webhook in Resend, and Resend must be able to reach your ChainOS [public address](/self-hosted/public-address/).

::steps

:::step{title="Copy the trigger's URL"}
In a workflow, add a **Resend Event** trigger and copy its **Production URL**.
:::

:::step{title="Add the webhook in Resend"}
Open [Webhooks](https://resend.com/webhooks) in the Resend dashboard and choose **Add Webhook**. Paste the URL into **Endpoint URL**, tick the events to send, and choose **Add**.
:::

:::step{title="Copy the signing secret"}
On the webhook's page, find **Signing Secret** and copy it. It starts with `whsec_`.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Resend**. Choose the **Resend webhook** tab. Paste the secret into **Signing secret** and choose **Add plugin**.
:::

:::step{title="Use it in the trigger"}
Pick that install in the trigger, then publish the workflow and turn it on.
:::

::

## Trigger: Resend Event

Starts a workflow when Resend sends an event. Create the webhook in Resend first. See [Set up a webhook](#set-up-a-webhook).

| Field      | Options                                                                                                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Events** | Every event, Email sent, delivered, delivery delayed, bounced, marked as spam, opened, link clicked, failed to send or received, any email event, contact events, domain events, or a list of event types such as `email.suppressed`. |

Events outside your choice are ignored. ChainOS checks the signature of every request.

```json
{
  "type": "email.bounced",
  "id": "...",
  "createdAt": "...",
  "email": {
    "id": "...",
    "messageId": "...",
    "from": "Acme <hello@example.com>",
    "to": ["ada@example.com"],
    "subject": "Welcome to Acme",
    "createdAt": "...",
    "broadcastId": null,
    "templateId": null,
    "tags": { "category": "welcome" }
  },
  "bounce": {
    "type": "Permanent",
    "subType": "Suppressed",
    "message": "...",
    "diagnosticCode": []
  },
  "click": null,
  "reason": null,
  "contact": null,
  "domain": null,
  "event": {}
}
```

- `email` is set for email events. `email.id` is the same ID that **Send Email** returns.
- `bounce` is set for `email.bounced` and `click` for `email.clicked`, with the `link` that was clicked.
- `reason` says why an email failed or was suppressed.
- `contact` and `domain` are set for their own events.
- `event` is the full payload as Resend sent it.

Resend sends an event again when a delivery fails, and can send events out of order. Use `id` to skip repeats.

## Actions

### Emails

| Node                  | What it does                                                                 |
| --------------------- | ---------------------------------------------------------------------------- |
| **Send Email**        | Sends an email now or later, as HTML, plain text or a Resend template.       |
| **Send Batch Emails** | Sends up to 100 different emails in one request.                             |
| **Get Email**         | Reads one sent email and its latest state, such as `delivered` or `bounced`. |
| **List Emails**       | Lists the emails the team sent, newest first.                                |
| **Reschedule Email**  | Changes when a scheduled email goes out.                                     |
| **Cancel Email**      | Stops a scheduled email before it goes out.                                  |

**Send Email** takes these fields besides **From**, **To** and **Subject**:

| Field               | What it does                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| **HTML**            | The message as HTML. Fill in this, **Plain text** or both.                                          |
| **Plain text**      | The message for mail apps that do not show HTML. When empty, Resend writes it from the HTML.        |
| **Cc**, **Bcc**     | More recipients, separated by commas.                                                               |
| **Reply-To**        | Where replies go, when not to the **From** address.                                                 |
| **Send at**         | When to send it, in plain words such as `in 1 hour`, or as a time like `2026-08-05T11:52:01Z`.      |
| **Attachments**     | A file from another node, a link to a file, or a list of them.                                      |
| **Tags**            | One `name=value` per line. Tags come back in the trigger, which makes it easy to tell emails apart. |
| **Headers**         | Extra email headers as a JSON object, such as `List-Unsubscribe`.                                   |
| **Template**        | The ID or alias of a published Resend template, with its values in **Template variables**.          |
| **Idempotency key** | Resend sends only once for the same key within 24 hours, so a repeated run does not send twice.     |

### Contacts

| Node               | What it does                                                |
| ------------------ | ----------------------------------------------------------- |
| **Create Contact** | Adds a contact, and puts it in segments if you like.        |
| **Get Contact**    | Reads a contact by email address or ID.                     |
| **Update Contact** | Changes a contact's name or properties, or unsubscribes it. |
| **Delete Contact** | Removes a contact for good.                                 |
| **List Contacts**  | Lists every contact, or the contacts of one segment.        |

### Segments

Resend used to call segments audiences.

| Node                            | What it does                                          |
| ------------------------------- | ----------------------------------------------------- |
| **Create Segment**              | Adds a segment to group contacts in.                  |
| **Get Segment**                 | Reads a segment by its ID.                            |
| **List Segments**               | Lists the segments of the team, with their IDs.       |
| **Delete Segment**              | Removes a segment. Its contacts stay.                 |
| **Add Contact to Segment**      | Puts an existing contact in a segment.                |
| **Remove Contact from Segment** | Takes a contact out of a segment without deleting it. |

### Domains

| Node             | What it does                                                        |
| ---------------- | ------------------------------------------------------------------- |
| **List Domains** | Lists the sending domains of the team and whether each is verified. |
| **Get Domain**   | Reads one domain with its DNS records and their status.             |

## Good to know

- A key with **Sending access** only works in **Send Email** and **Send Batch Emails**. Every other node needs **Full access**.
- **Send Email** returns as soon as Resend accepts the email. Whether it was delivered or bounced shows up afterwards, in the trigger or in **Get Email**.
- An email takes at most 50 addresses in **To**. An attached file can be as large as a node can pass on, and Resend takes up to 40 MB in one email.
- **Send Batch Emails** takes a JSON list of emails, each with `to`, `subject` and `html` or `text`. Attachments are not possible in a batch.
- Opens and clicks are only reported when tracking is turned on for the domain in Resend.
- List nodes return up to **Most results** items, 100 by default and 1000 at most.
- Resend allows 10 requests a second for a team by default. A node that is told to slow down waits and tries again.
