---
title: Configuration
description: Every environment variable ChainOS reads, with its default.
---

ChainOS is configured with environment variables. Where you set them depends on the install:

| Install | Where settings go                                                        |
| ------- | ------------------------------------------------------------------------ |
| Docker  | A `.env` file next to `docker-compose.yml`, then `docker compose up -d`. |
| Linux   | `/etc/chainos/chainos.env`, then `sudo systemctl restart chainos`.       |

Every setting is optional on a Docker or Linux install.

## Address and port

| Variable          | Default                 | What it does                                                                                |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_URL` | `http://localhost:5690` | The address people open ChainOS at. See [The public address](/self-hosted/public-address/). |
| `PORT`            | `5690`                  | The port the server listens on.                                                             |

## Secrets

| Variable             | What it does                                                           |
| -------------------- | ---------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET` | Signs sign-in sessions. At least 32 characters.                        |
| `ENCRYPTION_KEY`     | Encrypts saved secrets and plugin credentials. At least 32 characters. |

Leave both empty on a Docker or Linux install. They are generated on the first start and saved in `secrets.env`, next to the database. A value you set yourself takes priority over the file.

::danger
Changing `ENCRYPTION_KEY` makes every saved secret and plugin credential unreadable. You would have to add them all again.
::

## Sign in with GitHub

| Variable               | What it does                         |
| ---------------------- | ------------------------------------ |
| `GITHUB_CLIENT_ID`     | The client id of a GitHub OAuth app. |
| `GITHUB_CLIENT_SECRET` | Its client secret.                   |

With both set, the sign-in page shows **Continue with GitHub**. In the GitHub OAuth app, set the callback URL to your address followed by `/api/auth/callback/github`.

Without email codes, email and password sign-in also works.

## Who can create an account

| Variable      | Default | What it does                                                  |
| ------------- | ------- | ------------------------------------------------------------- |
| `SIGNUP_MODE` | `open`  | Who can create an account: `open`, `first-user`, or `closed`. |

`open` is today's behaviour: anyone who can reach the instance can register. `first-user` lets the first account be created, then closes registration. `closed` refuses every new account. Existing accounts can still sign in with every method that is turned on, including GitHub, Google, and email codes.

On a public address, create your account and then set `SIGNUP_MODE=first-user` or `SIGNUP_MODE=closed`. Restart ChainOS after you change it. ChainOS Cloud stays on `open`.

## Sign in with Google

| Variable               | What it does                            |
| ---------------------- | --------------------------------------- |
| `GOOGLE_CLIENT_ID`     | The client id of a Google OAuth client. |
| `GOOGLE_CLIENT_SECRET` | Its client secret.                      |

With both set, the sign-in and sign-up pages show **Continue with Google**, and the account settings let people connect a Google account that uses the same email. In the Google Cloud console, create an OAuth client of type **Web application** and add your address followed by `/api/auth/callback/google` as an authorized redirect URI. If either variable is missing, Google sign-in stays off.

## Google plugins without a client of their own

| Variable                      | What it does                                                          |
| ----------------------------- | --------------------------------------------------------------------- |
| `PLUGIN_GOOGLE_CLIENT_ID`     | The client id of a Google OAuth client that the plugins sign in with. |
| `PLUGIN_GOOGLE_CLIENT_SECRET` | Its client secret.                                                    |

Gmail, Google Calendar, Google Docs, Google Drive, Google Forms, Google Sheets and YouTube normally ask each person for the **Client ID** and **Client secret** of a Google app they registered themselves. With both variables set, the install dialog of those plugins offers **Quick connect** next to **Custom**. On **Quick connect**, a person only signs in with Google and allows access, and the plugin uses your client. **Custom** still takes a client of their own.

Set the client up as in [Google Cloud setup](/plugins/google-cloud/): add your address followed by `/api/plugins/oauth/callback` as an authorized redirect URI, and turn on the API of every Google plugin you want to offer. Everyone who connects this way signs in through your Google app, so publish it, and expect Google to ask for verification before people outside your test users can allow the Gmail and Drive scopes.

The client secret stays in the environment. A plugin connected this way saves only the sign-in it was given, so if you remove the variables, those plugins stop working until they are added again with a client of their own. If either variable is missing, the choice is not shown.

## Sign in with an email code

ChainOS can send email through [Loops](https://loops.so) or [Resend](https://resend.com). Set both variables of one provider. If both providers are set, Loops is used.

| Variable                 | What it does                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `LOOPS_API_KEY`          | The API key of your Loops account.                                                         |
| `LOOPS_TRANSACTIONAL_ID` | The id of the published transactional email ChainOS sends with.                            |
| `RESEND_API_KEY`         | The API key of your Resend account.                                                        |
| `RESEND_FROM`            | The sender, on a domain you have verified in Resend, such as `ChainOS <auth@example.com>`. |

With a provider set, the sign-in and sign-up pages ask for an email address and send a six-digit code to it. The code is valid for 5 minutes. Email and password sign-in is turned off, and the password section of the account settings is hidden. Changing the email in the account settings needs a code sent to the new address. A new address signs up the first time it enters a valid code. Leave all of them empty to keep email and password sign-in.

If a provider has only one of its two variables, it is ignored. If neither provider is complete, the code sign-in stays off and the password sign-in is used.

The same provider sends [failure emails](/guides/workflows/errors/#failure-emails) when a workflow keeps failing. Without a provider, no failure emails are sent.

### Set up Loops

Loops sends every email from a template in your account. ChainOS uses one template for all its emails and fills in the text:

1. In Loops, create a transactional email and choose its sender.
2. Put a data variable named `subject` in the subject line, and one named `body` in the content. The names are case-sensitive, and the template must not have other required variables.
3. Publish it, then copy its transactional id into `LOOPS_TRANSACTIONAL_ID`.

## Several accounts in one browser

| Variable                     | Default | What it does                                                 |
| ---------------------------- | ------- | ------------------------------------------------------------ |
| `MULTI_SESSION`              | `false` | Lets one browser stay signed in to several accounts at once. |
| `MULTI_SESSION_MAX_ACCOUNTS` | `5`     | How many accounts one browser can hold. From 2 to 20.        |

This is off unless you turn it on. With `MULTI_SESSION=true`, the account menu at the bottom of the sidebar changes in two ways:

- **Switch account** lists the accounts signed in on this browser, with a check next to the one you have open. **Add account** at the end of the list opens the sign-in page while the current account stays signed in.
- **Sign out** signs out the account you have open and moves you to the next one. Signing out of the last account takes you to the sign-in page.

An account that was already signed in when you turned this on joins the list the next time it signs in. Until then, adding a second account replaces it in that browser.

The second setting has no effect while `MULTI_SESSION` is `false`. Turning the feature off again keeps everyone signed in to the account they have open. The other accounts in a browser can no longer be reached from the menu, and their sessions end when they expire.

## Better Auth Infrastructure

| Variable              | What it does                                                                              |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `BETTER_AUTH_API_KEY` | An API key from the [Better Auth dashboard](https://better-auth.com/dashboard). Optional. |

With the key set, ChainOS connects to [Better Auth Infrastructure](https://better-auth.com/docs/infrastructure/getting-started). You can then see and manage users and sessions, and read sign-in activity and audit logs, from the Better Auth dashboard. Sign-in events are sent to Better Auth, and the dashboard can reach the user and session data of your instance.

Leave it empty to keep this off. ChainOS then sends nothing to Better Auth, and the APIs the dashboard uses are not served.

## Database

| Variable               | Default                          | What it does                                             |
| ---------------------- | -------------------------------- | -------------------------------------------------------- |
| `DATABASE_URL`         | A SQLite file in the data folder | A `file:` path or a database server URL.                 |
| `DATABASE_AUTH_TOKEN`  |                                  | The token for a database server that asks for one.       |
| `AUTO_MIGRATE`         | `true`                           | Applies pending database changes when the server starts. |
| `UPGRADE_BACKUPS`      | `3`                              | Backups kept from before upgrades, 0 to 50. 0 is off.    |
| `ALLOW_NEWER_DATABASE` | `false`                          | Starts on a database a newer version has changed.        |

Leave both empty to use a SQLite file in the data folder. To keep the file somewhere else, set `DATABASE_URL` to a path such as `file:/var/lib/chainos/chainos.db`.

To use a database server instead, set `DATABASE_URL` to its URL and `DATABASE_AUTH_TOKEN` to its token. The server must speak the [libSQL](https://github.com/tursodatabase/libsql) protocol. A hosted database from a provider such as [Turso](https://turso.tech) works, and so does a server you run yourself. Plain SQLite has no network protocol, so a standard SQLite file cannot be reached over a URL.

With `AUTO_MIGRATE=false`, a new version does not change the database by itself, and you apply the changes yourself before starting it. ChainOS then makes no backup and does not check which version the database belongs to.

Before a new version changes a SQLite database, ChainOS copies it into a `backups` folder beside it, and `UPGRADE_BACKUPS` is how many of those copies it keeps. A rollback restores one. See [Automatic backups](/self-hosted/upgrading/#automatic-backups).

An older version stops when it finds a database that a newer version has changed. `ALLOW_NEWER_DATABASE=true` lets it start anyway. See [An older version will not start](/self-hosted/upgrading/#an-older-version-will-not-start).

## Limits

Every limit, including the fixed ones you cannot change, is listed on the [Limits](/guides/reference/limits/) page.

| Variable                        | Default | Range       | What it limits                                        |
| ------------------------------- | ------- | ----------- | ----------------------------------------------------- |
| `MAX_CONCURRENT_RUNS`           | `3`     | 1 to 32     | Runs in progress at once. The rest wait in the queue. |
| `MAX_QUEUED_RUNS_PER_WORKFLOW`  | `100`   | 1 to 10000  | Queued runs for one workflow.                         |
| `MAX_WAITING_RUNS_PER_WORKFLOW` | `1000`  | 1 to 100000 | Runs of one workflow paused at a Wait node.           |
| `MAX_WAIT_DAYS`                 | `365`   | 1 to 3650   | The longest one Wait node may pause a run.            |
| `RUN_TIMEOUT_MINUTES`           | `15`    | 1 to 120    | How long one run may take.                            |
| `CODE_TIMEOUT_SECONDS`          | `10`    | 1 to 120    | How long one Code node or expression may take.        |
| `SANDBOX_MEMORY_MB`             | `32`    | 16 to 512   | Memory for the code sandbox of one run.               |
| `MAX_LOOP_ITERATIONS`           | `1000`  | 1 to 100000 | Passes of one Loop node.                              |
| `WEBHOOK_BODY_LIMIT_KB`         | `1024`  | 1 to 10240  | The size of a webhook request body, without files.    |

Memory use grows with `MAX_CONCURRENT_RUNS` times `SANDBOX_MEMORY_MB`. Lower the first to 1 on a board with 512 MB of memory.

## Files

Some nodes hand files to each other, such as Google Drive's **Download File** and **Create File**, and a [Webhook Trigger](/guides/workflows/triggers/#files) can take files from a request. `BINARY_DATA_MODE` sets where a file is kept while a run uses it, and that decides how large a file can be.

| Mode         | Where files are kept                  | Largest file | Suits                                                |
| ------------ | ------------------------------------- | ------------ | ---------------------------------------------------- |
| `default`    | In memory, inside the run             | 5 MB         | Small files. Nothing to set up.                      |
| `filesystem` | On disk, in a folder                  | 250 MB       | One server with free disk space.                     |
| `s3`         | In a bucket of an S3-compatible store | 500 MB       | Large files, or a server with little disk or memory. |

| Variable               | Default                              | What it does                                                            |
| ---------------------- | ------------------------------------ | ----------------------------------------------------------------------- |
| `BINARY_DATA_MODE`     | `default`                            | `default`, `filesystem` or `s3`.                                        |
| `BINARY_DATA_MAX_MB`   | 5, 250 or 500, depending on the mode | The largest file a node can hold, in MB. From 1 to 10240.               |
| `BINARY_DATA_DIR`      | `files` inside the data folder       | The folder for `filesystem` mode.                                       |
| `S3_BUCKET`            |                                      | The bucket for `s3` mode.                                               |
| `S3_ACCESS_KEY_ID`     |                                      | The access key id.                                                      |
| `S3_SECRET_ACCESS_KEY` |                                      | The secret access key.                                                  |
| `S3_REGION`            | `us-east-1`                          | The region of the bucket.                                               |
| `S3_ENDPOINT`          |                                      | The address of the store. Leave it empty for AWS S3.                    |
| `S3_FORCE_PATH_STYLE`  | `true`                               | With an endpoint, puts the bucket in the path instead of the host name. |

A file is kept only while its run is in progress. It is deleted when the run ends, so file contents never appear in run history. Files left behind by a crash or a power cut are cleared when ChainOS starts and once an hour after that.

When ChainOS starts, it tries the folder or the bucket. If that fails, the log says why, and nodes that handle files fail with the same reason until it is fixed. Check the log after you change these settings.

Three things stay at 5 MB in every mode: a file read as text, the files attached to one OpenRouter request, and the audio sent to ElevenLabs.

### In memory

This is the mode when you set nothing. The content of a file travels inside the run, so it also takes up room in the code sandbox. Raising `BINARY_DATA_MAX_MB` here means raising `SANDBOX_MEMORY_MB` as well. For files larger than a few MB, use one of the other two modes instead.

### On disk

```sh
BINARY_DATA_MODE=filesystem
```

Files go to a `files` folder inside the data folder: the `chainos-data` volume on Docker, and the folder in `DATA_DIR` on the Linux install. Files are written and read in small pieces, so a large file does not need much memory.

Make sure the disk has room for the files of every run in progress. On a Raspberry Pi, an SD card is slow and wears out with heavy writing, so a USB drive is a better place. To use another folder:

- On Docker, mount it into the container and set `BINARY_DATA_DIR` to the path inside the container.
- On Linux, set `BINARY_DATA_DIR` and give the folder to the `chainos` user with `sudo chown chainos:chainos <folder>`. The service cannot see folders under `/home`.

### In an S3-compatible store

This works with AWS S3, Cloudflare R2, and stores you host yourself, such as Garage or MinIO. Create a bucket and an access key that can read, write, list and delete in it. ChainOS keeps its files at the top level of the bucket, so give it a bucket of its own.

With this mode on, people can also upload a profile picture in Settings → Account. Pictures are kept under `avatars/` and are shown through signed links that expire, so the bucket can stay private.

For AWS S3:

```sh
BINARY_DATA_MODE=s3
S3_REGION=eu-central-1
S3_BUCKET=my-bucket
S3_ACCESS_KEY_ID=...
S3_SECRET_ACCESS_KEY=...
```

For Cloudflare R2, add the endpoint of your account:

```sh
S3_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
S3_REGION=auto
```

For Garage on the same machine, use its S3 address and the region from its `garage.toml`:

```sh
S3_ENDPOINT=http://localhost:3900
S3_REGION=garage
```

On Docker, `localhost` is the container itself. Use the name of the Garage service in the same Compose file, or the address of the host.

Files are sent in parts of 5 MB, so a large file needs about 10 MB of memory while it is uploaded.

## Private network

| Variable                | Default | What it does                                           |
| ----------------------- | ------- | ------------------------------------------------------ |
| `ALLOW_PRIVATE_NETWORK` | `false` | Lets workflows call addresses on your private network. |

By default a workflow cannot call `localhost`, private address ranges such as `192.168.x.x` and `10.x.x.x`, or names that end in `.internal`. This stops a workflow, or someone who can trigger one, from reaching services that were never meant to be public.

Set it to `true` when your workflows need to call services on your own network, such as a home server, or a model running in Ollama or LM Studio for the [OpenAI Compatible](/plugins/openai-compatible/) plugin.

## Reverse proxies

| Variable              | Default | Allowed | What it does                                        |
| --------------------- | ------- | ------- | --------------------------------------------------- |
| `TRUSTED_PROXY_COUNT` | Empty   | 0 to 10 | How many reverse proxies stand in front of ChainOS. |

The public template API allows 60 requests a minute for each visitor, and tells visitors apart by the `X-Forwarded-For` header. A visitor can send that header too, so ChainOS has to know how many of its last entries come from your own proxies. Set `1` for a single proxy, `2` for a CDN in front of one, and `0` when nothing stands in front.

Left empty, the header is trusted as it is sent, and a visitor who makes up addresses is not limited. A number that is too low counts all visitors behind the same proxy as one, so they share the limit.

The **IP allowlist** of a [Webhook Trigger](/guides/workflows/triggers/#ip-allowlist) reads the same setting, but more strictly. Left empty or set to `0`, it ignores `X-Forwarded-For` and uses the address the connection came from, so that a caller cannot name an allowed address for itself. Behind a proxy that address is the proxy's, and an allowlist refuses every request until `TRUSTED_PROXY_COUNT` is set.

## Scheduler

| Variable      | Default    | What it does                                              |
| ------------- | ---------- | --------------------------------------------------------- |
| `SCHEDULER`   | `internal` | `internal` or `external`.                                 |
| `CRON_SECRET` |            | The secret for the cron endpoint. At least 16 characters. |

Only change these on a host that stops the process between requests. See [Scheduling](/self-hosted/scheduling/).

## Update check

| Variable       | Default | What it does                                                       |
| -------------- | ------- | ------------------------------------------------------------------ |
| `UPDATE_CHECK` | `true`  | Checks GitHub for a new version and shows a notice in the sidebar. |

When someone has ChainOS open, the server asks GitHub for the latest release, at most once every 12 hours per browser. It sends no data about your install. Set it to `false` on a server that cannot reach the internet or should not contact GitHub. See [Upgrading](/self-hosted/upgrading/#find-out-about-new-versions).

## AI assistant

| Variable                 | Default  | What it does                                                                  |
| ------------------------ | -------- | ----------------------------------------------------------------------------- |
| `AI_BASE_URL`            | none     | Base URL of an OpenAI-compatible API, such as `https://api.openai.com/v1`.    |
| `AI_API_KEY`             | none     | The key for that API.                                                         |
| `AI_MODEL`               | none     | The model to use. It must support tool calling.                               |
| `AI_DAILY_MESSAGE_LIMIT` | no limit | How many messages each user may send per day.                                 |
| `KEENABLE_API_KEY`       | none     | A [Keenable](https://keenable.ai) API key. Lets the assistant search the web. |

The assistant is off until the first three are set. Once they are, a button for it appears in the sidebar and in the workflow editor. It works on the signed-in user's own projects with the same tools as the MCP server, and asks before it publishes, deletes, or changes secrets, plugins and public templates.

Messages, and anything the assistant reads from your workflows and runs to answer them, are sent to the provider you set. Conversations are kept for 30 days.

### Web search

The assistant cannot reach the web unless you set `KEENABLE_API_KEY`. With a key it gets one more tool, `web_search`, which it uses to look up what a workflow needs, such as the endpoints and authentication of an API that an HTTP Request node calls.

1. Create a key in the [Keenable console](https://app.keenable.ai/console/api-keys). Keys start with `keen_`.
2. Set `KEENABLE_API_KEY` to that key and restart ChainOS.

Each search is one request on your Keenable account and returns up to 10 results. The search text is sent to Keenable, and the results are sent on to your AI provider as part of the conversation. Each search is listed under the assistant in the **App activity** card in **Settings**, for users who keep an [activity log](/guides/agents/connect/).

Web search is only given to the built-in assistant. It is not one of the tools of the [MCP server](/guides/agents/tools/), so agents you connect from outside cannot use your key.

## Template directory

| Variable                 | Default                   | What it does                                           |
| ------------------------ | ------------------------- | ------------------------------------------------------ |
| `TEMPLATE_DIRECTORY_URL` | `https://app.chainos.run` | The ChainOS Cloud address Browse reads templates from. |

On a self-hosted instance, Browse loads the public directory from ChainOS Cloud. The request sends no instance, user or project details. Share links and template files still work if the directory is off or Cloud cannot be reached.

Set `TEMPLATE_DIRECTORY_URL` to another Cloud address if you need to, or to an empty value to turn the directory off. Listing a template in the directory is done from ChainOS Cloud: download the template file, import it into a Cloud account and submit it there. See [Templates](/guides/workflows/templates/).
