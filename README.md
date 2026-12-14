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

## Get started

ChainOS runs on 64-bit x86 or 64-bit ARM. The quickest way to try it is Docker:

```sh
curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml
docker compose up -d
```

Open `http://localhost:5690` and create the first account. The database and the generated secrets live in the `chainos-data` volume. To upgrade, run `docker compose pull && docker compose up -d`.

To run without Docker, for example on a Raspberry Pi, use the Linux installer. It needs Node.js 22 or newer and systemd:

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

## Documentation

The full documentation lives at [docs.chainos.run](https://docs.chainos.run). It covers:

- Self-hosting with Docker and on Linux, configuration, the public address, secrets and backups
- Building workflows, triggers, scheduling and the built-in nodes
- Plugins and the MCP server

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up the repo and send a pull request.
