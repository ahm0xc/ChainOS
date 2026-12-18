---
title: Installation
description: Get ChainOS running with Docker, or as a service on Linux.
---

ChainOS runs on 64-bit x86 and 64-bit ARM. Pick the install that fits your machine. Both download a release, so nothing is compiled on your server.

::tabs

:::tab{label="Docker"}
```sh
curl -fsSLO https://github.com/ahm0xc/ChainOS/releases/latest/download/docker-compose.yml
docker compose up -d
```

The database and the generated secrets live in the `chainos-data` volume.
:::

:::tab{label="Linux"}
```sh
curl -fsSL https://chainos.run/install.sh | sudo sh
```

This needs Node.js 22 or newer and systemd. It asks whether ChainOS should run as your account or as an isolated system user, then installs it as a `chainos` service.
:::

:::tab{label="Render"}
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/ahm0xc/ChainOS)

Render creates the service from the repository's `render.yaml`. See [Render](/self-hosted/render/) for the steps.
:::

:::tab{label="Railway"}
[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/O-wGyk)

Railway creates the service from the ChainOS template. See [Railway](/self-hosted/railway/) for the steps.
:::

:::tab{label="ServerOS"}
Deploy ChainOS from the ServerOS Marketplace, with a domain and HTTPS. See [ServerOS](/self-hosted/serveros/) for the steps.
:::

::

## Create your account

Open `http://localhost:5690` and choose **Create account**. Enter a name, an email and a password of at least 8 characters.

You land in a project called **Personal**, which every new account gets.

::caution
Anyone who can reach the address can create an account. Keep ChainOS on a private network, or behind a proxy that controls who gets in, until you have set it up the way you want.
::

## Use it from another device

`http://localhost:5690` only works on the machine that runs ChainOS. To open it from elsewhere, or to receive webhooks from the internet, give it a public HTTPS address. See [The public address](/self-hosted/public-address/).

## Next

- [Introduction](/general/getting-started/introduction/) explains what you can build once it is running.
- [Docker](/self-hosted/docker/) and [Linux](/self-hosted/linux/) cover each install in full.
