---
title: SendGrid
description: Send email and dynamic templates, manage marketing contacts and lists, and start workflows when email is delivered, opened or bounces.
---

The SendGrid plugin sends email through a Twilio SendGrid account, manages its marketing contacts, lists and suppressions, and starts workflows when SendGrid reports what happened to an email.

## Set up

::steps

:::step{title="Create an API key"}
In SendGrid, open **Settings**, then [API Keys](https://app.sendgrid.com/settings/api_keys), and choose **Create API Key**. Enter a name, such as `ChainOS`.

**Full Access** works for every node. To limit the key, choose **Restricted Access** and turn on what you use:

| Permission                                     | Needed for                                      |
| ---------------------------------------------- | ----------------------------------------------- |
| **Mail Send**                                  | **Send Email** and **Send Template**.           |
| **Marketing**                                  | The contact and list nodes.                     |
| **Suppressions**                               | **Check Suppressions**, **Remove Suppression**. |
| **Template Engine**                            | **List Templates**.                             |
| **Mail Settings**, then **Event Notification** | The **SendGrid Event** trigger.                 |

::::danger
SendGrid shows the key only once.
::::

:::

:::step{title="Verify a sender"}
SendGrid only sends from an address or a domain you have verified. Open [Sender Authentication](https://app.sendgrid.com/settings/sender_auth) and verify a single sender, or authenticate your domain.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **SendGrid**. Paste the key into **API key**. Keep **Region** on **Global** unless the key belongs to a subuser with EU data residency. Choose **Test**, then **Add plugin**. **Test** tells you when the key cannot send email.
:::

::

## Trigger: SendGrid Event

Starts a workflow when SendGrid reports that an email was delivered, opened, clicked, bounced, reported as spam or unsubscribed from.

ChainOS adds a signed Event Webhook to the SendGrid account when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- an API key with **Full Access**, or with the **Event Notification** permission
- a free Event Webhook in the account, because SendGrid plans limit how many there can be
- a [public address](/self-hosted/public-address/) that SendGrid can reach over HTTPS

| Field                  | Notes                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| **Events**             | See the table below.                                                                               |
| **Only this category** | Runs only for emails sent with this category. Separate several with commas to run for any of them. |
| **Webhook**            | **ChainOS adds it to SendGrid**, or **I add it in SendGrid myself**.                               |
| **Verification key**   | Only when you add the webhook yourself. The **Verification Key** SendGrid shows for the webhook.   |

| Events                                   | Runs when                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| **Every event**                          | SendGrid reports anything about an email.                                      |
| **Delivered**                            | The receiving server accepted the email.                                       |
| **Bounced**                              | The receiving server refused the email. `bounceType` is `bounce` or `blocked`. |
| **Opened**                               | The recipient opened the email. Needs open tracking.                           |
| **Link clicked**                         | The recipient clicked a link. Needs click tracking.                            |
| **Reported as spam**                     | The recipient marked the email as spam.                                        |
| **Unsubscribed**                         | The recipient unsubscribed, from everything or from an unsubscribe group.      |
| **Dropped**                              | SendGrid did not send the email, for example to a suppressed address.          |
| **Deferred**                             | The receiving server asked SendGrid to try again later.                        |
| **Processed**                            | SendGrid accepted the email and is about to send it.                           |
| **Bounced, dropped or reported as spam** | Any of those three.                                                            |
| **Opened or clicked**                    | Either of those two.                                                           |
| **A list of events**                     | Any of the SendGrid events you list, one on each line.                         |

```json
{
  "event": "bounce",
  "email": "ada@example.com",
  "timestamp": "2026-12-01T09:30:00Z",
  "id": "...",
  "messageId": "...",
  "categories": ["welcome"],
  "reason": "550 5.1.1 The email account that you tried to reach does not exist.",
  "status": "5.1.1",
  "response": null,
  "bounceType": "bounce",
  "bounceClassification": "Invalid Address",
  "url": null,
  "userAgent": null,
  "ip": "168.1.1.1",
  "isMachineOpen": false,
  "unsubscribeGroupId": null,
  "templateId": null,
  "payload": {},
  "count": 1,
  "events": []
}
```

SendGrid sends events in batches, so one run can carry several. The fields at the top are those of the first event, `count` is how many there are, and `events` lists them all in the same form. Use a **Loop** over `events` to handle each one.

`messageId` starts with the `messageId` that **Send Email** returned. `payload` is the event as SendGrid sent it, which is where the **Custom arguments** of the email are, so `payload.order_id` reads an argument called `order_id`. `isMachineOpen` is `true` for an open made by a mail privacy feature, such as Apple Mail Privacy Protection, and not by a person.

ChainOS checks the signature of every request against the webhook's verification key and refuses the ones that do not match. SendGrid sends a batch again when a delivery fails. Use `id` to skip repeats.

### Add the webhook yourself

Set **Webhook** to **I add it in SendGrid myself** when the account has no free Event Webhook, or when the API key may not manage them.

::steps

:::step{title="Copy the URL"}
Publish the workflow, turn it on and copy the trigger's **Production URL**.
:::

:::step{title="Create the webhook"}
In SendGrid, open **Settings**, **Mail Settings**, then **Event Webhooks**, and choose **Create new webhook**. Paste the URL into **Post URL** and tick the events to send.
:::

:::step{title="Turn on signing"}
Under **Security features**, turn on **Signature Verification** and save. Open the webhook again, copy the **Verification Key** and paste it into **Verification key** on the trigger. Publish the workflow again.
:::

::

## Actions

Fields that take an address accept `ada@example.com` or `Ada Lovelace <ada@example.com>`, and several separated by commas.

### Email

| Node               | What it does                                                |
| ------------------ | ----------------------------------------------------------- |
| **Send Email**     | Sends an email as HTML, plain text or both.                 |
| **Send Template**  | Sends a dynamic template, filled in with your data.         |
| **List Templates** | Lists the dynamic templates of the account, with their IDs. |

Both send nodes take the same delivery fields:

| Field                  | Notes                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| **From**               | An address or a domain you verified in SendGrid.                                           |
| **To**                 | One address or several.                                                                    |
| **Several recipients** | One email that shows everyone in **To**, or a separate email to each.                      |
| **Cc**, **Bcc**        | Optional.                                                                                  |
| **Reply to**           | Optional. Where replies go when it is not the **From** address.                            |
| **Attachments**        | Optional. A file from another node, or a list of files.                                    |
| **Categories**         | Optional. Up to 10 labels that group the email in SendGrid's statistics and events.        |
| **Send at**            | Optional. A time such as `2026-12-31T09:00:00Z`, at most 72 hours from now.                |
| **Unsubscribe group**  | Optional. The ID of an unsubscribe group. People who opted out of it do not get the email. |
| **Custom arguments**   | Optional. Values that come back on every event of the email.                               |

```json
{
  "accepted": true,
  "messageId": "14c5d75ce93.dfd.64b469",
  "from": { "email": "hello@example.com", "name": "Acme" },
  "to": [{ "email": "ada@example.com", "name": "Ada Lovelace" }],
  "emailCount": 1,
  "templateId": null,
  "scheduledFor": null
}
```

`accepted` means SendGrid took the email for sending, not that it arrived. Use the **SendGrid Event** trigger to learn whether it was delivered, bounced or opened.

**Send Template** takes the ID of a dynamic template, which starts with `d-`, and **Template data** as JSON for the template's `{{handlebars}}`. The subject and the content come from the template.

For a time more than 72 hours away, put a **Wait** node before the send node and leave **Send at** empty.

### Contacts

| Node                      | What it does                                                |
| ------------------------- | ----------------------------------------------------------- |
| **Add or Update Contact** | Adds a contact, or updates the one with that email address. |
| **Get Contact**           | Reads one contact by email address or ID.                   |
| **Search Contacts**       | Finds contacts with a query in SendGrid's query language.   |
| **Delete Contact**        | Deletes a contact for good.                                 |

A contact looks like this:

```json
{
  "id": "3f2b1c9e-8a4d-4e5f-9b6a-1c2d3e4f5a6b",
  "email": "ada@example.com",
  "firstName": "Ada",
  "lastName": "Lovelace",
  "alternateEmails": [],
  "phoneNumber": "",
  "addressLine1": "",
  "addressLine2": "",
  "city": "London",
  "state": "",
  "postalCode": "",
  "country": "GB",
  "listIds": ["..."],
  "customFields": { "plan": "pro" },
  "createdAt": "...",
  "updatedAt": "..."
}
```

In **Add or Update Contact**, fields left empty keep their value. **Custom fields** takes JSON such as `{ "plan": "pro" }`, with each field by its name or ID. Create the fields in SendGrid first.

**Get Contact** returns `{ found, contact }`. `found` is `false` when SendGrid has no such contact, so a **Condition** on `found` can branch.

**Search Contacts** takes [SGQL](https://www.twilio.com/docs/sendgrid/for-developers/sending-email/segmentation-query-language), such as `email LIKE '%@example.com'` or `CONTAINS(list_ids, 'LIST_ID')`. SendGrid returns at most 50 contacts for a search, and `total` says how many match.

### Lists

| Node                         | What it does                                                         |
| ---------------------------- | -------------------------------------------------------------------- |
| **Create List**              | Creates a contact list.                                              |
| **Get List**                 | Reads one list and how many contacts are on it.                      |
| **List Lists**               | Lists the contact lists of the account, with their IDs.              |
| **Delete List**              | Deletes a list, and its contacts too if you choose.                  |
| **Add Contact to List**      | Puts a contact on a list. A new email address is added as a contact. |
| **Remove Contact from List** | Takes a contact off a list without deleting the contact.             |

Fields that take a list accept its name or its ID. Fields that take a contact accept its email address or its ID.

### Suppressions

| Node                   | What it does                                                              |
| ---------------------- | ------------------------------------------------------------------------- |
| **Check Suppressions** | Looks up whether an address bounced, unsubscribed or reported spam.       |
| **Remove Suppression** | Takes an address off the bounce, block, spam report or unsubscribe lists. |

```json
{
  "email": "ada@example.com",
  "suppressed": true,
  "reasons": ["bounce"],
  "bounce": { "reason": "550 5.1.1 ...", "status": "5.1.1", "ip": null, "createdAt": "..." },
  "block": null,
  "spamReport": null,
  "invalidEmail": null,
  "globallyUnsubscribed": false,
  "unsubscribedGroups": []
}
```

`suppressed` is `true` when SendGrid holds back email to the address. Run **Check Suppressions** before a send and branch on it to skip addresses that will not get the email. A block is reported but does not stop later emails.

## Good to know

- SendGrid changes contacts and list members in the background, usually within a few minutes. A node that reads right after a change may still see the old state. Those nodes return a `jobId`.
- A list given by name costs one more request to look it up. In a loop over many items, use the list's ID, which **List Lists** shows.
- Attachments count towards the size a node can send, which is 5 MB unless your server raises it.
- Open and click events need open and click tracking, which are on by default under **Settings**, **Tracking** in SendGrid.
- A group unsubscribe only holds back email sent with that **Unsubscribe group**.
- Only remove a spam report or an unsubscribe when the person asked to get email again.
- After replacing the API key, turn workflows with the trigger off and on again.
