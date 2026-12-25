---
title: iCloud Mail
description: Send, read, search and organize email in an iCloud Mail account, and react to new email.
---

The iCloud Mail plugin sends and reads email as an iCloud Mail account. It talks to iCloud over IMAP and SMTP, the same way a mail app does.

## Set up

iCloud does not accept your normal Apple Account password here. You make a separate app-specific password that only works for ChainOS, and you can revoke it at any time.

::steps

:::step{title="Turn on iCloud Mail"}
The account needs an iCloud Mail address, ending in `@icloud.com`, `@me.com` or `@mac.com`. If you have never used iCloud Mail, turn it on in **Settings** > your name > **iCloud** > **iCloud Mail** on an iPhone, iPad or Mac.
:::

:::step{title="Turn on two-factor authentication"}
App-specific passwords need it. Check that it is on for your Apple Account.
:::

:::step{title="Create an app-specific password"}
Sign in at [account.apple.com](https://account.apple.com), choose **Sign-In and Security**, then **App-Specific Passwords**. Choose the **+** button, enter a name such as `ChainOS` and choose **Create**. Apple asks for your Apple Account password. Copy the new password. It looks like `abcd-efgh-ijkl-mnop`.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **iCloud Mail**. Enter your Apple Account email in **Apple Account email** and paste the password into **App-specific password**. If your Apple Account uses an email from another provider, enter your iCloud Mail address instead. Choose **Test**, then **Add plugin**. **Test** signs in and reports how many mailboxes it found.

**Send from** is optional. Fill it in to send from an iCloud Mail alias or a custom domain address that belongs to the account, such as `Jane Doe <jane@example.com>`. Leave it empty to send from the Apple Account email.

::::caution
Changing your Apple Account password revokes every app-specific password. Create a new one and add the plugin again.
::::

:::

::

## Actions

| Node               | What it does                                                |
| ------------------ | ----------------------------------------------------------- |
| **Send Email**     | Sends an email, with attachments if you want.               |
| **Reply to Email** | Replies in the same conversation.                           |
| **Create Draft**   | Saves an email in **Drafts** without sending it.            |
| **Get Email**      | Reads one email, with its text, HTML and attachment list.   |
| **Search Emails**  | Finds emails in a mailbox by sender, subject, text or date. |
| **Update Email**   | Marks, flags, moves, archives or trashes an email.          |
| **List Mailboxes** | Lists the account's mailboxes, with their email counts.     |

**Message ID** takes the `id` of an email from **New Email**, **Search Emails** or **Get Email**, such as `INBOX:1712345678:4821`. It names the mailbox the email is in, so an ID stops working once the email is moved. **Update Email** returns the new one.

**Mailbox** takes a name such as `INBOX` or `Clients/Acme`, in any case. `sent`, `drafts`, `trash`, `junk` and `archive` find those mailboxes even when iCloud names them differently, such as **Sent Messages** or **Deleted Messages**.

### Send Email

| Field                     | Notes                                                     |
| ------------------------- | --------------------------------------------------------- |
| **To**                    | One or more addresses.                                    |
| **Cc**, **Bcc**           | Optional.                                                 |
| **Subject**               |                                                           |
| **Message**               | The body of the email.                                    |
| **Message format**        | **Plain text** or **HTML**.                               |
| **Attachments**           | Optional. A file from another node, or a list of files.   |
| **Reply-To**              | Optional.                                                 |
| **Copy to Sent Messages** | Optional. Files a copy in **Sent Messages** when **Yes**. |

iCloud Mail does not return an ID for sent email, so the result is `{ sent, messageId, subject, from, to, cc, warning }`, where `messageId` is the email's `Message-ID` header.

iCloud usually files email sent this way in **Sent Messages** by itself. Set **Copy to Sent Messages** to **Yes** only if your sent emails are missing there, or you will get two copies.

If the email is sent but the copy cannot be saved, the node still succeeds and `warning` says why, so that the email is not sent twice. Otherwise `warning` is `null`. **Reply to Email** does the same.

### Reply to Email

**Reply to** is **The sender** or **Everyone on the email**. The reply has the original subject with `Re:` in front and joins the same conversation. The original email is marked as answered.

### Search Emails

Every field is optional, and the ones you fill in must all match. **Contains** looks anywhere in the email. **Since** and **Before** take dates such as `2026-01-15`. **Max results** is 10 by default and 50 at most.

The newest emails come first. Each one has its headers and flags but not its text, so use **Get Email** to read it.

```json
{
  "emails": [
    {
      "id": "INBOX:1712345678:4821",
      "mailbox": "INBOX",
      "from": "Billing <billing@example.com>",
      "subject": "Your invoice",
      "receivedAt": "2026-01-15T14:30:04.000Z",
      "isRead": false,
      "flagged": false
    }
  ],
  "count": 1,
  "hasMore": false
}
```

### Update Email

**Action** is one of: Mark as read, Mark as unread, Flag, Remove flag, Archive, Move to Inbox, Move to a mailbox, Move to Trash.

## Trigger

**New Email** starts a run for each email that arrives in a mailbox. The email is the trigger output, in the same shape **Get Email** returns, so later nodes can use `{{ trigger.subject }}`, `{{ trigger.text }}` or pass `{{ trigger.id }}` to **Reply to Email** and **Update Email**.

| Field                | Notes                                                                   |
| -------------------- | ----------------------------------------------------------------------- |
| **Mailbox**          | `INBOX` by default.                                                     |
| **From contains**    | Optional. Only emails whose sender contains this text start a run.      |
| **Subject contains** | Optional. Only emails whose subject contains this text start a run.     |
| **Emails**           | **All new emails** or **Only unread emails**.                           |
| **Content**          | **Full email**, or **Headers only**, which is faster and has no text.   |
| **Check every**      | 5, 15 or 30 minutes, or every hour. Your plan may set a longer minimum. |

iCloud has no webhooks, so this is a [polling trigger](/general/workflows/triggers/#polling-triggers). ChainOS checks the mailbox on a timer while the workflow is published and on.

- Emails that arrived before the workflow was turned on are skipped, and so are emails that arrive while it is off.
- An email that does not match the filters is passed over for good, even if it changes later, such as being marked as read.
- A run can occasionally start twice for the same email, for example after a check fails partway.
- If iCloud renumbers the mailbox, which is rare, checking starts over from that moment.

## Good to know

- **Get Email** lists an email's attachments but does not download them.
- An email larger than 25 MB, or 5 MB for **New Email**, comes back with only its headers and `truncated` set to `true`.
- Each recipient field takes up to 100 addresses.
- **Move to Trash** is not a permanent delete. iCloud empties **Deleted Messages** on its own schedule.
- The sender must be the account's iCloud Mail address or one of its aliases. iCloud refuses other addresses in **Send from**.
