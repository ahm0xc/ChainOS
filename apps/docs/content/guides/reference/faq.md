---
title: FAQ
description: Short answers to common questions.
---

## Running ChainOS

### What does it need to run?

One process and one SQLite file, on 64-bit x86 or 64-bit ARM. It runs on a Raspberry Pi with 512 MB of memory when you set `MAX_CONCURRENT_RUNS=1`. See [Linux](/self-hosted/linux/#small-boards).

### Does it run on serverless hosts?

Yes. Set `SCHEDULER=external` and a `CRON_SECRET`, then call `POST /api/cron/tick` once a minute from any cron service. See [Scheduling](/self-hosted/scheduling/).

### Can I use a hosted database?

Yes. Set `DATABASE_URL` and `DATABASE_AUTH_TOKEN` to point at any libSQL database server instead of a local file. See [Configuration](/self-hosted/configuration/#database).

### Can several people use one install?

Several people can each create an account, and each account has its own projects. There are no teams or shared projects yet.

## Workflows

### Why did my webhook return 404?

The production URL only works while the workflow is published and Active. The test URL only works for two minutes after you choose **Listen for a test request**. See [Triggers](/guides/workflows/triggers/#urls).

### I changed my workflow. Why is the old one still running?

Triggers run the published version, not the draft. Choose **Publish** to make your changes live. See [Publishing](/guides/workflows/publishing/).

### What happens to schedules while the server is down?

When the server comes back, a workflow that missed its time runs once, not once for every missed time.

### Can I retry a failed run?

Yes. **Replay** in the [run view](/guides/workflows/runs/#replay-a-run) runs it again with the same trigger data. To have a node try again by itself when it fails, turn on **Retry on fail** in its settings. See [Retries](/guides/workflows/errors/#retries).

### Can a workflow call a service on my own network?

Not by default. Set `ALLOW_PRIVATE_NETWORK=true` to allow it. See [Configuration](/self-hosted/configuration/#private-network).

### How large can a file be between nodes?

5 MB by default, because files travel between nodes in memory. A server set to keep files on disk or in an S3-compatible bucket allows 250 MB or 500 MB, and you can raise that. See [Limits](/guides/reference/limits/#files).

## Secrets and agents

### Which AI apps can connect?

Claude Code, Codex, opencode and Cursor have a setup command on the Connect page. Any other MCP client connects with the server URL and signs in through the browser. See [Connect an agent](/guides/agents/connect/).

### Can an agent read my secrets?

No. An agent with the secrets permission can add, replace and delete secrets, but a saved value can never be read back, by an agent or by you.

### Can an agent delete my workflows?

It can move them to the trash, where you can restore them. It cannot empty the trash.

### I lost my encryption key. Can I recover my secrets?

No. Saved secrets and plugin credentials cannot be read without the key in `secrets.env`. Add them again, and back the file up this time. See [Backups](/self-hosted/backups/).
