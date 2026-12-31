---
title: Workflow files
description: Export a workflow to a JSON file and import it into any project or instance.
---

A workflow file is a JSON copy of one workflow. Use it to back up a workflow, keep it in a repository, or move it to another project or ChainOS instance. You do not need to publish the workflow or share it as a template.

## Export a workflow

Open the workflow's menu on the workflows page, and choose **Export to file**, or use the **Export to file** button at the top of the editor. ChainOS downloads a `.json` file.

The file holds the current draft, whether it is published or not.

## What is included

A workflow file includes:

- The workflow name
- The graph, with its [notes and sections](/guides/workflows/editor/#notes-and-sections)
- The plugin slots it needs
- The names of the secrets it reads
- The outside hosts it calls
- How many Code nodes it has

It does not include:

- Plugin credentials or other saved plugin values
- Secret values
- Run history
- The installs chosen in plugin nodes

Plugin nodes arrive with an empty slot. Pick an install for them in the project after import.

## Leak check

Before the file is made, ChainOS runs the same [leak check](/guides/workflows/templates/#leak-check) as for templates.

A value that matches a secret or plugin credential in the project blocks the export. Move that value into a [secret](/guides/projects/secrets/) and read it with an expression, then export again.

A value that looks like a pasted token is a warning. A ChainOS webhook or form URL is also a warning, because anyone with the file could trigger that workflow. Remove it, or confirm that you want to continue.

## Import a workflow file

Choose **Import from file** on the workflows page or the Templates page, pick the file, and choose a project. Both pages accept workflow files and [template files](/guides/workflows/templates/#template-files).

ChainOS creates a new workflow that is unpublished and off, and opens the **Set up this workflow** panel. It lists the accounts to connect, the secrets to add and the example values to replace. See [Import a template](/guides/workflows/templates/#import-a-template).

Import never changes an existing workflow. Importing the same file twice creates two workflows.

Read the Code nodes and the outside hosts before you publish and turn the workflow on.

## Workflow files and template files

A workflow file is lighter than a template file. It has no summary, description, category or creator name.

ChainOS versions from before workflow files cannot read them. To move a workflow to an older instance, publish it, share it as a template and export a [template file](/guides/workflows/templates/#template-files) instead.

## JSON Schema

There is a JSON Schema for each file type:

- `https://chainos.run/schema/workflow/v1.json` describes a workflow file
- `https://chainos.run/schema/template/v1.json` describes a template file

Use it to check a file you wrote by hand or made with a script before you import it. Put the address in a `$schema` line at the top of the file and an editor such as VS Code checks the file as you type:

```json
{
  "$schema": "https://chainos.run/schema/workflow/v1.json",
  "format": "chainos-workflow",
  "formatVersion": 1
}
```

A file exported from the app already has that line. Import ignores it.

The `v1` in the address is the `formatVersion` of the file. A file keeps working with the schema it was written for, even after a newer format exists. `https://chainos.run/schema/workflow.json` and `https://chainos.run/schema/template.json` always lead to the newest version.

A self-hosted instance serves the same schemas at `/schema/workflow/v1.json` and `/schema/template/v1.json` on its own address. Use those if your instance runs an older version than ChainOS Cloud, so the schema matches what your instance accepts.

The schema checks the shape of the file. It does not check that a node type exists or that a node's settings are right for its type. Import does that.

## Agents

A connected agent exports a workflow with `export_workflow`, which needs the **Share workflows as public templates** permission. `import_template_file` imports both workflow files and template files. See [MCP tools](/guides/agents/tools/#templates).
