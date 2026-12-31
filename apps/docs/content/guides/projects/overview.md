---
title: Projects
description: Group workflows with the secrets, plugins and stored values they share.
---

A project groups workflows with the secrets, plugins and stored values they share. Use one project for each product, client or area of work.

Every account starts with a project called **Personal**.

## What a project holds

A project page has six tabs:

| Tab           | What it holds                                                                |
| ------------- | ---------------------------------------------------------------------------- |
| **Workflows** | The project's workflows, with their state and last run.                      |
| **Runs**      | The run history of those workflows.                                          |
| **Secrets**   | Encrypted values such as API keys. See [Secrets](/guides/projects/secrets/). |
| **Plugins**   | Installed plugins. See [Plugins](/plugins/overview/).                        |
| **Storage**   | Values kept between runs. See [Storage](/guides/projects/storage/).          |
| **Settings**  | The project's name, address and time zone.                                   |

A workflow only sees the secrets, plugins and storage of its own project. A Run Workflow node can only call workflows in the same project.

## Create a project

Open the **+** menu in the sidebar and choose **New project**. Give it a name of up to 60 characters.

## Name and address

Each project has an address, `/p/<slug>`, made from its name. Change either on the project's **Settings** tab.

An address uses lowercase letters, numbers and hyphens, up to 48 characters. Links to the old address stop working when you change it.

## Time zone

Each project has a time zone. A new project takes the time zone of your browser, and you can change it on the **Settings** tab.

The project's time zone is used in three places:

- A new Schedule Trigger or Date & Time node starts in it.
- `today()` and the other date helpers use it in a run that a schedule did not start.
- A date written without a time zone, in a Wait node or a Date & Time node with no time zone of its own, is read in it.

Each Schedule Trigger keeps the time zone set on it. Changing the project's time zone does not move the schedules you already have.

Projects created before time zones were added are set to UTC.

## Delete a project

On the **Settings** tab, choose **Move to trash**. Every workflow in the project is turned off, and its schedules and plugin webhooks stop.

The project stays in the [trash](/guides/projects/trash/) until you restore it or the trash is emptied. You cannot trash your last project.

## Accounts

Each account sees only its own projects. There are no teams or shared projects yet.
