---
title: Limits
description: Every limit in one place, and which ones you can change.
---

This page lists every limit ChainOS has. On a self-hosted server you change them with environment variables, which [Configuration](/self-hosted/configuration/#limits) describes. On Cloud, your plan sets the run limits, which [Usage and limits](/cloud/usage/#plan-limits) lists.

## Limits you can change on the server

These are environment variables. See [Configuration](/self-hosted/configuration/#limits).

| Limit                         | Default           | Variable                        |
| ----------------------------- | ----------------- | ------------------------------- |
| Runs in progress at once      | 3                 | `MAX_CONCURRENT_RUNS`           |
| Queued runs for one workflow  | 100               | `MAX_QUEUED_RUNS_PER_WORKFLOW`  |
| Waiting runs for one workflow | 1000              | `MAX_WAITING_RUNS_PER_WORKFLOW` |
| Longest pause at a Wait node  | 365 days          | `MAX_WAIT_DAYS`                 |
| Length of a run               | 15 minutes        | `RUN_TIMEOUT_MINUTES`           |
| Length of a Code node         | 10 seconds        | `CODE_TIMEOUT_SECONDS`          |
| Memory for code in a run      | 32 MB             | `SANDBOX_MEMORY_MB`             |
| Passes of a Loop              | 1000              | `MAX_LOOP_ITERATIONS`           |
| Webhook request body          | 1024 KB           | `WEBHOOK_BODY_LIMIT_KB`         |
| Size of a file between nodes  | [By mode](#files) | `BINARY_DATA_MAX_MB`            |

## Limits you can change in Settings

These apply to your account. See [Runs](/guides/workflows/runs/#how-long-runs-are-kept) and [Trash](/guides/projects/trash/#automatic-emptying).

| Setting                    | Default | Range      |
| -------------------------- | ------- | ---------- |
| **Keep runs for**          | 14 days | 1 to 90    |
| **Runs kept per workflow** | 500     | 10 to 5000 |
| **Step data size**         | 64 KB   | 4 to 1024  |
| **Empty the trash after**  | 30 days | 1 to 90    |

## Fixed limits

### Workflows

| Limit                               | Value         |
| ----------------------------------- | ------------- |
| Nodes in a workflow                 | 200           |
| Connections in a workflow           | 600           |
| Workflow name                       | 80 characters |
| Node key                            | 64 characters |
| Cases in a Switch                   | 20            |
| Conditions in a Filter              | 20            |
| Items a Split Out gives             | 100,000       |
| Rows in a CSV                       | 100,000       |
| Wait                                | 300 seconds   |
| Workflows calling workflows         | 5 levels deep |
| Successful steps recorded for a run | 500           |

### Requests

| Limit                              | Value                 |
| ---------------------------------- | --------------------- |
| HTTP Request timeout               | 30 seconds, up to 120 |
| HTTP Request retries               | Up to 3               |
| Tries of a node with Retry on fail | Up to 10              |
| Wait between tries                 | Up to 24 hours        |
| Response size                      | 5 MB                  |
| Request body a node sends          | 5 MB                  |
| Redirects followed                 | 5                     |
| Wait for a Respond to Webhook node | 30 seconds            |
| Listening for a test request       | 2 minutes             |
| Shortest schedule                  | Once a minute         |

### Projects

| Limit               | Value           |
| ------------------- | --------------- |
| Project name        | 60 characters   |
| Project address     | 48 characters   |
| Secret name         | 64 characters   |
| Secret value        | 8192 characters |
| Storage key         | 200 characters  |
| Stored value        | 256 KB          |
| Plugin install name | 80 characters   |

### Account

| Limit        | Value         |
| ------------ | ------------- |
| API keys     | 50            |
| API key name | 60 characters |

## Files

A file travels between nodes as a value that holds its name, type and size. How large it can be depends on where the server keeps files, which is set with `BINARY_DATA_MODE`:

| Mode         | Where the content is kept  | Largest file |
| ------------ | -------------------------- | ------------ |
| `default`    | In memory, inside the run  | 5 MB         |
| `filesystem` | On the server's disk       | 250 MB       |
| `s3`         | In an S3-compatible bucket | 500 MB       |

`BINARY_DATA_MAX_MB` changes the largest size. See [Configuration](/self-hosted/configuration/#files).

- Google Drive's **Download File**, Gmail's **Download Attachment**, OpenRouter's **Generate Image**, OpenAI Compatible's **Generate Image** and **Generate Speech**, and the ElevenLabs nodes that make audio produce files.
- Google Drive's **Create File** and **Update File Content**, OpenRouter's attachments, OpenAI Compatible's **Chat Completion** images and **Transcribe Audio**, the ElevenLabs **Speech to Text**, **Voice Changer** and **Voice Isolator**, and YouTube's **Set Thumbnail** accept them.
- A file can only be used during the run that made it. Its content is deleted when the run ends and is not kept in run history. A step records only the name, type and size.
- In the `default` mode the value also holds the content, as `base64`. In the other two modes it holds an `id` instead, so an expression such as `{{ nodes.drive_download_1.file.base64 }}` is empty there.
- Gmail's **Download Attachment** takes an attachment of up to about 3.7 MB in every mode, because Gmail sends it inside a response of at most 5 MB.
- A file read as text, the files attached to one OpenRouter request, and the audio sent to ElevenLabs can be at most 5 MB in every mode.
- OpenAI Compatible sends files inside a request of at most 5 MB in every mode. **Transcribe Audio** takes an audio file of up to about 4.9 MB, and the images attached to one **Chat Completion** can total about 3.7 MB.
