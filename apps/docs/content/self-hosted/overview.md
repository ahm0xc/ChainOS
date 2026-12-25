---
title: Self-hosting
description: What it takes to run ChainOS on your own machine, and where to go for each part.
---

ChainOS is built to be hosted by you. There is one process to run and one database file to keep safe, so a small server, a spare laptop or a Raspberry Pi is enough.

## What you run

| Piece         | What it is                                                                |
| ------------- | ------------------------------------------------------------------------- |
| The app       | One Node.js process that serves the editor, runs workflows and schedules. |
| The database  | One SQLite file, `chainos.db`.                                            |
| `secrets.env` | A sign-in secret and an encryption key, generated on the first start.     |

There is no separate worker, queue or cache to set up.

## What it needs

- 64-bit x86 or 64-bit ARM
- Docker, or Linux with systemd and Node.js 24 or newer
- About 512 MB of memory at the low end, with one run at a time

## Pick an install

| Install                            | Choose it when                                                        |
| ---------------------------------- | --------------------------------------------------------------------- |
| [Docker](/self-hosted/docker/)     | You already use Docker, or want the simplest upgrade path.            |
| [Linux](/self-hosted/linux/)       | You are on a small board, or would rather not run Docker.             |
| [ServerOS](/self-hosted/serveros/) | You manage your own server with ServerOS and want a one-click deploy. |
| [Railway](/self-hosted/railway/)   | You want a hosted server with HTTPS and a volume, managed in Railway. |
| [Render](/self-hosted/render/)     | You want a hosted server with HTTPS and no machine to manage.         |

Docker and Linux download a release, so nothing is compiled on your machine. ServerOS, Railway and Render run the published Docker image. Each install's page has its commands.

## After it is running

A fresh install works at `http://localhost:5690` on the machine itself. Create the first account there, as [First steps](/self-hosted/first-steps/) describes. Most setups need a few more steps:

1. **Give it an HTTPS address**, so you can open it from other devices and receive webhooks. See [The public address](/self-hosted/public-address/).
2. **Back up the data folder**, both the database and `secrets.env`. Without the key in that file, saved secrets cannot be read. See [Backups](/self-hosted/backups/).
3. **Adjust the limits** if your machine is small or your workflows are heavy. See [Configuration](/self-hosted/configuration/).
4. **Keep it up to date.** ChainOS tells you when a new version is out. See [Upgrading](/self-hosted/upgrading/).

## What stays on your machine

Workflows, run history, secrets and plugin credentials all live in the database file. ChainOS only talks to the outside world when a workflow calls a service, or when a service sends it a webhook.

By default, workflows cannot call addresses on your private network. See [Configuration](/self-hosted/configuration/#private-network) to allow it.

## Hosts that sleep

On a serverless platform, or a container that scales to zero, schedules need an outside cron service to wake the app. See [Scheduling](/self-hosted/scheduling/).
