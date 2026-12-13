---
title: Secrets
description: Store API keys and tokens once, and use them in any workflow of a project.
---

A secret is an encrypted value that the workflows of a project can read. Use secrets for API keys, tokens and anything else you would not paste into a node.

## Add a secret

Open a project, go to the **Secrets** tab and add a name and a value.

| Rule  | Detail                                                                                                    |
| ----- | --------------------------------------------------------------------------------------------------------- |
| Name  | Capital letters, numbers and underscores, starting with a letter, like `STRIPE_KEY`. Up to 64 characters. |
| Value | Up to 8192 characters.                                                                                    |

A value is never shown again after saving. To change one, save the same name again and the new value replaces the old.

## Use a secret

In any field, read a secret with an [expression](/docs/general/workflows/expressions/):

```text
Bearer {{ secrets.STRIPE_KEY }}
```

In a [Code](/docs/general/nodes/code/) node, read it from `secrets`:

```js
return { hasKey: secrets.STRIPE_KEY.length > 0 };
```

## In run history

When a run is recorded, every secret value is replaced with `[secret]` in step input, step output and error messages. Plugin credentials are hidden the same way.

:::caution
Values shorter than 4 characters are not hidden, because replacing them would garble ordinary text. Do not store very short values as secrets.
:::

## Delete a secret

Deleting a secret takes effect straight away. Workflows that read it fail at that step until you add it again.

## How secrets are stored

Secrets are encrypted in the database with AES-256-GCM. The key comes from `ENCRYPTION_KEY`, which a Docker or installer setup generates on first start.

Back up that key together with the database. Without it, saved secrets and plugin credentials cannot be read. See [Backups and upgrades](/docs/self-hosted/backups-and-upgrades/).

## Secrets and coding agents

An agent connected over [MCP](/docs/general/agents/connect/) can list the names of secrets. With the secrets permission it can also add, replace and delete them. It can never read a saved value.
