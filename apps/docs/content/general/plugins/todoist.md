---
title: Todoist
description: Add, find, update and complete tasks, comment on them, and start workflows when tasks change.
---

The Todoist plugin adds and changes tasks, projects, sections and comments in a Todoist account, and starts workflows when something happens in Todoist.

## Set up

Todoist has two kinds of install. Actions use the first, and the trigger uses the second.

### Set up an account

::steps

:::step{title="Copy your API token"}
In Todoist, open **Settings**, go to **Integrations** and choose the **Developer** tab. You can also open [app.todoist.com/app/settings/integrations/developer](https://app.todoist.com/app/settings/integrations/developer). Copy the **API token**.

::::caution
The token can read and change everything in the account. Treat it like a password.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Todoist**. Keep the **Todoist account** tab. Paste the token into **API token**, choose **Test**, then **Add plugin**.
:::

::

### Set up an app for the trigger

Do this only for the **Todoist Event** trigger. Todoist sends events through an app you create, and only for accounts that have signed in to that app. Connecting the install signs your account in. Todoist must be able to reach your ChainOS [public address](/self-hosted/public-address/) over HTTPS on the default port.

::steps

:::step{title="Create an app"}
Open the Todoist [App Management Console](https://app.todoist.com/app/settings/integrations/app-management) and choose **Create a new app**. Enter a name, such as `ChainOS`.
:::

:::step{title="Add the redirect URL"}
In ChainOS, open your project, go to the **Plugins** tab, choose the **+** on **Todoist** and switch to the **Todoist app** tab. Copy its **Redirect URI**. It is your ChainOS address followed by `/api/plugins/oauth/callback`. Back in Todoist, paste it into **OAuth redirect URL** and save.
:::

:::step{title="Connect the app"}
Copy the app's **Client ID** and **Client secret** into the ChainOS dialog and connect. Todoist asks you to allow the app to read your data. Sign in with the account whose events you want.
:::

:::step{title="Start the trigger"}
Add a **Todoist Event** trigger to a workflow, pick that install, then publish the workflow and turn it on. Copy the trigger's **Production URL**.
:::

:::step{title="Turn on the webhook in Todoist"}
Back in the app in Todoist, open **Webhooks**. Paste the URL into **Webhook callback URL**, tick the events to send, and choose **Activate webhook**.

::::note
If events do not arrive, choose **Reconnect** on the install in ChainOS. Todoist starts sending events for an account when it signs in to the app.
::::

:::

::

A Todoist app sends its events to one URL, so each **Todoist Event** trigger needs its own app and install. To do different things for different events, use one trigger and a **Switch** node on `event`.

## Trigger: Todoist Event

Starts a workflow when Todoist sends an event. Create the app first. See [Set up an app for the trigger](#set-up-an-app-for-the-trigger).

| Field                    | Notes                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Events**               | Every event the app sends, Task added, Task completed, Task updated, Any task event, Comment added, Project events, Section events, Reminder fired, or a list. |
| **Only this project**    | Runs only for tasks, comments and sections in this project. Takes the project's ID or link. A name is refused.                                                 |
| **Only with this label** | Runs only for tasks that have this label. Separate several with commas to run for any of them.                                                                 |

A list of events takes one Todoist event on each line, such as `item:added`. End a line with `:*` for every event of a kind, such as `note:*`. Todoist calls tasks `item` and comments `note`.

```json
{
  "event": "item:updated",
  "kind": "task",
  "id": "...",
  "triggeredAt": "...",
  "userId": "...",
  "initiator": { "id": "...", "name": "Alice", "email": "alice@example.com" },
  "task": { "id": "...", "content": "Buy milk", "priority": 1, "labels": ["errand"] },
  "comment": null,
  "project": null,
  "section": null,
  "previous": { "id": "...", "content": "Buy mlk", "priority": 1, "labels": ["errand"] },
  "changed": ["content"],
  "updateIntent": "item_updated",
  "payload": {}
}
```

A Todoist app sends the events of everyone who signed in to it, and only the connected account's events start the workflow. The account on the install ends in `(user …)`. If it does not, choose **Reconnect**, or events of other users start the workflow too.

`task` is set for task events and for comments on a task. `comment`, `project` and `section` are set for their own events. For **Task updated**, `previous` is the task as it was before and `changed` lists the fields that differ, so a **Condition** on `changed` can run a workflow only when the due date moved. Label, filter and reminder events keep their data in `payload.event_data`.

ChainOS checks the signature of every request against the app's client secret. Todoist sends an event again when a delivery fails. Use `id` to skip repeats.

## Actions

Fields that take a task accept its ID or its link. Fields that take a project accept its name, its ID or its link.

### Tasks

| Node                     | What it does                                                               |
| ------------------------ | -------------------------------------------------------------------------- |
| **Create Task**          | Adds a task with a due date, priority, labels, deadline and duration.      |
| **Quick Add Task**       | Adds a task from one line of text, the way Todoist's Quick Add reads it.   |
| **Get Task**             | Reads one task that is not completed yet.                                  |
| **List Tasks**           | Finds active tasks with a Todoist filter, or by project, section or label. |
| **Update Task**          | Changes a task's name, due date, priority, labels and more.                |
| **Complete Task**        | Ticks a task off. A repeating task moves to its next date.                 |
| **Reopen Task**          | Brings a completed task back.                                              |
| **Move Task**            | Moves a task to another project or section, or under another task.         |
| **Delete Task**          | Deletes a task and its sub-tasks for good.                                 |
| **List Completed Tasks** | Reads the tasks completed in a period.                                     |

A task looks like this:

```json
{
  "id": "6XR4GqQQCW6Gv9h4",
  "content": "Buy milk",
  "description": "",
  "url": "https://app.todoist.com/app/task/6XR4GqQQCW6Gv9h4",
  "projectId": "...",
  "sectionId": null,
  "parentId": null,
  "priority": 4,
  "labels": ["errand"],
  "due": {
    "date": "2026-12-02T09:00:00Z",
    "hasTime": true,
    "text": "tomorrow at 10",
    "isRecurring": false,
    "timeZone": "Europe/Madrid",
    "language": "en"
  },
  "deadline": null,
  "duration": null,
  "isCompleted": false,
  "completedAt": null,
  "createdAt": "...",
  "updatedAt": "...",
  "creatorId": "...",
  "assigneeId": null,
  "assignerId": null
}
```

**Due** takes what you would type in Todoist, such as `tomorrow at 9am`, `next friday` or `every monday`. A date like `2026-12-31` makes an all-day task, and a time with a zone like `2026-12-31T09:00:00Z` sets an exact moment. In **Update Task**, enter `no date` to remove the due date.

**Quick Add Task** reads everything out of one line: `Call the bank tomorrow at 10 #Personal @phone p1`. It suits text that a person typed into a form or chat, or that an AI node wrote.

**List Tasks** takes a [Todoist filter](https://www.todoist.com/help/articles/introduction-to-filters-V98wIH), such as `today | overdue`, `p1 & 7 days`, `no date` or `search: invoice`. With a filter, leave **Label**, **Project**, **Section** and **Subtasks of** empty, and put them in the filter instead, such as `#Work & @errand`. Run it on a schedule to send a morning summary or to chase overdue tasks.

In **Update Task**, fields left empty stay as they are. **Labels** can add labels, remove some, replace them all or remove them all.

### Comments

| Node              | What it does                               |
| ----------------- | ------------------------------------------ |
| **Add Comment**   | Writes a comment on a task or a project.   |
| **List Comments** | Reads the comments of a task or a project. |

### Projects, sections and labels

| Node               | What it does                                            |
| ------------------ | ------------------------------------------------------- |
| **List Projects**  | Lists the projects of the account, with their IDs.      |
| **Get Project**    | Reads one project by its name, ID or link.              |
| **Create Project** | Creates a project, on its own or under another project. |
| **List Sections**  | Lists the sections of a project, or of every project.   |
| **Create Section** | Adds a section to a project.                            |
| **List Labels**    | Lists the labels of the account.                        |

## Good to know

- `priority` is the number Todoist shows: 1 is the most urgent and 4 is none.
- Tasks carry labels by name. A label that does not exist yet is added to the task anyway.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 100 by default and 1000 at most.
- A project given by name costs one more request to look it up. In a loop over many items, use the project's ID.
- A section can be given by name when the project is filled in too. Otherwise use its ID, which **List Sections** shows.
- **Get Task** and **List Tasks** only see tasks that are not completed. Use **List Completed Tasks** for the rest. Its period can span three months by completion date and six weeks by due date.
- **Assignee** takes a user ID. The trigger shows it under `initiator.id`, and a task under `assigneeId`.
- Deadlines, reminders and durations depend on your Todoist plan.
- The **Todoist app** install only receives events. It cannot run actions, so add a **Todoist account** install for those.
