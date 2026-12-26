---
title: ClickUp
description: Create, find and update tasks, comment on them, set custom fields, and start workflows when tasks change.
---

The ClickUp plugin creates and changes tasks, comments and custom field values in ClickUp, reads Workspaces, spaces, folders and lists, and starts workflows when something happens to a task.

## Set up

::steps

:::step{title="Create an API token"}
In ClickUp, click your avatar, choose **Settings**, then **Apps** in the sidebar. You can also open [app.clickup.com/settings/apps](https://app.clickup.com/settings/apps). Under **API Token**, choose **Generate** and copy the token. It starts with `pk_`.

::::caution
The token can read and change everything you can in every Workspace you belong to. Treat it like a password.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **ClickUp**. Paste the token into **API token**, choose **Test**, then **Add plugin**. **Test** reports the person the token belongs to.
:::

::

Everything the plugin does in ClickUp is done as the person who created the token. Tasks and comments carry that person's name.

## Trigger: ClickUp Event

Starts a workflow when something changes in ClickUp.

ChainOS adds the webhook to the Workspace when you turn the workflow on, and removes it when you turn the workflow off. ClickUp must be able to reach your ChainOS [public address](/self-hosted/public-address/) over HTTPS.

| Field                            | Notes                                                                              |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| **Event**                        | See the table below.                                                               |
| **Only when the status becomes** | For **Task status changed**. The name of a status, or several separated by commas. |
| **Workspace**                    | The name or the ID of the Workspace. Leave empty when the token reaches only one.  |
| **Watch**                        | The whole Workspace, or one space, folder, list or task.                           |
| **Space, folder, list or task**  | The ID or the link of what to watch.                                               |

| Event                          | Runs when                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------- |
| **Task created**               | A task is created.                                                                |
| **Task updated**               | Anything about a task changes, comments and status changes included.              |
| **Task status changed**        | A task moves to another status.                                                   |
| **Task assignees changed**     | Someone is assigned to a task or taken off it.                                    |
| **Task due date changed**      | The due date of a task is set, moved or removed.                                  |
| **Task moved to another list** | A task moves to another list.                                                     |
| **Task deleted**               | A task is deleted.                                                                |
| **Comment posted on a task**   | Someone comments on a task.                                                       |
| **Any task event**             | Any of the above, and changes to priority, tags, time estimates and time tracked. |
| **A list of events**           | The ClickUp webhook events you name, one on each line.                            |

A list of events takes ClickUp's own names, such as `taskPriorityUpdated`, `taskTagUpdated`, `listCreated`, `folderUpdated`, `spaceDeleted` or `goalCreated`. Use `*` for every event.

```json
{
  "id": "2800763136717140857",
  "event": "taskStatusUpdated",
  "taskId": "86a1b2c3d",
  "listId": null,
  "folderId": null,
  "spaceId": null,
  "webhookId": "...",
  "user": { "id": "183", "name": "Ada Lovelace", "email": "ada@example.com" },
  "at": "2026-12-01T09:30:00.000Z",
  "changes": [
    {
      "id": "2800763136717140857",
      "field": "status",
      "before": { "status": "to do", "type": "open" },
      "after": { "status": "in progress", "type": "custom" },
      "at": "2026-12-01T09:30:00.000Z"
    }
  ],
  "status": { "from": "to do", "to": "in progress", "type": "custom" },
  "comment": null,
  "payload": {}
}
```

ClickUp sends the ID of the task and what changed, but not the task itself. Add a **Get Task** node with `taskId` to read the task. A deleted task can no longer be read.

`changes` lists what changed as ClickUp recorded it. `field` is a name such as `status`, `assignee_add`, `due_date`, `priority`, `content` or `comment`. `status` is set when the status changed. `comment` is set for comment events and holds the comment's `id`, `text` and `author`.

For a change that has an event of its own, ClickUp also sends **Task updated**. With **Any task event** or a list of events, the workflow runs once for such a change and `event` is the more exact name when ChainOS can tell the two apart.

ChainOS checks the signature of every request against the secret ClickUp gave the webhook. ClickUp sends an event again when a delivery fails, and ChainOS skips the repeat.

::note
ClickUp stops a webhook that keeps failing. If events stop arriving, turn the workflow off and on again. Do the same after you replace the API token.
::

A workflow that changes the task that started it can start itself again. Pick a narrow event, such as **Task created**, or stop early with a **Condition** node.

## Actions

Fields that take a task accept its ID, its custom ID such as `DEV-42`, or its link. Fields that take a space, a folder or a list accept the ID or the link. Fields that take people accept email addresses, names, user IDs or `me`.

### Tasks

| Node                 | What it does                                                                    |
| -------------------- | ------------------------------------------------------------------------------- |
| **Create Task**      | Adds a task to a list, with a status, assignees, dates, tags and custom fields. |
| **Get Task**         | Reads one task with its status, assignees, dates and custom fields.             |
| **List Tasks**       | Reads the tasks of a list, filtered by status, assignee, tag or date.           |
| **Search Tasks**     | Finds tasks across a Workspace by text, space, folder, list, status and more.   |
| **Update Task**      | Changes a task's name, description, status, priority, dates and assignees.      |
| **Set Task Status**  | Moves a task to another status.                                                 |
| **Assign Task**      | Adds people to a task's assignees, or takes them off.                           |
| **Change Task Tags** | Adds tags to a task, or takes tags off it.                                      |
| **Delete Task**      | Deletes a task. ClickUp moves it to the trash.                                  |

A task looks like this:

```json
{
  "id": "86a1b2c3d",
  "customId": null,
  "name": "Write the release notes",
  "description": "Cover the new plugins.",
  "markdownDescription": null,
  "url": "https://app.clickup.com/t/86a1b2c3d",
  "status": { "name": "in progress", "type": "custom", "color": "#4194f6" },
  "priority": "high",
  "isClosed": false,
  "isArchived": false,
  "assignees": [{ "id": "183", "name": "Ada Lovelace", "email": "ada@example.com" }],
  "creator": { "id": "183", "name": "Ada Lovelace", "email": "ada@example.com" },
  "tags": ["release"],
  "dueDate": "2026-12-04T09:00:00.000Z",
  "startDate": null,
  "createdAt": "...",
  "updatedAt": "...",
  "closedAt": null,
  "doneAt": null,
  "timeEstimateMinutes": 90,
  "timeSpentMinutes": 0,
  "points": null,
  "parentId": null,
  "listId": "901234567",
  "listName": "Launch",
  "folderId": "90123456",
  "spaceId": "9012345",
  "workspaceId": "9012345678",
  "customFields": [{ "id": "...", "name": "Stage", "type": "drop_down", "value": "Review" }],
  "fields": { "Stage": "Review" },
  "subtaskIds": []
}
```

Dates take a day like `2026-12-31` or a time with a zone like `2026-12-31T09:00:00Z`. In **Update Task**, fields left empty stay as they are, and `none` in **Due date**, **Start date** or **Time estimate** clears it.

**Status** takes the name of a status of the task's list, as ClickUp shows it. **Get List** lists them under `statuses`.

**Custom fields** in **Create Task** takes JSON with field names or IDs and their values, such as `{ "Stage": "Review", "Budget": 1200 }`. Values are written the way you would read them: a dropdown takes the name of an option, labels a list of names, a date a date, a checkbox `true` or `false`, and people a list of user IDs. On a task, `fields` holds the values by field name, so `fields.Stage` reads one.

**Search Tasks** looks through a whole Workspace. ClickUp applies the space, folder, list, status, assignee, tag and date filters, and ChainOS then keeps the tasks whose name or description holds **Text**. Narrow a large Workspace with a space, a list or a date. Closed tasks and subtasks are left out unless you include them.

With custom task IDs, ClickUp needs to know the Workspace. Paste the task's link, or use the plain ID, when the token reaches more than one Workspace.

### Comments

| Node               | What it does                                             |
| ------------------ | -------------------------------------------------------- |
| **Add Comment**    | Posts a comment on a task, and can assign it to someone. |
| **List Comments**  | Reads the comments on a task, newest first.              |
| **Delete Comment** | Deletes a comment.                                       |

### Custom fields

| Node                   | What it does                                                          |
| ---------------------- | --------------------------------------------------------------------- |
| **Set Custom Field**   | Fills in or clears one custom field of a task, by name or ID.         |
| **List Custom Fields** | Reads the custom fields tasks in a list can have, with their options. |

**Set Custom Field** reads the task first to find the field and its options, so it makes two requests. ClickUp limits how often a Free Forever Workspace can set custom fields.

### Workspaces, spaces, folders and lists

| Node                | What it does                                                                |
| ------------------- | --------------------------------------------------------------------------- |
| **List Workspaces** | Lists the Workspaces the token reaches.                                     |
| **List Members**    | Lists the people in a Workspace, with their user IDs.                       |
| **List Spaces**     | Lists the spaces of a Workspace.                                            |
| **Get Space**       | Reads one space with its statuses.                                          |
| **List Folders**    | Lists the folders of a space, with the lists in each.                       |
| **Get Folder**      | Reads one folder with its lists.                                            |
| **List Lists**      | Lists the lists of a folder, or the lists of a space that are in no folder. |
| **Get List**        | Reads one list with the statuses its tasks can have.                        |

ClickUp calls a Workspace a `team` in its API. Nodes that take a **Workspace** accept its name or ID, and need neither when the token reaches only one.

## Limits

ClickUp allows 100 requests a minute for each token on most plans, and more on Business Plus and Enterprise. ChainOS waits and tries again when the limit resets within a few seconds, and fails the node otherwise. List nodes return up to 1000 results.
