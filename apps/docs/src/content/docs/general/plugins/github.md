---
title: GitHub
description: Work with issues, pull requests, files, releases and Actions, and react to repository events.
---

The GitHub plugin reads and changes repositories, and starts workflows from repository events.

## Install

| Install            | Field            | Where to find it                                                                 |
| ------------------ | ---------------- | -------------------------------------------------------------------------------- |
| **GitHub account** | **Access token** | In GitHub, under Settings, then Developer settings, then Personal access tokens. |

Give the token the access your nodes need:

- **Fine-grained token**: read and write on Issues, Pull requests, Contents and Actions, as needed. Add Webhooks for the trigger.
- **Classic token**: the `repo` scope. Add `admin:repo_hook` for the trigger.

## Trigger: GitHub Event

Starts a workflow when something happens in a repository.

ChainOS adds the webhook to the repository when you turn the workflow on, and removes it when you turn the workflow off. GitHub must be able to reach your ChainOS [public address](/docs/self-hosted/public-address/).

| Field                  | Notes                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **Repository**         | As `owner/name`, or a link to the repository.                                                                      |
| **Events**             | Every event, Pushes, Pull requests and reviews, Issues and comments, Releases, Workflow runs, or a list of events. |
| **Only these actions** | Narrows an event to actions such as `opened` or `closed`.                                                          |

```json
{
  "event": "issues",
  "action": "opened",
  "id": "...",
  "repository": "owner/name",
  "sender": "octocat",
  "data": {},
  "payload": {}
}
```

GitHub can deliver an event twice. Use `id` to skip repeats.

:::note
The webhook is signed with a secret made from your access token. After replacing the token, turn the workflow off and on again.
:::

## Actions

Every action takes a **Repository**, as `owner/name` or a link.

### Issues

| Node              | What it does                                                      |
| ----------------- | ----------------------------------------------------------------- |
| **Get Issue**     | Reads one issue.                                                  |
| **Find Issues**   | Searches issues. Pull requests are left out.                      |
| **Create Issue**  | Opens an issue.                                                   |
| **Update Issue**  | Changes an issue. Labels and assignees replace the existing ones. |
| **Add Labels**    | Adds labels, creating any that do not exist.                      |
| **Remove Label**  | Removes one label.                                                |
| **Add Comment**   | Comments on an issue or pull request.                             |
| **List Comments** | Lists comments, oldest first. Code review comments are left out.  |

### Pull requests

| Node                    | What it does                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| **Get Pull Request**    | Reads one pull request.                                                  |
| **Find Pull Requests**  | Searches pull requests.                                                  |
| **Create Pull Request** | Opens a pull request.                                                    |
| **Update Pull Request** | Changes a pull request.                                                  |
| **List Changed Files**  | Lists the files a pull request changes.                                  |
| **Request Reviewers**   | Asks people to review.                                                   |
| **Review Pull Request** | Comments, approves or requests changes.                                  |
| **Merge Pull Request**  | Merges with a merge commit, a squash or a rebase. This cannot be undone. |

### Repository and files

| Node               | What it does                                                |
| ------------------ | ----------------------------------------------------------- |
| **Get Repository** | Reads a repository's details.                               |
| **List Branches**  | Lists branches.                                             |
| **List Commits**   | Lists commits.                                              |
| **Get File**       | Reads a text file of up to 1 MB.                            |
| **Write File**     | Creates or replaces a whole file with a commit, up to 1 MB. |
| **List Releases**  | Lists releases.                                             |
| **Create Release** | Publishes a release.                                        |

### Actions

| Node                    | What it does                                                             |
| ----------------------- | ------------------------------------------------------------------------ |
| **Run Workflow**        | Starts a GitHub Actions workflow that has a `workflow_dispatch` trigger. |
| **List Workflow Runs**  | Lists workflow runs.                                                     |
| **Get Workflow Run**    | Reads one run.                                                           |
| **Re-run Workflow Run** | Runs a workflow run again, or only its failed jobs.                      |
| **Cancel Workflow Run** | Cancels a run in progress.                                               |

## Good to know

- List nodes return `count`, `hasMore` and `items`. **Most results** is 50 by default and 1000 at most.
- **Run Workflow** starts the run but does not return it. Follow up with **List Workflow Runs**.
- An author cannot approve their own pull request.
- There are no nodes that delete things.
