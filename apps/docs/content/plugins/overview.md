---
title: Plugins
description: Add nodes for outside services by saving their credentials once.
---

A plugin adds nodes, and sometimes a trigger, for an outside service. ChainOS has thirty-eight, grouped below by what they connect to. To start using one, see [Install a plugin](#install-a-plugin).

## Find a plugin

### AI

| Plugin                                           | What it does                                                               |
| ------------------------------------------------ | -------------------------------------------------------------------------- |
| [AI Agent](/plugins/ai-agent/)                   | Let a model call other nodes as tools and remember conversations.          |
| [OpenRouter](/plugins/openrouter/)               | Run language, vision, image and embedding models.                          |
| [OpenAI Compatible](/plugins/openai-compatible/) | Call any server that speaks the OpenAI API, such as Ollama or Groq.        |
| [ElevenLabs](/plugins/elevenlabs/)               | Turn text into speech, transcribe audio, and make sound effects and music. |
| [Exa](/plugins/exa/)                             | Search the web, read pages, get answers with sources, and build lists.     |
| [Firecrawl](/plugins/firecrawl/)                 | Scrape pages, search the web, and crawl whole sites.                       |
| [TinyFish](/plugins/tinyfish/)                   | Run AI web agents on real websites, search the web and read pages.         |

### Messaging

| Plugin                                  | What it does                                                       |
| --------------------------------------- | ------------------------------------------------------------------ |
| [Slack](/plugins/slack/)                | Send messages, manage channels, users, files, and react to events. |
| [Discord](/plugins/discord/)            | Send messages to channels and members.                             |
| [Telegram](/plugins/telegram/)          | Run a bot that reads and sends messages, files and buttons.        |
| [WhatsApp Business](/plugins/whatsapp/) | Receive and send WhatsApp messages, templates, media and buttons.  |
| [Twilio](/plugins/twilio/)              | Send SMS, MMS and WhatsApp messages, make calls and react to them. |

### Email and calendar

| Plugin                                         | What it does                                                               |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| [Gmail](/plugins/gmail/)                       | Send, read, search and organize email.                                     |
| [Outlook](/plugins/outlook/)                   | Send, read, search and organize email.                                     |
| [iCloud Mail](/plugins/icloud-mail/)           | Send, read, search and organize email, and react to new email.             |
| [Resend](/plugins/resend/)                     | Send email, manage contacts, and react to deliveries, bounces and clicks.  |
| [SendGrid](/plugins/sendgrid/)                 | Send email and templates, manage contacts, and react to email events.      |
| [Google Calendar](/plugins/google-calendar/)   | Search and manage events, calendars, RSVPs and availability.               |
| [Outlook Calendar](/plugins/outlook-calendar/) | React to calendar changes, and manage events, RSVPs and availability.      |
| [iCloud](/plugins/icloud/)                     | List calendars, and search and manage iCloud Calendar events.              |
| [Calendly](/plugins/calendly/)                 | React to bookings and cancellations, and manage meetings and availability. |

### Files and media

| Plugin                                 | What it does                                                             |
| -------------------------------------- | ------------------------------------------------------------------------ |
| [Google Drive](/plugins/google-drive/) | Search, read, upload, organize and share files.                          |
| [Dropbox](/plugins/dropbox/)           | Watch, read, upload, organize and share files.                           |
| [S3 Bucket](/plugins/s3/)              | Work with files in Amazon S3, R2, MinIO and other S3-compatible storage. |
| [YouTube](/plugins/youtube/)           | Search YouTube and manage the videos and comments of your channel.       |

### Databases and data

| Plugin                                       | What it does                                                          |
| -------------------------------------------- | --------------------------------------------------------------------- |
| [PostgreSQL](/plugins/postgresql/)           | Read and change rows in your database, and start runs from new rows.  |
| [MySQL](/plugins/mysql/)                     | Read and change rows in MySQL or MariaDB, and react to new rows.      |
| [Supabase](/plugins/supabase/)               | Work with your database, files, users and Edge Functions.             |
| [Redis](/plugins/redis/)                     | Cache values, run queues, limit rates and react to data.              |
| [Airtable](/plugins/airtable/)               | Read and change records, and react to new and changed ones.           |
| [Google Sheets](/plugins/google-sheets/)     | Read, add, update and clear rows in spreadsheets.                     |
| [Microsoft Excel](/plugins/microsoft-excel/) | Read and change rows, ranges and tables, and react to new rows.       |
| [Meilisearch](/plugins/meilisearch/)         | Search and manage indexes and documents, and react to finished tasks. |

### Productivity and forms

| Plugin                                 | What it does                                                      |
| -------------------------------------- | ----------------------------------------------------------------- |
| [Notion](/plugins/notion/)             | Update pages and databases, add blocks, and react to changes.     |
| [Linear](/plugins/linear/)             | Create, update and search issues, and react to issue changes.     |
| [Jira](/plugins/jira/)                 | Create, update, move and search issues, and react to changes.     |
| [Todoist](/plugins/todoist/)           | Add, find, update and complete tasks, and react to changes.       |
| [Google Docs](/plugins/google-docs/)   | Create, read and edit documents, and fill in templates.           |
| [ClickUp](/plugins/clickup/)           | Create, find and update tasks, and react to task changes.         |
| [Google Forms](/plugins/google-forms/) | Create and update forms, read responses, and react to changes.    |
| [Typeform](/plugins/typeform/)         | React to form responses, and read and manage forms and responses. |

### Developer and commerce

| Plugin                             | What it does                                                           |
| ---------------------------------- | ---------------------------------------------------------------------- |
| [GitHub](/plugins/github/)         | Work with issues, pull requests, files, releases and Actions.          |
| [Vercel](/plugins/vercel/)         | React to deployments and events, and redeploy, promote and cancel.     |
| [Clerk](/plugins/clerk/)           | Manage users, organizations and invitations, and react to sign-ups.    |
| [Shopify](/plugins/shopify/)       | React to orders, and manage orders, customers, products and inventory. |
| [Stripe](/plugins/stripe/)         | React to payments, and manage customers, invoices and subscriptions.   |
| [RevenueCat](/plugins/revenuecat/) | Look up customers and subscriptions, and react to purchases.           |
| [HubSpot](/plugins/hubspot/)       | Manage contacts, companies, deals and tickets, and react to changes.   |

## Install a plugin

Plugins are installed in a project. Open the project, go to the **Plugins** tab and choose the **+** on a plugin's card.

An install is a named set of credentials. The dialog says what the plugin is for and links to **How to set up** it, which opens the plugin's page here with the steps to get the credentials. Fill in the fields the plugin asks for, then choose **Add plugin**. **Test** checks the credentials against the service first.

Once a plugin is installed, its nodes appear in the node picker of that project's workflows.

### Several installs

You can install the same plugin more than once, for example one Discord bot for each server. Give each install a **Name**, which is how it appears when you pick it in a node.

Some plugins have more than one kind of install. Discord can be installed as a webhook or as a bot, and each kind unlocks different nodes.

## Use a plugin in a node

Every plugin node starts with a field for the install it should use, such as **Discord bot** or **Gmail account**. Pick one from the list.

Nothing is picked for you, and a workflow cannot be published while a plugin node has no install chosen.

## Google plugins

Gmail, Google Calendar, Google Docs, Google Drive, Google Forms, Google Sheets and the YouTube account install sign in with Google. You bring your own Google OAuth client, which you create once and reuse for all of them. [Google Cloud setup](/plugins/google-cloud/) walks through it step by step. Each plugin's own page then tells you which API to turn on.

### Scopes

Each plugin asks for a default scope, listed on its page. Turn on **Use custom scopes** to ask for different ones, one on each line. Every node stays available, and a node whose scope you left out fails with a message when it runs.

## Manage an install

Each installed plugin has these actions on the **Plugins** tab:

| Action        | What it does                                                                                   |
| ------------- | ---------------------------------------------------------------------------------------------- |
| **Test**      | Checks the saved credentials against the service.                                              |
| **Reconnect** | Signs in again, to renew access or change scopes. Google, Microsoft and Dropbox installs only. |
| **Rename**    | Changes the name. Nodes keep using the install under its new name.                             |
| **Remove**    | Deletes the install and its saved values.                                                      |

Saved values are never shown again, and they cannot be edited. To change a token, add a new install and point your nodes at it.

**Remove** is refused while a workflow uses the install, in its draft or its published version. The dialog lists those workflows. Remove the nodes and publish again, then remove the plugin.

## How credentials are stored

Credentials are encrypted in the database the same way as [secrets](/guides/projects/secrets/#how-secrets-are-stored), and they are hidden in run history.

Each plugin can only call the addresses of its own service. S3 Bucket calls the endpoint saved in its install. OpenAI Compatible calls the base URL saved in its install instead, and downloads generated images from the links that server returns.

## Files

Some plugin nodes produce or accept files. Google Drive's **Download File** produces one, and **Create File** accepts one. A file travels between nodes as a value, so you pass it with an expression:

```text
{{ nodes.drive_download_1.file }}
```

A file can be up to 5 MB, or much larger when the server keeps files on disk or in a bucket. See [Limits](/guides/reference/limits/#files).
