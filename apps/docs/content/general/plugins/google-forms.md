---
title: Google Forms
description: Create and update Google Forms, read responses, and react to form notifications.
---

The Google Forms plugin creates and updates forms, reads responses with question titles mapped, and reacts to Google Cloud Pub/Sub notifications when responses arrive or a form changes.

## Install

| Install                  | Fields                           |
| ------------------------ | -------------------------------- |
| **Google Forms account** | **Client ID**, **Client secret** |

Google Forms signs in with Google, using your own OAuth client. Follow the steps in [Google plugins](/general/plugins/overview/#google-plugins) and turn on the **Google Forms API**.

The default scopes are `https://www.googleapis.com/auth/forms.body` and `https://www.googleapis.com/auth/forms.responses.readonly`.

## Trigger: Form Event

Starts a workflow when a Google Cloud Pub/Sub push notification arrives for a form.

Google Forms notifications carry only IDs (`formId`, `eventType`, `watchId`) and not the submitted answers. Follow the trigger with **List Responses** using `since` to fetch the new submissions.

### Setup

1. Create a Google Cloud Pub/Sub topic and grant the **Pub/Sub Publisher** role to `forms-notifications@system.gserviceaccount.com`.
2. Create a Pub/Sub push subscription pointing to this trigger's webhook URL (add `?token=<value>` if you set **Push token**).
3. Enter your **Pub/Sub topic** in the trigger if you want ChainOS to create the watch automatically when you turn the workflow on, and delete it when you turn the workflow off.

::caution
Google Forms watches expire after **7 days**. Set up a second workflow with a Schedule Trigger and **Renew Watch** (using `watchId` from **List Watches**) to keep the watch active.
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
- File upload answers return Google Drive `fileId` values. Use the [Google Drive](/general/plugins/google-drive/) plugin's **Download File** node to download those files.
- To search for Google Forms by name, use the [Google Drive](/general/plugins/google-drive/) plugin's **Search Files** with `mimeType = 'application/vnd.google-apps.form'`.
