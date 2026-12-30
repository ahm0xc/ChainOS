---
title: HTTP credentials
description: Save a token, a password, an API key or an OAuth2 sign-in once, and sign any HTTP Request node with it.
---

HTTP credentials are for APIs that have no plugin. You save a credential once in a project, then pick it by name under **Authentication** in any [HTTP Request](/guides/nodes/http-request/#authentication) node. This plugin adds no nodes of its own.

A saved value is encrypted, is never shown again, cannot be read by an expression or a coding agent, and is replaced with `[secret]` in run history.

## Set up

::steps

:::step{title="Add a credential"}
Open your project, go to the **Plugins** tab and choose the **+** on **HTTP credentials**. You can also choose **New** beside **Authentication** in an HTTP Request node.
:::

:::step{title="Choose a type"}
Pick the type the API asks for. The [types](#types) below list what each one sends.
:::

:::step{title="Name where it may be sent"}
Fill in **Allowed domains** with the API's domain, such as `api.example.com`. See [Allowed domains](#allowed-domains).
:::

:::step{title="Pick it in a node"}
In an HTTP Request node, choose the credential under **Authentication**.
:::

::

## Types

| Type              | Fields                                                                 | What it sends                                             |
| ----------------- | ---------------------------------------------------------------------- | --------------------------------------------------------- |
| **Bearer token**  | **Token**                                                              | `Authorization: Bearer <token>`                           |
| **Basic auth**    | **User name**, **Password**                                            | `Authorization: Basic <encoded user name and password>`   |
| **Header**        | **Header name**, **Value**                                             | The value in the header you name, such as `X-API-Key`     |
| **Query**         | **Parameter name**, **Value**                                          | The value in the query string, such as `?api_key=<value>` |
| **OAuth2**        | **Authorization URL**, **Token URL**, **Client ID**, **Client secret** | `Authorization: Bearer <access token>` after a sign-in    |
| **OAuth2 client** | **Token URL**, **Client ID**, **Client secret**, **Scopes**            | `Authorization: Bearer <access token>` with no sign-in    |

Prefer **Header** to **Query** when the API accepts both, because addresses are written to logs more often than headers.

## Allowed domains

Every credential lists the domains it may be sent to, separated by commas or spaces.

| You write         | The credential is sent to                            |
| ----------------- | ---------------------------------------------------- |
| `api.example.com` | That host only.                                      |
| `*.example.com`   | Any host under `example.com`, but not `example.com`. |

A request to any other host fails before it is sent, and the credential is only sent over `https://`. A pattern that would match every site, such as `*` or `*.com`, is refused.

This is what keeps a credential safe when a URL is built from data. If a workflow calls `{{ trigger.body.callback }}` and someone sends your webhook their own address, the request is refused instead of delivering your token to them.

## OAuth2

**OAuth2** signs you in through the service in your browser, using the authorization code flow with PKCE.

::steps

:::step{title="Create an OAuth app"}
In the service's developer settings, create an OAuth app. Add the **Redirect URI** shown in the dialog to it.
:::

:::step{title="Fill in the details"}
Copy the **Authorization URL** and **Token URL** from the service's API documentation, and the **Client ID** and **Client secret** from the app. Both URLs must start with `https://`. Leave the secret empty for a public client.
:::

:::step{title="Choose scopes"}
Turn on **Use custom scopes** and list the scopes the API needs, one per line. Leave it off to request none.
:::

:::step{title="Connect"}
Choose **Connect with OAuth2** and allow access.
:::

::

ChainOS saves the access token and, when the service gives one, the refresh token. When the access token is about to expire, it is renewed with the refresh token and the new tokens are saved. A service that swaps the refresh token on every use is handled too.

If the service gives no refresh token, the credential works until the access token expires. Then choose **Reconnect** on it in the **Plugins** tab.

**OAuth2 client** uses the client credentials grant. There is no sign-in: ChainOS asks the **Token URL** for an access token with the client ID and secret, and asks again when it expires. **Test** checks that the token URL returns a token.

Most services read the client ID and secret from the request body. If yours wants them in a `Basic` `Authorization` header, change **Send the client ID and secret**.

## Change a credential

Choose **Edit** on a credential in the **Plugins** tab to rename it or replace its values. Leave a secret field empty to keep the saved value. To change the details of an **OAuth2** credential, add a new one.

A credential cannot be removed while an HTTP Request node still uses it.

## Templates

A [template](/guides/workflows/templates/) never contains a credential. It records only the type a node needs. Whoever imports it sees that under **Setup** and connects their own.

## Limits

- Digest authentication is not supported.
- An **OAuth2** sign-in is added in the app. A coding agent can add the other types.
- An OAuth2 token URL on a private network address is blocked unless you [allow private addresses](/self-hosted/configuration/#private-network).
