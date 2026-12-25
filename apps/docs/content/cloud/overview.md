---
title: ChainOS Cloud
description: The hosted version of ChainOS, run for you at app.chainos.run.
---

ChainOS Cloud is ChainOS hosted for you at [app.chainos.run](https://app.chainos.run). You get the same editor, nodes, plugins and coding agent support, without running a server.

## What you get

- An HTTPS address from the first minute, so webhooks, forms and plugin sign-ins work without any setup
- Schedules that run on time, with nothing to keep awake
- Upgrades and backups done for you
- A free plan, and paid plans when you need more runs

Everything in the [Guides](/guides/getting-started/introduction/) and [Plugins](/plugins/overview/) applies to Cloud. These pages cover only what is different: your account, the plans and billing.

## Get started

1. Open [app.chainos.run](https://app.chainos.run) and sign up. See [Your account](/cloud/account/).
2. Choose a plan. Free needs no card. See [Subscription](/cloud/subscription/).
3. Build your first workflow. The [Quickstart](/guides/getting-started/quickstart/) walks you through one.

## Cloud or self-hosted

|                 | Cloud                                  | Self-hosted                             |
| --------------- | -------------------------------------- | --------------------------------------- |
| Who runs it     | We do                                  | You do                                  |
| Price           | Free plan, paid plans from $12 a month | Free                                    |
| Runs            | A monthly allowance set by your plan   | As many as your machine can handle      |
| Limits          | Set by your plan, and fixed            | Set by you, with environment variables  |
| Public address  | Included                               | You set one up                          |
| Your data       | Kept on our servers                    | Kept in a database file on your machine |
| Private network | Workflows cannot reach it              | Can be allowed                          |

The software is the same in both. If you would rather run it yourself, see [Self-hosting](/self-hosted/overview/).

## Moving between the two

There is no export or import yet, so a workflow cannot be moved between Cloud and a self-hosted install as a file. For now you rebuild it on the other side. A coding agent connected to both can read a workflow from one and create it in the other. See [Connect an agent](/guides/agents/connect/).

Secrets and plugin connections never move. Add them again where the workflow now lives.
