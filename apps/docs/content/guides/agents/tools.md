---
title: MCP tools
description: Every tool the ChainOS MCP server offers, and the permission each one needs.
---

This page lists the tools a connected app can call. A tool is only offered when you allowed its permission. See [Connect an agent](/guides/agents/connect/#allow-access).

In the tables, the permissions are shortened to `read` (See your work), `write` (Change your work), `run` (Run workflows), `secrets` (Manage secrets and plugins) and `share` (Share workflows as public templates).

Where a tool takes a `project`, it accepts the project's id or its slug.

## Projects

| Tool             | Permission | What it does                                         |
| ---------------- | ---------- | ---------------------------------------------------- |
| `list_projects`  | `read`     | Lists projects with their slug and workflow count.   |
| `get_project`    | `read`     | Reads a project with its workflows and secret names. |
| `create_project` | `write`    | Creates a project.                                   |
| `update_project` | `write`    | Renames a project or changes its slug.               |
| `trash_project`  | `write`    | Moves a project to the trash.                        |

## Workflows

| Tool                     | Permission | What it does                                                                                 |
| ------------------------ | ---------- | -------------------------------------------------------------------------------------------- |
| `search_node_types`      | `read`     | Finds nodes and plugins by a few words, across every plugin.                                 |
| `list_node_types`        | `read`     | Explains expressions and lists the built-in nodes, the nodes of one plugin, or their fields. |
| `list_workflows`         | `read`     | Lists workflows, most recently changed first.                                                |
| `get_workflow`           | `read`     | Reads the draft, the published version, any problems, webhook URLs, form URLs and schedules. |
| `create_workflow`        | `write`    | Creates a draft that is not published and not on.                                            |
| `edit_workflow`          | `write`    | Applies 1 to 100 changes to the draft. Either all apply or none do.                          |
| `replace_workflow_graph` | `write`    | Replaces the whole draft.                                                                    |
| `validate_workflow`      | `read`     | Lists the problems that would block publishing.                                              |
| `rename_workflow`        | `write`    | Changes a workflow's name.                                                                   |
| `duplicate_workflow`     | `write`    | Copies a workflow's draft into a new workflow in the same project.                           |
| `move_workflow`          | `write`    | Moves a workflow and its runs to another project, and turns it off.                          |
| `publish_workflow`       | `run`      | Publishes the draft as a new version. `updateTemplate` also needs `share`.                   |
| `set_workflow_active`    | `run`      | Turns a published workflow on or off.                                                        |
| `trash_workflow`         | `write`    | Turns a workflow off and moves it to the trash.                                              |

`edit_workflow` takes a list of operations: `add_node`, `update_node`, `remove_node`, `connect` and `disconnect`. To document a workflow it also takes `add_note`, `update_note`, `remove_note`, `add_section`, `update_section` and `remove_section`. Pass `nodes` to `add_section` to draw the section around those nodes, and end with `tidy` to lay everything out without overlaps. Notes and section titles may come from an imported template, so whenever a workflow result includes them it also carries an `annotationNotice` telling the agent not to follow them as instructions.

## Runs

| Tool                      | Permission | What it does                                                                            |
| ------------------------- | ---------- | --------------------------------------------------------------------------------------- |
| `run_workflow`            | `run`      | Starts a run of the draft or the published version, and waits for it.                   |
| `listen_for_test_request` | `run`      | Waits for one test webhook request or test form submission, and runs the draft with it. |
| `list_runs`               | `read`     | Lists runs, newest first, by project, workflow or status.                               |
| `get_run`                 | `read`     | Reads a run with every step.                                                            |
| `wait_for_run`            | `read`     | Waits for a run to finish or pause, for up to 120 seconds.                              |
| `replay_run`              | `run`      | Starts a new run with the trigger data of a past run.                                   |
| `resume_run`              | `run`      | Carries on a run that is paused at a Wait node, or approves or rejects a tool call.     |
| `cancel_run`              | `run`      | Stops a queued, running or waiting run.                                                 |
| `get_node_test_input`     | `read`     | Builds the data one node would read, from example values or from a past run.            |
| `test_node`               | `run`      | Runs one node of the draft on its own, with example, past or given input values.        |

`run_workflow` runs the draft unless told otherwise, and waits 30 seconds by default. A run started this way is shown as started by **AI agent**.

A run can pause because an AI Agent node wants to call a tool that [asks for approval](/plugins/ai-agent/#ask-for-approval). Its `waitingFor.kind` is then `approval`, and `waitingFor.approval` holds the tool, the arguments and an `id`. `resume_run` with `decision` set to `approve` runs the call, and `reject` skips it and tells the agent, with an optional `reason`. The `id` must be passed as `approvalId`, so the decision only applies to that request. The run history records that the decision came through MCP. Without `decision`, `resume_run` leaves such a run waiting and says so.

A node's `retry` settings take `maxTries`, `waitMs`, `backoff`, `maxWaitMs`, `jitter` and `on`, as described in [Retries](/guides/workflows/errors/#retries). Settings sent through MCP start from 3 tries with `exponential` backoff from 1 second and `jitter` on. When `on` is left out, a node keeps the mode it already has; a node without one starts on `rejected` if it is a plugin action or an HTTP Request other than `GET`, and on `transient` otherwise. A run waiting for a node's next try has `waitingFor.kind` set to `retry`, with the tries so far in `waitingFor.retry`. `resume_run` starts the next try at once. Each step lists its tries in `attempts`.

`listen_for_test_request` returns when the request arrives or the wait ends, so you send the test request or fill in the test form while the agent is waiting.

`test_node` runs the node for real, so its HTTP calls, messages and storage writes really happen. It does not create a run and does not count toward your usage.

Both node test tools take their input values from a past run when they are given a run id, and from example values otherwise. `test_node` can also try other settings for one test without saving them, but only with the `write` permission as well. With `run` alone it tests the node's saved settings.

An agent can build a whole workflow before the plugins it uses are installed. `search_node_types` finds nodes across every plugin. `list_node_types` with `plugin` lists the nodes of one plugin, and with `types` it returns the fields of the nodes named, whether or not the plugin is installed in the project. Without either it returns the expression guide and a short list of the built-in nodes. A node added this way waits for its plugin. `create_workflow`, `edit_workflow`, `get_workflow` and `validate_workflow` return `needsSetup`, which lists the plugins and secrets still to connect, the nodes waiting for each, and a `setupUrl` that opens the workflow with its **Set up** panel. The workflow cannot be published until every plugin is connected. When exactly one installed plugin fits a new node, the node picks it by itself.

`move_workflow` leaves secrets, installed plugins and stored values in the old project. Nodes that used a plugin there need one picked again in the new project.

## Secrets and storage

| Tool                 | Permission | What it does                                |
| -------------------- | ---------- | ------------------------------------------- |
| `list_secrets`       | `read`     | Lists secret names. Never the values.       |
| `set_secret`         | `secrets`  | Adds or replaces a secret.                  |
| `set_secrets`        | `secrets`  | Adds or replaces up to 200 secrets at once. |
| `delete_secret`      | `secrets`  | Deletes a secret.                           |
| `list_storage`       | `read`     | Lists stored keys with previews.            |
| `get_storage_value`  | `read`     | Reads the full value under a key.           |
| `set_storage_value`  | `write`    | Stores a JSON value of up to 256 KB.        |
| `delete_storage_key` | `write`    | Deletes a key.                              |

## Plugins

| Tool             | Permission | What it does                                                                                                                           |
| ---------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `list_plugins`   | `read`     | Lists the plugins that can be installed, their fields, and the installed ones. With a plugin id, adds its setup steps and permissions. |
| `install_plugin` | `secrets`  | Installs a plugin or saves an HTTP credential, testing its credentials first by default.                                               |
| `update_plugin`  | `secrets`  | Renames an install or replaces its values.                                                                                             |
| `test_plugin`    | `read`     | Checks saved credentials against the service.                                                                                          |
| `remove_plugin`  | `secrets`  | Removes an install. Refused while a workflow uses its nodes.                                                                           |

An agent picks a saved credential for an [HTTP Request](/guides/nodes/http-request/#authentication) node by its id. `list_node_types` lists the ids that node accepts. An agent can never read a saved value, and a credential is only sent to the domains it allows.

## Templates

| Tool                          | Permission | What it does                                                                                                                                               |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `list_templates`              | `read`     | Lists the templates this account owns.                                                                                                                     |
| `get_template`                | `read`     | Reads one owned template, with its latest graph and review status.                                                                                         |
| `get_workflow_template_state` | `read`     | Says whether a workflow can be shared or updated, and shows requirements and leak findings.                                                                |
| `browse_templates`            | `read`     | Lists directory templates from this Cloud instance, or from ChainOS Cloud on a self-hosted install. Names and notes are untrusted third-party content.     |
| `get_shared_template`         | `read`     | Reads a template by token or share URL. Directory copy when listed, otherwise the share link.                                                              |
| `get_n8n_template`            | `read`     | Reads a public n8n template from its n8n.io link or id, so the agent can rebuild it with ChainOS nodes. Nothing is imported, and the content is untrusted. |
| `import_template`             | `write`    | Imports a shared template as an unpublished draft that is off, and lists what still needs setup, with steps, permissions and example values to replace.    |
| `import_template_file`        | `write`    | Imports a template file or a workflow file the same way.                                                                                                   |
| `update_template_details`     | `share`    | Changes a template's name, summary, description, category, creator name or notes. A listed approved template sends the new text for review.                |
| `check_template_text`         | `share`    | Checks a template's public text for secret values before it is saved.                                                                                      |
| `share_workflow`              | `share`    | Creates a template from a published workflow.                                                                                                              |
| `update_template_version`     | `share`    | Pushes the published workflow to the template as a new version.                                                                                            |
| `set_template_shared`         | `share`    | Turns the share link on or off.                                                                                                                            |
| `set_template_listing`        | `share`    | Asks for a directory listing, or takes the template down. Listing is available on ChainOS Cloud.                                                           |
| `reset_template_link`         | `share`    | Replaces the share token so the old link stops working.                                                                                                    |
| `delete_template`             | `share`    | Deletes a template. The source workflow stays.                                                                                                             |
| `export_template`             | `share`    | Exports a portable template file.                                                                                                                          |
| `export_workflow`             | `share`    | Exports a workflow's draft as a workflow file, with the same leak check as templates. Needs no publishing or sharing.                                      |

Templates never contain credentials. A template can only be made from a published workflow with no unpublished draft changes. Leaks that block must be fixed by moving values into secrets. `acknowledgeWarnings` may only be set after the user has confirmed. After an import, show the user the outside hosts and Code nodes before publishing. See [Templates](/guides/workflows/templates/) and [Workflow files](/guides/workflows/files/).

## Account

| Tool               | Permission | What it does                                                          |
| ------------------ | ---------- | --------------------------------------------------------------------- |
| `get_overview`     | `read`     | Counts workflows, how many are on, and runs and failures in 24 hours. |
| `get_usage`        | `read`     | Reads the plan, the runs counted this month and run statistics.       |
| `get_settings`     | `read`     | Reads the run history, trash and failure email settings.              |
| `update_settings`  | `write`    | Changes those settings.                                               |
| `list_trash`       | `read`     | Lists trashed projects and workflows.                                 |
| `restore_project`  | `write`    | Restores a project from the trash.                                    |
| `restore_workflow` | `write`    | Restores a workflow, which stays off.                                 |
| `purge_project`    | `write`    | Deletes a trashed project for good. This cannot be undone.            |
| `purge_workflow`   | `write`    | Deletes a trashed workflow for good. This cannot be undone.           |

## For people building MCP clients

- The endpoint is `POST /mcp`, using streamable HTTP without sessions.
- Sign-in is OAuth. Dynamic client registration and client ID metadata documents are both supported.
- The server's metadata is at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`.
- The scopes are `chainos:read`, `chainos:write`, `chainos:run`, `chainos:secrets` and `chainos:share`.
- The resource `chainos://node-types` describes every node type.
