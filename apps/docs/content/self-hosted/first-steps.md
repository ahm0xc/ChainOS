---
title: First steps
description: Create the first account on a new install, and open it from other devices.
---

Once ChainOS is running, whichever install you used, it serves the app at `http://localhost:5690` on that machine. If you have not installed it yet, pick an install on the [Self-hosting](/self-hosted/overview/#pick-an-install) page first.

## Create your account

Open `http://localhost:5690` and choose **Create account**. Enter a name, an email and a password of at least 8 characters.

You land in a project called **Personal**, which every new account gets.

By default anyone who can reach the address can create an account. After you have signed up, set `SIGNUP_MODE` to `first-user` or `closed` so strangers cannot register. See [Configuration](/self-hosted/configuration/#who-can-create-an-account).

## Use it from another device

`http://localhost:5690` only works on the machine that runs ChainOS. To open it from elsewhere, or to receive webhooks from the internet, give it a public HTTPS address. See [The public address](/self-hosted/public-address/).

## Next

- [Quickstart](/guides/getting-started/quickstart/) builds your first workflow.
- [The public address](/self-hosted/public-address/) puts ChainOS on HTTPS so webhooks can reach it.
- [Backups](/self-hosted/backups/) keeps your data safe.
