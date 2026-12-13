---
title: Backups and upgrades
description: What to back up, how to restore it, and how to move to a new version.
---

## What to back up

Everything ChainOS keeps is in its data folder:

| File          | What it is                                                           |
| ------------- | -------------------------------------------------------------------- |
| `chainos.db`  | The database: accounts, workflows, runs, secrets and settings.       |
| `secrets.env` | The sign-in secret and the encryption key, generated on first start. |

With `BINARY_DATA_MODE=filesystem` there is also a `files` folder. It only holds the files of runs in progress, so it does not need a backup.

The data folder is the `chainos-data` volume on Docker, and on the Linux install it is `~/.local/share/chainos` when ChainOS runs as your account, or `/var/lib/chainos` when it runs isolated. `DATA_DIR` in `/etc/chainos/chainos.env` shows which.

:::danger
Back up `secrets.env` together with the database. Secrets and plugin credentials are encrypted with the key in that file. Without it they cannot be read, and you would have to add them all again.
:::

## Make a backup

The database is a SQLite file in WAL mode, so recent changes can sit in `chainos.db-wal` beside it. The safe way to copy it is to stop ChainOS first.

On Linux:

```sh
sudo systemctl stop chainos
sudo tar -czf chainos-backup.tar.gz -C "$(sudo sed -n 's/^DATA_DIR=//p' /etc/chainos/chainos.env)" .
sudo systemctl start chainos
```

On Docker:

```sh
docker compose stop
docker run --rm -v chainos_chainos-data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/chainos-backup.tar.gz -C /data .
docker compose start
```

The volume's full name starts with the name of the folder that holds `docker-compose.yml`. Check it with `docker volume ls`.

## Restore

Stop ChainOS, unpack the backup into an empty data folder, and start it again. Keep `BETTER_AUTH_URL` the same as before, or update the webhook URLs and redirect URIs that used the old address.

## Upgrade

The short version is below. [Upgrading](/docs/self-hosted/upgrading/) has the full guide, including how to pin a version and roll back.

On Docker:

```sh
docker compose pull
docker compose up -d
```

On Linux, run the installer again:

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

A new version applies its database changes when it starts. Runs that were in progress when the server stopped are marked Failed.

:::caution
Make a backup before you upgrade. Once a new version has changed the database, an older version may not be able to read it.
:::

## Move to another server

1. Make a backup on the old server.
2. Install ChainOS on the new server and stop it.
3. Unpack the backup into the new data folder.
4. Start ChainOS and point your address at the new server.
