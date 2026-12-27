---
title: Docker
description: Run ChainOS with Docker Compose.
---

The Docker image runs on 64-bit x86 and 64-bit ARM. It holds the whole app, and keeps its data in one volume.

## Install

```sh
curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml
docker compose up -d
```

Open `http://localhost:5690` and [create your account](/self-hosted/first-steps/).

## The compose file

```yaml title="docker-compose.yml"
services:
  chainos:
    image: ghcr.io/ahm0xc/chainos:${CHAINOS_IMAGE_TAG:-latest}
    restart: unless-stopped
    ports:
      - "${PORT:-5690}:${PORT:-5690}"
    env_file:
      - path: .env
        required: false
    volumes:
      - chainos-data:/data

volumes:
  chainos-data:
```

## Change a setting

Put settings in a file named `.env` next to `docker-compose.yml`, then start the container again:

```ini title=".env"
BETTER_AUTH_URL=https://chainos.example.com
MAX_CONCURRENT_RUNS=2
```

```sh
docker compose up -d
```

[Configuration](/self-hosted/configuration/) lists every setting.

## Where the data lives

The `chainos-data` volume is mounted at `/data` in the container. It holds:

| File          | What it is                                                                      |
| ------------- | ------------------------------------------------------------------------------- |
| `chainos.db`  | The database, with every workflow, run, secret and setting.                     |
| `secrets.env` | A sign-in secret and an encryption key, generated on the first start.           |
| `files`       | Files that runs in progress are using, when `BINARY_DATA_MODE` is `filesystem`. |

Back up the first two. See [Backups](/self-hosted/backups/).

## Upgrade

```sh
docker compose pull
docker compose up -d
```

Database changes are applied when the new version starts, after a backup of the database. To go back to the version before, see [Roll back on Docker](/self-hosted/upgrading/#roll-back-on-docker).

## Pin a version

`latest` follows the newest release. To stay on one version, set `CHAINOS_IMAGE_TAG` to a version number in `.env`:

```sh
CHAINOS_IMAGE_TAG=0.1.1
```

## Logs

```sh
docker compose logs -f chainos
```
