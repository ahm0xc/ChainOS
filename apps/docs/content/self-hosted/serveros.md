---
title: ServerOS
description: Run ChainOS on your own server with ServerOS, deployed from its Marketplace with a domain and HTTPS.
---

ServerOS lets you manage a server from your browser. Its Marketplace has a ChainOS app, so you can deploy ChainOS on your own machine without writing a Compose file or running a command.

## Deploy

You need a ServerOS account with a machine connected, or a server from ServerOS.

1. Go to [cloud.serveros.com](https://cloud.serveros.com/) and sign in. Open **Marketplace** in the sidebar.

   ![The ServerOS sidebar with Marketplace highlighted](/images/self-hosted/serveros/marketplace.jpg)

2. Search for **ChainOS** and click **Deploy**.

   ![The Marketplace search results with ChainOS and its Deploy button highlighted](/images/self-hosted/serveros/search.jpg)

3. Under **Domain**, enter the domain you want ChainOS to run on, or use the free one ServerOS gives you.

   With your own domain, add the DNS record ServerOS shows you, then click **Check again** to verify it. HTTPS starts once the record points at your machine, which can take a few minutes. If the domain is on Cloudflare, set the record to **DNS only** (grey cloud) so the certificate can be issued.

   ![The Set up ChainOS dialog with the Domain field and Check again button highlighted](/images/self-hosted/serveros/domain.jpg)

4. Scroll down to **Public URL** and enter the same address you used for the domain. Then click **Deploy ChainOS**.

   ![The Public URL field and the Deploy ChainOS button highlighted](/images/self-hosted/serveros/deploy.jpg)

When the deploy finishes, open your domain and [create your account](/self-hosted/first-steps/).

::caution
Anyone who can open the address can create an account until you close registration. Sign up straight away, then set `SIGNUP_MODE`. See [Who can create an account](/self-hosted/configuration/#who-can-create-an-account).
::

## Public URL

Enter the **Public URL** as the address people open in the browser, starting with `https://`, for example `https://demo.example.com`. Sign-in fails when it differs from the address in the browser. If you change the domain later, change the Public URL to match.

## Port and service name

ServerOS fills in the service name `chainos` and port `5690`. Keep both unless the port is already used by another service on the machine.
