<p align="center">
  <img src="apps/web/public/app-icon-rounded.png" alt="ChainOS app icon" width="128" height="128">
</p>

<h1 align="center">ChainOS</h1>

<p align="center">
  <a href="https://chainos.run">Website</a> • <a href="https://docs.chainos.run">Docs</a>
</p>

[![OpenSSF Best Practices](https://www.bestpractices.dev/projects/18246/badge)](https://www.bestpractices.dev/projects/18246) [![CI](https://github.com/ahm0xc/ChainOS/actions/workflows/ci.yml/badge.svg)](https://github.com/ahm0xc/ChainOS/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/ahm0xc/ChainOS)](https://github.com/ahm0xc/ChainOS/releases) [![License: AGPL v3](https://img.shields.io/badge/license-AGPL%20v3-blue)](LICENSE) [![Docs](https://img.shields.io/badge/docs-docs.chainos.run-blue)](https://docs.chainos.run) [![Discord](https://img.shields.io/badge/chat-Discord-5865F2?logo=discord&logoColor=white)](https://discord.gg/UdydDa7Dm4)

ChainOS is a lightweight, self-hosted workflow automation platform, an alternative to n8n. You connect triggers, logic and apps on a visual canvas, and ChainOS runs the workflow whenever it's started by hand, by a webhook or on a schedule.

It runs as one process with a SQLite file, so it fits on a small VPS or a Raspberry Pi with 512 MB of memory.

![Editing an AI support ticket triage workflow in ChainOS: writing the prompt for the model, adding a Discord message to the billing branch, tidying the canvas and publishing](.github/assets/demo.gif)

## Features

- **Visual editor.** Build workflows by connecting nodes on a canvas, then publish a version and turn it on.
- **Triggers.** Start a workflow by hand, from a webhook, or on a schedule that uses intervals or a cron expression.
- **Built-in nodes.** HTTP requests, sandboxed JavaScript, If and Switch branches, loops, waits, key-value storage, and calls to other workflows.
- **Plugins.** Airtable, Discord, Dropbox, ElevenLabs, Exa, Firecrawl, GitHub, Gmail, Google Calendar, Google Drive, Google Forms, Google Sheets, iCloud, iCloud Mail, Linear, Meilisearch, Notion, OpenAI Compatible, OpenRouter, Outlook, Outlook Calendar, RevenueCat, Shopify, Slack, Todoist, Vercel, Clerk, Typeform and YouTube. Plugin credentials are stored encrypted.
- **Run history.** Every run records what each step received and returned, so you can see where it failed and why.
- **Files between nodes.** Pass files in memory, on disk, or through an S3-compatible bucket.
- **MCP server.** AI agents such as Claude Code and Codex can build, edit and run workflows for you.
- **Small footprint.** One process and one SQLite file, or a libSQL database server. Ships as a Docker image and a Linux installer for x86 and ARM.

## Get started

ChainOS runs on 64-bit x86 or 64-bit ARM. The quickest way to try it is Docker:

```sh
curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml
docker compose up -d
```

Open `http://localhost:5690` and create the first account. The database and the generated secrets live in the `chainos-data` volume. To upgrade, run `docker compose pull && docker compose up -d`.

To run without Docker, for example on a Raspberry Pi, use the Linux installer. It needs Node.js 24 or newer and systemd:

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

## Documentation

The full documentation lives at [docs.chainos.run](https://docs.chainos.run). It covers:

- Self-hosting with [Docker](https://docs.chainos.run/self-hosted/docker/), on [Linux](https://docs.chainos.run/self-hosted/linux/), on [ServerOS](https://docs.chainos.run/self-hosted/serveros/), on [Railway](https://docs.chainos.run/self-hosted/railway/) and on [Render](https://docs.chainos.run/self-hosted/render/), plus configuration, the public address, secrets and backups
- Building workflows, triggers, scheduling and the built-in nodes
- Plugins and the MCP server

## Community

Ask questions, share workflows and follow development on the [ChainOS Discord](https://discord.gg/UdydDa7Dm4).

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) to set up the repo and send a pull request.

## License

ChainOS is open source under the [GNU Affero General Public License v3.0](LICENSE). You can use, self-host, modify and redistribute it for free. If you distribute a modified version, or let other people use one over a network, you have to publish its source code under the same license.

The ChainOS name and logo are not covered by that license. A fork that is offered as a product or a service needs its own name; see the [trademark policy](TRADEMARKS.md).
