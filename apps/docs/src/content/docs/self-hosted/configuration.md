---
title: Configuration
description: Every environment variable ChainOS reads, with its default.
---

ChainOS is configured with environment variables. Where you set them depends on the install:

| Install | Where settings go                                                        |
| ------- | ------------------------------------------------------------------------ |
| Docker  | A `.env` file next to `docker-compose.yml`, then `docker compose up -d`. |
| Linux   | `/etc/chainos/chainos.env`, then `sudo systemctl restart chainos`.       |

Every setting is optional on a Docker or Linux install.

## Address and port

| Variable          | Default                 | What it does                                                                                     |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------------------ |
| `BETTER_AUTH_URL` | `http://localhost:5690` | The address people open ChainOS at. See [The public address](/docs/self-hosted/public-address/). |
| `PORT`            | `5690`                  | The port the server listens on.                                                                  |

## Secrets

| Variable             | What it does                                                           |
| -------------------- | ---------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET` | Signs sign-in sessions. At least 32 characters.                        |
| `ENCRYPTION_KEY`     | Encrypts saved secrets and plugin credentials. At least 32 characters. |

Leave both empty on a Docker or Linux install. They are generated on the first start and saved in `secrets.env`, next to the database. A value you set yourself takes priority over the file.

:::danger
Changing `ENCRYPTION_KEY` makes every saved secret and plugin credential unreadable. You would have to add them all again.
:::

## Sign in with GitHub

| Variable               | What it does                         |
| ---------------------- | ------------------------------------ |
| `GITHUB_CLIENT_ID`     | The client id of a GitHub OAuth app. |
| `GITHUB_CLIENT_SECRET` | Its client secret.                   |

With both set, the sign-in page shows **Continue with GitHub**. In the GitHub OAuth app, set the callback URL to your address followed by `/api/auth/callback/github`.

Email and password sign-in always works.

## Database

| Variable             | Default                          | What it does                                             |
| -------------------- | -------------------------------- | -------------------------------------------------------- |
| `TURSO_DATABASE_URL` | A SQLite file in the data folder | The database to use.                                     |
| `TURSO_AUTH_TOKEN`   |                                  | The token for a hosted Turso database.                   |
| `AUTO_MIGRATE`       | `true`                           | Applies pending database changes when the server starts. |

Leave the first two empty to use a SQLite file. Set both to use a hosted [Turso](https://turso.tech) database instead.

With `AUTO_MIGRATE=false`, a new version does not change the database by itself, and you apply the changes yourself before starting it.

## Limits

| Variable                       | Default | Range       | What it limits                                        |
| ------------------------------ | ------- | ----------- | ----------------------------------------------------- |
| `MAX_CONCURRENT_RUNS`          | `3`     | 1 to 32     | Runs in progress at once. The rest wait in the queue. |
| `MAX_QUEUED_RUNS_PER_WORKFLOW` | `100`   | 1 to 10000  | Queued runs for one workflow.                         |
| `RUN_TIMEOUT_MINUTES`          | `15`    | 1 to 120    | How long one run may take.                            |
| `CODE_TIMEOUT_SECONDS`         | `10`    | 1 to 120    | How long one Code node or expression may take.        |
| `SANDBOX_MEMORY_MB`            | `32`    | 16 to 512   | Memory for the code sandbox of one run.               |
| `MAX_LOOP_ITERATIONS`          | `1000`  | 1 to 100000 | Passes of one Loop node.                              |
| `WEBHOOK_BODY_LIMIT_KB`        | `1024`  | 1 to 10240  | The size of a webhook request body.                   |

Memory use grows with `MAX_CONCURRENT_RUNS` times `SANDBOX_MEMORY_MB`. Lower the first to 1 on a board with 512 MB of memory.

## Private network

| Variable                | Default | What it does                                           |
| ----------------------- | ------- | ------------------------------------------------------ |
| `ALLOW_PRIVATE_NETWORK` | `false` | Lets workflows call addresses on your private network. |

By default a workflow cannot call `localhost`, private address ranges such as `192.168.x.x` and `10.x.x.x`, or names that end in `.internal`. This stops a workflow, or someone who can trigger one, from reaching services that were never meant to be public.

Set it to `true` when your workflows need to call services on your own network, such as a home server.

## Scheduler

| Variable      | Default    | What it does                                              |
| ------------- | ---------- | --------------------------------------------------------- |
| `SCHEDULER`   | `internal` | `internal` or `external`.                                 |
| `CRON_SECRET` |            | The secret for the cron endpoint. At least 16 characters. |

Only change these on a host that stops the process between requests. See [Scheduling](/docs/self-hosted/scheduling/).
