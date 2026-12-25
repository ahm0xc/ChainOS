---
title: Connect an agent
description: Let Claude Code, Codex, opencode, Cursor or any MCP client build and run your workflows.
---

ChainOS runs an MCP server. A coding agent that connects to it can build, publish and run workflows in your account, using the same workflows you see in the editor.

The server is at your ChainOS address followed by `/mcp`:

```text
http://localhost:5690/mcp
```

The **Connect** page in the sidebar shows these commands with your own address filled in.

## Add the server

::tabs

:::tab{label="Claude Code"}
```sh
claude mcp add --transport http chainos http://localhost:5690/mcp
```

Then use `/mcp` in Claude Code to sign in.
:::

:::tab{label="Codex"}
```sh
codex mcp add chainos --url http://localhost:5690/mcp
```

Then run `codex mcp login chainos` to sign in.
:::

:::tab{label="opencode"}
Put this in `opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "chainos": { "type": "remote", "url": "http://localhost:5690/mcp" }
    }
  }
}
```

Then run `opencode mcp auth chainos`.
:::

:::tab{label="Cursor"}
Put this in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "chainos": { "url": "http://localhost:5690/mcp" }
  }
}
```

Then press **Connect** next to chainos in Cursor's settings.
:::

:::tab{label="Other apps"}
Add a remote MCP server with the URL above. The app opens ChainOS in your browser so you can sign in and allow it.
:::

::

## Allow access

Signing in opens a ChainOS page that asks what the app may do. Untick anything you do not want to allow, then choose **Allow**.

| Permission                              | What it allows                                                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **See your work**                       | Read projects, workflows, runs, usage, settings, stored data, installed plugins and the names of secrets.                                       |
| **Change your work**                    | Create and edit projects and workflows, stored data and settings, move things to the trash and delete trashed things for good.                  |
| **Run workflows**                       | Start and stop runs, publish workflows and turn them on or off.                                                                                 |
| **Manage secrets and plugins**          | Add, replace and delete secrets, and install, change and remove plugins.                                                                        |
| **Share workflows as public templates** | Create templates, update them and their public details, change sharing and listing, export files and delete templates. Off unless you allow it. |

**See your work** is always included. An app only gets the tools of the permissions you allow.

::note
Access covers every project in your account. It cannot be limited to one project.
::

## What an agent cannot do

- **Read saved values.** A secret or plugin credential can never be read back, by an agent or by you.
- **Delete for good.** An agent can move projects and workflows to the trash and restore them. Only you can empty the trash.
- **Sign in with Google.** Plugins that connect through Google, such as Gmail, have to be installed in the app.

## Ask for a workflow

Once connected, describe what you want in plain words:

```text
Build a ChainOS workflow that runs every weekday at 9 am, fetches open issues
from the GitHub API for ahm0xc/ChainOS, and posts a summary to Discord.
```

The agent looks up the nodes available in your project, builds a draft, runs it and shows you the result. Nothing goes live until the workflow is published and turned on.

The server also offers a prompt named `build_workflow`, which takes a goal and gives the agent a good starting plan.

## See what an agent did

Open **Settings** in the sidebar. With **Keep an activity log** on, the **App activity** card lists each action an app took: what it did, in which project, when, and whether it failed. Secret values are left out of the log.

## Disconnect an app

Open **Connect** in the sidebar. **Connected apps** lists each app with its permissions and when it was last used. **Disconnect** ends its access straight away.
