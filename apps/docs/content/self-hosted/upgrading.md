---
title: Upgrading
description: Move a self-hosted ChainOS to a new version, check that it worked, and go back if it did not.
---

A new version applies its own database changes when it starts, so an upgrade is a back up, a pull and a restart.

## Find out about new versions

When a new version is out, ChainOS shows a notice at the bottom of the sidebar with a link to this guide. Dismiss it and it stays hidden until the next version. To turn the check off, set `UPDATE_CHECK=false`. See [Configuration](/self-hosted/configuration/#update-check).

To hear about releases outside the app, watch the [GitHub repository](https://github.com/ahm0xc/ChainOS) for releases, or follow its [release feed](https://github.com/ahm0xc/ChainOS/releases.atom).

## Before you upgrade

1. Read the [release notes](https://github.com/ahm0xc/ChainOS/releases) for the versions between yours and the new one.
2. Make a [backup](/self-hosted/backups-and-upgrades/#make-a-backup) of the data folder, including `secrets.env`.
3. Let important runs finish. Runs that are in progress when the server stops are marked Failed.

::caution
Once a new version has changed the database, an older version may not be able to read it. The backup is the only way back, so do not skip it.
::

## Upgrade on Docker

```sh
docker compose pull
docker compose up -d
```

The compose file uses the `latest` image. To stay on a specific version, replace the tag in `docker-compose.yml`:

```yaml
image: ghcr.io/ahm0xc/chainos:v0.2.0
```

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

## Roll back

A rollback restores the backup you made before the upgrade. Going back to an older version alone is not enough once the database has changed.

1. Stop ChainOS.
2. Unpack the backup into an empty data folder. See [Restore](/self-hosted/backups-and-upgrades/#restore).
3. Install the older version with the steps above, using its version tag.
4. Start ChainOS.

Changes made after the backup, such as new workflows and runs, are lost.
