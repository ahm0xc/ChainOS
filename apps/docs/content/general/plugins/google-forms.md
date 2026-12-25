---
title: Google Forms
description: Create and update Google Forms, read responses, and react to form notifications.
---

The Google Forms plugin creates and updates forms, reads responses with question titles mapped, and reacts to Google Cloud Pub/Sub notifications when responses arrive or a form changes.

## Set up

Google Forms signs in with Google through an OAuth client you own. You create the client once and reuse it for every Google plugin.

The default scopes are `https://www.googleapis.com/auth/forms.body` and `https://www.googleapis.com/auth/forms.responses.readonly`. The **Form Event** trigger needs more setup. See [Trigger: Form Event](#trigger-form-event).

::steps

:::step{title="Create a Google OAuth client"}
Follow [Google Cloud setup](/general/plugins/google-cloud/) to create a project, set up the consent screen and create an OAuth client of type **Web application**. Skip this step if you already made one for another Google plugin.
:::

:::step{title="Turn on the Google Forms API"}
Open the [Google Forms API page](https://console.cloud.google.com/apis/library/forms.googleapis.com) in the project that holds your OAuth client and choose **Enable**.
:::

:::step{title="Open the install dialog"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Google Forms**. Keep the dialog open, since it shows the **Redirect URI**.
:::

:::step{title="Add the redirect URI in Google"}
In Google Cloud, open **Google Auth platform**, then **Clients**, and open your client. Under **Authorized redirect URIs**, choose **Add URI**, paste the **Redirect URI** and choose **Save**. Skip this step if an earlier Google plugin already added it. The URI is the same for all of them.
:::

:::step{title="Paste the client"}
Paste the **Client ID** and **Client secret** into the dialog, or choose **Import from** to copy them from a Google plugin you already added.
:::

:::step{title="Connect"}
Choose **Connect with Google**, pick the account and allow the access it asks for.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

::::caution
While your Google app is in **Testing**, Google ends the connection after 7 days. Choose **Reconnect** on the installed plugin, or publish the app. See [Stop connections from expiring](/general/plugins/google-cloud/#stop-connections-from-expiring).
::::

:::

::

## Trigger: Form Event

Starts a workflow when a Google Cloud Pub/Sub push notification arrives for a form.

Google Forms notifications carry only IDs (`formId`, `eventType`, `watchId`) and not the submitted answers. Follow the trigger with **List Responses** using `since` to fetch the new submissions.

### Setup

1. Create a Google Cloud Pub/Sub topic and grant the **Pub/Sub Publisher** role to `forms-notifications@system.gserviceaccount.com`.
2. Create a Pub/Sub push subscription pointing to this trigger's webhook URL (add `?token=<value>` if you set **Push token**).
3. Enter your **Pub/Sub topic** in the trigger if you want ChainOS to create the watch when you turn the workflow on and keep it renewed. Turning the workflow off deletes a watch ChainOS created once no other workflow uses it. A watch that was already there is left in place.

::caution
Google Forms watches expire after **7 days**. ChainOS renews only the watches of a trigger with a **Pub/Sub topic**, while the workflow is on. For a watch you create another way, such as with **Create Watch**, run **Renew Watch** on a schedule, using `watchId` from **List Watches**.
::

## Actions

| Node                       | What it does                                                                 |
| -------------------------- | ---------------------------------------------------------------------------- |
| **Get Form**               | Reads a form's metadata, publish state, items, and questions.                |
| **Create Form**            | Creates a new form, with optional description and immediate publishing.      |
| **Update Form**            | Updates title, description, email collection mode, or quiz mode.             |
| **Set Publish Settings**   | Publishes or unpublishes a form, or toggles whether it accepts responses.    |
| **Add Question**           | Adds text, choice, scale, rating, date, time, or grid questions.             |
| **Add Content or Section** | Adds a title/description block, page break section, image, or YouTube video. |
| **Update Item**            | Updates an existing item's title, description, or required setting.          |
| **Move Item**              | Moves an item to another position in the form.                               |
| **Delete Item**            | Removes an item by position index or item ID.                                |
| **Batch Update Form**      | Runs raw Google Forms `batchUpdate` requests with optional revision locking. |
| **Get Response**           | Reads one response with answers mapped by question title and question ID.    |
| **List Responses**         | Reads form responses, optionally filtered by submission time (`since`).      |
| **Create Watch**           | Creates a 7-day Pub/Sub watch for responses or schema changes.               |
| **List Watches**           | Lists active watches on a form.                                              |
| **Renew Watch**            | Extends an existing watch for another 7 days.                                |
| **Delete Watch**           | Deletes a watch from a form.                                                 |

## Good to know

- Use the editor link (`https://docs.google.com/forms/d/<formId>/edit`) or its ID, not the public responder link (`/forms/d/e/...`).
- Forms created through the API start unpublished until published via **Create Form** (**Publish immediately** = Yes) or **Set Publish Settings**.
- If publishing fails in **Create Form**, the node fails and names the ID of the form it made. Publish that form with **Set Publish Settings**. Running **Create Form** again makes a second form.
- **Position**, **Index**, **Current index** and **New index** are whole numbers written in digits, starting at 0. Only **Position** can be left blank, which adds the item at the end.
- File upload answers return Google Drive `fileId` values. Use the [Google Drive](/general/plugins/google-drive/) plugin's **Download File** node to download those files.
- To search for Google Forms by name, use the [Google Drive](/general/plugins/google-drive/) plugin's **Search Files** with `mimeType = 'application/vnd.google-apps.form'`.
