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
Follow [Google Cloud setup](/general/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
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
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/general/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

## Actions

| Node               | What it does                                        |
| ------------------ | --------------------------------------------------- |
| **Send Email**     | Sends an email.                                     |
| **Reply to Email** | Replies in the same conversation.                   |
| **Create Draft**   | Saves an email without sending it.                  |
| **Get Email**      | Reads one email, with its text and HTML.            |
| **Search Emails**  | Finds emails with a Gmail search query.             |
| **Update Email**   | Marks, stars, archives, labels or trashes an email. |
| **List Labels**    | Lists the account's labels.                         |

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

### Update Email

**Action** is one of: Mark as read, Mark as unread, Star, Remove star, Archive, Move to Inbox, Add labels, Remove labels, Move to Trash, Restore from Trash.

**Labels** accepts label names or ids.

## Good to know

- There is no trigger for new email yet. To act on new mail, run **Search Emails** on a [schedule](/general/workflows/triggers/#schedule-trigger) and keep track of what you have handled with [Storage](/general/nodes/data/#storage).
- Email attachments cannot be sent. **Get Email** lists an email's attachments but does not download them.
- Each recipient field takes up to 100 addresses.
- **Move to Trash** is not a permanent delete. Gmail empties its trash after 30 days.
