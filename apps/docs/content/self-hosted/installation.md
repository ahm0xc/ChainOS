---
title: Installation
description: Get ChainOS running with Docker, or as a service on Linux.
---

ChainOS runs on 64-bit x86 and 64-bit ARM. Pick where you want to run it, and follow its guide.

::cards

:::card{title="Docker" icon="docker-light.svg" iconDark="docker-dark.svg" href="/self-hosted/docker/"}
The simplest upgrade path, if you already use Docker.
:::

:::card{title="Linux" icon="linux.svg" href="/self-hosted/linux/"}
A systemd service without Docker, for small boards.
:::

:::card{title="ServerOS" icon="serveros.png" href="/self-hosted/serveros/"}
Deploy from the ServerOS Marketplace, with a domain and HTTPS.
:::

:::card{title="Railway" icon="railway-light.svg" iconDark="railway-dark.svg" href="/self-hosted/railway/"}
A hosted server with HTTPS and a volume, managed in Railway.
:::

:::card{title="Render" icon="render-light.svg" iconDark="render-dark.svg" href="/self-hosted/render/"}
A hosted server with HTTPS and no machine to manage.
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
