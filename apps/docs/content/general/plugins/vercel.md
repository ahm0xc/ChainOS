---
title: Vercel
description: Start workflows from deployments and other Vercel events, and look up, redeploy, promote and cancel deployments.
---

The Vercel plugin starts workflows when a deployment succeeds, fails or is promoted, or when a project, domain or environment variable changes. It also reads and manages deployments and projects.

## Set up

::steps

:::step{title="Open your tokens"}
Sign in to Vercel and open [Account Settings, Tokens](https://vercel.com/account/settings/tokens).
:::

:::step{title="Create a token"}
Enter a name, such as `ChainOS`. Under **Scope**, pick the team that owns your projects, or your personal account. Choose an **Expiration**, then **Create**, and copy the token.

::::danger
Vercel shows the token only once.
::::

:::

:::step{title="Find your team"}
Skip this step for a personal account. For a team, copy its slug, which is the name in the address of the dashboard, such as `acme` in `vercel.com/acme`. The **Team ID** from the team's **Settings** page, which starts with `team_`, works too.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Vercel**. Paste the token into **Access token** and enter the team in **Team**. Choose **Test**, then **Add plugin**. **Test** reports the account the token belongs to and checks that it can reach the team.
:::

::

::note
One install works in one team or one personal account. Add the plugin again for each further team.
::

## Triggers

ChainOS adds a webhook to your Vercel account when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- a Vercel team on the **Pro** or **Enterprise** plan, because Vercel offers account webhooks only on those
- a [public address](/self-hosted/public-address/) that Vercel can reach over HTTPS

Every request is checked against the signature of that webhook, so only the webhook ChainOS set up can start the workflow. The signing secret is stored encrypted. Vercel can deliver an event twice. Use `id` to skip repeats.

### Deployment Event

Starts a workflow when something happens to a deployment.

| Field                   | Notes                                                                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Project**             | The name or the ID of one project. Leave empty for every project of the account.                                                              |
| **When**                | A deployment succeeds, fails, starts, is canceled, is promoted to production, a rollback starts, or any of these.                             |
| **Environment**         | Production and preview, Production, or Preview.                                                                                               |
| **Only these branches** | Git branches, separated by commas, such as `main, release/*`. End a name with `*` to match every branch that starts with it. Empty means all. |

```json
{
  "type": "deployment.succeeded",
  "status": "succeeded",
  "id": "...",
  "eventAt": "2026-01-15T09:31:00.000Z",
  "teamId": "team_...",
  "userId": "...",
  "projectId": "prj_...",
  "deployment": {
    "id": "dpl_...",
    "name": "storefront",
    "url": "https://storefront-8f2kq1zx.vercel.app",
    "inspectorUrl": "https://vercel.com/acme/storefront/...",
    "target": "production",
    "branch": "main",
    "commitSha": "...",
    "commitMessage": "Fix the pricing link",
    "commitAuthor": "Ada Lovelace"
  },
  "data": {},
  "event": {}
}
```

`status` is `created`, `succeeded`, `error`, `canceled`, `promoted` or `rollback`. `target` is `production` or `preview`. `data` holds the details as Vercel sent them, and `event` the full request.

A rollback has only the `id`, `url` and `target` of the deployment being restored. The deployment it replaces is in `data.fromDeploymentId`. Rollbacks carry no branch, so they are left out when **Only these branches** is filled in.

### Vercel Event

Starts a workflow for the other events of an account.

| Field           | Notes                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Events**      | Projects created, removed or renamed, Environment variables, Domains of a project, Domains, certificates and DNS, Feature flags, Firewall attacks, Alerts, or a list of events. |
| **Event names** | For a list of events, one [Vercel webhook event](https://vercel.com/docs/webhooks/webhooks-api#supported-event-types) on each line.                                             |
| **Project**     | The name or the ID of one project. Leave empty for the whole account.                                                                                                           |

```json
{
  "type": "project.created",
  "id": "...",
  "eventAt": "2026-01-15T09:30:00.000Z",
  "teamId": "team_...",
  "userId": "...",
  "projectId": "prj_...",
  "data": { "project": { "id": "prj_...", "name": "storefront" } },
  "event": {}
}
```

::note
Vercel sends the project created, removed and renamed events only to a webhook for the whole account. Leave **Project** empty for those.
::

## Actions

| Node                   | What it does                                                               |
| ---------------------- | -------------------------------------------------------------------------- |
| **Get Deployment**     | Reads one deployment by its ID or address.                                 |
| **Find Deployments**   | Lists deployments, newest first, by project, state, environment or branch. |
| **Redeploy**           | Builds and deploys an existing deployment again.                           |
| **Promote Deployment** | Points the production domains of a project at a deployment.                |
| **Cancel Deployment**  | Stops a deployment that is queued or building.                             |
| **Get Project**        | Reads one project by its name or ID.                                       |
| **Find Projects**      | Lists the projects of the account, or searches them by name.               |

A deployment looks like this:

```json
{
  "id": "dpl_...",
  "name": "storefront",
  "url": "https://storefront-8f2kq1zx.vercel.app",
  "state": "READY",
  "target": "production",
  "projectId": "prj_...",
  "inspectorUrl": "https://vercel.com/acme/storefront/...",
  "branch": "main",
  "commitSha": "...",
  "commitMessage": "Fix the pricing link",
  "creator": "ada",
  "createdAt": "2026-01-15T09:30:00.000Z",
  "readyAt": "2026-01-15T09:31:00.000Z",
  "errorMessage": null,
  "aliases": ["https://storefront.example.com"],
  "meta": {}
}
```

`state` is `QUEUED`, `INITIALIZING`, `BUILDING`, `READY`, `ERROR` or `CANCELED`.

## Good to know

- **Deployment** accepts an ID, such as `dpl_8f2Kq1Zx`, or the address of the deployment. From the trigger, use `{{ trigger.deployment.id }}`.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 20 by default and 1000 at most.
- **Redeploy** keeps the environment of the original, and returns while the new deployment is still queued or building. Use the **Deployment Event** trigger or **Get Deployment** to see how it ends.
- **Promote Deployment** returns once Vercel has accepted the request. The domains switch a moment later.
- ChainOS waits and tries again when Vercel tells it to slow down.
- After replacing the token, turn workflows with a trigger off and on again.
