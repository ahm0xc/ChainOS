---
title: Clerk
description: Manage users, organizations and invitations, and react to sign-ups and sessions.
---

The Clerk plugin manages the users and organizations of a Clerk app, and starts workflows from Clerk events.

## Install

Clerk has two kinds of install. Actions use the first, and the trigger uses the second.

| Install                    | Field              | Where to find it                                                |
| -------------------------- | ------------------ | --------------------------------------------------------------- |
| **Clerk instance**         | **Secret key**     | In Clerk, under Configure, then API keys. Starts with `sk_`.    |
| **Clerk webhook endpoint** | **Signing secret** | On the webhook endpoint you create below. Starts with `whsec_`. |

Development and production instances each have their own secret key.

## Trigger: Clerk Event

Starts a workflow when Clerk sends an event. You add the endpoint in Clerk yourself:

1. Add a **Clerk Event** trigger to a workflow and copy its **Production URL**.
2. In Clerk, go to Configure, then Webhooks, and add an endpoint with that URL. Choose the events to send.
3. Copy the endpoint's signing secret and install it as a **Clerk webhook endpoint**.
4. Pick that install in the trigger, then publish the workflow and turn it on.

Each trigger needs its own endpoint in Clerk.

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
- An invitation expires after 30 days by default. You can set 1 to 365 days.
- Clerk limits app invitations to 100 an hour and organization invitations to 250 an hour.
- There is no node that deletes a user.
