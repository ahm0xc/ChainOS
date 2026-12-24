---
title: GitHub
description: Work with issues, pull requests, files, releases and Actions, and react to repository events.
---

The GitHub plugin reads and changes repositories, and starts workflows from repository events.

## Set up

A personal access token lets ChainOS act as you on the repositories you choose. A fine-grained token is the safer choice, because you pick the repositories and the permissions.

::steps

:::step{title="Start a fine-grained token"}
In GitHub, open [Settings, Developer settings, Fine-grained tokens](https://github.com/settings/personal-access-tokens/new). Enter a **Token name**, such as `ChainOS`, and choose an **Expiration**. The guide in ChainOS has a link that fills in the name, the expiration and the permissions for you.
:::

:::step{title="Choose the repositories"}
Under **Resource owner**, pick your account or the organization that owns the repositories. Under **Repository access**, choose **Only select repositories** and pick the ones your workflows use.

::::note
An organization can require an owner to approve the token before it works.
::::

:::

:::step{title="Give it permissions"}
Under **Permissions**, choose **Add permissions** and set these to **Read and write**, as the nodes you use need:

- **Issues** for the issue nodes.
- **Pull requests** for the pull request nodes.
- **Contents** for the file and release nodes, and for **Merge Pull Request**.
- **Actions** for the workflow-run nodes.
- **Webhooks** for the **GitHub Event** trigger.
:::

:::step{title="Generate and copy the token"}
Choose **Generate token** and copy it. It starts with `github_pat_`.

::::danger
GitHub shows the token only once.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **GitHub**. Paste the token into **Access token**, choose **Test**, then **Add plugin**. **Test** reports the account the token belongs to.
:::

::

::note
Prefer a classic token? Open [Settings, Developer settings, Tokens (classic)](https://github.com/settings/tokens/new), tick the **repo** scope, and add **admin:repo_hook** for the trigger. A classic token starts with `ghp_`.
::

## Trigger: GitHub Event

Starts a workflow when something happens in a repository.

ChainOS adds the webhook to the repository when you turn the workflow on, and removes it when you turn the workflow off. GitHub must be able to reach your ChainOS [public address](/self-hosted/public-address/).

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

::note
The webhook is signed with a secret made from your access token. After replacing the token, turn the workflow off and on again.
::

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
