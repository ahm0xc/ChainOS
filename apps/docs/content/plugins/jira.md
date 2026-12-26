---
title: Jira
description: Start workflows from issue changes, and create, update, move and search issues in Jira Cloud.
---

The Jira plugin starts workflows when issues and comments change, creates and updates issues, moves them through their workflow, and reads projects and people. It works with Jira Cloud sites, which have an address such as `acme.atlassian.net`.

## Set up

::steps

:::step{title="Create an API token"}
Sign in to the Atlassian account the workflow should act as and open [API tokens](https://id.atlassian.com/manage-profile/security/api-tokens). Choose **Create API token**, enter a name, such as `ChainOS`, pick an expiry date and create it. Copy the token.

::::danger
Atlassian shows the token only once.
::::

::::caution
Use the plain **Create API token** button. A token made with **Create API token with scopes** does not work with the address of your site.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Jira**. Fill in the fields below. Choose **Test**, then **Add plugin**. **Test** reports the site and the person the token belongs to.

| Field             | What to enter                                               |
| ----------------- | ----------------------------------------------------------- |
| **Site address**  | The address you open Jira at, such as `acme.atlassian.net`. |
| **Email address** | The email address of the Atlassian account.                 |
| **API token**     | The token you copied.                                       |

:::

::

Everything the plugin does in Jira is done as that account, with the permissions it has in each project. Comments and issues carry its name. An API token expires on the date you picked, a year later at most, so replace it in the plugin before then.

## Trigger: Jira Event

Starts a workflow when an issue or a comment changes in Jira.

ChainOS adds the webhook to the Jira site when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- an API token of an account that is a Jira admin, which means it has the **Administer Jira** permission
- a [public address](/self-hosted/public-address/) that Jira can reach over HTTPS

| Field            | Options                                                                                   |
| ---------------- | ----------------------------------------------------------------------------------------- |
| **Event**        | See the table below.                                                                      |
| **Projects**     | Optional. One project key per line. Empty means every project.                            |
| **Filter (JQL)** | Optional. Only issues that match this JQL, such as `issuetype = Bug`, start the workflow. |

| Event                          | Runs when                                |
| ------------------------------ | ---------------------------------------- |
| **Issue created**              | A new issue is created.                  |
| **Issue updated**              | Anything about an issue changes.         |
| **Issue status changed**       | An issue moves to another status.        |
| **Issue assigned**             | An issue gets an assignee, or a new one. |
| **Issue deleted**              | An issue is deleted.                     |
| **Any issue event**            | An issue is created, updated or deleted. |
| **Comment added to an issue**  | Someone comments on an issue.            |
| **Comment updated**            | Someone edits a comment.                 |
| **Comment deleted**            | Someone deletes a comment.               |
| **Any issue or comment event** | Any of the above.                        |

```json
{
  "id": "...",
  "event": "jira:issue_updated",
  "action": "updated",
  "type": "issue_generic",
  "actor": { "accountId": "...", "name": "Jane Doe", "email": "jane@example.com" },
  "issue": {
    "id": "10042",
    "key": "ENG-123",
    "url": "https://acme.atlassian.net/browse/ENG-123",
    "summary": "Login fails on Safari",
    "description": "...",
    "type": { "id": "10002", "name": "Bug", "isSubtask": false },
    "status": { "id": "10001", "name": "In Progress", "category": "indeterminate" },
    "priority": { "id": "2", "name": "High" },
    "project": { "id": "10000", "key": "ENG", "name": "Engineering" },
    "assignee": { "accountId": "...", "name": "Jane Doe", "email": "jane@example.com" },
    "labels": ["bug"]
  },
  "comment": null,
  "changed": ["status"],
  "changes": [
    {
      "field": "status",
      "from": "10000",
      "fromText": "To Do",
      "to": "10001",
      "toText": "In Progress"
    }
  ],
  "createdAt": "..."
}
```

`event` is the Jira webhook event, such as `jira:issue_created`, `jira:issue_updated` or `comment_created`. `comment` is set for comment events and holds `{ id, body, url, issueKey, author, updatedBy, isInternal, createdAt, updatedAt }`. For a comment event Jira sends only part of the issue, so read it with **Get Issue** when you need the rest. For an update, `changed` lists the fields that changed, such as `status`, `assignee` or `priority`, and `changes` holds the old and the new value of each. `payload` holds the full Jira payload.

Every request is checked against the signature Jira adds, so only the webhook ChainOS set up can start the workflow. Jira sends a delivery again when it fails, up to five times. A repeat carries the same `id` and starts no second run.

::caution
A workflow that changes the issue that started it can start itself again. Pick a narrow event such as **Issue created** or **Issue status changed**, or stop early with an **If** node.
::

## Actions

| Node                 | What it does                                                                      |
| -------------------- | --------------------------------------------------------------------------------- |
| **Create Issue**     | Creates an issue with a type, an assignee, a priority, labels, a parent and more. |
| **Get Issue**        | Reads one issue.                                                                  |
| **Update Issue**     | Changes the summary, description, type, assignee, priority, labels or due date.   |
| **Transition Issue** | Moves an issue to another status, such as **Done**, with an optional comment.     |
| **List Transitions** | Lists the statuses an issue can move to from where it is now.                     |
| **Assign Issue**     | Assigns an issue to a person, or unassigns it.                                    |
| **Delete Issue**     | Deletes an issue for good.                                                        |
| **Search Issues**    | Finds issues with a JQL query.                                                    |
| **Add Comment**      | Comments on an issue.                                                             |
| **List Comments**    | Reads the comments of an issue, oldest or newest first.                           |
| **Update Comment**   | Replaces the text of a comment.                                                   |
| **Delete Comment**   | Deletes a comment.                                                                |
| **List Projects**    | Lists the projects of the site, or searches them by name or key.                  |
| **Get Project**      | Reads one project with its issue types.                                           |
| **Find Users**       | Searches the people of the site, or the people who can be assigned in a project.  |
| **Get User**         | Reads one person by name, email address or account ID.                            |
| **API Request**      | Calls any endpoint of the Jira REST API.                                          |

## Names instead of IDs

The nodes take the names you see in Jira, so a workflow rarely needs an ID.

| Field          | Accepts                                                                                                                                  |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Issue**      | A key such as `ENG-123`, the link of the issue, or its ID. Text that holds a key works too, such as the branch name `eng-123-fix-login`. |
| **Project**    | The key such as `ENG`, or the ID.                                                                                                        |
| **Issue type** | The name, such as `Task`, `Bug`, `Story` or `Epic`, or the ID.                                                                           |
| **Status**     | The name of the status to move to, such as `Done`, or the name of the transition that leads there.                                       |
| **Assignee**   | A full name, an email address, `me`, or an account ID.                                                                                   |
| **Priority**   | The name, such as `High`, or the ID.                                                                                                     |
| **Labels**     | Labels, one per line. A list from an earlier node works too.                                                                             |

Jira only finds a person by email address when that person shows the address on their profile. A full name or the account ID always works. When a name matches more than one person, the node fails and lists the matches.

## Good to know

- **Update Issue** changes only the fields you fill in. Enter `none` in **Assignee** or **Due date** to clear it. It does not change the status. Use **Transition Issue** for that.
- An issue can only move where the workflow of its project allows from its current status. When **Transition Issue** cannot reach a status, the error lists the statuses it can reach.
- **Resolution** and **Other fields (JSON)** in **Transition Issue** only work when the transition shows those fields on its screen in Jira.
- Descriptions and comments are sent as plain text, one paragraph for each block of lines. For headings, lists, links and mentions, enter an [Atlassian Document](https://developer.atlassian.com/cloud/jira/platform/apis/document/structure/) as JSON instead. What the nodes return is plain text.
- **Other fields (JSON)** sets anything the fields do not cover, such as `{ "customfield_10016": 3 }` for story points. **More fields** in **Get Issue** and **Search Issues** reads such fields, and they come back under `fields`. The ID of a custom field is in its address in the Jira field settings.
- **Search Issues** takes [JQL](https://support.atlassian.com/jira-service-management-cloud/docs/use-advanced-search-with-jira-query-language-jql/), such as `project = ENG AND status != Done ORDER BY created DESC`. Jira refuses a query that does not narrow the search, so name a project, an assignee or a date.
- **Add labels** keeps the labels an issue already has. A label cannot contain spaces.
- A sub-task needs a **Parent issue**. In a team-managed project, **Parent issue** also puts an issue under an epic.
- **Delete Issue** cannot be undone. An issue with sub-tasks is only deleted when **Sub-tasks** is set to delete them too.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 50 by default and 1000 at most.
- **API Request** covers the rest of the [Jira REST API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/intro/), such as worklogs, watchers, issue links and versions. The path starts with `/rest/`.
- When Jira is rate limiting, the node waits a moment and tries again, then fails if the limit still holds.
- After replacing the API token, turn workflows with the trigger off and on again.
