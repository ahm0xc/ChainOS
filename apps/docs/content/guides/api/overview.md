---
title: API
description: Manage and run your workflows from your own code with an API key.
---

ChainOS has an HTTP API for scripts and services. With it you can list, create, change, publish and run workflows, and read their runs, without opening the app.

The API is at your ChainOS address followed by `/api/v1`:

```text
http://localhost:5690/api/v1
```

To let an AI app work in your account instead, see [Connect an agent](/guides/agents/connect/).

## Create an API key

1. Open **Settings**, then **API keys**.
2. Select **New API key** and give it a name that says where it will be used.
3. Choose its permissions, the projects it can use and when it expires.
4. Select **Create key** and copy the key.

The key is shown in full only once. ChainOS stores a hash of it, so nobody can read it back later, including you. If you lose a key, delete it and create a new one.

Keep keys on servers you control. Do not put one in a web page, a mobile app or a public repository.

## Send the key

Send the key as a Bearer token with every request:

```sh
curl http://localhost:5690/api/v1/workflows \
  -H "Authorization: Bearer $CHAINOS_API_KEY"
```

The `X-API-Key` header works too, for tools that cannot send a Bearer token.

## Permissions

A key has one or more of these permissions. They are the same ones an AI app asks for when it connects.

| Permission           | Name            | What it allows                                                                    |
| -------------------- | --------------- | --------------------------------------------------------------------------------- |
| **See your work**    | `chainos:read`  | List and read projects, workflows and runs. Every key has this.                   |
| **Change your work** | `chainos:write` | Create, change, duplicate and trash workflows.                                    |
| **Run workflows**    | `chainos:run`   | Start, cancel, replay and resume runs, publish workflows and turn them on or off. |

A request that needs a permission the key lacks gets a `403`.

## Projects a key can use

A key can use every project in your account, or only the projects you tick when you create it.

A key limited to some projects cannot see anything outside them. Workflows and runs in other projects are left out of lists, and asking for one by id gets a `404`, the same as if it did not exist.

Where an endpoint takes a `project`, it accepts the project's id or its slug.

## Expiry

A key can last until you delete it, or expire after 7, 30, 60 or 90 days or on a date you pick. An expired key gets a `401`. It stays in the list marked **Expired** until you delete it.

The list also shows when each key was last used, so you can find keys nothing uses any more.

## Errors

A failed request answers with a status code and a JSON body:

```json
{
  "error": {
    "code": "conflict",
    "message": "The workflow changed since revision 3. It is now at revision 4. Read it again and reapply your change."
  }
}
```

| Status | Code                 | Meaning                                                                  |
| ------ | -------------------- | ------------------------------------------------------------------------ |
| `400`  | `invalid_request`    | The path, query string or body is not valid. `details` lists the fields. |
| `401`  | `unauthorized`       | No key was sent, or the key is wrong, deleted or expired.                |
| `402`  | `run_limit_reached`  | Your plan has no runs left this month.                                   |
| `403`  | `forbidden`          | The key lacks the permission the request needs.                          |
| `404`  | `not_found`          | Nothing has that id, or it is in a project the key cannot use.           |
| `405`  | `method_not_allowed` | The path exists but does not take that method.                           |
| `409`  | `conflict`           | The workflow changed since the revision you sent.                        |
| `422`  | `unprocessable`      | The request is valid but breaks a rule. The message says which.          |
| `500`  | `internal_error`     | Something went wrong on the server.                                      |

## Runs started over the API

A run started over the API shows **API** as what started it. It counts toward your usage like any other run, and if it fails it starts the workflow's error workflow, when one is set.

Starting a run answers at once, with the run queued. To get the result in the same request, send `waitSeconds`, up to 120. The request then stays open until the run finishes or pauses at a Wait node. If the time runs out first, you get the run as it is, and you can ask again with `GET /runs/{runId}?waitSeconds=30`.

## Limits

An account can have up to 50 API keys. Requests are not rate limited.

## OpenAPI file

The API describes itself as an OpenAPI 3.1 file, which needs no key to read:

```text
http://localhost:5690/api/v1/openapi.json
```

Load it into a tool such as Postman or Bruno, or use it to generate a client. The [API reference](/guides/api/reference/) lists the same endpoints.
