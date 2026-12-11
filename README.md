# ChainOS

ChainOS is a n8n alternative that is lightweight.

## Scheduled workflows

A Schedule Trigger runs a published, active workflow on a timetable. The server checks for due schedules by itself, so a normal self-hosted install (`bun run build`, then `node apps/web/.output/server/index.mjs`) needs nothing extra.

If the host stops the process between requests (serverless platforms, or containers that scale to zero), timers inside the app cannot fire. For those hosts:

- Set `SCHEDULER=external` and `CRON_SECRET` to a random string of at least 16 characters.
- Call `POST /api/cron/tick` with `Authorization: Bearer <CRON_SECRET>` once a minute from any cron service, for example:

```sh
* * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://chainos.example.com/api/cron/tick
```

Each due slot is claimed in the database before it runs, so several app instances, or the internal scheduler together with the endpoint, never start the same run twice. When the server was down past a scheduled time, the workflow runs once when it comes back rather than once for every missed slot.

