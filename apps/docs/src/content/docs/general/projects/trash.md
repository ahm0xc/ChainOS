---
title: Trash
description: Restore a deleted project or workflow, or remove it for good.
---

Deleting a project or a workflow moves it to the trash. Nothing is lost until the trash is emptied.

Open **Settings** in the sidebar and choose the **Trash** tab.

## What goes to the trash

| Deleted thing       | What happens                                                            |
| ------------------- | ----------------------------------------------------------------------- |
| A workflow          | Turned off and moved to the trash.                                      |
| A project           | Its workflows are turned off, and the whole project moves to the trash. |
| A secret            | Deleted straight away.                                                  |
| A stored value      | Deleted straight away.                                                  |
| An installed plugin | Deleted straight away.                                                  |

## Restore

**Restore** brings an item back.

- A workflow comes back turned off. Turn it on again when you are ready.
- A project comes back with its workflows, secrets and stored values. Its workflows stay off.
- If another project has taken the address in the meantime, the restored project gets a new one.

## Delete forever

**Delete forever** removes an item for good.

- For a workflow, that includes its runs and published versions.
- For a project, that includes every workflow, run, secret and stored value in it.

This cannot be undone.

## Automatic emptying

Items are deleted for good after 30 days in the trash. Change this with **Empty the trash after** on the **General** tab of Settings, from 1 to 90 days.

## Coding agents

An agent connected over [MCP](/docs/general/agents/connect/) can move projects and workflows to the trash and restore them. It cannot delete anything forever.
