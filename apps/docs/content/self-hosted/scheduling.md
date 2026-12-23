---
title: Scheduling
description: How scheduled workflows are started, and what to do on a host that sleeps.
---

A [Schedule Trigger](/general/workflows/triggers/#schedule-trigger) runs a published, Active workflow on a timetable. The same timer runs [polling triggers](/general/workflows/triggers/#polling-triggers), which check a service for new items. The server checks for due schedules by itself, so a normal install needs nothing extra.

## Hosts that sleep

Some hosts stop the process between requests, such as serverless platforms and containers that scale to zero. Timers inside the app cannot fire while it is stopped, so something outside has to wake it.

1. Set `SCHEDULER=external`.
2. Set `CRON_SECRET` to a random string of at least 16 characters.
3. Call the cron endpoint once a minute from any cron service.

```sh
curl -fsS -X POST \
  -H "Authorization: Bearer $CRON_SECRET" \
  https://chainos.example.com/api/cron/tick
```

As a crontab line:

```text title="crontab"
* * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://chainos.example.com/api/cron/tick
```

Each call starts the schedules and polling checks that are due and answers with how many runs it started.

| Status | Meaning                   |
| ------ | ------------------------- |
| `200`  | Done.                     |
| `401`  | The secret is wrong.      |
| `404`  | `CRON_SECRET` is not set. |

## No double runs

Each due time is claimed in the database before it runs. Several copies of the app, or the internal scheduler together with the endpoint, never start the same run twice.

## Missed times

When the server was down past a scheduled time, the workflow runs once when it comes back, not once for every time it missed.

In that run, `trigger.scheduledAt` is the time that was missed and `trigger.firedAt` is the time it actually started.

## Skipped times

A schedule does not start a new run while its previous run is still queued or running. It also skips a time when the workflow's queue is full.
