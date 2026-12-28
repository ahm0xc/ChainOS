---
title: Linux
description: Install ChainOS as a systemd service, without Docker.
---

The installer sets ChainOS up as a systemd service. It suits small boards, such as a Raspberry Pi with 512 MB of memory, where Docker is more than you want to run.

## Requirements

- Linux on 64-bit x86 or 64-bit ARM
- systemd
- Node.js 24 or newer
- `curl` and `tar`

## Install

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

The installer downloads the latest release, asks how ChainOS should run, and starts a `chainos` service. It prints each step as it goes, then waits until ChainOS answers before it reports that it is running. Open `http://localhost:5690` and [create your account](/self-hosted/first-steps/).

## How it runs

The installer asks you to choose one of two modes:

- **As your account** (the default). ChainOS runs as the account that ran `sudo` and uses the Node.js that account already has, including one from nvm, fnm or volta. Its data goes in your home folder.
- **Isolated.** ChainOS runs as a separate `chainos` system user that cannot see your home folder. It needs a Node.js that every account can use, such as one in `/usr/bin`.

Running as your account is simpler. Isolated is safer, because a problem in ChainOS or in a plugin cannot reach your files, SSH keys or `sudo`. Choose isolated for a machine that is open to the internet.

To skip the question, pass the mode to the installer:

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh -s -- --isolated
```

When there is no terminal to ask on, the installer picks your account. Upgrades keep the mode you chose first. To switch modes, back up your data, [remove the install](#remove), and install again.

## Where things go

| Path                       | What it holds                                             |
| -------------------------- | --------------------------------------------------------- |
| `/opt/chainos`             | The app. Replaced on every install.                       |
| `~/.local/share/chainos`   | The database and `secrets.env`, when run as your account. |
| `/var/lib/chainos`         | The database and `secrets.env`, when run isolated.        |
| `/etc/chainos/chainos.env` | Your settings. Written on the first install only.         |

## Installer options

Set these after `sudo` to change what the installer does:

| Variable             | What it does                                                           |
| -------------------- | ---------------------------------------------------------------------- |
| `CHAINOS_MODE`       | `user` or `isolated`, the same as passing `--user` or `--isolated`.    |
| `CHAINOS_URL`        | The public address. Written to `BETTER_AUTH_URL` on the first install. |
| `CHAINOS_PORT`       | The port to listen on, 5690 by default.                                |
| `CHAINOS_VERSION`    | A release tag, such as `v0.1.1`, instead of the latest release.        |
| `CHAINOS_MEMORY_MAX` | A memory cap for the service, such as `300M`.                          |
| `CHAINOS_NODE`       | The full path to Node.js, when the installer cannot find it.           |

```sh
curl -fsSL https://chainos.run/install.sh | sudo CHAINOS_URL=https://chainos.example.com sh
```

## Change a setting

Edit `/etc/chainos/chainos.env`, then restart the service:

```sh
sudo systemctl restart chainos
```

[Configuration](/self-hosted/configuration/) lists every setting.

## Upgrade

Run the installer again. It replaces the app and keeps your data and settings.

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

To go back to the version before, run it with `--rollback`. It restores the backup ChainOS made before the upgrade, so everything created since is lost. See [Roll back on Linux](/self-hosted/upgrading/#roll-back-on-linux).

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh -s -- --rollback
```

## Remove

Stop the service and delete the app and its settings:

```sh
sudo systemctl disable --now chainos
sudo rm /etc/systemd/system/chainos.service
sudo rm -rf /opt/chainos /etc/chainos
sudo systemctl daemon-reload
```

This leaves your data in place, so installing again picks up where you left off. To keep it, copy the data folder somewhere safe first. Include `secrets.env`, because without its key your saved secrets and plugin credentials cannot be read.

To delete the data as well, remove the folder for your mode:

```sh
rm -rf ~/.local/share/chainos
```

Run that as your own account, without `sudo`, if ChainOS ran as your account. For an isolated install, also remove the `chainos` user:

```sh
sudo rm -rf /var/lib/chainos
sudo userdel chainos
```

## Logs and status

```sh
journalctl -u chainos -f
systemctl status chainos
```

## Small boards

On a board with 512 MB of memory:

1. Set `MAX_CONCURRENT_RUNS=1` in `/etc/chainos/chainos.env`, so only one workflow runs at a time.
2. Install with `CHAINOS_MEMORY_MAX=300M`, so the service cannot starve the rest of the system.

## From source

To run a build of your own, you need [Bun](https://bun.sh) and Node.js:

```sh
bun install
cp .env.example apps/web/.env.local
bun run build
cd apps/web && node --env-file=.env.local .output/server/index.mjs
```

Fill in `BETTER_AUTH_SECRET` in `.env.local` first, with at least 32 characters. Outside Docker and the installer, nothing generates it for you.
