---
title: Clerk
description: Manage users, organizations and invitations, and react to sign-ups and sessions.
---

The Clerk plugin manages the users and organizations of a Clerk app, and starts workflows from Clerk events.

## Set up

Clerk has two kinds of install. Actions use the first, and the trigger uses the second.

### Set up an instance

Development and production instances each have their own secret key. Add one install for each instance you use.

::steps

:::step{title="Open the API keys"}
Open the [Clerk Dashboard](https://dashboard.clerk.com) and pick your application. Use the switcher at the top to choose the **Development** or **Production** instance. Then choose **Configure**, then **API keys**.
:::

:::step{title="Copy the secret key"}
Next to **Secret keys**, choose the copy button. It starts with `sk_test_` for development and `sk_live_` for production.

::::danger
The secret key gives full control of your users. Never share it or put it in a public repository.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Clerk**. Keep the **Clerk instance** tab. Paste the key into **Secret key**, choose **Test**, then **Add plugin**. **Test** reports which kind of instance it reached and how many users it has.
:::

::

### Set up a webhook endpoint

Do this only for the **Clerk Event** trigger. Each trigger needs its own endpoint in Clerk, and Clerk must be able to reach your ChainOS [public address](/self-hosted/public-address/).

::steps

:::step{title="Copy the trigger's URL"}
In a workflow, add a **Clerk Event** trigger and copy its **Production URL**.
:::

:::step{title="Add the endpoint in Clerk"}
In the Clerk Dashboard, choose **Configure**, then **Webhooks**, then **Add Endpoint**. Paste the URL into **Endpoint URL**, tick the events to send under **Subscribe to events**, and choose **Create**.
:::

:::step{title="Copy the signing secret"}
On the endpoint's page, find **Signing Secret** and copy it. It starts with `whsec_`.
:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Clerk**. Keep the **Clerk webhook endpoint** tab. Paste the secret into **Signing secret** and choose **Add plugin**.
:::

:::step{title="Use it in the trigger"}
Pick that install in the trigger, then publish the workflow and turn it on.
:::

::

## Trigger: Clerk Event

Starts a workflow when Clerk sends an event. Create the endpoint in Clerk first. See [Set up a webhook endpoint](#set-up-a-webhook-endpoint).

| Field      | Options                                                                                                                    |
| ---------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Events** | Every event, Users, Sessions, Organizations, Organization memberships, Organization invitations, or a list of event types. |

Events outside your choice are ignored. ChainOS checks the signature of every request.

```json
{
  "type": "user.created",
  "id": "...",
  "eventAt": "...",
  "instanceId": "...",
  "data": { "id": "user_..." },
  "event": {}
}
```

Clerk can deliver an event twice or out of order. Use `id` to skip repeats.

## Actions

### Users

| Node                     | What it does                                                 |
| ------------------------ | ------------------------------------------------------------ |
| **Get User**             | Reads one user.                                              |
| **Find Users**           | Searches users.                                              |
| **Count Users**          | Counts users that match a search.                            |
| **Create User**          | Creates a user. A password is optional.                      |
| **Update User**          | Changes a user's details.                                    |
| **Update User Metadata** | Merges metadata into a user. A key set to `null` is removed. |
| **Ban or Lock User**     | Bans, unbans, locks or unlocks a user.                       |
| **List User Sessions**   | Lists a user's sessions.                                     |
| **Revoke Session**       | Ends a session.                                              |

### Organizations

| Node                             | What it does                                   |
| -------------------------------- | ---------------------------------------------- |
| **Get Organization**             | Reads an organization by id or slug.           |
| **List Organizations**           | Lists organizations.                           |
| **Create Organization**          | Creates an organization.                       |
| **Update Organization**          | Changes an organization's details.             |
| **Update Organization Metadata** | Merges metadata into an organization.          |
| **List Organization Members**    | Lists the members of an organization.          |
| **List User's Organizations**    | Lists the organizations a user belongs to.     |
| **Add Organization Member**      | Adds a user to an organization.                |
| **Change Member Role**           | Changes a member's role, such as `org:member`. |
| **Remove Organization Member**   | Removes a member.                              |

### Invitations

| Node                               | What it does                                                                |
| ---------------------------------- | --------------------------------------------------------------------------- |
| **Invite User**                    | Invites someone to the app. Clerk can send the email or only make the link. |
| **List Invitations**               | Lists invitations.                                                          |
| **Revoke Invitation**              | Cancels an invitation.                                                      |
| **Invite to Organization**         | Invites someone to an organization.                                         |
| **Revoke Organization Invitation** | Cancels an organization invitation.                                         |

## Good to know

- List nodes return up to **Most results** items, 100 by default and 1000 at most.
- A filter of **Find Users**, **Count Users** or the **Search** of **List Organizations** that is filled from an expression fails the node when it comes out empty. Only a field you leave empty matches everything.
- An invitation expires after 30 days by default. You can set 1 to 365 days.
- Clerk limits app invitations to 100 an hour and organization invitations to 250 an hour.
- There is no node that deletes a user.
