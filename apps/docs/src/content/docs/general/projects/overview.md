---
title: Projects
description: Group workflows with the secrets, plugins and stored values they share.
---

A project groups workflows with the secrets, plugins and stored values they share. Use one project for each product, client or area of work.

Every account starts with a project called **Personal**.

## What a project holds

A project page has six tabs:

| Tab           | What it holds                                                                      |
| ------------- | ---------------------------------------------------------------------------------- |
| **Workflows** | The project's workflows, with their state and last run.                            |
| **Runs**      | The run history of those workflows.                                                |
| **Secrets**   | Encrypted values such as API keys. See [Secrets](/docs/general/projects/secrets/). |
| **Plugins**   | Installed plugins. See [Plugins](/docs/general/plugins/overview/).                 |
| **Storage**   | Values kept between runs. See [Storage](/docs/general/projects/storage/).          |
| **Settings**  | The project's name and address.                                                    |

A workflow only sees the secrets, plugins and storage of its own project. A Run Workflow node can only call workflows in the same project.

## Create a project

Open the **+** menu in the sidebar and choose **New project**. Give it a name of up to 60 characters.

## Name and address

Each project has an address, `/p/<slug>`, made from its name. Change either on the project's **Settings** tab.

An address uses lowercase letters, numbers and hyphens, up to 48 characters. Links to the old address stop working when you change it.

## Delete a project

On the **Settings** tab, choose **Move to trash**. Every workflow in the project is turned off, and its schedules and plugin webhooks stop.

The project stays in the [trash](/docs/general/projects/trash/) until you restore it or the trash is emptied. You cannot trash your last project.

## Accounts

Each account sees only its own projects. There are no teams or shared projects yet.
