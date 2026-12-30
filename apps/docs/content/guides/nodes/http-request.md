---
title: HTTP Request
description: Call any API and use the response in later nodes.
---

The HTTP Request node sends a request and returns the response. Use it for any service that has no plugin. Check the [plugins](/plugins/overview/) first, since a plugin handles sign-in and gives you ready-made nodes.

## Fields

| Field                      | Default           | Notes                                              |
| -------------------------- | ----------------- | -------------------------------------------------- |
| **Method**                 | `GET`             | `GET`, `POST`, `PUT`, `PATCH` or `DELETE`.         |
| **URL**                    |                   | Required. Must start with `http://` or `https://`. |
| **Authentication**         | **None**          | A saved credential that signs the request.         |
| **Headers**                |                   | Name and value pairs.                              |
| **Query**                  |                   | Name and value pairs, added to the URL.            |
| **Body**                   | **None**          | **None**, **JSON**, **Text** or **Form**.          |
| **Body content**           |                   | For **Form**, write one `key=value` per line.      |
| **Timeout in seconds**     | `30`              | 1 to 120.                                          |
| **Retries**                | `0`               | 0 to 3. Not used while **Retry on fail** is on.    |
| **On a 4xx or 5xx status** | **Fail the node** | **Fail the node** or **Return the response**.      |

Every field takes [expressions](/guides/workflows/expressions/).

The `Content-Type` header is set from **Body**, unless you set one yourself. A body is never sent with a `GET` request.

## Output

```json
{
  "status": 200,
  "headers": { "content-type": "application/json" },
  "body": { "id": 42, "name": "Ada" }
}
```

`body` is parsed when the response is JSON. Otherwise it is text.

Read it in a later node with the node's key:

```text
{{ nodes.http_1.body.name }}
```

## Authentication

Choose a saved credential in **Authentication** and the node signs the request with it. You save a credential once per project and pick it by name in any HTTP Request node. With **None**, the request is sent as you wrote it.

There are two kinds of credential to pick from.

### HTTP credentials

For an API that has no plugin, add an [HTTP credential](/plugins/http-credentials/): choose **New** beside the field, or open the project's **Plugins** tab and add **HTTP credentials**.

| Type              | What it sends                                                                     |
| ----------------- | --------------------------------------------------------------------------------- |
| **Bearer token**  | `Authorization: Bearer <token>`.                                                  |
| **Basic auth**    | A user name and password in a `Basic` `Authorization` header.                     |
| **Header**        | A secret value in a header you name, such as `X-API-Key`.                         |
| **Query**         | A secret value in a query parameter you name, such as `api_key`.                  |
| **OAuth2**        | An access token from a browser sign-in, renewed automatically when it expires.    |
| **OAuth2 client** | An access token from the client credentials grant, fetched again when it expires. |

### A plugin's connection

A plugin you have already installed, such as Slack, GitHub or Gmail, can sign the request too. Use this to call an endpoint the plugin has no node for. The request uses the same account and permissions as the plugin's own nodes.

Plugins that connect to a server you name yourself, such as Supabase, Shopify, PostgreSQL and S3, and plugins that sign in some other way, such as Telegram, are not offered here.

### Where a credential is sent

A credential is only ever sent to the places it belongs:

- An HTTP credential is sent only to the **Allowed domains** saved with it.
- A plugin's connection is sent only to that plugin's own service, for example `slack.com` for Slack.
- The **URL** must start with `https://`, unless your server [allows private network addresses](/self-hosted/configuration/#private-network).

A request to any other address fails before it is sent. This also holds when the URL comes from an expression, so data from a trigger cannot point your credential at someone else's server. When a redirect leads to another host, the credential is not sent along.

The credential's header or query parameter replaces one of the same name set on the node. Its values are replaced with `[secret]` in run history, including the token an OAuth2 credential fetches.

### A secret in a header

You can still save a key as a [secret](/guides/projects/secrets/) and write the header yourself:

| Name            | Value                          |
| --------------- | ------------------------------ |
| `Authorization` | `Bearer {{ secrets.API_KEY }}` |

The secret's value is hidden in run history, but nothing limits where the header is sent, and it cannot sign in with OAuth2. Prefer a saved credential.

## Retries

With **Retries** above 0, the node tries again after a network error, a `429` response or a `5xx` response. It waits 0.5 seconds, then 1 second, then 2 seconds.

**Retry on fail** in the node's settings does more: it waits as long as the service asks with `Retry-After`, can wait minutes or hours without holding the run, can leave out failures a retry cannot fix, and shows each try in the run view. See [Retries](/guides/workflows/errors/#retries). While it is on, **Retries** is not used, so each try sends the request once.

## Values in a JSON body

In a **JSON** body, a `{{ }}` value inside quotes is escaped, so it always stays inside that string. Outside quotes it is written as a JSON value: text becomes a quoted string, a missing value becomes `null`, and objects and lists are written as they are. A body that is only one `{{ }}` is sent as that value.

## Error statuses

By default a `4xx` or `5xx` response fails the node. Set **On a 4xx or 5xx status** to **Return the response** to get the response as normal output, then branch on `status` with an If node.

## Limits

- A response larger than 5 MB is not read, and the node fails.
- A request body larger than 5 MB is not sent, and the node fails.
- The response is returned as text or JSON. To download a file, use a plugin node such as Google Drive's Download File.
- The node follows up to 5 redirects. When one leads to another host, `Authorization` and your own headers, such as an API key, are not sent along. A body is never sent to another host, so a redirect that would take it there fails the node. Use the final address in **URL** instead.
- Addresses on your private network are blocked unless you [allow them](/self-hosted/configuration/#private-network).
