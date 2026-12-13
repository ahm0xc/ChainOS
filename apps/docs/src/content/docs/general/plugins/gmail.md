---
title: Gmail
description: Send, read, search and organize email in a Gmail account.
---

The Gmail plugin sends and reads email as a Gmail account.

## Install

| Install           | Fields                           |
| ----------------- | -------------------------------- |
| **Gmail account** | **Client ID**, **Client secret** |

Gmail signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/docs/general/plugins/overview/#google-plugins) and turn on the **Gmail API**.

The default scope is `https://www.googleapis.com/auth/gmail.modify`, which covers every node.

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

- There is no trigger for new email yet. To act on new mail, run **Search Emails** on a [schedule](/docs/general/workflows/triggers/#schedule-trigger) and keep track of what you have handled with [Storage](/docs/general/nodes/data/#storage).
- Email attachments cannot be sent. **Get Email** lists an email's attachments but does not download them.
- Each recipient field takes up to 100 addresses.
- **Move to Trash** is not a permanent delete. Gmail empties its trash after 30 days.
