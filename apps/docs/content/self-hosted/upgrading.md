---
title: Upgrading
description: Move a self-hosted ChainOS to a new version, check that it worked, and roll back if it did not.
---

A new version applies its own database changes when it starts, and backs the database up first. An upgrade is a pull and a restart, and a rollback is one command.

## Find out about new versions

When a new version is out, ChainOS shows a notice at the bottom of the sidebar with a link to this guide. Dismiss it and it stays hidden until the next version. To turn the check off, set `UPDATE_CHECK=false`. See [Configuration](/self-hosted/configuration/#update-check).

To hear about releases outside the app, watch the [GitHub repository](https://github.com/ahm0xc/ChainOS) for releases, or follow its [release feed](https://github.com/ahm0xc/ChainOS/releases.atom).

## Before you upgrade

1. Read the [release notes](https://github.com/ahm0xc/ChainOS/releases) for the versions between yours and the new one.
2. Let important runs finish. Runs that are in progress when the server stops are marked Failed.
3. Make your own [backup](/self-hosted/backups/#make-a-backup) of the data folder if you want a copy off the server, or if your database is not a SQLite file.

ChainOS backs up a SQLite database by itself before a new version changes it. See [Automatic backups](#automatic-backups).

::caution
Once a new version has changed the database, an older version cannot use it. A backup from before the upgrade is the only way back.
::

## Upgrade on Docker

```sh
docker compose pull
docker compose up -d
```

The compose file uses the `latest` image. To stay on a specific version, set `CHAINOS_IMAGE_TAG` in the `.env` file next to `docker-compose.yml`. The tag is the version number without the `v`:

```sh
CHAINOS_IMAGE_TAG=0.2.0
```

A compose file from before this setting existed has `image: ghcr.io/ahm0xc/chainos:latest`. Change `latest` to the version number there instead.

## Upgrade on Linux

Run the installer again. It replaces the program and keeps your data folder and `secrets.env`.

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

To install a specific version, set `CHAINOS_VERSION`:

```sh
curl -fsSL https://chainos.run/install.sh | sudo CHAINOS_VERSION=v0.2.0 sh
```

## Check that it worked

On Docker:

```sh
docker compose logs --tail 50 chainos
```

On Linux:

```sh
sudo journalctl -u chainos -n 50
```

Then open ChainOS, sign in, and open a workflow you use. If your workflows are published, run one and look at the result in the run history.

## Apply database changes yourself

With `AUTO_MIGRATE=false`, a new version does not change the database when it starts. See [Configuration](/self-hosted/configuration/) for the setting. Leave it on unless you have a reason to review changes first.

## Automatic backups

When a new version is about to change the database, ChainOS first copies it into a `backups` folder beside it, inside the data folder. Each backup is named after the time it was made and the version it was made on:

```
chainos-20261227T101530Z-from-v0.2.0.db
```

That file is the database as version 0.2.0 left it, right before the upgrade.

- A backup is only made when the new version has database changes to apply. Many versions have none.
- The three newest backups are kept. Change the number with `UPGRADE_BACKUPS`, or set it to `0` to turn them off. See [Configuration](/self-hosted/configuration/#database).
- Each backup is a full copy of the database, so it takes as much disk space as the database does.
- If the backup cannot be made, for example because the disk is full, ChainOS stops before changing anything and the log says why.
- Backups are only made for a SQLite file. With a database server, use the backups of that server.
- The backup does not include `secrets.env`. An upgrade never changes that file.

The first upgrade to a version that makes these backups cannot tell which version it came from on Docker, so that one backup is named `from-unknown`.

These backups are for rolling back. They sit on the same disk as the database, so they do not replace [your own backups](/self-hosted/backups/).

## Roll back

A rollback puts back the backup made before the upgrade and installs the version it was made on.

::caution
Everything created after that backup is lost: new and edited workflows, runs, secrets and accounts. Roll back soon after an upgrade that went wrong, not days later.
::

The database you roll back from is not deleted. It is moved to a `replaced-<time>` folder inside `backups`. Delete that folder once you are sure you do not need it.

### Roll back on Linux

```sh
curl -fsSL https://chainos.run/install.sh | sudo sh -s -- --rollback
```

The installer stops ChainOS, restores the newest backup, installs the version that backup was made on, and starts it.

To restore an older backup, pass its file name. List them with `ls` in the `backups` folder of your [data folder](/self-hosted/backups/#what-to-back-up).

```sh
curl -fsSL https://chainos.run/install.sh | sudo CHAINOS_BACKUP=chainos-20261227T101530Z-from-v0.2.0.db sh -s -- --rollback
```

If the backup is named `from-unknown`, say which version to install with `CHAINOS_VERSION`:

```sh
curl -fsSL https://chainos.run/install.sh | sudo CHAINOS_VERSION=v0.2.0 sh -s -- --rollback
```

### Roll back on Docker

1. Stop ChainOS.

   ```sh
   docker compose stop
   ```

2. List the backups.

   ```sh
   docker compose run --rm chainos backups
   ```

3. Restore the newest one, or pass the file name of another.

   ```sh
   docker compose run --rm chainos restore
   ```

   The command ends by naming the version to start and its image tag.

4. Set that tag in `.env`, so the older version starts and stays.

   ```sh
   CHAINOS_IMAGE_TAG=0.2.0
   ```

5. Start ChainOS.

   ```sh
   docker compose up -d
   ```

Do not skip step 1. Restoring while ChainOS is running damages the database.

### Roll back without an automatic backup

Without a backup in the `backups` folder, use one you made yourself:

1. Stop ChainOS.
2. Unpack your backup into an empty data folder. See [Restore](/self-hosted/backups/#restore).
3. Install the older version with the steps above, using its version number.
4. Start ChainOS.

### Upgrade again later

Remove `CHAINOS_IMAGE_TAG` on Docker, or run the installer without `--rollback` on Linux. ChainOS makes a new backup before it changes the database again.

## An older version will not start

ChainOS checks the database when it starts. If a newer version has already changed it, the older version stops and the log says so, instead of running on a database it does not understand:

```
This database was changed by a newer ChainOS than v0.2.0, so this version will not start on it.
```

This happens when you install an older version without restoring a backup. Either [roll back](#roll-back) properly, or install the newer version again.

`ALLOW_NEWER_DATABASE=true` skips the check. Use it only if you know the older version works with the newer database. It can fail in ways that are hard to see.
