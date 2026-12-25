---
title: Linear
description: Start workflows from issue changes, and create, update and search issues.
---

The Linear plugin starts workflows when issues change, creates and updates issues, adds comments and links, and posts project updates.

## Set up

::steps

:::step{title="Open your API keys"}
Sign in to Linear and open [Settings, Security & access](https://linear.app/settings/account/security). Find **Personal API keys**.
:::

:::step{title="Create a key"}
Choose **New API key** and enter a name, such as `ChainOS`. **Full access** works for every node. To limit the key, choose **Read** for the nodes that read, **Write** for the nodes that change things, and **Admin** for the trigger. You can also limit the key to some teams. Create the key and copy it. It starts with `lin_api_`.

::::danger
Linear shows the key only once.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Linear**. Paste the key into **API key**. Choose **Test**, then **Add plugin**. **Test** reports the person and the workspace the key belongs to.
:::

::

Everything the plugin does in Linear is done as the person who created the key. Comments and issues carry that person's name.

## Trigger: Linear Event

Starts a workflow when something changes in Linear.

ChainOS adds the webhook to the workspace when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- an API key that belongs to a workspace admin, with the **Admin** permission if you limited the key
- a [public address](/self-hosted/public-address/) that Linear can reach over HTTPS

| Field     | Options                                                                         |
| --------- | ------------------------------------------------------------------------------- |
| **Event** | See the table below.                                                            |
| **Team**  | Optional. The key, the name or the ID of a team. Empty means every public team. |

| Event                                     | Runs when                                                                 |
| ----------------------------------------- | ------------------------------------------------------------------------- |
| **Issue created**                         | A new issue is created.                                                   |
| **Issue status changed**                  | An issue moves to another status.                                         |
| **Issue completed**                       | An issue moves to a completed status.                                     |
| **Issue assigned**                        | An issue gets an assignee, or a new one.                                  |
| **Issue updated**                         | Anything about an issue changes.                                          |
| **Issue removed**                         | An issue is archived or deleted.                                          |
| **Any issue event**                       | An issue is created, updated or removed.                                  |
| **Comment added to an issue**             | Someone comments on an issue.                                             |
| **Project update posted**                 | Someone posts a status update on a project.                               |
| **Project created or changed**            | A project is created, updated or removed.                                 |
| **Issue SLA set, at risk or breached**    | The SLA of an issue changes. `action` is `set`, `highRisk` or `breached`. |
| **Issues, comments, projects and cycles** | Any of those is created, updated or removed.                              |
| **A list of event types**                 | The Linear webhook types you list, such as `IssueLabel` or `Document`.    |

```json
{
  "id": "...",
  "event": "Issue",
  "action": "update",
  "actor": { "id": "...", "name": "Jane Doe", "email": "jane@example.com", "type": "user" },
  "url": "https://linear.app/acme/issue/ENG-123/login-fails-on-safari",
  "createdAt": "...",
  "issue": {
    "id": "...",
    "identifier": "ENG-123",
    "title": "Login fails on Safari",
    "description": "...",
    "url": "...",
    "priority": 2,
    "priorityLabel": "High",
    "status": { "id": "...", "name": "In Progress", "type": "started" },
    "team": { "id": "...", "key": "ENG", "name": "Engineering" },
    "assignee": { "id": "...", "name": "Jane Doe", "email": "jane@example.com" },
    "project": { "id": "...", "name": "Mobile app" },
    "labels": ["Bug"]
  },
  "comment": null,
  "changed": ["stateId"],
  "previous": { "stateId": "..." }
}
```

`issue` is set for issue and SLA events. `comment` is set for comment events and holds `{ id, body, url, parentId, user, issue }`. For an update, `changed` lists the fields that changed, such as `stateId`, `assigneeId`, `priority` or `labelIds`, and `previous` holds their old values. `data` holds what changed as Linear sent it, which is where project and other events keep their fields. `payload` holds the full Linear payload.

Every request is checked against the signature Linear adds, so only the webhook ChainOS set up can start the workflow. Linear can deliver an event twice. Use `id` to skip repeats.

::caution
A workflow that changes the issue that started it can start itself again. Pick a narrow event such as **Issue created** or **Issue status changed**, or stop early with an **If** node.
::

## Actions

| Node                    | What it does                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------- |
| **Create Issue**        | Creates an issue with a status, an assignee, a priority, labels, a project and more.   |
| **Update Issue**        | Changes the status, assignee, priority, labels, project, due date or text of an issue. |
| **Get Issue**           | Reads one issue.                                                                       |
| **Find Issues**         | Searches issues by team, state, assignee, label, project, cycle, text and date.        |
| **Archive Issue**       | Archives an issue, or moves it to the trash.                                           |
| **Add Comment**         | Comments on an issue, or replies in a thread.                                          |
| **List Comments**       | Reads the comments of an issue, oldest first.                                          |
| **Add Link to Issue**   | Attaches a link, such as a pull request or a support ticket.                           |
| **List Projects**       | Lists projects with their status, health and progress.                                 |
| **Post Project Update** | Posts a status update on a project and sets its health.                                |
| **List Teams**          | Lists teams with the statuses of each.                                                 |
| **List Members**        | Lists the people of the workspace or of a team.                                        |
| **List Labels**         | Lists the issue labels of the workspace or of a team.                                  |
| **GraphQL Request**     | Runs any query or mutation of the Linear API.                                          |

## Names instead of IDs

The nodes take the names you see in Linear, so a workflow rarely needs an ID.

| Field        | Accepts                                                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Issue**    | An identifier such as `ENG-123`, the link of the issue, or its ID. Text that holds an identifier works too, such as the branch name `jane/eng-123-fix-login`. |
| **Team**     | The key such as `ENG`, the name, or the ID.                                                                                                                   |
| **Status**   | The name of a status of the team, such as `In Progress`.                                                                                                      |
| **Assignee** | An email address, a full name, `me`, or a user ID.                                                                                                            |
| **Labels**   | Label names, one per line. A list from an earlier node works too.                                                                                             |
| **Project**  | The name or the ID of a project.                                                                                                                              |
| **Priority** | `Urgent`, `High`, `Medium`, `Low` or `None`, or the numbers 1 to 4 and 0.                                                                                     |

Capital letters do not matter. When a name does not match, the error says so. For a status it also lists the statuses the team has. When a team, member or project name matches more than one, the node fails and lists the matches. A team key or an email address settles it.

## Good to know

- **Update Issue** changes only the fields you fill in. Enter `none` in **Assignee**, **Project** or **Due date** to clear it.
- **Add labels** keeps the labels an issue already has. A label belongs to the workspace or to one team, and an issue can only use the labels of its own team and of the workspace.
- **Find Issues** matches every filter you fill in. **Created after** and **Updated after** take a date, or a duration such as `-P7D` for the last seven days.
- **Filter (JSON)** in **Find Issues** takes a [Linear filter](https://linear.app/developers/filtering) for anything the fields do not cover, such as `{ "dueDate": { "lt": "P1W" } }` for issues due within a week.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 50 by default and 1000 at most.
- Descriptions, comments and project updates are Markdown. The link of a person or an issue in the text becomes a mention.
- **Add Link to Issue** updates the link when the same address is already on the issue, so the **Subtitle** can carry a status that changes.
- **Reply to** in **Add Comment** takes the ID of the first comment of a thread. After the trigger, use `{{ trigger.comment.parentId ?? trigger.comment.id }}`.
- **Archive Issue** with **Move the issue to the trash** deletes the issue for good after 30 days. It can be restored in Linear until then.
- Linear allows 2,500 requests an hour for each person. When the limit is reached, the node fails and says when to try again.
- After replacing the API key, turn workflows with the trigger off and on again.
