---
title: Templates
description: Share a published workflow as a template, import one, and list it in the directory.
---

A template is a portable copy of a published workflow. Other people can import it into their own project, then add the plugins and secrets it needs.

## Share a workflow

Publish the workflow first. Templates are made from the published version, and only when the draft has no unpublished changes.

Open the workflow and share it as a template. Give it a summary, and optionally a description, category and the name to show as the creator. ChainOS copies the published graph with plugin installs replaced by slots. Credentials, secret values and run history are left out.

The share link works while sharing is on. Reset the link to make the old one stop working. Turn sharing off to hide the template from both the link and the directory.

## What is included

A template includes the workflow graph with its [notes and sections](/guides/workflows/editor/#notes-and-sections), the names of secrets the graph reads, the plugin slots it needs, the outside hosts it calls, and how many Code nodes it has.

Outside hosts are read from the links written in node settings. An address saved in a plugin install, such as the base URL of an [OpenAI Compatible](/plugins/openai-compatible/) install, is not part of the template, so it is not listed.

Notes and sections are the best place to explain a template: add a note saying what the workflow does and what to set up, and group its parts into sections. They show in the template preview and arrive with the workflow on import.

Leave a stand-in where people must enter their own value, so ChainOS can ask for it after import. It recognises names such as `YOUR_SPREADSHEET_ID`, `your-org/your-repo` and addresses at `example.com`. Text that starts with `REPLACE ME` or `EDIT ME` is listed too, with a button that opens the node.

It does not include:

- Plugin credentials or other saved plugin values
- Secret values
- Run history
- The installs chosen in plugin nodes

After import, those installs are empty until someone picks them in the project.

## Leak check

Before a template is saved, ChainOS looks through the published graph, including its notes and section titles, and the public text for leftover credentials. That text is the name, summary, description, creator name and requirement notes.

A value that matches a secret or plugin credential in the project blocks the save. Move that value into a [secret](/guides/projects/secrets/) and read it with an expression, then publish and try again.

A value that looks like a pasted token is a warning. A ChainOS webhook or form URL is also a warning, because anyone with the template could trigger that workflow. Remove it, or confirm that you want to continue.

## Update a template

1. Edit the workflow and choose **Publish**.
2. Update the template so it takes the new published version.

The template does not change when you only edit the draft. A listed template sends each new version for review.

The name, summary, description, category, creator name and notes are reviewed with the version. The directory shows the text of the latest approved version. The share link and the owner's pages show the latest version.

If you edit those details on a listed template whose latest version is already approved, ChainOS keeps serving the approved text and sends a new version with the same graph for review. Until that version is approved, the directory still shows the approved text.

## Import a template

Open a share link, pick a template from the directory, or choose **Import from file** and pick a template file or a [workflow file](/guides/workflows/files/). Choose a project. ChainOS creates an unpublished workflow that is off.

The import count on a template goes up only when someone signed in imports it on the instance that hosts the template.

The workflow opens with a **Set up this workflow** panel that lists what is left:

- **Connect your accounts** has every plugin that is not connected yet. **Connect** opens a guide with links and the exact permissions the nodes in this workflow need. If the project already has more than one install of a plugin, pick one here.
- **Add secrets** has the secrets the workflow reads that the project does not have.
- **Replace example values** has settings that still hold a stand-in, such as `YOUR_SPREADSHEET_ID` or `you@example.com`. Filling one in changes it in every node that uses it. Choose **Keep as is** if the value is right. That choice is remembered in your browser.

Close the panel at any time. **Set up** above the canvas opens it again, and shows how many things are left. It also appears in workflows you build yourself.

The page of a template shows the same guides under **Requirements**, so you can see what it needs before you import it.

Read the Code nodes and the outside hosts before you publish and turn the workflow on.

## Template files

Export a template to a file to move it to another ChainOS instance. Import that file in the other instance with **Import from file** on the workflows page or the Templates page. It imports the same way as a share link. The file still has no credentials, secret values or run history.

To copy a workflow without publishing or sharing it, export a [workflow file](/guides/workflows/files/) instead. It imports the same way. ChainOS versions from before workflow files can only read template files.

## Directory and review

On ChainOS Cloud, a template can be listed in the directory after it has a category and a description. Each version is reviewed, including its public text. The directory shows the latest approved version and that version's text.

If a version is not approved, the owner gets an email with the reviewer's note. Fix the workflow, publish it, update the template, and the new version is reviewed again. When a version is approved, the owner gets an email that it is now listed.

Any instance can browse and import templates from the directory. A self-hosted instance reads the public directory on ChainOS Cloud. The request sends no instance, user or project details. Set `TEMPLATE_DIRECTORY_URL` to empty to turn that off. See [Configuration](/self-hosted/configuration/#template-directory).

Listing in the directory is done from ChainOS Cloud. On a self-hosted instance, download the template file, import it into a Cloud account and submit it there.

If a template uses node types this instance does not have, Import stays off until you upgrade ChainOS.

## Agents

A connected agent can browse and import templates with the usual read and write permissions. Making a workflow public, updating a template version or its public details, changing sharing or listing, resetting a link, exporting a template or workflow file and deleting a template need the **Share workflows as public templates** permission. See [MCP tools](/guides/agents/tools/).
