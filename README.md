# ChainOS

ChainOS is a lightweight, self-hosted workflow automation platform, an alternative to n8n. You connect triggers, logic and apps on a visual canvas, and ChainOS runs the workflow whenever it's started by hand, by a webhook or on a schedule.

It runs as one process with a SQLite file, so it fits on a small VPS or a Raspberry Pi with 512 MB of memory.

![The ChainOS overview, showing workflow and run counts, recent runs and recently edited workflows](.github/assets/dashboard.png)

![The workflow editor, with a webhook trigger branching to Discord and Gmail nodes and the settings panel of the If node open](.github/assets/workflow-editor.png)

## Features

- **Visual editor.** Build workflows by connecting nodes on a canvas, then publish a version and turn it on.
- **Triggers.** Start a workflow by hand, from a webhook, or on a schedule that uses intervals or a cron expression.
- **Built-in nodes.** HTTP requests, sandboxed JavaScript, If and Switch branches, loops, waits, key-value storage, and calls to other workflows.
- **Plugins.** Discord, GitHub, Gmail, Google Drive, OpenRouter, RevenueCat, Clerk and YouTube. Plugin credentials are stored encrypted.
- **Run history.** Every run records what each step received and returned, so you can see where it failed and why.
- **Files between nodes.** Pass files in memory, on disk, or through an S3-compatible bucket.
- **MCP server.** AI agents such as Claude Code and Codex can build, edit and run workflows for you.
- **Small footprint.** One process and one SQLite file, or a hosted Turso database. Ships as a Docker image and a Linux installer for x86 and ARM.

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up the repo and send a pull request.

## Self-hosting

ChainOS runs as one process with a SQLite file, on 64-bit x86 or 64-bit ARM. Nothing is built on your machine: both install paths download a release.

### Docker

```sh
curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml
docker compose up -d
```

Open `http://localhost:5690` and create the first account. The database and the generated secrets live in the `chainos-data` volume. To upgrade, run `docker compose pull && docker compose up -d`.

To change a setting, put it in a `.env` file next to `docker-compose.yml` and run `docker compose up -d` again. [`.env.example`](.env.example) lists every option.

### Linux without Docker

For small boards such as a Raspberry Pi with 512 MB of memory. It needs Node.js 22 or newer and systemd.

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

The installer asks how ChainOS should run. By default it runs as your own account, uses the Node.js you already have, even one from nvm, and keeps the database in `~/.local/share/chainos`. The isolated option runs it as a separate `chainos` system user with the database in `/var/lib/chainos`. Pass `--user` or `--isolated` (`curl … | sudo sh -s -- --isolated`) to skip the question. Either way the app goes in `/opt/chainos`, the settings in `/etc/chainos/chainos.env`, and it runs as a `chainos` service. Run it again to upgrade. After changing a setting, run `sudo systemctl restart chainos`. Logs are in `journalctl -u chainos -f`.

These variables change what the installer does, placed after `sudo`:

| Variable             | Meaning                                                               |
| -------------------- | --------------------------------------------------------------------- |
| `CHAINOS_MODE`       | `user` or `isolated`, the same as `--user` or `--isolated`            |
| `CHAINOS_URL`        | The public address, written to `BETTER_AUTH_URL` on the first install |
| `CHAINOS_PORT`       | The port to listen on, 5690 by default                                |
| `CHAINOS_VERSION`    | A release tag such as `v1.0.0` instead of the latest release          |
| `CHAINOS_MEMORY_MAX` | A memory cap for the service, such as `300M`                          |
| `CHAINOS_NODE`       | The full path to Node.js, when the installer cannot find it           |

On a 512 MB board, also set `MAX_CONCURRENT_RUNS=1` in `/etc/chainos/chainos.env`.

### The public address

`BETTER_AUTH_URL` is the address people open ChainOS at. Sign-in, OAuth callbacks and webhook URLs are built from it, and it must start with `https://` unless it is `http://localhost`. To reach ChainOS from another device, put it behind an HTTPS reverse proxy or a tunnel and set `BETTER_AUTH_URL` to that address.

### Secrets and backups

The first start writes `secrets.env` into the data folder with a sign-in secret and an encryption key for saved plugin credentials. Back it up together with the database: without the encryption key, saved credentials cannot be read. Values you set yourself for `BETTER_AUTH_SECRET` or `ENCRYPTION_KEY` take priority over the file.

Database migrations are applied when the server starts. Set `AUTO_MIGRATE=false` to apply them yourself.

### From source

```sh
bun install
cp .env.example apps/web/.env.local
bun run build
cd apps/web && node --env-file=.env.local .output/server/index.mjs
```

Fill in `BETTER_AUTH_SECRET` in `.env.local` first, with at least 32 characters. Outside Docker and the installer nothing generates it for you.

## Scheduled workflows

A Schedule Trigger runs a published, active workflow on a timetable. The server checks for due schedules by itself, so a normal self-hosted install needs nothing extra.

If the host stops the process between requests (serverless platforms, or containers that scale to zero), timers inside the app cannot fire. For those hosts:

- Set `SCHEDULER=external` and `CRON_SECRET` to a random string of at least 16 characters.
- Call `POST /api/cron/tick` with `Authorization: Bearer <CRON_SECRET>` once a minute from any cron service, for example:

```sh
* * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://chainos.example.com/api/cron/tick
```

Each due slot is claimed in the database before it runs, so several app instances, or the internal scheduler together with the endpoint, never start the same run twice. When the server was down past a scheduled time, the workflow runs once when it comes back rather than once for every missed slot.
