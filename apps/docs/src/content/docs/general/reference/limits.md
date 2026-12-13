---
title: Limits
description: Every limit in one place, and which ones you can change.
---

## Limits you can change on the server

These are environment variables. See [Configuration](/docs/self-hosted/configuration/#limits).

| Limit                        | Default    | Variable                       |
| ---------------------------- | ---------- | ------------------------------ |
| Runs in progress at once     | 3          | `MAX_CONCURRENT_RUNS`          |
| Queued runs for one workflow | 100        | `MAX_QUEUED_RUNS_PER_WORKFLOW` |
| Length of a run              | 15 minutes | `RUN_TIMEOUT_MINUTES`          |
| Length of a Code node        | 10 seconds | `CODE_TIMEOUT_SECONDS`         |
| Memory for code in a run     | 32 MB      | `SANDBOX_MEMORY_MB`            |
| Passes of a Loop             | 1000       | `MAX_LOOP_ITERATIONS`          |
| Webhook request body         | 1024 KB    | `WEBHOOK_BODY_LIMIT_KB`        |

## Limits you can change in Settings

These apply to your account. See [Runs](/docs/general/workflows/runs/#how-long-runs-are-kept) and [Trash](/docs/general/projects/trash/#automatic-emptying).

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
| Wait                                | 300 seconds   |
| Workflows calling workflows         | 5 levels deep |
| Successful steps recorded for a run | 500           |

### Requests

| Limit                              | Value                 |
| ---------------------------------- | --------------------- |
| HTTP Request timeout               | 30 seconds, up to 120 |
| HTTP Request retries               | Up to 3               |
| Response size                      | 5 MB                  |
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

## Files

A file travels between nodes as a value that holds its name, type, size and content. Because the content is carried inside the run, a file can be at most 5 MB.

- Google Drive's **Download File** and OpenRouter's **Generate Image** produce files.
- Google Drive's **Create File** and **Update File Content**, OpenRouter's attachments and YouTube's **Set Thumbnail** accept them.
- File contents are not kept in run history. A step records only how large the file was.

This is why uploading video is not supported yet.
