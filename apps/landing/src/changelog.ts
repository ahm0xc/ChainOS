export type ChangelogGroup = {
  label: "Added" | "Changed" | "Fixed";
  items: string[];
};

export type ChangelogRelease = {
  version: string;
  date: string;
  title: string;
  summary: string;
  groups: ChangelogGroup[];
  table?: { head: string[]; rows: string[][] };
  note?: { label: string; body: string };
  credit?: { name: string; href: string };
};

export const changelog = {
  title: "Changelog",
  lead: "Every ChainOS release, newest first. Each entry lists what was added, what changed and what you need to do when you upgrade.",
  releasesLink: {
    label: "All releases on GitHub",
    href: "https://github.com/ahm0xc/ChainOS/releases",
  },
  releaseUrl: "https://github.com/ahm0xc/ChainOS/releases/tag/",
  latestLabel: "Latest",
  releaseLinkLabel: "Release on GitHub",
  creditLabel: "Contributed by",
  end: "v0.1.0 was the first release.",
};

export const releases: ChangelogRelease[] = [
  {
    version: "0.1.39",
    date: "2027-01-02",
    title: "Save drafts, Quick connect and web search",
    summary:
      "Choose when your workflow edits are saved, connect Google plugins without creating your own client and let the assistant search the web.",
    groups: [
      {
        label: "Added",
        items: [
          "A bar in the workflow editor to discard unsaved changes, save them as a draft or publish them, with Cmd/Ctrl+S to save.",
          "Quick connect for the Gmail, Google Calendar, Docs, Drive, Forms, Sheets and YouTube plugins, which signs you in with Google without a client ID and client secret of your own. On a self-hosted server it turns on when PLUGIN_GOOGLE_CLIENT_ID and PLUGIN_GOOGLE_CLIENT_SECRET are set.",
          "Web search for the AI assistant, powered by Keenable. It turns on when KEENABLE_API_KEY is set, and search queries are sent to Keenable.",
          "Cmd/Ctrl+J to open and close the assistant.",
          "A search_node_types MCP tool that finds nodes and plugins from a few words.",
          "A get_n8n_template MCP tool that reads a public n8n template so an agent can rebuild it as a ChainOS workflow.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The workflow editor no longer saves your changes automatically. It asks before you leave with unsaved changes, and a message to the assistant saves the draft first.",
          "Agents can add plugin nodes before the plugin is installed, and are told what is left to set up with a link to do it.",
          "The list_node_types MCP tool returns a shorter overview when called without arguments.",
          "Past assistant chats open and delete without waiting.",
          "The setup guide for a plugin starts collapsed.",
        ],
      },
      {
        label: "Fixed",
        items: ["Runs that were queued when the server stopped now start again when it does."],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migrations, so you can go back to version 0.1.38 without restoring a backup. Save your workflow edits before you close the editor, because they are no longer saved automatically.",
    },
  },
  {
    version: "0.1.38",
    date: "2027-01-01",
    title: "AI assistant, failure emails and workflow files",
    summary:
      "Ask the new in-app assistant to work on your workflows, get an email when one fails, move workflows around as JSON files and set a time zone for each project.",
    groups: [
      {
        label: "Added",
        items: [
          "An AI assistant in a side panel, with chat history and an animated mascot, that works on your projects and asks before it publishes, deletes or changes secrets, plugins or public templates. On a self-hosted server it turns on when AI_BASE_URL, AI_API_KEY and AI_MODEL are set, and AI_DAILY_MESSAGE_LIMIT caps messages per user.",
          "An email when a workflow started by a trigger fails, with reminders while it keeps failing and another email when it recovers. Turn it off with Email me when a workflow fails in Settings.",
          "Export a workflow to a JSON file from the app or with the export_workflow MCP tool, and import it into any project or instance. JSON Schemas for workflow and template files are published for editors and scripts.",
          "A time zone for each project, used by new Schedule Trigger and Date & Time nodes and for dates written without one.",
          "N, S and V shortcuts in the workflow editor to add a note, a section and a video.",
          "Templates and Compare pages on the ChainOS website.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The app has a new layout with a floating sidebar and side panels.",
          "Share, Runs, Export to file and Settings in the workflow editor moved into a ⋮ menu in the top bar.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Connecting an app over OAuth no longer fails when you have to sign in or sign up first.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has three database migrations, which add tables for failure emails and assistant conversations, a setting for failure emails and a time zone on projects. ChainOS backs up a SQLite database before applying them. To roll back, restore that backup and run version 0.1.37. Existing projects are set to UTC. Failure emails are on by default and are sent if your server has an email provider.",
    },
  },
  {
    version: "0.1.37",
    date: "2026-12-30",
    title: "Tool approvals, data nodes and more triggers",
    summary:
      "Approve what an AI Agent does before it does it, reshape data with new core nodes and start workflows from new email, rows, files and events.",
    groups: [
      {
        label: "Added",
        items: [
          "An Ask for approval setting on AI Agent tools, which pauses the run until someone approves or rejects the call in the app, over MCP or over the REST API.",
          "Filter, Sort, Limit, Aggregate, Summarize, Split Out, Remove Duplicates, Compare Datasets, Date & Time, Convert and Crypto nodes.",
          "A Merge node that combines branches by appending, matching on fields, position or every combination.",
          "A list of conditions mode on If, rules and every match routing on Switch, batches and until mode on Loop, and a Stop Loop node.",
          "Polling triggers for Gmail, Google Sheets, Google Drive, Google Calendar and Outlook, and a Gmail Download Attachment action.",
          "Twilio and Microsoft Excel plugins.",
          "Saved authentication on the HTTP Request node, with bearer token, basic, header, query and OAuth2 credentials or an installed plugin's connection.",
          "Webhook trigger authentication with basic, header, JWT or HMAC, an IP allowlist, file uploads, CORS and a reply when the workflow finishes.",
          "Node retries with backoff, up to 10 tries, a choice of which errors to retry and a record of each try in the run.",
          "A SIGNUP_MODE setting to allow anyone, only the first user or nobody to create an account.",
          "An Edit dialog to change the name and values of an installed plugin without removing it.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The Set node can rename and remove fields, and choose what it starts from.",
          "An HTTP Request node ignores its own Retries field while Retry on fail is on.",
          "A node time limit now applies to each try instead of all of them together.",
          "Run history shows which loop pass each step ran in.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Triggers that poll now save a refreshed sign-in, so a Microsoft connection used only by a trigger no longer expires.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has two database migrations, which add columns to run steps for approvals and retry attempts. ChainOS backs up a SQLite database before applying them. To roll back, restore that backup and run version 0.1.36.",
    },
  },
  {
    version: "0.1.36",
    date: "2026-12-28",
    title: "REST API and safer upgrades",
    summary:
      "Manage and run workflows from your own code with an API key, and roll back an upgrade with the database backup ChainOS now makes for you.",
    groups: [
      {
        label: "Added",
        items: [
          "A REST API for projects, workflows and runs, with an OpenAPI 3.1 file and a reference in the docs.",
          "API keys under Settings, with read, write and run permissions, a choice of projects and an expiry date.",
          "A backup of the SQLite database before an upgrade changes it. UPGRADE_BACKUPS sets how many are kept.",
          "Rollback with install.sh --rollback on Linux, and backups and restore commands on Docker.",
          "A CHAINOS_IMAGE_TAG setting in docker-compose.yml to stay on one version.",
        ],
      },
      {
        label: "Changed",
        items: [
          "A version no longer starts on a database that a newer version changed, unless ALLOW_NEWER_DATABASE is true.",
          "Listing, opening and autosaving workflows, listing runs, counting runs on the overview, queuing webhook runs and saving several secrets do less database work.",
          "Schedules that are due at the same time now start side by side.",
          "Opening a page you hovered over no longer loads its data twice, and table rows preload once your pointer rests on them.",
          "A run page that loses its live connection now waits longer between retries instead of checking every second.",
          "The update check asks GitHub at most once an hour, however many people are signed in.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "A run page can no longer keep a replaced live connection open after it reconnects.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration, which adds a table for API keys. ChainOS backs up a SQLite database before applying it. On Docker that first backup is named from-unknown, so to roll back, restore it and run version 0.1.35. A docker-compose.yml from an earlier release has no CHAINOS_IMAGE_TAG setting, so change latest in its image line to 0.1.35 instead.",
    },
  },
  {
    version: "0.1.35",
    date: "2026-12-27",
    title: "Eight new plugins",
    summary:
      "Connect Stripe, HubSpot, Jira, ClickUp, Google Docs, Resend, SendGrid and MySQL to start workflows from their events and act on their data.",
    groups: [
      {
        label: "Added",
        items: [
          "Stripe plugin with a signed event trigger and actions for customers, payments, refunds, invoices, subscriptions and more.",
          "HubSpot plugin with contact, company, deal, ticket and activity actions and New Record and Record Updated triggers.",
          "Jira plugin with issue and comment triggers and actions to create, update, move, assign and search issues.",
          "ClickUp plugin with task, comment and custom field actions and a signed event trigger.",
          "Google Docs plugin with actions to create, edit and fill documents from a template and New Document and Document Updated triggers.",
          "Resend plugin with email, contact, segment and domain actions and a signed event trigger.",
          "SendGrid plugin with email, template, contact, list and suppression actions and a signed event trigger.",
          "MySQL and MariaDB plugin with query and row actions and New Row and Updated Row triggers.",
        ],
      },
      {
        label: "Changed",
        items: ["The docs are now grouped into Guides, Plugins, Cloud and Self-hosted."],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migrations. To reach a MySQL or MariaDB server on your private network, set ALLOW_PRIVATE_NETWORK to true.",
    },
  },
  {
    version: "0.1.34",
    date: "2026-12-25",
    title: "AI Agent, error handling and faster runs",
    summary:
      "Let a model call your nodes as tools with the new AI Agent, handle failures with retries, error outputs and error workflows, and run long workflows faster with less memory.",
    groups: [
      {
        label: "Added",
        items: [
          "AI Agent plugin that calls connected nodes as tools, with fromAI() fields and conversation memory.",
          "Retry on fail and a time limit for each node.",
          "An Error output on nodes and a Stop and Error node.",
          "Error workflows: an Error Trigger starts a workflow when another one fails.",
          "A link from replayed runs and error runs to the run they came from.",
          "MCP tools to check usage, purge trashed items, duplicate and move workflows, set many secrets at once and listen for test requests.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Long workflows run faster: steps are saved in batches, simple expressions skip the sandbox and HTTP connections are reused.",
          "Idle servers use less memory.",
          "Pages start loading as your pointer heads toward a link.",
          "The docs have a new layout with section tabs, mobile navigation and plugin icons.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Security hardening for redirects, the private network guard, webhooks, polling triggers and many plugins.",
          "Values filled in by expressions can no longer change the structure of JSON bodies, filters or lists.",
          "Repeated webhook deliveries from services such as Slack and Exa no longer start a second run.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has two database migrations that add optional columns. They run on startup when AUTO_MIGRATE is true, which the Docker image sets by default. Some behavior is stricter, so check your workflows: a Wait resume address now works only for the Wait it was sent for, HTTP Request no longer sends a body to another host on redirect, and Discord no longer notifies roles filled in by an expression unless Mentions is set to allow it.",
    },
  },
  {
    version: "0.1.33",
    date: "2026-12-25",
    title: "Nine new plugins and video blocks on the canvas",
    summary:
      "Connect Telegram, PostgreSQL, Supabase, Airtable, Redis, Meilisearch, Calendly, WhatsApp Business and S3 storage, put YouTube videos on the canvas and send sign-in codes with Loops.",
    groups: [
      {
        label: "Added",
        items: [
          "Telegram plugin with a bot trigger and nodes to send, edit and delete messages, send and download files and answer button presses.",
          "PostgreSQL plugin with query, row and table actions and New Row and Updated Row triggers.",
          "Supabase plugin with row, storage, auth and Edge Function actions and Row Changed and New Row triggers.",
          "Airtable plugin with record and base actions and New Record and Record Updated triggers.",
          "Redis plugin with data, pub/sub and Rate Limit actions and triggers for streams, lists and keys.",
          "Meilisearch plugin with search, document, index and settings actions and triggers for finished and failed tasks.",
          "Calendly plugin with meeting triggers and actions to list, book and cancel meetings and check availability.",
          "WhatsApp Business plugin with an incoming message trigger and actions to send messages, templates and media.",
          "S3 Bucket plugin for S3-compatible storage, with file actions, signed URLs and file and bucket event triggers.",
          "YouTube video blocks on the workflow canvas.",
          "Loops as an email provider for sign-in codes, next to Resend.",
          "A TRUSTED_PROXY_COUNT setting so the public template API limit counts visitors by their real IP address.",
        ],
      },
      {
        label: "Changed",
        items: ["Run queries are faster, helped by a new database index."],
      },
      {
        label: "Fixed",
        items: [
          "Trashed workflows no longer flicker back into the table.",
          "DELETE requests with a body are now sent correctly.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration that adds an index. It runs on startup when AUTO_MIGRATE is true, which the Docker image sets by default. To reach Redis, PostgreSQL or another service on your private network, set ALLOW_PRIVATE_NETWORK to true.",
    },
  },
  {
    version: "0.1.32",
    date: "2026-12-24",
    title: "TinyFish, guided setup and security hardening",
    summary:
      "Run web agents with the new TinyFish plugin, set up imported workflows step by step and stay safer with fixes across plugins, webhooks and redirects.",
    groups: [
      {
        label: "Added",
        items: [
          "TinyFish plugin with Run Agent, Search and Fetch Pages actions.",
          "Every plugin has a step-by-step setup guide with direct links in the connect and install dialogs.",
          "A Set up this workflow panel in the editor lists the accounts to connect, the secrets that are missing and the example values to replace.",
          "Node settings show the access each plugin node needs, and the MCP template and plugin tools return setup steps and permissions.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Pricing and plan cards open on monthly billing.",
          "Values placed inside quotes in JSON fields are now escaped automatically.",
          "Google Sheets stores formulas that come from data as text unless you choose the cell format that allows them.",
          "Redirects to another origin no longer carry your Authorization or custom headers.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "HTML webhook replies are sandboxed, so their scripts cannot act as a signed-in user, and workflows can no longer set cookies through them.",
          "Crafted input can no longer stall the server in email, attendee and calendar recurrence parsing.",
          "GitHub, Linear, Typeform, RevenueCat and Notion webhooks verify callers more strictly.",
          "Plugin requests reject path traversal and injected header or search query input.",
          "Reconnecting a deleted plugin repairs the nodes that used it, and GitHub merge guidance names the correct permission.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: 'This release has no database migrations. If a Sheets formula in From JSON mode contains {{ }}, set the cell format to "As if typed, formulas from data too". If you escape values by hand inside quotes in a JSON field, remove the escaping. Turn GitHub, Linear, Typeform and RevenueCat workflows off and on again to give their webhooks a new secret.',
    },
  },
  {
    version: "0.1.31",
    date: "2026-12-24",
    title: "Editable secrets and safer HTTP requests",
    summary:
      "View and edit saved secrets, duplicate workflows, search templates faster and send HTTP requests that cannot be redirected by DNS tricks.",
    groups: [
      {
        label: "Added",
        items: [
          "You can show and edit the value of a saved secret from the project secrets tray.",
          "Each workflow in the workflows table has a Duplicate action that copies its draft into a new workflow in the same project.",
        ],
      },
      {
        label: "Changed",
        items: ["Template search in the directory is much faster and filters results as you type."],
      },
      {
        label: "Fixed",
        items: [
          "HTTP requests now connect to the exact address that passed the network check, so a DNS change between the check and the request can no longer reach a blocked host.",
          "The workflow editor no longer reloads and falls out of sync after you connect a plugin.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration that adds a column and rebuilds an index for the template directory. It runs automatically on self-hosted installs. Back up your data before upgrading.",
    },
  },
  {
    version: "0.1.30",
    date: "2026-12-23",
    title: "Quicker actions for runs and workflows",
    summary:
      "Act on runs and publish workflows straight from their tables, with a safer trash action and a smoother template search.",
    groups: [
      {
        label: "Added",
        items: [
          "Each row in the runs table has an actions menu to replay the run, replay it on the latest draft, stop it while it is unfinished, open it in the editor or copy the run ID.",
          "You can publish a workflow from its menu in the workflows table when it is unpublished or has unpublished changes.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Moving a workflow to the trash now asks you to confirm, and the workflow disappears from the table right away.",
          "Template search waits until you pause typing, keeps the previous results on screen while it loads and offers a retry if loading fails.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration.",
    },
  },
  {
    version: "0.1.29",
    date: "2026-12-23",
    title: "Plugins page crash fix",
    summary: "The plugins page no longer crashes in the browser.",
    groups: [
      {
        label: "Fixed",
        items: [
          'The plugins page no longer crashes with a "Buffer is not defined" error, which was caused by the Dropbox plugin\'s sample data.',
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration.",
    },
  },
  {
    version: "0.1.28",
    date: "2026-12-23",
    title: "Nine new plugins and email polling",
    summary:
      "Slack, Linear, Shopify, Dropbox, Vercel, Todoist, Exa, Outlook Calendar and iCloud Mail join ChainOS, and long sticky notes now scroll on the canvas.",
    groups: [
      {
        label: "Added",
        items: [
          "A Slack plugin with triggers for events, slash commands and interactions, and nodes for messages, modals, reactions, channels, users, files, search and more. You can sign in with a bot token or use an Incoming Webhook.",
          "A Linear plugin with an event trigger and nodes to create, update, find and archive issues, comments and projects. It accepts names, keys and emails instead of IDs, and has a raw GraphQL node.",
          "A Shopify plugin with a trigger for orders, customers, products and more, and nodes for orders, customers, products, inventory, tags and metafields, plus a Run GraphQL node.",
          "A Dropbox plugin with a Files Changed trigger and nodes to list, search, download, upload, copy, move, delete and share files.",
          "A Vercel plugin with deployment and event triggers, and nodes to get, find, redeploy, promote and cancel deployments.",
          "A Todoist plugin with an event trigger and nodes for tasks, comments, projects, sections and labels.",
          "An Exa plugin with search, page contents, answers, agent runs and websets, plus triggers for new search results, page changes and webset events.",
          "An Outlook Calendar plugin through Microsoft Graph, with nodes to manage events and a Calendar Event trigger.",
          "An iCloud Mail plugin over IMAP and SMTP that can send, reply, draft, get and search mail, with a New Email trigger that checks your inbox on a schedule.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Long sticky notes now scroll with the mouse wheel instead of zooming the canvas, whether or not the note is selected. Holding Ctrl still zooms.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration that adds a column for polling triggers. It runs automatically on self-hosted installs. Back up your data before upgrading.",
    },
  },
  {
    version: "0.1.27",
    date: "2026-12-22",
    title: "Run replay and bulk secrets",
    summary:
      "You can replay a past run, add many secrets at once by pasting a .env file, and the plugin logos and theme switching are fixed.",
    groups: [
      {
        label: "Added",
        items: [
          "Replay for past runs. A Replay menu on the run page starts a new run with the same input, on the version the run used or on the current version. Agents get a replay_run tool that can wait for the new run to finish.",
          "Bulk secrets. Paste the contents of a .env file into the secrets form and ChainOS turns it into rows, handling export prefixes, quotes and multi-line values. You can save up to 200 secrets at once, and names that will replace an existing secret are flagged first.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The Outlook and Firecrawl plugins use their official logos, and the iCloud plugin is now named iCloud Calendar and shows the full-colour iCloud logo.",
          "Billing, node tests and checkout now show an error when something fails instead of failing silently, and toasts keep their default buttons when a custom action is added.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "The theme now follows your system light or dark setting live, without a reload, when you have not picked a theme.",
          "Several smaller issues in the editor, the sign-in form and the OAuth consent page, found in a code health pass.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration.",
    },
  },
  {
    version: "0.1.26",
    date: "2026-12-22",
    title: "Outlook, Firecrawl and iCloud Calendar plugins",
    summary:
      "Three new plugins, setup guides for every plugin, a workflow that turns itself on when you first publish it, and faster page loads.",
    groups: [
      {
        label: "Added",
        items: [
          "An Outlook plugin that works through Microsoft Graph. It can send, reply, draft, get, search and update messages and list folders. You sign in with a Microsoft account, and it keeps you signed in when Microsoft rotates its refresh token.",
          "A Firecrawl plugin with nodes to scrape a page, extract structured data, search the web, map a site, crawl it and check or cancel a crawl, plus a node that reads your credit usage.",
          "An iCloud Calendar plugin over CalDAV. It can list calendars and list, get, create, update and delete events, with recurring events expanded and time zones handled. You sign in with your Apple Account email and an app-specific password.",
          "Step-by-step setup guides for every plugin. They show in the install plugin dialog, in the docs and through the MCP plugins tool, and a shared page covers the Google Cloud setup that all Google plugins need.",
        ],
      },
      {
        label: "Changed",
        items: [
          "A workflow now turns on automatically the first time you publish it from the editor. If a plugin webhook cannot be set up, the workflow stays off and a warning tells you why.",
          "Pages load and switch faster. Your session is cached for 60 seconds, the overview loads in one request, and page skeletons show immediately while the rest of the app loads in the background.",
          "The MCP setup snippets for Claude Code, Codex, OpenCode and Cursor name the server ChainOS instead of chainos.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration.",
    },
  },
  {
    version: "0.1.25",
    date: "2026-12-21",
    title: "Workflow list controls and infinite template directory",
    summary:
      "You can turn a workflow on or off and rename it from the workflows list, and the template directory loads more templates as you scroll.",
    groups: [
      {
        label: "Added",
        items: [
          "A switch in the workflows list to turn a workflow on or off without opening it.",
          "A Draft badge in the workflows list for workflows that are not published or have changes that are not published yet.",
          "A Rename action in the workflow actions menu.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The template directory loads the next templates as you scroll instead of using a Load more button. It shows placeholder cards while loading and a Try again button if loading fails.",
          "The logo on a public template page links to the home page.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration.",
    },
  },
  {
    version: "0.1.24",
    date: "2026-12-20",
    title: "Profile pictures and a new template page",
    summary:
      "You can upload a profile picture, and templates show who made them with a redesigned detail page.",
    groups: [
      {
        label: "Added",
        items: [
          "Profile pictures. Upload or remove a picture in Settings → Account. It is cropped to 256px in your browser and shows in the sidebar and the account switcher. This needs files stored in an S3-compatible bucket.",
          "Creator avatars and a plugin stack on template cards, so you can see who made a template and which plugins it uses at a glance.",
          "A facts sidebar on the template page with the creator, last update, category, version and number of imports.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The template page has a new layout with a larger title, the plugin stack and a Use this template button. Template cards have larger titles and rounder corners.",
          "A shared template link opens the same page whether it comes from a shared link or the directory. A signed-out visitor who opens a template inside the app is sent to its public page instead of the sign-in page.",
          "S3-compatible storage now keeps files at the top level of the bucket instead of under chainos/, so give ChainOS a bucket of its own.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration. If you store run files in S3, ChainOS no longer reads the chainos/ folder, so files left there by earlier runs are not cleaned up. You can delete that folder.",
    },
  },
  {
    version: "0.1.23",
    date: "2026-12-20",
    title: "Resumable Wait nodes",
    summary:
      "A Wait node can now pause a run for days until a set time, a webhook call or a form submission, and there are two new plugins: ElevenLabs and OpenAI Compatible.",
    groups: [
      {
        label: "Added",
        items: [
          "Resumable Wait nodes. Pause a run after a time interval, at a set time, on a webhook call or on a form submission. A run that waits longer than 60 seconds is saved and frees its slot, so it survives a restart.",
          "Resume addresses. Every run has run.resumeUrl and run.resumeFormUrl, so a node can send the address in an email or a message before the Wait.",
          "Waiting runs in the run view. A waiting run shows as Waiting and can be resumed early or stopped. Agents get a resume_run tool, and wait_for_run now returns when a run pauses.",
          "MAX_WAIT_DAYS and MAX_WAITING_RUNS_PER_WORKFLOW settings for self-hosted instances. They default to 365 days and 1000 runs.",
          "An ElevenLabs plugin with text to speech, speech to text, sound effects, voice changer, voice isolator, music and dialogue nodes, plus nodes to list voices and models and to read your subscription.",
          "An OpenAI Compatible plugin for any service that speaks the OpenAI API, such as Ollama or LM Studio. It has chat, image, embedding, transcription, speech, models and custom request nodes.",
          "A create-template skill that guides an agent through building, testing and sharing a workflow template over MCP.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The Wait node is no longer limited to 5 minutes. It pauses for as long as the server allows, 365 days by default.",
          "The time limit of a run counts only the time it is working, not the time it waits.",
          "A workflow started by Run Workflow can wait too. The workflow that called it waits with it and gets the result when it ends.",
          "OpenAI Compatible only sends requests to the address you set, so your key is never forwarded after a redirect to another site. Extra header values are hidden in run history and plugin test errors.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration. It adds a table for paused runs, two optional columns on runs and two indexes, so your data is untouched. Nothing to do when you upgrade.",
    },
  },
  {
    version: "0.1.22",
    date: "2026-12-19",
    title: "Template review for admins",
    summary:
      "Admins get a review queue for submitted templates, and sign-in gets extra protection against abuse when Better Auth Infrastructure is connected.",
    groups: [
      {
        label: "Added",
        items: [
          "A Review templates page for admins. Search the queue, filter by request and category, and open a submission to preview its canvas, try it by importing it, and approve or reject it.",
          "Admin roles. Accounts now have a role, and an admin sees Review templates in the sidebar. Ban and impersonation fields are stored for later use.",
          "Sign-in protection when BETTER_AUTH_API_KEY is set. It challenges credential stuffing, repeated attempts, bots and suspicious IP addresses, and logs impossible travel and compromised passwords. Without the key nothing changes.",
        ],
      },
      {
        label: "Changed",
        items: ["The review queue shows only the newest pending version of each template."],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration. It only adds optional columns for roles and bans to the user and session tables, so your data is untouched. No account becomes an admin until you grant the role.",
    },
  },
  {
    version: "0.1.21",
    date: "2026-12-19",
    title: "Notes and sections in the workflow editor",
    summary:
      "Annotate your workflows with notes and group steps into sections right on the canvas.",
    groups: [
      {
        label: "Added",
        items: [
          "Notes and sections in the workflow editor. Add a note to explain a step, or draw a section around related steps and move them together. Sections can be nested.",
          "Agents can add and edit notes and sections through edit_workflow. Note text is flagged as untrusted so agents do not follow instructions hidden in it.",
          "Notes and sections are kept in templates and workflow versions, and are checked for leaked secrets when you share a template.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Tidy layout now keeps notes and sections in place, preserves run order and keeps empty sections sized.",
          "Notes and sections have a limit on count and size.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Dragging or nudging a section with the keyboard now moves its steps only once.",
          "Selected notes and sections now layer correctly above other items.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration. Nothing to do when you upgrade.",
    },
  },
  {
    version: "0.1.20",
    date: "2026-12-19",
    title: "Undo and redo in the workflow editor",
    summary:
      "Step back and forward through your edits in the workflow editor, and connect an optional Better Auth Infrastructure dashboard.",
    groups: [
      {
        label: "Added",
        items: [
          "Undo and redo shortcuts in the workflow editor. Edits to nodes and connections are grouped into history, and your node and connection selection comes back with each step.",
          "Optional Better Auth Infrastructure support. Set BETTER_AUTH_API_KEY to turn it on. Without it nothing changes.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Projects now use a folder icon in the sidebar, the Move to project menu and the command palette.",
          "Markdown in agent replies and descriptions is rendered with a lighter library. The output looks the same.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has no database migration. Nothing to do when you upgrade.",
    },
  },
  {
    version: "0.1.19",
    date: "2026-12-19",
    title: "Workflow templates and node testing",
    summary:
      "Share a published workflow as a template that others can import, and test a single node without running the whole workflow.",
    groups: [
      {
        label: "Added",
        items: [
          "Workflow templates. Share a published workflow with a link, a template file or the public directory. Templates never include credentials, secret values or run history.",
          "Import a template from a share link, the directory or a file. It arrives as an unpublished draft that is off, with empty slots for the plugins and secrets it needs.",
          "A leak check before a template is saved. A value that matches a saved secret blocks the save, and a pasted token or a webhook URL shows a warning.",
          "A Browse page that reads the public template directory from ChainOS Cloud. Set TEMPLATE_DIRECTORY_URL to empty to turn it off.",
          "A Test node button in the node settings panel. Run one node on its own with example data, the output of a past run, or input you type.",
          "Agent tools to share and manage templates, and to test a single node. Sharing needs the new Share workflows as public templates permission, which is off unless you allow it.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Test results for loop nodes explain what ran, and warnings from a test are shown with the result.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has one database migration. It only adds two new tables for templates, so your data is untouched. Connected agents keep the permissions they have and do not get the new sharing permission unless you allow it.",
    },
  },
  {
    version: "0.1.18",
    date: "2026-12-19",
    title: "Password visibility toggle",
    summary:
      "The sign-in and sign-up pages can show the password you type. The Linux installer now needs Node.js 24.",
    groups: [
      {
        label: "Added",
        items: [
          "A show or hide button on the password field of the sign-in and sign-up pages.",
          "Three tables that hold plan and usage data for ChainOS Cloud. Self-hosted installs do not use them and have nothing to set up.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The Linux installer requires Node.js 24 or newer. The Docker image already ships it.",
          "The Run history card in Settings is now called Workflow.",
        ],
      },
      {
        label: "Fixed",
        items: ["Continue with Google uses the official multicolor Google icon."],
      },
    ],
    note: {
      label: "Upgrading",
      body: "This release has two database migrations. They only add new tables and one empty column, so your data is untouched. If you installed on Linux with the installer, upgrade Node.js to version 24 or newer first.",
    },
  },
  {
    version: "0.1.17",
    date: "2026-12-18",
    title: "Google sign-in",
    summary:
      "Self-hosted installs can now offer Continue with Google on the sign-in and sign-up pages. It turns on when you add a Google OAuth client id and secret.",
    groups: [
      {
        label: "Added",
        items: [
          "Continue with Google on the sign-in and sign-up pages, enabled by setting GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.",
          "Account settings can connect or disconnect a Google account that uses the same email.",
          "Import from in the plugin setup dialog reuses the OAuth client id and secret of a Google plugin already connected in the project. The secret never reaches the browser.",
          "Go to shortcuts: press g then o, p, w, r, c or s to jump to Overview, Projects, Workflows, Runs, Connect or Settings.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Disconnecting GitHub or Google is allowed when you still have another way to sign in, such as an email code, a password or the other provider.",
        ],
      },
    ],
  },
  {
    version: "0.1.16",
    date: "2026-12-18",
    title: "Email code sign-in",
    summary:
      "Self-hosted installs can now sign users in with a six-digit code sent by email. It turns on when you add a Resend API key and sender address.",
    groups: [
      {
        label: "Added",
        items: [
          "Sign in and sign up with a six-digit code emailed to the address, enabled by setting RESEND_API_KEY and RESEND_FROM.",
          "Changing your account email in Account settings now requires a code sent to the new address.",
        ],
      },
      {
        label: "Changed",
        items: [
          "When email codes are enabled, password sign-in is turned off and the sign-in and sign-up pages use the code instead.",
        ],
      },
    ],
  },
  {
    version: "0.1.15",
    date: "2026-12-18",
    title: "Google Calendar and Google Forms",
    summary:
      "Two new Google plugins let workflows manage your calendar events and Google Forms. Storage values can now be edited in place, and self-hosted installs have guides for Render, Railway and ServerOS.",
    groups: [
      {
        label: "Added",
        items: [
          "A Google Calendar plugin with triggers for new and updated events, and nodes to list, create, update and delete events and check free and busy times.",
          "A Google Forms plugin that creates and updates forms, reads responses with question titles, and starts a workflow when a response arrives or a form changes.",
          "Storage values can be edited from the Storage tab, and new keys can be added there too.",
          "Self-hosted install guides for Render, Railway and ServerOS, shown as cards on the installation page.",
        ],
      },
      {
        label: "Changed",
        items: ["Storage keys can be up to 200 characters long."],
      },
    ],
  },
  {
    version: "0.1.14",
    date: "2026-12-17",
    title: "Parallel workflow branches and account settings",
    summary:
      "Independent branches in a workflow now run at the same time instead of one after another. A new Account settings page lets you manage your profile, sign-in methods and active sessions.",
    groups: [
      {
        label: "Added",
        items: [
          "Independent workflow branches run concurrently, up to 10 nodes at once, while join nodes still wait for every incoming branch to finish. Cancelling a run stops active branches and sub-workflows.",
          "An Account page in Settings to update your name and email, change or set a password, connect or disconnect GitHub, and sign out individual devices or all other sessions.",
          "Links to the ChainOS Discord community in the website footer and README.",
        ],
      },
      {
        label: "Changed",
        items: [
          "MCP activity moved from Settings to the Connect page, next to your MCP connections.",
        ],
      },
    ],
  },
  {
    version: "0.1.13",
    date: "2026-12-17",
    title: "Hosted forms, Typeform and smarter expressions",
    summary:
      "A workflow can now start from a form hosted by ChainOS, and a new Typeform plugin reads and manages your Typeform forms. The expression editor suggests what you can use as you type.",
    groups: [
      {
        label: "Added",
        items: [
          "A Form Trigger that starts a workflow when someone submits a form hosted by ChainOS. You choose the title, the fields, the message shown afterwards and an optional redirect. Each submitted value is available as `{{ trigger.<field name> }}`.",
          "A Typeform plugin with a New Response trigger, and nodes to read, delete and download responses, and to list, create, duplicate, update and delete forms and read their insights.",
          "Expression fields suggest variables, node outputs and their properties as you type, and flag mistakes before you run. Plugin nodes now describe the shape of what they return.",
          "A Move to project action in the workflows list that sends a workflow to another project. The workflow is turned off after the move, and connections that do not exist in the new project are cleared so you can pick new ones.",
          "A Sounds setting that plays soft clicks on buttons, switches and menus, and a chime when a run finishes. It is saved in the browser and can be turned off.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The website's main button asks for a star on GitHub.",
          "The README shows status badges for CI, the latest release and the license.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "A form field name that is empty, reserved or padded with spaces is rejected with a clear message.",
          "A form can only redirect to an address that starts with http:// or https://, and a failed submission shows an error instead of nothing.",
        ],
      },
    ],
    note: {
      label: "Public address",
      body: "Typeform registers a webhook that points at your server, so the Typeform trigger needs a public address that Typeform can reach over HTTPS. Form links work from any address your visitors can reach.",
    },
  },
  {
    version: "0.1.12",
    date: "2026-12-16",
    title: "Notion, Google Sheets and update notices",
    summary:
      "Two new plugins bring Notion and Google Sheets into your workflows. ChainOS also tells you when a new version is out.",
    groups: [
      {
        label: "Added",
        items: [
          "A Notion plugin with nodes for database pages, pages, blocks, databases and users, and a Notion Event trigger that starts a workflow when Notion sends an event.",
          "A Google Sheets plugin with nodes to read, add, update, append or update, clear and delete rows, and to create sheets and spreadsheets.",
          "A notice at the bottom of the sidebar when a newer version is out. It links to the upgrade guide, and stays hidden once you dismiss it until the next version.",
          "`UPDATE_CHECK` turns the version check off. It is on by default.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The docs run on the Hamur React adapter and have a search dialog, opened with a keyboard shortcut.",
          "The website counts visits with Umami instead of GoatCounter.",
          "Links to the docs from the website open in a new tab, and the website has a menu for small screens.",
        ],
      },
    ],
    note: {
      label: "Update check",
      body: "Once every 12 hours per browser, the server asks GitHub for the latest release. It sends no data about your install. Set `UPDATE_CHECK=false` on a server that cannot reach the internet or should not contact GitHub.",
    },
  },
  {
    version: "0.1.11",
    date: "2026-12-15",
    title: "A storage browser, and a new icon set",
    summary:
      "The storage page now lets you search your keys and read any value in place. Every icon in the app and on the website was redrawn in one new set.",
    groups: [
      {
        label: "Added",
        items: [
          "The storage page has a searchable list of keys on the left and the selected value on the right.",
          "A value opens in a code block with its type and a button that copies it.",
          "The selected key is kept in the address, so you can link straight to a value.",
        ],
      },
      {
        label: "Changed",
        items: [
          "The app, the website and the docs use Solar icons instead of Phosphor icons.",
          "Links to the ChainOS website and the docs show a preview image when you share them.",
        ],
      },
    ],
  },
  {
    version: "0.1.10",
    date: "2026-12-14",
    title: "Faster page changes",
    summary:
      "Moving between pages no longer waits on the server before anything appears. Each page shows its own outline while it loads, and the sidebar stays where it is.",
    groups: [
      {
        label: "Added",
        items: [
          "Every app page shows a skeleton of its own layout while its data loads.",
          "What's new, Docs and Support in the account menu open the changelog, the docs and a new GitHub issue.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Your session is kept between page changes and refreshed in the background, so a page change does not ask the server who you are first.",
          "The sidebar and the project layout stay on screen while the next page loads.",
        ],
      },
    ],
  },
  {
    version: "0.1.9",
    date: "2026-12-14",
    title: "Any libSQL server, and the AGPL-3.0 license",
    summary:
      "The database settings no longer name one provider. ChainOS works with any server that speaks the libSQL protocol, hosted or your own. The project also has a license now.",
    groups: [
      {
        label: "Changed",
        items: [
          "`TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are now `DATABASE_URL` and `DATABASE_AUTH_TOKEN`.",
          "Leaving both empty still keeps your data in a SQLite file in the data folder.",
        ],
      },
      {
        label: "Added",
        items: [
          "ChainOS is licensed under AGPL-3.0. The license file ships inside the Docker image.",
          "A contributor license agreement and a trademark policy, with a check on pull requests that the agreement is signed.",
        ],
      },
    ],
    note: {
      label: "Upgrading",
      body: "The old names are no longer read. If you set `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN`, rename them before you upgrade, or ChainOS will start on a local SQLite file instead of your database server.",
    },
  },
  {
    version: "0.1.8",
    date: "2026-12-14",
    title: "Several accounts in one browser",
    summary:
      "One browser can stay signed in to more than one account, and you switch between them from the account menu. The docs also moved to a new engine.",
    groups: [
      {
        label: "Added",
        items: [
          "`MULTI_SESSION=true` adds an account switcher to the account menu. It is off unless you turn it on.",
          "`MULTI_SESSION_MAX_ACCOUNTS` sets how many accounts one browser can hold, from 2 to 20. The default is 5.",
          "With several accounts, signing out moves you to the next one. The sign-in page only appears when none are left.",
          "The Linux self-hosting guide explains how to remove ChainOS.",
          "A contributing guide, a security policy, issue templates and a CI check on pull requests.",
        ],
      },
      {
        label: "Changed",
        items: ["The docs are built with Hamur instead of Astro Starlight, at the same addresses."],
      },
    ],
    credit: { name: "@productdevbook", href: "https://github.com/ahm0xc/ChainOS/pull/13" },
  },
  {
    version: "0.1.7",
    date: "2026-12-13",
    title: "The installer finds Node.js from version managers",
    summary:
      "If Node.js came from a version manager, the installer could miss it. It now looks in the usual places, and tells you what kind of run it is about to do.",
    groups: [
      {
        label: "Added",
        items: [
          "The installer says whether it is a fresh install, a reinstall or an upgrade, and names both versions.",
          "`CHAINOS_NODE` points the installer at a specific Node.js binary.",
        ],
      },
      {
        label: "Fixed",
        items: [
          "Node.js installed with nvm, fnm, mise, asdf, volta, nodenv or n is found, even when your shell loads it lazily.",
          "Release images build faster, because the Docker build reuses the layers of the bundle build.",
        ],
      },
    ],
  },
  {
    version: "0.1.6",
    date: "2026-12-13",
    title: "The installer cannot hang on a slow shell",
    summary: "A one-fix release for the installer.",
    groups: [
      {
        label: "Fixed",
        items: [
          "The search for Node.js in your shell stops after 20 seconds. A shell with a slow startup file could keep the installer waiting forever.",
        ],
      },
    ],
  },
  {
    version: "0.1.5",
    date: "2026-12-13",
    title: "Run ChainOS as your user or isolated",
    summary:
      "The installer asks how ChainOS should run. Running as your own user keeps the data in your home folder. Isolated mode gives ChainOS its own system account.",
    groups: [
      {
        label: "Added",
        items: [
          "The installer asks which mode you want. The default is the account that ran it.",
          "`--user`, `--isolated` and `CHAINOS_MODE` choose the mode without the question.",
          "Data lives in `~/.local/share/chainos` in user mode and in `/var/lib/chainos` in isolated mode.",
        ],
      },
      {
        label: "Changed",
        items: [
          "An existing install keeps its mode. The installer refuses to switch it, so data is never left behind in the other folder.",
        ],
      },
    ],
  },
  {
    version: "0.1.4",
    date: "2026-12-13",
    title: "An installer that shows its work",
    summary:
      "The installer used to print very little and finish before ChainOS was up. It now reports each step and waits until the app answers.",
    groups: [
      {
        label: "Added",
        items: [
          "Numbered steps with ok, warning and error marks, in colour when the terminal supports it.",
          "Progress for the download, the unpack, the upgrade and the start.",
          "The installer waits for ChainOS to answer on its port. If it does not, it stops and prints the service logs.",
        ],
      },
      {
        label: "Changed",
        items: ["When a step fails, the installer names it and removes its temporary files."],
      },
    ],
  },
  {
    version: "0.1.3",
    date: "2026-12-13",
    title: "Large files between nodes",
    summary:
      "Until now a file travelled inside the run, in memory, so it could be at most 5 MB. A server can now keep files on disk or in an S3-compatible bucket, which raises the limit to 250 MB or 500 MB. Nothing changes unless you turn it on.",
    groups: [
      {
        label: "Added",
        items: [
          "`BINARY_DATA_MODE` sets where a file is kept while a run uses it.",
          "`BINARY_DATA_MAX_MB` changes the largest file a node can hold, from 1 to 10240 MB.",
          "`BINARY_DATA_DIR` sets the folder for `filesystem` mode.",
          "`S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION`, `S3_ENDPOINT` and `S3_FORCE_PATH_STYLE` for `s3` mode. AWS S3, Cloudflare R2, Garage and MinIO all work.",
          "On start, ChainOS checks the folder or the bucket and logs the reason if it cannot use it.",
        ],
      },
      {
        label: "Changed",
        items: [
          "Google Drive's Download File, Create File and Update File Content read and write in small pieces, so a large file needs little memory. Uploads to Drive are resumable.",
          "OpenRouter's Generate Image and attachments, and YouTube's Set Thumbnail, work with files in every mode.",
          "A file can only be used during the run that made it. It is deleted when the run ends and never kept in run history.",
        ],
      },
    ],
    table: {
      head: ["Mode", "Where files are kept", "Largest file"],
      rows: [
        ["default", "In memory, inside the run", "5 MB"],
        ["filesystem", "On the server's disk", "250 MB"],
        ["s3", "In an S3-compatible bucket", "500 MB"],
      ],
    },
    note: {
      label: "Good to know",
      body: "In `filesystem` and `s3` mode a file value holds an `id` instead of its content, so an expression that reads `.file.base64` is empty there. A file read as text, and the files attached to one OpenRouter request, stay at 5 MB in every mode.",
    },
  },
  {
    version: "0.1.2",
    date: "2026-12-13",
    title: "A documentation site",
    summary:
      "ChainOS has docs. They cover the product, the cloud and self-hosting, and they live under the same address as this site.",
    groups: [
      {
        label: "Added",
        items: [
          "The docs at `chainos.run/docs`, with general, cloud and self-hosted guides.",
          "A short address for the install script: `chainos.run/install.sh` always serves the one from the latest release.",
        ],
      },
      {
        label: "Fixed",
        items: ["Install commands and doc links that still pointed at the old domain."],
      },
    ],
  },
  {
    version: "0.1.1",
    date: "2026-12-13",
    title: "A smaller Docker image",
    summary: "A build-only release, cut an hour after the first one.",
    groups: [
      {
        label: "Changed",
        items: [
          "The Docker image is smaller, and its layers are reused between releases, so an upgrade downloads less.",
        ],
      },
    ],
  },
  {
    version: "0.1.0",
    date: "2026-12-13",
    title: "The first release",
    summary:
      "Self-hosted workflow automation you can install with one command. Build workflows on a canvas, or let a coding agent build them over MCP.",
    groups: [
      {
        label: "Added",
        items: [
          "A workflow editor on a canvas, with a tidy layout button, a side panel for picking nodes and triggers, and a live border on the node that is running.",
          "Three triggers: Manual, Webhook and Schedule. A schedule takes a plain interval or a cron expression.",
          "Eight plugins, installed per project: Discord, Gmail, Google Drive, OpenRouter, RevenueCat, Clerk, GitHub and YouTube.",
          "An MCP server, so a coding agent can build, edit and run workflows with the scopes you allow.",
          "Relative date expressions in node fields.",
          "Projects, encrypted secrets, run history and a trash under Settings.",
          "Sign-in with email and password or GitHub.",
          "A Docker image for x86 and ARM, a `docker-compose.yml`, and an installer script for Linux.",
        ],
      },
    ],
  },
];
