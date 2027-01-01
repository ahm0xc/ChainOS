---
title: Google Cloud setup
description: Create the Google OAuth client that Gmail, Google Calendar, Google Docs, Google Drive, Google Forms, Google Sheets and YouTube sign in with.
---

Gmail, Google Calendar, Google Docs, Google Drive, Google Forms, Google Sheets and the YouTube account install all sign in with Google. Google only lets an app sign people in once the app is registered, so you register your own in Google Cloud. It is free, takes about ten minutes, and you do it once. Every Google plugin can then share the same client.

You end up with a **Client ID** and a **Client secret**. The plugin's install dialog asks for both.

::note
If the install dialog of a Google plugin shows **Quick connect**, you can skip this page. Leave **Quick connect** selected, choose **Connect with Google** and allow access. ChainOS Cloud offers it, and so does a self-hosted instance whose owner [set it up](/self-hosted/configuration/#google-plugins-without-a-client-of-their-own). Choose **Custom** to use a client of your own instead, as described here.
::

::note
Google accepts a redirect URI that starts with `https://`, or one that points to `localhost`. If you run ChainOS on a plain `http://` address that is not `localhost`, Google refuses it. Put ChainOS behind HTTPS first. See [Public address](/self-hosted/public-address/).
::

## Set up Google Cloud

::steps

:::step{title="Create a project"}
A project holds your OAuth client and the APIs you turn on.

Open the [Google Cloud console](https://console.cloud.google.com) and sign in. Choose the project picker at the top of the page, then **New project**. Enter a **Project name**, such as `ChainOS`, and choose **Create**. Make sure the new project is the one selected in the picker.
:::

:::step{title="Set up the Google Auth Platform"}
Google shows everyone who signs in a consent screen, and you describe your app on it.

Open the menu, choose **Google Auth platform**, then **Branding**. If the page says **Google Auth platform not configured yet**, choose **Get started**.

1. Under **App Information**, enter an **App name**, such as `ChainOS`, and pick your email as the **User support email**.
2. Under **Audience**, choose **External**. Choose **Internal** only if you use Google Workspace and every account you connect belongs to your organization.
3. Under **Contact Information**, enter your email address.
4. Accept the **User Data Policy**, then choose **Continue** and **Create**.

::::note
You do not need a logo, domains or scopes. Those only matter if you publish the app for other people.
::::

:::

:::step{title="Add yourself as a test user"}
A new **External** app starts in **Testing**, and only the test users you list can sign in.

In the Google Auth platform menu, choose **Audience**. Under **Test users**, choose **Add users**, enter the email address of every Google account you want to connect, and choose **Save**.

::::caution
While an app is in **Testing**, Google ends each connection after 7 days. See [Stop connections from expiring](#stop-connections-from-expiring) to avoid that.
::::

:::

:::step{title="Create the OAuth client"}
In the Google Auth platform menu, choose **Clients**, then **Create client**.

1. Set **Application type** to **Web application** and enter a **Name**, such as `ChainOS`.
2. Under **Authorized redirect URIs**, choose **Add URI** and paste the **Redirect URI** from the ChainOS install dialog. It is your ChainOS address followed by `/api/plugins/oauth/callback`. Leave **Authorized JavaScript origins** empty.
3. Choose **Create**, then copy the **Client ID** and the **Client secret**.

::::danger
Google shows the client secret when you create it, and may not show it again. Copy it now, or choose **Download JSON**. If you lose it, open the client and choose **Add secret**.
::::

::::note
Do not have the redirect URI yet? Create the client without it. Later, open the client, choose **Add URI** under **Authorized redirect URIs** and **Save**. Changes can take a few minutes to apply.
::::

:::

:::step{title="Turn on the plugin's API"}
Each plugin needs its own API turned on in the same project. The plugin's page links straight to it.

| Plugin                                       | API                 |
| -------------------------------------------- | ------------------- |
| [Gmail](/plugins/gmail/)                     | Gmail API           |
| [Google Calendar](/plugins/google-calendar/) | Google Calendar API |
| [Google Docs](/plugins/google-docs/)         | Google Docs API     |
| [Google Drive](/plugins/google-drive/)       | Google Drive API    |
| [Google Forms](/plugins/google-forms/)       | Google Forms API    |
| [Google Sheets](/plugins/google-sheets/)     | Google Sheets API   |
| [YouTube](/plugins/youtube/)                 | YouTube Data API v3 |

To do it by hand, open the menu, choose **APIs & Services**, then **Library**, search for the API, open it and choose **Enable**.
:::

:::step{title="Connect the plugin in ChainOS"}
Open your project, go to the **Plugins** tab and choose the **+** on the plugin. Paste the **Client ID** and the **Client secret**, then choose **Connect with Google**.

Pick the Google account and allow the access it asks for. ChainOS takes you back to the **Plugins** tab with the plugin installed.

::::note
If Google says **Google hasn't verified this app**, choose **Advanced**, then **Go to ChainOS (unsafe)**. It is your own app, so this is expected.
::::

:::

::

### Use the same client for another Google plugin

You do not need a second client. In the install dialog of the next plugin, choose **Import from** next to **Client ID** and pick a Google plugin you already added. ChainOS copies the client ID and secret. Then turn on the new plugin's API, as in step 5.

## Stop connections from expiring

Publishing the app moves it out of **Testing**, so connections stop expiring after 7 days.

::steps

:::step{title="Publish the app"}
In the Google Auth platform menu, choose **Audience**. Under **Publishing status**, choose **Publish app** and confirm.
:::

:::step{title="Reconnect each plugin"}
Choose **Reconnect** once on every installed Google plugin to get a connection that does not expire.

::::note
Google may show **Google hasn't verified this app** at sign-in. For an app only you use, choose **Advanced**, then **Go to ChainOS (unsafe)**. Verification only removes the warning for other people.
::::

:::

::

## Scopes

Each plugin asks for a default scope, listed on its page. Turn on **Use custom scopes** in the install dialog to ask for less, such as a read-only scope. You do not need to list scopes under **Data Access** in Google Cloud for an app you use yourself.

## When something goes wrong

| What you see                                             | What to do                                                                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Error 400: redirect_uri_mismatch**                     | The redirect URI in Google Cloud differs from the one ChainOS sent. Copy it again from the install dialog and paste it under **Authorized redirect URIs**. Check for a trailing slash, or `http` against `https`. |
| **Error 403: access_denied**, or the app is not verified | The account you picked is not a test user. Add it under **Audience**, then **Test users**.                                                                                                                        |
| **Error 401: invalid_client**                            | The client ID or secret has a missing character or a space. Copy them again from **Clients**.                                                                                                                     |
| The API is "not enabled", or a node fails with a 403     | Turn on the plugin's API in the project that holds your OAuth client. Wait a minute, then try again.                                                                                                              |
| ChainOS says Google did not return a refresh token       | Open [myaccount.google.com/permissions](https://myaccount.google.com/permissions), remove the app, then connect again.                                                                                            |
| A plugin that worked now asks you to reconnect           | Your app is in **Testing** and 7 days passed, or you revoked access. Choose **Reconnect** on the plugin.                                                                                                          |
