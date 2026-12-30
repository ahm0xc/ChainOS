---
title: Outlook
description: Send, read, search and organize email in an Outlook or Microsoft 365 mailbox.
---

The Outlook plugin sends and reads email as a Microsoft account, through the Microsoft Graph API. It works with Outlook.com mailboxes and with work or school mailboxes on Microsoft 365.

## Set up

Outlook signs in with Microsoft through an app registration you own. It is free and takes about five minutes.

::steps

:::step{title="Register an app"}
Open the [Microsoft Entra admin center](https://entra.microsoft.com) and sign in. Go to **Entra ID**, then **App registrations**, and choose **New registration**.
:::

:::step{title="Name it and choose who can sign in"}
Enter a **Name**, such as `ChainOS`. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.

::::note
This is the option that lets personal `outlook.com` and `hotmail.com` accounts sign in as well as work accounts.
::::

:::

:::step{title="Add the redirect URI"}
Open the install dialog first, as in step 6, and copy its **Redirect URI**. It is your ChainOS address followed by `/api/plugins/oauth/callback`. Back in Entra, under **Redirect URI (optional)**, choose the platform **Web**, paste the URI and choose **Register**.
:::

:::step{title="Copy the client ID"}
The app's **Overview** page shows **Application (client) ID**. Copy it.
:::

:::step{title="Create a client secret"}
In the app's menu, choose **Certificates & secrets**, then **New client secret**. Enter a description, pick how long it lasts and choose **Add**. Copy the **Value** right away.

::::danger
Microsoft shows the secret **Value** only once. The **Secret ID** next to it does not work.
::::

::::caution
Client secrets expire, after 24 months at most. When one does, create a new secret and add a new install.
::::

:::

:::step{title="Add the plugin in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Outlook**. Paste the **Application (client) ID** into **Client ID** and the secret **Value** into **Client secret**.
:::

:::step{title="Connect"}
Choose **Connect with Microsoft**, sign in and accept the permissions it lists.

::::note
A work or school tenant can require an administrator to approve the app first. If Microsoft says **Need admin approval**, send your administrator the app's name. If ChainOS says Microsoft did not return a refresh token, open [myapps.microsoft.com](https://myapps.microsoft.com), remove the app, then connect again.
::::

:::

::

The default scopes are `Mail.ReadWrite` and `Mail.Send`, which cover every node. `offline_access` and `User.Read` are always added. Turn on **Use custom scopes** to ask for fewer, for example `Mail.Read` for a read-only install. A node whose scope you left out fails with a message when it runs.

## Trigger

**New Email** starts a run for each email that arrives in a folder. The email is the trigger output, in the same shape **Get Email** returns, so later nodes can use `{{ trigger.subject }}`, `{{ trigger.body }}` or pass `{{ trigger.id }}` to **Reply to Email** and **Update Email**.

| Field                | Notes                                                                        |
| -------------------- | ---------------------------------------------------------------------------- |
| **Folder**           | `Inbox` by default. A folder name, a path such as `Inbox/Clients`, or an id. |
| **From contains**    | Optional. Only emails whose sender contains this text start a run.           |
| **Subject contains** | Optional. Only emails whose subject contains this text start a run.          |
| **Emails**           | **All new emails** or **Only unread emails**.                                |
| **Content**          | **Full email**, or **Headers only**, which is faster and has no body.        |
| **Body format**      | **Plain text** or **HTML**, for a full email.                                |
| **Check every**      | 1, 5, 15, 30 or 60 minutes. 5 by default.                                    |

This is a [polling trigger](/guides/workflows/triggers/#polling-triggers), so it works without a public address. ChainOS checks the folder on a timer while the workflow is published and on.

- Emails that arrived before the workflow was turned on are skipped, and so are emails that arrive while it is off.
- Only the folder you name is watched, not its subfolders. An email that a rule moves elsewhere on arrival is not seen.
- An email moved into the folder later keeps the time it was first received, so an older one starts nothing.
- An email that does not match the filters is passed over for good, even if it changes later, such as being marked as unread.
- The attachments are listed, not downloaded.

## Actions

| Node               | What it does                                                 |
| ------------------ | ------------------------------------------------------------ |
| **Send Email**     | Sends an email.                                              |
| **Reply to Email** | Replies in the same conversation.                            |
| **Create Draft**   | Saves an email without sending it.                           |
| **Get Email**      | Reads one email, with its body and attachment list.          |
| **Search Emails**  | Finds emails with an Outlook search query.                   |
| **Update Email**   | Marks, flags, moves, categorizes or deletes an email.        |
| **List Folders**   | Lists the account's mail folders, including the nested ones. |

### Send Email

| Field              | Notes                       |
| ------------------ | --------------------------- |
| **To**             | One or more addresses.      |
| **Cc**, **Bcc**    | Optional.                   |
| **Subject**        |                             |
| **Message**        | The body of the email.      |
| **Message format** | **Plain text** or **HTML**. |
| **Reply-To**       | Optional.                   |

The email is saved in **Sent Items**. Outlook does not return an ID for sent email, so the result is `{ sent, subject, to, cc }`.

### Reply to Email

**Message ID** is the email to answer. **Reply to** is **The sender** or **Everyone on the email**. Your message is written above the quoted original, the way Outlook does it.

### Get Email

**Body format** is **Plain text** or **HTML**, and the body comes back in that format as `body`, with `bodyFormat` saying which one it is.

### Search Emails

**Search** takes the same query you would type into Outlook, such as `from:billing@example.com subject:invoice`. **Folder** limits the search to one folder, and leaves every folder in when it is empty. **Max results** is 10 by default and 50 at most.

**Emails** can be set to **Only unread emails** to list the latest unread mail. It cannot be combined with a search.

```json
{
  "emails": [
    {
      "id": "...",
      "conversationId": "...",
      "from": "Billing <billing@example.com>",
      "subject": "Your invoice",
      "receivedAt": "2026-01-15T14:30:00Z",
      "isRead": false,
      "preview": "..."
    }
  ],
  "count": 1,
  "hasMore": false
}
```

### Update Email

**Action** is one of: Mark as read, Mark as unread, Flag for follow-up, Remove flag, Archive, Move to Inbox, Move to a folder, Set categories, Move to Deleted Items.

**Folder** takes a name such as `Archive`, a path such as `Inbox/Clients`, or an ID from **List Folders**. **Categories** replaces the email's categories, and an empty list removes them all.

Moving an email gives it a new ID. The result carries the new one, so use that from then on.

## Good to know

- Email attachments cannot be sent. **Get Email** and **New Email** list an email's attachments but do not download them.
- Each recipient field takes up to 100 addresses.
- **Move to Deleted Items** is not a permanent delete. Outlook empties that folder on its own schedule.
- Microsoft ends a connection that goes unused for 90 days, or after the account's password changes. Choose **Reconnect** on the installed plugin to sign in again.
