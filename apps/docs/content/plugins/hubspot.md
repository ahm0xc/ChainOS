---
title: HubSpot
description: Create, update and search contacts, companies, deals and tickets, log notes, tasks and calls, and start workflows from new and changed records.
---

The HubSpot plugin works with the CRM of a HubSpot account. It creates, reads, updates, searches and deletes contacts, companies, deals and tickets, logs notes, tasks and calls on them, and starts workflows when records are created or changed.

## Set up

HubSpot signs in through an app you own. The app is free and lives in your own HubSpot account.

::steps

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **HubSpot**. Keep the dialog open, since it shows the **Redirect URI**. It is your ChainOS address followed by `/api/plugins/oauth/callback`, and HubSpot only accepts it over HTTPS.
:::

:::step{title="Create a HubSpot app"}
HubSpot apps are created with its command line tool. Follow HubSpot's guide to [create an app](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/create-an-app) with `hs project create`, then set the `auth` part of the app's `app-hsmeta.json` to this, with your own redirect URI:

```json
{
  "distribution": "private",
  "auth": {
    "type": "oauth",
    "redirectUrls": ["https://chainos.example.com/api/plugins/oauth/callback"],
    "requiredScopes": [
      "oauth",
      "crm.objects.contacts.read",
      "crm.objects.contacts.write",
      "crm.objects.companies.read",
      "crm.objects.companies.write",
      "crm.objects.deals.read",
      "crm.objects.deals.write",
      "crm.objects.tickets.read",
      "crm.objects.tickets.write",
      "crm.objects.owners.read"
    ],
    "optionalScopes": [],
    "conditionallyRequiredScopes": []
  }
}
```

Run `hs project upload` to save it.

::::note
A legacy public app you already have works too. Add the same scopes and the redirect URI on its **Auth** tab.
::::

::::caution
HubSpot refuses to connect when the app and ChainOS ask for different scopes. Keep the list exactly as shown. If you connect with custom scopes in ChainOS, list the same ones in the app.
::::

:::

:::step{title="Connect"}
In HubSpot, open the app and copy the **Client ID** and **Client secret** from its **Auth** tab. Paste them into the ChainOS dialog and choose **Connect with HubSpot**. Pick the account to connect and approve the access.
:::

::

One install works with one HubSpot account. Add another install to connect a second account.

## Triggers

Both triggers check HubSpot on a timer, every 5 minutes unless you choose otherwise. See [polling triggers](/guides/workflows/triggers/#polling-triggers) for how that behaves.

| Trigger            | Starts the workflow when                                  |
| ------------------ | --------------------------------------------------------- |
| **New Record**     | A contact, company, deal or ticket is created.            |
| **Record Updated** | A contact, company, deal or ticket is created or changed. |

| Field               | Notes                                                             |
| ------------------- | ----------------------------------------------------------------- |
| **Watch**           | Contact, Company, Deal or Ticket.                                 |
| **More properties** | Internal names of more properties to return, separated by commas. |
| **Check every**     | 1, 5, 15, 30 or 60 minutes.                                       |

Each record starts one run, with the record as `trigger`:

```json
{
  "id": "512",
  "url": "https://app.hubspot.com/contacts/1234567/record/0-1/512",
  "properties": {
    "email": "ada@example.com",
    "firstname": "Ada",
    "lastname": "Lovelace",
    "lifecyclestage": "lead",
    "hubspot_owner_id": "41629779",
    "createdate": "2026-11-30T16:20:00.000Z",
    "lastmodifieddate": "2026-12-01T09:30:00.000Z"
  },
  "createdAt": "2026-11-30T16:20:00.000Z",
  "updatedAt": "2026-12-01T09:30:00.000Z",
  "isArchived": false
}
```

A record shows up about half a minute after it is created or changed, once HubSpot's search has caught up.

**Record Updated** starts once for a record that changed several times between two checks, and it does not say which property changed. HubSpot also changes some properties on its own, such as the analytics of a contact, and those count as changes. Add a **Condition** after the trigger to act only on the values you care about, such as `trigger.properties.dealstage` being `closedwon`.

## Actions

Fields that take a record accept its record ID or its link from the browser. Fields that take a contact also accept its email address.

Property values go under HubSpot's internal names, which are shown in HubSpot under **Settings**, **Properties**. The common ones have their own fields, and **Other properties** takes any other, including your custom ones. Every value comes back as text.

### Contacts, companies, deals and tickets

| Node                                                                            | What it does                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Create Contact**                                                              | Adds a contact. Fails when one with that email exists.                    |
| **Create or Update Contact**                                                    | Updates the contact with an email address, or adds it when there is none. |
| **Create Company**                                                              | Adds a company.                                                           |
| **Create Deal**                                                                 | Adds a deal to a pipeline, linked to contacts and companies.              |
| **Create Ticket**                                                               | Opens a ticket in a pipeline, linked to contacts and companies.           |
| **Get Contact**, **Get Company**, **Get Deal**, **Get Ticket**                  | Reads one record.                                                         |
| **Update Contact**, **Update Company**, **Update Deal**, **Update Ticket**      | Changes the properties of a record.                                       |
| **Search Contacts**, **Search Companies**, **Search Deals**, **Search Tickets** | Finds records by text or by property values.                              |
| **Delete Contact**, **Delete Company**, **Delete Deal**, **Delete Ticket**      | Moves a record to the recycling bin.                                      |

In the update nodes and in **Create or Update Contact**, fields left empty stay as they are. To clear a property, add it under **Other properties** with an empty value.

A deal needs a **Stage** and a ticket needs a **Status**. Both take the ID of a pipeline stage, which **List Pipelines** shows. An empty **Pipeline** uses the pipeline every account starts with.

**Search** takes words to look for, rows under **Where** that must all match exactly, or both. **Advanced filters** takes a list of [HubSpot filters](https://developers.hubspot.com/docs/api-reference/latest/crm/search-the-crm) for the other operators:

```json
[
  { "propertyName": "amount", "operator": "GT", "value": "1000" },
  { "propertyName": "dealstage", "operator": "IN", "values": ["closedwon", "contractsent"] }
]
```

Dates in a filter are written in milliseconds, such as `1767225600000`. A search returns `{ count, total, hasMore, items }` and reaches at most the first 10,000 matches. A record can take a few seconds to show up in a search after it is created or changed.

HubSpot keeps a deleted record in its recycling bin for 90 days.

### Notes, tasks and calls

| Node            | What it does                                                          |
| --------------- | --------------------------------------------------------------------- |
| **Create Note** | Adds a note to the timeline of contacts, companies, deals or tickets. |
| **Create Task** | Adds a task with a due time, type, priority and owner.                |
| **Log Call**    | Records a call with its notes, direction and duration.                |

**Contacts**, **Companies**, **Deals** and **Tickets** take the IDs of the records to show it on, separated by commas. A note takes plain text or HTML.

### Associations, owners and pipelines

| Node                   | What it does                                                         |
| ---------------------- | -------------------------------------------------------------------- |
| **Associate Records**  | Links two records, such as a contact to its company.                 |
| **Remove Association** | Unlinks two records and keeps both.                                  |
| **List Owners**        | Lists the users that records can belong to, with their IDs.          |
| **List Pipelines**     | Lists the deal or ticket pipelines and their stages, with their IDs. |

**Owner** fields take the `id` that **List Owners** returns. Give it an email address to find one person.

## Limits

HubSpot allows about 100 requests every 10 seconds for an app, and 5 searches a second for an account. The plugin waits and tries again when HubSpot asks it to slow down.
