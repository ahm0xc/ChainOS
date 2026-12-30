---
title: The public address
description: Reach ChainOS from other devices and receive webhooks, over HTTPS.
---

`BETTER_AUTH_URL` is the address people open ChainOS at. Sign-in, webhook URLs, plugin sign-in and the MCP server address are all built from it.

Out of the box it is `http://localhost:5690`, which only works on the machine that runs ChainOS.

## The rules

- The address must start with `https://`, unless it is `http://localhost`. ChainOS refuses to start otherwise.
- Write it without a trailing slash.
- It has to match the address in the browser. Sign-in fails when they differ.

## Set it up

ChainOS does not handle HTTPS itself. Put it behind something that does, then tell ChainOS its address.

1. Point a reverse proxy or a tunnel at port 5690.
2. Set `BETTER_AUTH_URL` to the HTTPS address.
3. Restart ChainOS.

### A reverse proxy

With [Caddy](https://caddyserver.com), which gets a certificate for you:

```text title="Caddyfile"
chainos.example.com {
	reverse_proxy localhost:5690
}
```

Any proxy works, including nginx and Traefik. The run view updates live over a long-lived connection, so turn off response buffering if your proxy buffers by default.

### A tunnel

A tunnel gives a machine at home a public HTTPS address without opening a port. Cloudflare Tunnel and Tailscale Funnel both work. Point the tunnel at `http://localhost:5690`.

### Then set the address

For Docker, in `.env` next to `docker-compose.yml`:

```ini title=".env"
BETTER_AUTH_URL=https://chainos.example.com
```

For the Linux install, in `/etc/chainos/chainos.env`, followed by `sudo systemctl restart chainos`.

## What depends on it

| Feature                                                           | Why it needs a public address                            |
| ----------------------------------------------------------------- | -------------------------------------------------------- |
| Webhook triggers                                                  | Outside services have to reach `/api/hooks/<token>`.     |
| GitHub, Linear, RevenueCat, Shopify, Typeform and Vercel triggers | ChainOS registers a webhook that points at your address. |
| Google plugins                                                    | Google sends you back to `/api/plugins/oauth/callback`.  |
| Sign in with GitHub                                               | GitHub sends you back to `/api/auth/callback/github`.    |
| Coding agents on other machines                                   | They connect to `/mcp`.                                  |

After changing the address, update any webhook URLs you gave to other services, and the redirect URIs in your Google and GitHub apps.

## Who can sign up

By default anyone who can open the address can create an account. Each account only sees its own projects. After you have signed up, set `SIGNUP_MODE` so strangers cannot register. See [Who can create an account](/self-hosted/configuration/#who-can-create-an-account).
