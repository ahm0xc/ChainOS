---
title: Gmail
description: Send, read, search and organize email in a Gmail account.
---

The Gmail plugin sends and reads email as a Gmail account.

## Set up

Gmail signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scope is `https://www.googleapis.com/auth/gmail.modify`, which covers every node.

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Gmail API"}
Open the [Gmail API page](https://console.cloud.google.com/apis/library/gmail.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Gmail**. Keep the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Google"}
In Google Cloud, open **Google Auth platform**, then **Clients**, and open your client. Under **Authorized redirect URIs**, choose **Add URI**, paste the **Redirect URI** and choose **Save**. Skip this step if an earlier Google plugin already added it. The URI is the same for all of them.
:::

:::step{title="Paste the client"}
Paste the **Client ID** and **Client secret** into the dialog, or choose **Import from** to copy them from a Google plugin you already added.
:::

:::step{title="Connect"}
Choose **Connect with Google**, pick the account and allow the access it asks for.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

::::caution
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

## Trigger

**New Email** starts a run for each email that arrives in the account. The email is the trigger output, in the same shape **Get Email** returns, so later nodes can use `{{ trigger.subject }}`, `{{ trigger.text }}` or pass `{{ trigger.id }}` to **Reply to Email** and **Update Email**.

| Field           | Notes                                                                                          |
| --------------- | ---------------------------------------------------------------------------------------------- |
| **Labels**      | `INBOX` by default. Names or ids, separated by commas. An email must have all of them.         |
| **From**        | Optional. Addresses or domains, separated by commas. Only emails from one of them start a run. |
| **Search**      | Optional. Any Gmail search, such as `has:attachment subject:invoice`.                          |
| **Emails**      | **All new emails** or **Only unread emails**.                                                  |
| **Content**     | **Full email**, or **Headers only**, which is faster and has no text, HTML or attachment list. |
| **Check every** | 1, 5, 15, 30 or 60 minutes. 5 by default.                                                      |

Gmail can only push new mail through Google Cloud Pub/Sub, which you would have to set up yourself, so this is a [polling trigger](/guides/workflows/triggers/#polling-triggers). ChainOS checks the account on a timer while the workflow is published and on.

- Emails that arrived before the workflow was turned on are skipped, and so are emails that arrive while it is off.
- With **Labels** empty, every email counts, including the ones you send. Drafts never start a run.
- An email starts a run when it arrives. An old email that gets a label later, or is marked unread again, does not. Neither does an email imported with its original date, such as mail copied over from another account.
- If more than 5,000 matching emails are waiting, the check fails instead of skipping the oldest. Narrow the filters and publish again to start from that moment.
- The attachments are listed, not downloaded. Pass an entry to **Download Attachment** to get the file.

## Actions

| Node                    | What it does                                        |
| ----------------------- | --------------------------------------------------- |
| **Download Attachment** | Downloads one file attached to an email.            |
| ------------------      | --------------------------------------------------- |
| **Send Email**          | Sends an email.                                     |
| **Reply to Email**      | Replies in the same conversation.                   |
| **Create Draft**        | Saves an email without sending it.                  |
| **Get Email**           | Reads one email, with its text and HTML.            |
| **Search Emails**       | Finds emails with a Gmail search query.             |
| **Update Email**        | Marks, stars, archives, labels or trashes an email. |
| **List Labels**         | Lists the account's labels.                         |

### Send Email

| Field              | Notes                       |
| ------------------ | --------------------------- |
| **To**             | One or more addresses.      |
| **Cc**, **Bcc**    | Optional.                   |
| **Subject**        |                             |
| **Message**        | The body of the email.      |
| **Message format** | **Plain text** or **HTML**. |
| **Reply-To**       | Optional.                   |

Separate addresses with commas, semicolons or line breaks. In an entry that mixes text and `{{ }}`, such as `{{ name }} <{{ email }}>`, a filled-in value cannot add recipients, even when it holds a separator. An entry that is one expression, such as `{{ emails }}`, can name several people.

### Search Emails

**Search** takes the same query you would type into Gmail, such as `from:billing@example.com is:unread`. **Max results** is 10 by default and 50 at most.

```json
{
  "emails": [
    {
      "id": "...",
      "threadId": "...",
      "from": "billing@example.com",
      "subject": "Your invoice",
      "snippet": "...",
      "labelIds": ["INBOX", "UNREAD"]
    }
  ],
  "count": 1,
  "hasMore": false
}
```

### Download Attachment

| Field             | Notes                                                                   |
| ----------------- | ----------------------------------------------------------------------- |
| **Message ID**    | The email the file is attached to.                                      |
| **Attachment ID** | The `attachmentId` of one entry in the email's `attachments`.           |
| **File name**     | Optional. The entry's `filename`.                                       |
| **Content type**  | Optional. The entry's `mimeType`. Gmail does not send it with the file. |

The result has `file`, which you can pass to any node that takes a file, such as Google Drive's **Create File**:

```text
{{ nodes.gmail_attachment_1.file }}
```

Gmail gives an attachment a new id each time the email is read, so use the id soon after you get it.

### Update Email

**Action** is one of: Mark as read, Mark as unread, Star, Remove star, Archive, Move to Inbox, Add labels, Remove labels, Move to Trash, Restore from Trash.

**Labels** accepts label names or ids.

## Good to know

- Email attachments cannot be sent. **Get Email** and **New Email** list an email's attachments, and **Download Attachment** downloads one.
- **Download Attachment** takes an attachment of up to about 3.7 MB. See [Limits](/guides/reference/limits/#files).
- Each recipient field takes up to 100 addresses.
- **Move to Trash** is not a permanent delete. Gmail empties its trash after 30 days.
